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
      isPublicLandingRoute?: boolean;
      isPublicLegalRoute?: boolean;
      isPublicAuthRoute?: boolean;
      isPublicIntakeRoute?: boolean;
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

export function isPublicAuthPath(pathname: string): boolean {
  const clean = normalizePathname(pathname);
  return (
    clean === '/giris' ||
    clean === '/kayit' ||
    clean === '/egitimci-kayit' ||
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

export function isPublicIntakePath(pathname: string): boolean {
  const clean = normalizePathname(pathname);
  return clean === '/kurumsal-basvuru' || clean === '/kariyer';
}

export function isPublicLegalPath(pathname: string): boolean {
  const clean = normalizePathname(pathname);
  if (clean === '/yasal' || clean.startsWith('/yasal/')) {
    return true;
  }
  return Boolean(LEGACY_LEGAL_SHORTCUTS[clean]);
}

export function extractLegalSlug(pathname: string): string {
  const clean = normalizePathname(pathname);
  const shortcut = LEGACY_LEGAL_SHORTCUTS[clean];
  if (shortcut) {
    return shortcut;
  }
  if (clean.startsWith('/yasal/')) {
    const rawSlug = clean.slice('/yasal/'.length).split('/')[0] ?? '';
    try {
      return decodeURIComponent(rawSlug);
    } catch {
      return rawSlug;
    }
  }
  return '';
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
      !isPublicAuthPath(redirectTarget)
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
 * Merkezi Rota Koruyucu (Route Guard)
 * Karar Öncelik Sırası:
 * 1. Oturum yükleniyorsa -> loading
 * 1.5. Kamusal başvuru formları (/kurumsal-basvuru, /kariyer) -> allow
 * 2. Giriş yapılmamışsa -> /giris veya /giris?redirect=...
 * 3. Giriş yapılmış ve '/' veya '/giris' rotasındaysa -> demo süresi dolmuşsa /demo/paket-gecis, değilse aktif panelin defaultRoute'u
 * 4. Demo süresi dolmuşsa ve rota '/demo/paket-gecis' değilse -> /demo/paket-gecis
 * 5. Blueprint eşleşmesi yoksa -> not_found
 * 6. Blueprint eşleşmesi varsa -> rbacStore.checkAccess ile allow veya locked
 */
export function resolveRouteGuard(input: RouteGuardInput): RouteGuardResult {
  const authState = authStore.getState();
  const isLoading = input.isLoading ?? authState.isLoading;

  const cleanPath = normalizePathname(input.actualPath);
  const searchQuery = extractQueryString(input.actualPath, input.search);
  const fullTarget = searchQuery ? `${cleanPath}${searchQuery}` : cleanPath;

  // 0. Kamusal Vitrin (/), Yasal Dokümanlar (/yasal/:slug) ve Başvuru Formları (Anlık LCP — Sıfır Auth Beklemesi)
  if (cleanPath === '/') {
    return {
      type: 'allow',
      isPublicLandingRoute: true,
      params: {},
    };
  }

  if (isPublicLegalPath(cleanPath)) {
    const slug = extractLegalSlug(cleanPath);
    return {
      type: 'allow',
      isPublicLegalRoute: true,
      params: slug ? { slug } : {},
    };
  }

  if (isPublicIntakePath(cleanPath)) {
    return {
      type: 'allow',
      isPublicIntakeRoute: true,
      params: {},
    };
  }

  // 1. Oturum Yükleniyorsa (Korumalı ve Auth Rotaları)
  if (isLoading) {
    return { type: 'loading' };
  }

  const isAuthenticated =
    input.isAuthenticated ?? Boolean(authState.firebaseUser);
  const needsOnboarding = input.needsOnboarding ?? authState.needsOnboarding;
  const isDemoExpired = input.isDemoExpired ?? authState.isDemoExpired;

  // 2. Giriş Yapılmamışsa
  if (!isAuthenticated) {
    if (isPublicAuthPath(cleanPath)) {
      return {
        type: 'allow',
        isPublicAuthRoute: true,
        params: {},
      };
    }

    return {
      type: 'redirect',
      to: `/giris?redirect=${encodeURIComponent(fullTarget)}`,
    };
  }

  // 2.3. Aktif kayıt akışı (/kayit veya /egitimci-kayit) tamamlanırken erken yönlendirmeyi önle
  if (
    needsOnboarding &&
    (cleanPath === '/kayit' || cleanPath === '/egitimci-kayit')
  ) {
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

  // 2.5. Giriş Yapılmış Ancak Kurulum Tamamlanmamışsa -> İlk Kurulum Sihirbazı
  if (needsOnboarding) {
    return {
      type: 'onboarding',
    };
  }

  // 3. Giriş Yapılmış ve Giriş/Kayıt Rotasındaysa
  if (isPublicAuthPath(cleanPath)) {
    if (isDemoExpired) {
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

  // 4. Demo Süresi Dolmuşsa
  if (isDemoExpired && cleanPath !== '/demo/paket-gecis') {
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
