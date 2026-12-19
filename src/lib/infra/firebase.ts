import { FirebaseApp, getApps, initializeApp } from 'firebase/app';
import {
  Auth,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  Unsubscribe,
  User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  Firestore,
  getDoc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { FirebaseStorage, getStorage } from 'firebase/storage';
import { env, FirebaseRuntimeConfig } from './env';

export const MINIMAL_GOOGLE_IDENTITY_SCOPES = ['openid', 'email', 'profile'] as const;

export const firebaseConfig: FirebaseRuntimeConfig = env.firebase;

export const app: FirebaseApp = getApps().length
  ? getApps()[0]
  : initializeApp(firebaseConfig);

function createFirestoreInstance(
  firebaseApp: FirebaseApp,
  databaseId: string
): Firestore {
  try {
    return initializeFirestore(
      firebaseApp,
      { ignoreUndefinedProperties: true },
      databaseId
    );
  } catch {
    return getFirestore(firebaseApp, databaseId);
  }
}

export const auth: Auth = getAuth(app);
export const db: Firestore = createFirestoreInstance(
  app,
  firebaseConfig.firestoreDatabaseId
);
export const storage: FirebaseStorage = getStorage(app);

// Minimal scope GoogleAuthProvider used ONLY for identity login.
// Workspace scopes (Drive, Calendar, Gmail, etc.) are requested lazily via incremental-oauth.ts.
const identityGoogleProvider = new GoogleAuthProvider();
for (const scope of MINIMAL_GOOGLE_IDENTITY_SCOPES) {
  identityGoogleProvider.addScope(scope);
}

let isSigningIn = false;
// In-memory ONLY OAuth token cache. Never persisted to localStorage/sessionStorage or logged.
let memoryAccessToken: string | null = null;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export function setSigningInFlag(active: boolean): void {
  isSigningIn = active;
}

export function setMemoryAccessToken(token: string | null): void {
  memoryAccessToken = token;
}

export function getAccessToken(): string | null {
  return memoryAccessToken;
}

export const initAuth = (
  onAuthSuccess?: (user: User, token: string | null) => void,
  onAuthFailure?: () => void
): Unsubscribe => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (onAuthSuccess) onAuthSuccess(user, memoryAccessToken);
    } else if (!isSigningIn) {
      memoryAccessToken = null;
      if (onAuthFailure) onAuthFailure();
    }
  });
};

export const googleSignIn = async (): Promise<{
  user: User;
  accessToken: string | null;
}> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, identityGoogleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token = credential?.accessToken ?? null;
    if (token) {
      memoryAccessToken = token;
    }
    return { user: result.user, accessToken: memoryAccessToken };
  } finally {
    isSigningIn = false;
  }
};

export const logout = async (): Promise<void> => {
  await signOut(auth);
  memoryAccessToken = null;
};

export async function syncUserProfile(user: User): Promise<void> {
  if (!user.email || !user.emailVerified) return;
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const displayName = (user.displayName || user.email.split('@')[0] || 'Kullanıcı').slice(0, 120);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email: user.email.slice(0, 254),
        displayName,
        ...(user.photoURL ? { photoUrl: user.photoURL.slice(0, 512) } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        displayName,
        ...(user.photoURL ? { photoUrl: user.photoURL.slice(0, 512) } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export type BookmarkSource =
  | 'drive'
  | 'sheets'
  | 'gmail'
  | 'calendar'
  | 'docs'
  | 'slides'
  | 'tasks'
  | 'chat'
  | 'forms'
  | 'meet'
  | 'contacts'
  | 'classroom'
  | 'maps';

export interface BookmarkRecord {
  id: string;
  userId: string;
  title: string;
  source: BookmarkSource;
  externalId: string;
  url?: string;
  createdAt?: unknown;
}

export interface IntegrationLogRecord {
  id: string;
  userId: string;
  integration: string;
  action: string;
  createdAt?: unknown;
}

export async function createBookmark(
  userId: string,
  payload: {
    title: string;
    source: BookmarkSource;
    externalId: string;
    url?: string;
  }
): Promise<void> {
  const path = `users/${userId}/bookmarks`;
  try {
    await addDoc(collection(db, 'users', userId, 'bookmarks'), {
      userId,
      title: payload.title.trim().slice(0, 160),
      source: payload.source,
      externalId: payload.externalId.trim().slice(0, 256),
      ...(payload.url ? { url: payload.url.trim().slice(0, 512) } : {}),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeBookmark(userId: string, bookmarkId: string): Promise<void> {
  const path = `users/${userId}/bookmarks/${bookmarkId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'bookmarks', bookmarkId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createIntegrationLog(
  userId: string,
  integration: string,
  action: string
): Promise<void> {
  const path = `users/${userId}/logs`;
  try {
    await addDoc(collection(db, 'users', userId, 'logs'), {
      userId,
      integration: integration.trim().slice(0, 64),
      action: action.trim().slice(0, 160),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeUserBookmarks(
  userId: string,
  onData: (items: BookmarkRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${userId}/bookmarks`;
  const q = query(
    collection(db, 'users', userId, 'bookmarks'),
    where('userId', '==', userId),
    orderBy('createdAt', 'desc'),
    limit(25)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<BookmarkRecord, 'id'>),
      }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeUserLogs(
  userId: string,
  onData: (items: IntegrationLogRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${userId}/logs`;
  const q = query(
    collection(db, 'users', userId, 'logs'),
    where('userId', '==', userId),
    orderBy('createdAt', 'desc'),
    limit(20)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<IntegrationLogRecord, 'id'>),
      }));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}
