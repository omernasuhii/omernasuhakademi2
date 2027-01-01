// FILE: src/lib/services/rbac.service.ts
import {
  CONTEXT_TYPES,
  LINK_ACCESS_STATUSES,
  ROLE_IDS,
  type ContextType,
  type LinkAccessStatus,
  type RoleId,
} from '@/lib/types/constants';
import type {
  OrgEnabledModules,
  PermissionOverrides,
  RbacRoleDoc,
} from '@/lib/types/domains/identity';

export type AccessDenyReason =
  | 'ok'
  | 'unauthenticated'
  | 'demo_expired'
  | 'role_denied'
  | 'module_disabled'
  | 'subscription_frozen_locked'
  | 'kvkk_consent_required';

export interface AccessDecision {
  allowed: boolean;
  reason: AccessDenyReason;
  lockedFeatureKey?: string;
}

export interface EvaluateAccessParams {
  isAuthenticated: boolean;
  isSuperAdmin: boolean;
  isDemo: boolean;
  isDemoExpired: boolean;
  roleId: RoleId | string | null;
  contextType: ContextType;
  effectivePermissions: Record<string, boolean>;
  allowedPanels: readonly string[];
  allowedRoutes: readonly string[];
  orgEnabledModules?: OrgEnabledModules | null;
  coachingAccessStatus?: LinkAccessStatus | 'none';
  coachingLockedFeatures?: readonly string[];
  hasKvkkConsent?: boolean;
  routePath?: string;
  panelKey?: string;
  requiredPermissions?: readonly string[];
  anyOfPermissions?: readonly string[];
  requiredModuleKey?: string;
  coachingFeatureKey?: string;
  requireKvkkConsent?: boolean;
}

export const DEMO_UPGRADE_ROUTE = '/demo/paket-gecis';

/**
 * `rbac_roles.permissions` haritasını alır,
 * `memberships.permissionOverrides.grant` anahtarlarını `true` yapar,
 * `revoke` anahtarlarını `false` ile ezer (`revoke` her zaman baskındır).
 */
export function computeEffectivePermissions(
  roleDoc: (Pick<RbacRoleDoc, 'permissions'> & { id?: string }) | null | undefined,
  overrides?: PermissionOverrides | null,
  options?: { isSuperAdmin?: boolean }
): Record<string, boolean> {
  if (options?.isSuperAdmin || roleDoc?.id === ROLE_IDS.SUPER_ADMIN) {
    return { '*': true };
  }

  const effective: Record<string, boolean> = {
    ...(roleDoc?.permissions ?? {}),
  };

  if (overrides?.grant && Array.isArray(overrides.grant)) {
    for (const key of overrides.grant) {
      if (typeof key === 'string' && key.trim()) {
        effective[key.trim()] = true;
      }
    }
  }

  if (overrides?.revoke && Array.isArray(overrides.revoke)) {
    for (const key of overrides.revoke) {
      if (typeof key === 'string' && key.trim()) {
        effective[key.trim()] = false;
      }
    }
  }

  return effective;
}

function normalizePath(path: string): string {
  const withoutQuery = path.split('?')[0].split('#')[0].trim();
  if (!withoutQuery || withoutQuery === '/') {
    return '/';
  }
  return withoutQuery.startsWith('/')
    ? withoutQuery.replace(/\/+$/, '')
    : `/${withoutQuery.replace(/\/+$/, '')}`;
}

/**
 * Dinamik parametreli rotaları (`/koc/ogrenciler/:studentId/haftalik-program`)
 * ve joker rotaları (`/ogrenci/*` veya `*`) gerçek yol ile eşleştirir.
 */
export function matchRoutePattern(pattern: string, actualPath: string): boolean {
  const trimmedPattern = pattern.trim();
  if (trimmedPattern === '*') {
    return true;
  }

  const cleanPattern = normalizePath(trimmedPattern);
  const cleanActual = normalizePath(actualPath);

  if (cleanPattern === cleanActual) {
    return true;
  }

  const patternSegments = cleanPattern.split('/').filter(Boolean);
  const actualSegments = cleanActual.split('/').filter(Boolean);

  for (let i = 0; i < patternSegments.length; i += 1) {
    const pSeg = patternSegments[i];

    if (pSeg === '*') {
      return true;
    }

    const aSeg = actualSegments[i];
    if (aSeg === undefined) {
      return false;
    }

    if (pSeg.startsWith(':') || (pSeg.startsWith('[') && pSeg.endsWith(']'))) {
      continue;
    }

    if (pSeg !== aSeg) {
      return false;
    }
  }

  return patternSegments.length === actualSegments.length;
}

function checkPermissionMatch(
  effectivePermissions: Record<string, boolean>,
  permissionKey: string
): boolean {
  if (effectivePermissions[permissionKey] === false) {
    return false;
  }
  if (effectivePermissions[permissionKey] === true) {
    return true;
  }
  if (effectivePermissions['*'] === true) {
    return true;
  }
  const dotIdx = permissionKey.indexOf('.');
  if (dotIdx > 0) {
    const namespaceWildcard = `${permissionKey.slice(0, dotIdx)}.*`;
    if (effectivePermissions[namespaceWildcard] === true) {
      return true;
    }
  }
  return false;
}

/**
 * 4 katmanlı erişim denetimi:
 * 1) Kimlik & Demo süresi kontrolü (`/demo/paket-gecis` hariç `demo_expired`),
 * 2) Rol + `permissionOverrides` kontrolü (`super_admin` tam geçişli),
 * 3) Kurumsal bağlamda `organizations.enabledModules` (Feature Flag) kontrolü,
 * 4) Öğrenci koçluk sekmelerinde `frozen_locked` & `lockedFeatures` + KVKK açık rıza kontrolü.
 */
export function evaluateAccess(params: EvaluateAccessParams): AccessDecision {
  if (!params.isAuthenticated) {
    return { allowed: false, reason: 'unauthenticated' };
  }

  const normalizedRoute = params.routePath
    ? normalizePath(params.routePath)
    : undefined;

  // Süper Admin her panel, rota ve özellikte sınırsız tam yetkiye sahiptir
  if (
    params.isSuperAdmin ||
    params.roleId === ROLE_IDS.SUPER_ADMIN
  ) {
    return { allowed: true, reason: 'ok' };
  }

  // 1. Katman: Demo süresi kontrolü
  if (
    params.isDemo &&
    params.isDemoExpired &&
    normalizedRoute !== DEMO_UPGRADE_ROUTE
  ) {
    return {
      allowed: false,
      reason: 'demo_expired',
      lockedFeatureKey: 'demo_sandbox',
    };
  }

  // 2. Katman: Rol + Permission Overrides (Panel, Rota ve Yetki Anahtarları)
  if (!params.roleId) {
    return { allowed: false, reason: 'role_denied' };
  }

  if (
    params.panelKey &&
    params.allowedPanels.length > 0 &&
    !params.allowedPanels.includes('*') &&
    !params.allowedPanels.includes(params.panelKey)
  ) {
    return {
      allowed: false,
      reason: 'role_denied',
      lockedFeatureKey: params.panelKey,
    };
  }

  if (
    normalizedRoute &&
    params.allowedRoutes.length > 0 &&
    !params.allowedRoutes.some((pattern) =>
      matchRoutePattern(pattern, normalizedRoute)
    )
  ) {
    return {
      allowed: false,
      reason: 'role_denied',
      lockedFeatureKey: normalizedRoute,
    };
  }

  if (params.requiredPermissions && params.requiredPermissions.length > 0) {
    for (const perm of params.requiredPermissions) {
      if (!checkPermissionMatch(params.effectivePermissions, perm)) {
        return {
          allowed: false,
          reason: 'role_denied',
          lockedFeatureKey: perm,
        };
      }
    }
  }

  if (params.anyOfPermissions && params.anyOfPermissions.length > 0) {
    const anyAllowed = params.anyOfPermissions.some((perm) =>
      checkPermissionMatch(params.effectivePermissions, perm)
    );
    if (!anyAllowed) {
      return {
        allowed: false,
        reason: 'role_denied',
        lockedFeatureKey: params.anyOfPermissions[0],
      };
    }
  }

  // 3. Katman: Kurumsal bağlamda Feature Flag (`organizations.enabledModules`) kontrolü
  if (
    params.contextType === CONTEXT_TYPES.ORGANIZATION &&
    params.requiredModuleKey
  ) {
    const modules = params.orgEnabledModules;
    if (modules && modules[params.requiredModuleKey] === false) {
      return {
        allowed: false,
        reason: 'module_disabled',
        lockedFeatureKey: params.requiredModuleKey,
      };
    }
  }

  // 4. Katman: Öğrenci koçluk sekmelerinde 28 günlük akıllı dondurma & KVKK açık rıza
  if (params.coachingFeatureKey) {
    const isFrozen =
      params.coachingAccessStatus === LINK_ACCESS_STATUSES.FROZEN_LOCKED;
    const isFeatureInLockedList = Boolean(
      params.coachingLockedFeatures?.includes(params.coachingFeatureKey)
    );

    if (isFrozen || isFeatureInLockedList) {
      return {
        allowed: false,
        reason: 'subscription_frozen_locked',
        lockedFeatureKey: params.coachingFeatureKey,
      };
    }
  }

  if (params.requireKvkkConsent && params.hasKvkkConsent === false) {
    return {
      allowed: false,
      reason: 'kvkk_consent_required',
      lockedFeatureKey: 'kvkk_consent',
    };
  }

  return { allowed: true, reason: 'ok' };
}

export const rbacService = {
  computeEffectivePermissions,
  matchRoutePattern,
  evaluateAccess,
};
