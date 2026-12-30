import { GoogleAuthProvider, signInWithPopup, User } from 'firebase/auth';
import {
  auth,
  getAccessToken,
  MINIMAL_GOOGLE_IDENTITY_SCOPES,
  setMemoryAccessToken,
  setSigningInFlag,
} from '@/lib/infra/firebase';
import {
  callGetManualOAuthUrl,
  getCloudFunctionHttpUrl,
} from '@/lib/services/functions-client.service';

export interface IncrementalOAuthResult {
  user: User;
  accessToken: string;
  grantedScopes: string[];
}

export interface ManualOAuthUrlResponse {
  configured: boolean;
  url?: string;
  redirectUri: string;
  missing?: string[];
}

export interface ManualOAuthCallbackEvent {
  type: 'OAUTH_AUTH_SUCCESS' | 'OAUTH_AUTH_ERROR';
  exchanged?: boolean;
  hasCode?: boolean;
  error?: string | null;
}

// Memory-only granted scopes tracker. Never written to localStorage/sessionStorage.
const grantedScopesInMemory = new Set<string>(MINIMAL_GOOGLE_IDENTITY_SCOPES);

export function getGrantedGoogleScopes(): string[] {
  return Array.from(grantedScopesInMemory);
}

export function resetGrantedGoogleScopes(): void {
  grantedScopesInMemory.clear();
  for (const scope of MINIMAL_GOOGLE_IDENTITY_SCOPES) {
    grantedScopesInMemory.add(scope);
  }
}

export function hasGrantedGoogleScopes(requiredScopes: readonly string[]): boolean {
  if (requiredScopes.length === 0) {
    return true;
  }
  const token = getAccessToken();
  if (!token) {
    return false;
  }
  return requiredScopes.every((scope) => grantedScopesInMemory.has(scope));
}

export async function requestIncrementalGoogleScopes(
  requiredScopes: readonly string[]
): Promise<IncrementalOAuthResult> {
  const uniqueScopes = Array.from(
    new Set([...MINIMAL_GOOGLE_IDENTITY_SCOPES, ...grantedScopesInMemory, ...requiredScopes])
  );

  const incrementalProvider = new GoogleAuthProvider();
  for (const scope of uniqueScopes) {
    incrementalProvider.addScope(scope);
  }
  incrementalProvider.setCustomParameters({
    include_granted_scopes: 'true',
  });

  try {
    setSigningInFlag(true);
    const result = await signInWithPopup(auth, incrementalProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token = credential?.accessToken;
    if (!token) {
      throw new Error('İsteğe bağlı Google OAuth erişim anahtarı alınamadı.');
    }

    setMemoryAccessToken(token);
    for (const scope of uniqueScopes) {
      grantedScopesInMemory.add(scope);
    }

    return {
      user: result.user,
      accessToken: token,
      grantedScopes: Array.from(grantedScopesInMemory),
    };
  } finally {
    setSigningInFlag(false);
  }
}

export async function fetchManualOAuthUrl(): Promise<ManualOAuthUrlResponse> {
  return callGetManualOAuthUrl();
}

export async function startManualOAuthFlow(): Promise<{
  status: 'opened' | 'not_configured' | 'popup_blocked';
  message?: string;
  response: ManualOAuthUrlResponse;
}> {
  const data = await fetchManualOAuthUrl();
  if (!data.configured || !data.url) {
    return {
      status: 'not_configured',
      message: `Manuel OAuth için Secrets panelinde ${data.missing?.join(', ') ?? ''} değişkenlerini tanımlayın. Callback URL: ${data.redirectUri}`,
      response: data,
    };
  }

  const popup = window.open(data.url, 'oauth_popup', 'width=600,height=700');
  if (!popup) {
    return {
      status: 'popup_blocked',
      message: 'Açılır pencere engellendi. Lütfen tarayıcı izinlerini kontrol edin.',
      response: data,
    };
  }

  return {
    status: 'opened',
    response: data,
  };
}

export function subscribeManualOAuthMessages(
  onResult: (event: ManualOAuthCallbackEvent) => void
): () => void {
  const expectedCallbackOrigin = (() => {
    try {
      return new URL(getCloudFunctionHttpUrl('handleManualOAuthCallback')).origin;
    } catch {
      return '';
    }
  })();

  const handleMessage = (event: MessageEvent<unknown>) => {
    const origin = event.origin;
    const isAllowedOrigin =
      (expectedCallbackOrigin && origin === expectedCallbackOrigin) ||
      origin.endsWith('.cloudfunctions.net') ||
      origin.endsWith('.run.app') ||
      origin.includes('localhost') ||
      origin.includes('127.0.0.1');
    if (!isAllowedOrigin) {
      return;
    }

    if (!event.data || typeof event.data !== 'object') {
      return;
    }

    const payload = event.data as Partial<ManualOAuthCallbackEvent>;
    if (
      payload.type === 'OAUTH_AUTH_SUCCESS' ||
      payload.type === 'OAUTH_AUTH_ERROR'
    ) {
      onResult({
        type: payload.type,
        exchanged: payload.exchanged,
        hasCode: payload.hasCode,
        error: payload.error,
      });
    }
  };

  window.addEventListener('message', handleMessage);
  return () => {
    window.removeEventListener('message', handleMessage);
  };
}
