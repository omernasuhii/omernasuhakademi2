// FILE: src/lib/routing/route-guard.ts
import {
  findBlueprintByPath,
  getPanelByKey,
  PANEL_DEFINITIONS,
  type BlueprintPageEntry,
} from '@/lib/config/blueprint';
import { LEGACY_LEGAL_SHORTCUTS } from '@/lib/config/legal-documents';
import type { AccessDecision } from '@/lib/services/rbac.service';
import { authStore } from '@/lib/stores/auth.store';
import { contextStore } from '@/lib/stores/context.store';
import { rbacStore } from '@/lib/stores/rbac.store';

export type RouteGuardResult =
  | {
      type: 'loading';
    }
  | {
      type: 'onboarding';
    }
  | {
      type: 'redirect';
      to: string;
    }
  | {
      type: 'allow';
      isPublicAuthRoute?: boolean;
      isAuthGateRoute?: boolean;
      page?: BlueprintPageEntry;
      params: Record<string, string>;
    }
  | {
      type: 'locked';
      page: BlueprintPageEntry;
      params: Record<string, string>;
      decision: AccessDecision;
    }
  | {
      type: 'not_found';
      path: string;
    };

export interface RouteGuardInput {
  actualPath: string;
  search?: string;
  isLoading?: boolean;
  isAuthenticated?: boolean;
  needsOnboarding?: boolean;
  isDemoExpired?: boolean;
  hasKvkkConsent?: boolean;
}

function normalizePathname(rawPath: string): string {
  const withoutQuery = rawPath.split('?')[0]?.split('#')[0] ?? '/';
  if (withoutQuery.length > 1 && withoutQuery.endsWith('/')) {
    return withoutQuery.slice(0, -1);
  }
  return withoutQuery || '/';
}

function extractQueryString(rawPath: string, explicitSearch?: string): string {
  if (explicitSearch !== undefined) {
    return explicitSearch;
  }
  const qIndex = rawPath.indexOf('?');
  if (qIndex === -1) {
    return '';
  }
  const hashIndex = rawPath.indexOf('#', qIndex);
  return hashIndex === -1
    ? rawPath.slice(qIndex)
    : rawPath.slice(qIndex, hashIndex);
}

export function isExternalOpenPath(pathname: string): boolean {
  const clean = normalizePathname(pathname);
  return (
    clean === '/auth-action' ||
    clean === '/v' ||
    clean === '/kurumsal-basvuru' ||
    clean === '/rapor' ||
    clean.startsWith('/rapor/')
  );
}

export function isPublicAuthPath(pathname: string): boolean {
  const clean = normalizePathname(pathname);
  return (
    clean === '/' ||
    clean === '/giris' ||
    clean === '/kayit' ||
    clean === '/oauth' ||
    clean.startsWith('/oauth/') ||
    clean === '/auth' ||
    clean.startsWith('/auth/')
  );
}

export function isAuthGatePath(pathname: string): boolean {
  const clean = normalizePathname(pathname);
  return (
    clean === '/kayit-tamamla' ||
    clean === '/dogrulama' ||
    clean === '/onay-bekleniyor'
  );
}

function isLegacyRemovedPublicPath(pathname: string): boolean {
  const clean = normalizePathname(pathname);
  if (
    clean === '/kariyer' ||
    clean === '/yasal' ||
    clean.startsWith('/yasal/')
  ) {
    return true;
  }
  return Boolean(LEGACY_LEGAL_SHORTCUTS[clean]);
}

/**
 * Parametrik blueprint rota şablonunu (`pattern`) gerçek URL yolu (`actualPath`) ile eşleştirir.
 * Eşleşme varsa dinamik parametreleri (`{ studentId: 'u_42' }` vb.), yoksa `null` döner.
 */
export function extractRouteParams(
  pattern: string,
  actualPath: string
): Record<string, string> | null {
  const cleanPattern = normalizePathname(pattern);
  const cleanActual = normalizePathname(actualPath);

  if (cleanPattern === cleanActual) {
    return {};
  }

  const patternSegments = cleanPattern.split('/').filter(Boolean);
  const actualSegments = cleanActual.split('/').filter(Boolean);

  if (patternSegments.length !== actualSegments.length) {
    return null;
  }

  const params: Record<string, string> = {};

  for (let i = 0; i < patternSegments.length; i += 1) {
    const pSeg = patternSegments[i];
    const aSeg = actualSegments[i];

    if (!pSeg || !aSeg) {
      return null;
    }

    if (pSeg.startsWith(':')) {
      const paramKey = pSeg.slice(1).trim();
      if (!paramKey || aSeg.startsWith(':')) {
        return null;
      }
      try {
        params[paramKey] = decodeURIComponent(aSeg);
      } catch {
        params[paramKey] = aSeg;
      }
      continue;
    }

    if (pSeg !== aSeg) {
      return null;
    }
  }

  return params;
}

function resolveDefaultAuthenticatedRoute(searchQuery: string): string {
  if (searchQuery) {
    const params = new URLSearchParams(
      searchQuery.startsWith('?') ? searchQuery.slice(1) : searchQuery
    );
    const redirectTarget = params.get('redirect');
    if (
      redirectTarget &&
      redirectTarget.startsWith('/') &&
      !redirectTarget.startsWith('//') &&
      redirectTarget !== '/' &&
      !isPublicAuthPath(redirectTarget) &&
      !isLegacyRemovedPublicPath(redirectTarget)
    ) {
      return redirectTarget;
    }
  }

  const activePanelKey = contextStore.getState().activePanelKey;
  const activePanel =
    getPanelByKey(activePanelKey) ?? PANEL_DEFINITIONS[0];
  return activePanel?.defaultRoute ?? '/ogrenci/ozet';
}

/**
 * Merkezi Rota Koruyucu (Route Guard — Kapalı Portal Modu + Dış Bağlantı Kapıları)
 * Kök URL ('/') doğrudan giriş ekranıdır; kayıt tekil '/kayit' kapısından yürür.
 * Dış bağlantı kapıları ('/auth-action', '/v', '/kurumsal-basvuru', '/rapor/:token') oturumlu/oturumsuz açıktır.
 */
export function resolveRouteGuard(input: RouteGuardInput): RouteGuardResult {
  const authState = authStore.getState();
  const isLoading = input.isLoading ?? authState.isLoading;

  const cleanPath = normalizePathname(input.actualPath);
  const searchQuery = extractQueryString(input.actualPath, input.search);
  const fullTarget = searchQuery ? `${cleanPath}${searchQuery}` : cleanPath;

  // 0. Eski /egitimci-kayit ve /kariyer yer imlerini tekil /kayit kapısına yönlendir
  if (cleanPath === '/egitimci-kayit' || cleanPath === '/kariyer') {
    return {
      type: 'redirect',
      to: searchQuery ? `/kayit${searchQuery}` : '/kayit',
    };
  }

  // 0.5. Dış Bağlantı Kapıları (/auth-action, /v, /kurumsal-basvuru, /rapor/:reportId) her zaman açık
  if (isExternalOpenPath(cleanPath)) {
    return {
      type: 'allow',
      isPublicAuthRoute: true,
      params:
        extractRouteParams('/rapor/:reportId', cleanPath) ?? {},
    };
  }

  // 1. Oturum Yükleniyorsa
  if (isLoading) {
    return { type: 'loading' };
  }

  const isAuthenticated =
    input.isAuthenticated ?? Boolean(authState.firebaseUser);
  const needsOnboarding = input.needsOnboarding ?? authState.needsOnboarding;
  const isDemoExpired = input.isDemoExpired ?? authState.isDemoExpired;

  // 2. Giriş Yapılmamışsa — Doğrudan Kök ('/') Giriş Ekranı ve Tekil Kayıt ('/kayit') Ekranı
  if (!isAuthenticated) {
    if (cleanPath === '/giris') {
      return {
        type: 'redirect',
        to: searchQuery ? `/${searchQuery}` : '/',
      };
    }

    if (isPublicAuthPath(cleanPath)) {
      return {
        type: 'allow',
        isPublicAuthRoute: true,
        params: {},
      };
    }

    if (isLegacyRemovedPublicPath(cleanPath) || !findBlueprintByPath(cleanPath)) {
      return {
        type: 'redirect',
        to: '/',
      };
    }

    return {
      type: 'redirect',
      to: `/?redirect=${encodeURIComponent(fullTarget)}`,
    };
  }

  // 2.3. Aktif kayıt akışı (/kayit) tamamlanırken erken yönlendirmeyi önle
  if (needsOnboarding && cleanPath === '/kayit') {
    return {
      type: 'allow',
      isPublicAuthRoute: true,
      params: {},
    };
  }

  // 2.4. Oturumlu Geçiş Kapıları (/kayit-tamamla, /dogrulama, /onay-bekleniyor) -> AuthAccessGate
  if (isAuthGatePath(cleanPath)) {
    return {
      type: 'allow',
      isAuthGateRoute: true,
      params: {},
    };
  }

  const isSuperAdmin = Boolean(authState.claims.isSuperAdmin);

  // 2.5. Giriş Yapılmış Ancak Kurulum Tamamlanmamışsa -> İlk Kurulum Sihirbazı (Süper Admin muaf)
  if (needsOnboarding && !isSuperAdmin) {
    return {
      type: 'onboarding',
    };
  }

  // 3. Giriş Yapılmış ve Kök (/), Giriş/Kayıt veya Kaldırılmış Kamusal Rotadaysa
  if (
    cleanPath === '/' ||
    isPublicAuthPath(cleanPath) ||
    isLegacyRemovedPublicPath(cleanPath)
  ) {
    if (isDemoExpired && !isSuperAdmin) {
      return {
        type: 'redirect',
        to: '/demo/paket-gecis',
      };
    }

    return {
      type: 'redirect',
      to: resolveDefaultAuthenticatedRoute(searchQuery),
    };
  }

  // 4. Demo Süresi Dolmuşsa (Süper Admin muaf)
  if (isDemoExpired && !isSuperAdmin && cleanPath !== '/demo/paket-gecis') {
    return {
      type: 'redirect',
      to: '/demo/paket-gecis',
    };
  }

  // 5. Blueprint Eşleşmesi Yoksa
  const matchedPage = findBlueprintByPath(cleanPath);
  if (!matchedPage) {
    return {
      type: 'not_found',
      path: cleanPath,
    };
  }

  const extractedParams =
    extractRouteParams(matchedPage.routePath, cleanPath) ?? {};

  // 6. Blueprint Eşleşmesi Varsa — Yetki ve Kilit Denetimi
  const decision = rbacStore.checkAccess({
    routePath: cleanPath,
    panelKey: matchedPage.panelKey,
    requiredPermissions: matchedPage.requiredPermissions,
    requiredModuleKey: matchedPage.requiredModule,
    coachingFeatureKey: matchedPage.lockableFeatureKey,
    requireKvkkConsent: matchedPage.conditionalRules.some((rule) =>
      rule.toLowerCase().includes('kvkkconsentstatus')
    )
      ? Boolean(extractedParams.studentId) &&
        matchedPage.panelKey === 'coach'
      : false,
    hasKvkkConsent: input.hasKvkkConsent ?? true,
  });

  if (!decision.allowed) {
    return {
      type: 'locked',
      page: matchedPage,
      params: extractedParams,
      decision,
    };
  }

  return {
    type: 'allow',
    page: matchedPage,
    params: extractedParams,
  };
}
