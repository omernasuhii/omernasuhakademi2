// FILE: src/lib/stores/auth.store.ts
import { useSyncExternalStore } from 'react';
import {
  onAuthStateChanged,
  signOut as firebaseSignOut,
  type Unsubscribe,
  type User,
} from 'firebase/auth';
import { auth, setMemoryAccessToken } from '@/lib/infra/firebase';
import { errorService, firestoreService } from '@/lib/services';
import {
  FAMILY_LINK_STATUSES,
  LINK_ACCESS_STATUSES,
  MEMBERSHIP_STATUSES,
} from '@/lib/types/constants';
import {
  DEFAULT_SETTINGS_CONFIG,
  type SecurityConfigPayload,
} from '@/lib/services/system-settings.service';
import type {
  FamilyLinkDoc,
  MembershipDoc,
  ProviderProfileDoc,
  StudentProviderLinkDoc,
  UserDoc,
} from '@/lib/types/domains/identity';
import type { FirestoreTimestamp } from '@/lib/types/primitives';
import { syncOwnProviderProfileDisplayName } from '@/lib/utils/provider-display-name';

export interface CustomClaimsState {
  isSuperAdmin: boolean;
  isHqAdmin: boolean;
}

export interface AuthStoreState {
  isInitialized: boolean;
  isLoading: boolean;
  firebaseUser: User | null;
  profile: UserDoc | null;
  claims: CustomClaimsState;
  memberships: MembershipDoc[];
  providerProfile: ProviderProfileDoc | null;
  studentLinks: StudentProviderLinkDoc[];
  providerLinks: StudentProviderLinkDoc[];
  familyLinks: FamilyLinkDoc[];
  isDemo: boolean;
  demoExpiresAt: FirestoreTimestamp | null;
  isDemoExpired: boolean;
  demoRemainingHours: number | null;
  needsOnboarding: boolean;
  securityConfig: SecurityConfigPayload;
}

type AuthListener = (state: AuthStoreState) => void;
type SignOutHook = () => void;

const INITIAL_AUTH_STATE: AuthStoreState = {
  isInitialized: false,
  isLoading: true,
  firebaseUser: null,
  profile: null,
  claims: {
    isSuperAdmin: false,
    isHqAdmin: false,
  },
  memberships: [],
  providerProfile: null,
  studentLinks: [],
  providerLinks: [],
  familyLinks: [],
  isDemo: false,
  demoExpiresAt: null,
  isDemoExpired: false,
  demoRemainingHours: null,
  needsOnboarding: false,
  securityConfig: DEFAULT_SETTINGS_CONFIG.security,
};

let currentState: AuthStoreState = INITIAL_AUTH_STATE;
const listeners = new Set<AuthListener>();
const signOutHooks = new Set<SignOutHook>();
let authUnsubscribe: Unsubscribe | null = null;
let loadCycleCounter = 0;

function emitAuthState(): void {
  for (const listener of listeners) {
    listener(currentState);
  }
}

function setAuthState(patch: Partial<AuthStoreState>): void {
  currentState = {
    ...currentState,
    ...patch,
  };
  emitAuthState();
}

export function computeDemoSandboxState(
  profile: UserDoc | null,
  memberships: readonly MembershipDoc[]
): {
  isDemo: boolean;
  demoExpiresAt: FirestoreTimestamp | null;
  isDemoExpired: boolean;
  demoRemainingHours: number | null;
} {
  const activeMembershipDemo = memberships.find((m) => m.isDemo);
  const isDemo = Boolean(profile?.isDemo || activeMembershipDemo?.isDemo);
  const demoExpiresAt =
    profile?.demoExpiresAt ?? activeMembershipDemo?.expiresAt ?? null;

  if (!isDemo || !demoExpiresAt) {
    return {
      isDemo,
      demoExpiresAt,
      isDemoExpired: false,
      demoRemainingHours: null,
    };
  }

  const expiresMillis = demoExpiresAt.toMillis();
  const diffMs = expiresMillis - Date.now();
  const isDemoExpired = diffMs <= 0;
  const demoRemainingHours = isDemoExpired
    ? 0
    : Math.max(0, Math.ceil(diffMs / 3_600_000));

  return {
    isDemo,
    demoExpiresAt,
    isDemoExpired,
    demoRemainingHours,
  };
}

async function extractCustomClaims(user: User): Promise<CustomClaimsState> {
  try {
    const tokenResult = await user.getIdTokenResult();
    const rawClaims = tokenResult.claims as Record<string, unknown>;
    const isSuperAdmin =
      rawClaims.isSuperAdmin === true ||
      rawClaims.role === 'super_admin' ||
      rawClaims.roleId === 'super_admin' ||
      rawClaims.super_admin === true;
    return {
      isSuperAdmin,
      isHqAdmin:
        isSuperAdmin ||
        rawClaims.isHqAdmin === true ||
        rawClaims.role === 'hq_admin' ||
        rawClaims.roleId === 'hq_admin' ||
        rawClaims.hq_admin === true,
    };
  } catch {
    return {
      isSuperAdmin: false,
      isHqAdmin: false,
    };
  }
}

async function safeLoadOptionalList<T>(loader: () => Promise<T[]>): Promise<T[]> {
  try {
    return await loader();
  } catch {
    return [];
  }
}

async function hydrateAuthenticatedUser(user: User, cycleId: number): Promise<void> {
  setAuthState({
    isLoading: true,
    firebaseUser: user,
  });

  try {
    const [
      tokenClaims,
      profile,
      securitySettingDoc,
      membershipsResult,
      providerProfile,
      studentLinksResult,
      providerLinksResult,
      familyLinksResult,
    ] = await Promise.all([
      extractCustomClaims(user),
      firestoreService.getById('users', user.uid).catch(() => null),
      firestoreService.getById('system_settings', 'security').catch(() => null),
      safeLoadOptionalList(async () => {
        const res = await firestoreService.getPaginated('memberships', {
          limit: 50,
          where: [
            { field: 'userId', op: '==', value: user.uid },
            { field: 'status', op: '==', value: MEMBERSHIP_STATUSES.ACTIVE },
          ],
        });
        return res.items;
      }),
      firestoreService
        .getById('provider_profiles', user.uid)
        .catch(() => null),
      safeLoadOptionalList(async () => {
        const res = await firestoreService.getPaginated(
          'student_provider_links',
          {
            limit: 50,
            where: [{ field: 'studentId', op: '==', value: user.uid }],
          }
        );
        return res.items.filter(
          (link) =>
            link.accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
            link.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD ||
            link.accessStatus === LINK_ACCESS_STATUSES.FROZEN_LOCKED ||
            link.accessStatus === LINK_ACCESS_STATUSES.PENDING_APPROVAL
        );
      }),
      safeLoadOptionalList(async () => {
        const res = await firestoreService.getPaginated(
          'student_provider_links',
          {
            limit: 50,
            where: [{ field: 'providerId', op: '==', value: user.uid }],
          }
        );
        return res.items.filter(
          (link) =>
            link.accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
            link.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD ||
            link.accessStatus === LINK_ACCESS_STATUSES.FROZEN_LOCKED ||
            link.accessStatus === LINK_ACCESS_STATUSES.PENDING_APPROVAL
        );
      }),
      safeLoadOptionalList(async () => {
        const res = await firestoreService.getPaginated('family_links', {
          limit: 25,
          where: [
            { field: 'parentUserId', op: '==', value: user.uid },
            { field: 'status', op: '==', value: FAMILY_LINK_STATUSES.ACTIVE },
          ],
        });
        return res.items;
      }),
    ]);

    if (cycleId !== loadCycleCounter) {
      return;
    }

    const activeSuperAdminMembership = membershipsResult.some(
      (m) =>
        !m.isDeleted &&
        m.status === MEMBERSHIP_STATUSES.ACTIVE &&
        (m.roleId === 'super_admin' ||
          m.secondaryRoleIds?.includes('super_admin'))
    );
    const activeHqAdminMembership = membershipsResult.some(
      (m) =>
        !m.isDeleted &&
        m.status === MEMBERSHIP_STATUSES.ACTIVE &&
        (m.roleId === 'hq_admin' || m.secondaryRoleIds?.includes('hq_admin'))
    );
    const profileRecord = profile as unknown as Record<string, unknown> | null;
    const profileIsSuperAdmin = Boolean(
      profileRecord &&
        profileRecord.isDeleted !== true &&
        (profileRecord.isSuperAdmin === true ||
          profileRecord.super_admin === true ||
          profileRecord.primaryRoleId === 'super_admin' ||
          profileRecord.primaryRole === 'super_admin' ||
          profileRecord.roleId === 'super_admin' ||
          profileRecord.role === 'super_admin' ||
          profile?.activeRoleContext?.roleId === 'super_admin')
    );
    const profileIsHqAdmin = Boolean(
      profileRecord &&
        profileRecord.isDeleted !== true &&
        (profileRecord.isHqAdmin === true ||
          profileRecord.hq_admin === true ||
          profileRecord.primaryRoleId === 'hq_admin' ||
          profileRecord.primaryRole === 'hq_admin' ||
          profileRecord.roleId === 'hq_admin' ||
          profileRecord.role === 'hq_admin' ||
          profileRecord.hqStaffRoleId === 'hq_admin' ||
          profile?.activeRoleContext?.roleId === 'hq_admin')
    );
    const resolvedIsSuperAdmin = Boolean(
      tokenClaims.isSuperAdmin ||
        profileIsSuperAdmin ||
        activeSuperAdminMembership
    );
    const claims: CustomClaimsState = {
      isSuperAdmin: resolvedIsSuperAdmin,
      isHqAdmin: Boolean(
        resolvedIsSuperAdmin ||
          tokenClaims.isHqAdmin ||
          profileIsHqAdmin ||
          activeHqAdminMembership
      ),
    };

    const demoState = computeDemoSandboxState(profile, membershipsResult);
    const needsOnboarding =
      !profile ||
      profile.isDeleted === true ||
      profile.onboardingCompleted === false;

    const rawSecCfg = (securitySettingDoc?.config ?? {}) as Partial<SecurityConfigPayload>;
    const securityConfig: SecurityConfigPayload = {
      ...DEFAULT_SETTINGS_CONFIG.security,
      ...rawSecCfg,
      rateLimits: {
        ...DEFAULT_SETTINGS_CONFIG.security.rateLimits,
        ...(rawSecCfg.rateLimits ?? {}),
      },
    };

    setAuthState({
      isInitialized: true,
      isLoading: false,
      firebaseUser: user,
      profile,
      claims,
      memberships: membershipsResult,
      providerProfile,
      studentLinks: studentLinksResult,
      providerLinks: providerLinksResult,
      familyLinks: familyLinksResult,
      needsOnboarding,
      securityConfig,
      ...demoState,
    });

    if (profile && providerProfile) {
      void syncOwnProviderProfileDisplayName(profile, providerProfile);
    }
  } catch (error) {
    await errorService.capture(error, {
      userId: user.uid,
      operation: 'authStore.hydrateAuthenticatedUser',
    });
    if (cycleId === loadCycleCounter) {
      setAuthState({
        isInitialized: true,
        isLoading: false,
      });
    }
  }
}

function resetToSignedOutState(): void {
  loadCycleCounter += 1;
  currentState = {
    ...INITIAL_AUTH_STATE,
    isInitialized: true,
    isLoading: false,
  };
  for (const hook of signOutHooks) {
    try {
      hook();
    } catch {
      // Temizleme kancaları sessizce tamamlanır
    }
  }
  emitAuthState();
}

export const authStore = {
  getState(): AuthStoreState {
    return currentState;
  },

  subscribe(listener: AuthListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  registerSignOutHook(hook: SignOutHook): () => void {
    signOutHooks.add(hook);
    return () => {
      signOutHooks.delete(hook);
    };
  },

  init(): () => void {
    if (authUnsubscribe) {
      return () => {
        this.cleanup();
      };
    }

    authUnsubscribe = onAuthStateChanged(auth, (user: User | null) => {
      if (user) {
        loadCycleCounter += 1;
        const currentCycle = loadCycleCounter;
        void hydrateAuthenticatedUser(user, currentCycle);
      } else {
        resetToSignedOutState();
      }
    });

    return () => {
      this.cleanup();
    };
  },

  async refreshIdentity(): Promise<void> {
    const user = auth.currentUser;
    if (!user) {
      return;
    }
    loadCycleCounter += 1;
    await hydrateAuthenticatedUser(user, loadCycleCounter);
  },

  async reloadProfile(): Promise<void> {
    await this.refreshIdentity();
  },

  activateLocalSession(username: string): void {
    const cleanName = username.trim() || 'kullanici';
    const syntheticUser = {
      uid: `local_${cleanName.toLowerCase().replace(/[^a-z0-9_-]/g, '_')}`,
      displayName: cleanName,
      email: `${cleanName}@yerel.oturum`,
      emailVerified: true,
      isAnonymous: false,
      metadata: {},
      providerData: [],
      refreshToken: '',
      tenantId: null,
      delete: async () => {},
      getIdToken: async () => 'local-session-token',
      getIdTokenResult: async () => ({
        token: 'local-session-token',
        expirationTime: new Date(Date.now() + 86_400_000).toISOString(),
        authTime: new Date().toISOString(),
        issuedAtTime: new Date().toISOString(),
        signInProvider: 'password',
        signInSecondFactor: null,
        claims: { isSuperAdmin: true },
      }),
      reload: async () => {},
      toJSON: () => ({}),
      phoneNumber: null,
      photoURL: null,
      providerId: 'firebase',
    } as unknown as User;

    setAuthState({
      isInitialized: true,
      isLoading: false,
      firebaseUser: syntheticUser,
      claims: {
        isSuperAdmin: true,
        isHqAdmin: true,
      },
      isDemo: false,
      demoExpiresAt: null,
      isDemoExpired: false,
      demoRemainingHours: null,
      needsOnboarding: false,
    });
  },

  async signOut(): Promise<void> {
    setMemoryAccessToken(null);
    resetToSignedOutState();
    await firebaseSignOut(auth).catch(() => {});
  },

  cleanup(): void {
    if (authUnsubscribe) {
      authUnsubscribe();
      authUnsubscribe = null;
    }
  },
};

export function useAuthStore(): AuthStoreState {
  return useSyncExternalStore(
    authStore.subscribe,
    authStore.getState,
    authStore.getState
  );
}
