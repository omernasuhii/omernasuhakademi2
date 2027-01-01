// FILE: src/lib/stores/rbac.store.ts
import { useSyncExternalStore } from 'react';
import { firestoreService } from '@/lib/services';
import {
  computeEffectivePermissions,
  evaluateAccess,
  type AccessDecision,
} from '@/lib/services/rbac.service';
import {
  CONTEXT_TYPES,
  RBAC_SCOPES,
  ROLE_IDS,
  type RoleId,
} from '@/lib/types/constants';
import type { RbacRoleDoc } from '@/lib/types/domains/identity';
import { Timestamp } from 'firebase/firestore';
import { authStore } from './auth.store';
import { contextStore, type PanelKey } from './context.store';

export interface CheckAccessOptions {
  routePath?: string;
  panelKey?: PanelKey | string;
  requiredPermissions?: readonly string[];
  anyOfPermissions?: readonly string[];
  requiredModuleKey?: string;
  coachingFeatureKey?: string;
  requireKvkkConsent?: boolean;
  hasKvkkConsent?: boolean;
}

export interface RbacStoreState {
  isLoaded: boolean;
  activeRoleDoc: RbacRoleDoc | null;
  effectivePermissions: Record<string, boolean>;
  allowedPanels: string[];
  allowedRoutes: string[];
}

type RbacListener = (state: RbacStoreState) => void;

const DEFAULT_FALLBACK_ROLE_MAP: Record<
  RoleId,
  Pick<
    RbacRoleDoc,
    'id' | 'name' | 'scope' | 'hierarchyLevel' | 'allowedPanels' | 'allowedRoutes' | 'permissions'
  >
> = {
  [ROLE_IDS.SUPER_ADMIN]: {
    id: ROLE_IDS.SUPER_ADMIN,
    name: 'Süper Admin',
    scope: RBAC_SCOPES.GLOBAL,
    hierarchyLevel: 100,
    allowedPanels: ['*'],
    allowedRoutes: ['*'],
    permissions: { '*': true },
  },
  [ROLE_IDS.HQ_ADMIN]: {
    id: ROLE_IDS.HQ_ADMIN,
    name: 'Genel Merkez Yöneticisi',
    scope: RBAC_SCOPES.ORGANIZATION,
    hierarchyLevel: 90,
    allowedPanels: ['hq', 'institution'],
    allowedRoutes: ['/genel-merkez/*', '/kurum/*'],
    permissions: { 'hq.*': true, 'institution.*': true },
  },
  [ROLE_IDS.INSTITUTION_ADMIN]: {
    id: ROLE_IDS.INSTITUTION_ADMIN,
    name: 'Kurum Yöneticisi',
    scope: RBAC_SCOPES.ORGANIZATION,
    hierarchyLevel: 80,
    allowedPanels: ['institution', 'turnstile'],
    allowedRoutes: ['/kurum/*', '/danisma/*', '/turnike/*'],
    permissions: {
      'institution.*': true,
      'turnstile.*': true,
      'org.classes.manage': true,
      'org.assignments.manage': true,
    },
  },
  [ROLE_IDS.LIBRARY_ADMIN]: {
    id: ROLE_IDS.LIBRARY_ADMIN,
    name: 'Kütüphane Yöneticisi',
    scope: RBAC_SCOPES.ORGANIZATION,
    hierarchyLevel: 70,
    allowedPanels: ['library', 'turnstile'],
    allowedRoutes: ['/kutuphane/*', '/danisma/*', '/turnike/*'],
    permissions: {
      'library.*': true,
      'turnstile.*': true,
      'library.catalog.edit': true,
    },
  },
  [ROLE_IDS.STORE_ADMIN]: {
    id: ROLE_IDS.STORE_ADMIN,
    name: 'Mağaza Yöneticisi',
    scope: RBAC_SCOPES.ORGANIZATION,
    hierarchyLevel: 70,
    allowedPanels: ['store', 'bookstore', 'turnstile'],
    allowedRoutes: ['/magaza/*', '/danisma/*', '/turnike/*'],
    permissions: {
      'store.*': true,
      'bookstore.*': true,
      'turnstile.*': true,
    },
  },
  [ROLE_IDS.PUBLISHER]: {
    id: ROLE_IDS.PUBLISHER,
    name: 'Yayıncı',
    scope: RBAC_SCOPES.ORGANIZATION,
    hierarchyLevel: 70,
    allowedPanels: ['publisher'],
    allowedRoutes: ['/yayinci/*'],
    permissions: {
      'publisher.*': true,
      'publisher.questions.write': true,
      'publisher.questions.review': true,
    },
  },
  [ROLE_IDS.TURNSTILE_DESK]: {
    id: ROLE_IDS.TURNSTILE_DESK,
    name: 'Turnike & Danışma Görevlisi',
    scope: RBAC_SCOPES.ORGANIZATION,
    hierarchyLevel: 50,
    allowedPanels: ['turnstile'],
    allowedRoutes: ['/danisma/*', '/turnike/*'],
    permissions: { 'turnstile.*': true, 'turnstile.scan': true },
  },
  [ROLE_IDS.COACH]: {
    id: ROLE_IDS.COACH,
    name: 'Eğitim Koçu',
    scope: RBAC_SCOPES.INDEPENDENT,
    hierarchyLevel: 60,
    allowedPanels: ['coach'],
    allowedRoutes: ['/koc/*'],
    permissions: {
      'coach.*': true,
      'books.assign': true,
      'programs.publish': true,
      'events.manage': true,
    },
  },
  [ROLE_IDS.PRIVATE_TUTOR]: {
    id: ROLE_IDS.PRIVATE_TUTOR,
    name: 'Özel Ders Öğretmeni',
    scope: RBAC_SCOPES.INDEPENDENT,
    hierarchyLevel: 60,
    allowedPanels: ['private_tutor'],
    allowedRoutes: ['/ogretmen/*'],
    permissions: { 'tutor.*': true, 'private_tutor.*': true },
  },
  [ROLE_IDS.PARENT]: {
    id: ROLE_IDS.PARENT,
    name: 'Veli',
    scope: RBAC_SCOPES.INDEPENDENT,
    hierarchyLevel: 30,
    allowedPanels: ['parent'],
    allowedRoutes: ['/veli/*'],
    permissions: { 'parent.*': true },
  },
  [ROLE_IDS.STUDENT]: {
    id: ROLE_IDS.STUDENT,
    name: 'Öğrenci',
    scope: RBAC_SCOPES.INDEPENDENT,
    hierarchyLevel: 20,
    allowedPanels: ['student'],
    allowedRoutes: ['/ogrenci/*'],
    permissions: { 'student.*': true, 'exams.create': true },
  },
  [ROLE_IDS.DEMO_USER]: {
    id: ROLE_IDS.DEMO_USER,
    name: 'Demo Kullanıcısı',
    scope: RBAC_SCOPES.INDEPENDENT,
    hierarchyLevel: 10,
    allowedPanels: ['demo', 'student', 'coach', 'institution'],
    allowedRoutes: ['/demo/*', '/ogrenci/*', '/koc/*', '/kurum/*'],
    permissions: { 'demo.*': true, 'student.*': true, 'exams.create': true },
  },
};

function createFallbackRoleDoc(roleId: RoleId): RbacRoleDoc {
  const tpl = DEFAULT_FALLBACK_ROLE_MAP[roleId] ?? DEFAULT_FALLBACK_ROLE_MAP[ROLE_IDS.STUDENT];
  return {
    id: tpl.id,
    name: tpl.name,
    description: null,
    scope: tpl.scope,
    hierarchyLevel: tpl.hierarchyLevel,
    isSystemRole: true,
    isActive: true,
    allowedPanels: [...tpl.allowedPanels],
    allowedRoutes: [...tpl.allowedRoutes],
    permissions: { ...tpl.permissions },
    version: 0,
    updatedAt: Timestamp.now(),
    updatedBy: null,
  };
}

const roleVersionCache = new Map<RoleId, RbacRoleDoc>();
const listeners = new Set<RbacListener>();
let contextUnsub: (() => void) | null = null;
let authUnsub: (() => void) | null = null;
let signOutUnsub: (() => void) | null = null;

const initialStudentRole = createFallbackRoleDoc(ROLE_IDS.STUDENT);

let currentRbacState: RbacStoreState = {
  isLoaded: true,
  activeRoleDoc: initialStudentRole,
  effectivePermissions: computeEffectivePermissions(initialStudentRole, null),
  allowedPanels: initialStudentRole.allowedPanels ?? [],
  allowedRoutes: initialStudentRole.allowedRoutes ?? [],
};

function emitRbacState(): void {
  for (const listener of listeners) {
    listener(currentRbacState);
  }
}

async function fetchOrGetCachedRoleDoc(roleId: RoleId): Promise<RbacRoleDoc> {
  const cached = roleVersionCache.get(roleId);
  if (cached && cached.version > 0) {
    return cached;
  }

  if (!authStore.getState().firebaseUser) {
    return createFallbackRoleDoc(roleId);
  }

  const remoteDoc = await firestoreService
    .getById('rbac_roles', roleId)
    .catch(() => null);

  if (remoteDoc && remoteDoc.isActive) {
    if (!cached || remoteDoc.version >= cached.version) {
      roleVersionCache.set(roleId, remoteDoc);
      return remoteDoc;
    }
  }

  const fallback = createFallbackRoleDoc(roleId);
  roleVersionCache.set(roleId, fallback);
  return fallback;
}

function isSuperAdminSession(): boolean {
  const authState = authStore.getState();
  const ctx = contextStore.getState();
  return Boolean(
    authState.claims.isSuperAdmin ||
      ctx.activeRoleId === ROLE_IDS.SUPER_ADMIN ||
      authState.profile?.activeRoleContext?.roleId === ROLE_IDS.SUPER_ADMIN
  );
}

async function recomputeRbacForActiveContext(): Promise<void> {
  const ctx = contextStore.getState();
  const authState = authStore.getState();
  const isSuperAdmin = Boolean(
    authState.claims.isSuperAdmin || ctx.activeRoleId === ROLE_IDS.SUPER_ADMIN
  );
  const roleId = ctx.activeRoleId;
  const overrides = ctx.activeMembership?.permissionOverrides ?? null;

  // Senkron başlangıç: uzak doküman gelene kadar yerel sistem rol şablonunu anında uygula
  const immediateRoleDoc =
    roleVersionCache.get(roleId) ?? createFallbackRoleDoc(roleId);
  const immediatePerms = computeEffectivePermissions(
    immediateRoleDoc,
    overrides,
    { isSuperAdmin }
  );
  currentRbacState = {
    isLoaded: true,
    activeRoleDoc: immediateRoleDoc,
    effectivePermissions: isSuperAdmin ? { '*': true } : immediatePerms,
    allowedPanels: isSuperAdmin ? ['*'] : (immediateRoleDoc.allowedPanels ?? []),
    allowedRoutes: isSuperAdmin ? ['*'] : (immediateRoleDoc.allowedRoutes ?? []),
  };
  emitRbacState();

  // Oturum açılmadan Firestore rbac_roles okuma isteği atılmaz (Zero-Trust)
  if (!authState.firebaseUser) {
    return;
  }

  const roleDoc = await fetchOrGetCachedRoleDoc(roleId);
  if (contextStore.getState().activeRoleId !== roleId) {
    return;
  }
  const latestIsSuperAdmin = Boolean(
    authStore.getState().claims.isSuperAdmin || roleId === ROLE_IDS.SUPER_ADMIN
  );
  const latestOverrides =
    contextStore.getState().activeMembership?.permissionOverrides ?? null;
  const effectivePermissions = computeEffectivePermissions(
    roleDoc,
    latestOverrides,
    { isSuperAdmin: latestIsSuperAdmin }
  );

  currentRbacState = {
    isLoaded: true,
    activeRoleDoc: roleDoc,
    effectivePermissions: latestIsSuperAdmin ? { '*': true } : effectivePermissions,
    allowedPanels: latestIsSuperAdmin ? ['*'] : (roleDoc.allowedPanels ?? []),
    allowedRoutes: latestIsSuperAdmin ? ['*'] : (roleDoc.allowedRoutes ?? []),
  };
  emitRbacState();
}

export function checkAccess(options: CheckAccessOptions = {}): AccessDecision {
  const authState = authStore.getState();
  const ctx = contextStore.getState();
  const isSuperAdmin = isSuperAdminSession();

  return evaluateAccess({
    isAuthenticated: Boolean(authState.firebaseUser),
    isSuperAdmin,
    isDemo: authState.isDemo,
    isDemoExpired: authState.isDemoExpired,
    roleId: ctx.activeRoleId,
    contextType: ctx.activeContextType,
    effectivePermissions: isSuperAdmin
      ? { '*': true }
      : currentRbacState.effectivePermissions,
    allowedPanels: isSuperAdmin ? ['*'] : currentRbacState.allowedPanels,
    allowedRoutes: isSuperAdmin ? ['*'] : currentRbacState.allowedRoutes,
    orgEnabledModules: ctx.activeOrganization?.enabledModules ?? null,
    coachingAccessStatus: ctx.coachingLockState.accessStatus,
    coachingLockedFeatures: ctx.coachingLockState.lockedFeatures,
    hasKvkkConsent: options.hasKvkkConsent,
    routePath: options.routePath,
    panelKey: options.panelKey,
    requiredPermissions: options.requiredPermissions,
    anyOfPermissions: options.anyOfPermissions,
    requiredModuleKey: options.requiredModuleKey,
    coachingFeatureKey: options.coachingFeatureKey,
    requireKvkkConsent: options.requireKvkkConsent,
  });
}

export function can(permissionKey: string): boolean {
  if (authStore.getState().firebaseUser && isSuperAdminSession()) {
    return true;
  }
  return checkAccess({ requiredPermissions: [permissionKey] }).allowed;
}

export function canAny(keys: readonly string[]): boolean {
  if (authStore.getState().firebaseUser && isSuperAdminSession()) {
    return true;
  }
  return checkAccess({ anyOfPermissions: keys }).allowed;
}

export function canAll(keys: readonly string[]): boolean {
  if (authStore.getState().firebaseUser && isSuperAdminSession()) {
    return true;
  }
  return checkAccess({ requiredPermissions: keys }).allowed;
}

export function hasPanelAccess(panelKey: PanelKey | string): boolean {
  if (authStore.getState().firebaseUser && isSuperAdminSession()) {
    return true;
  }
  return checkAccess({ panelKey }).allowed;
}

export function hasRouteAccess(routePath: string): boolean {
  if (authStore.getState().firebaseUser && isSuperAdminSession()) {
    return true;
  }
  return checkAccess({ routePath }).allowed;
}

export function isModuleEnabled(moduleKey: string): boolean {
  if (isSuperAdminSession()) {
    return true;
  }
  const ctx = contextStore.getState();
  if (ctx.activeContextType === CONTEXT_TYPES.INDEPENDENT) {
    return true;
  }
  const modules = ctx.activeOrganization?.enabledModules;
  if (!modules) {
    return true;
  }
  return modules[moduleKey] !== false;
}

export const rbacStore = {
  getState(): RbacStoreState {
    return currentRbacState;
  },

  subscribe(listener: RbacListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  init(): () => void {
    if (!contextUnsub) {
      void recomputeRbacForActiveContext();
      contextUnsub = contextStore.subscribe(() => {
        void recomputeRbacForActiveContext();
      });
    }

    if (!authUnsub) {
      let prevSuperAdmin = Boolean(authStore.getState().claims.isSuperAdmin);
      authUnsub = authStore.subscribe((nextAuth) => {
        const nextSuperAdmin = Boolean(nextAuth.claims.isSuperAdmin);
        if (nextSuperAdmin !== prevSuperAdmin) {
          prevSuperAdmin = nextSuperAdmin;
          void recomputeRbacForActiveContext();
        }
      });
    }

    if (!signOutUnsub) {
      signOutUnsub = authStore.registerSignOutHook(() => {
        roleVersionCache.clear();
        currentRbacState = {
          isLoaded: false,
          activeRoleDoc: null,
          effectivePermissions: {},
          allowedPanels: [],
          allowedRoutes: [],
        };
        emitRbacState();
      });
    }

    return () => {
      this.cleanup();
    };
  },

  async refreshRole(roleId?: RoleId): Promise<void> {
    const targetRole = roleId ?? contextStore.getState().activeRoleId;
    roleVersionCache.delete(targetRole);
    await recomputeRbacForActiveContext();
  },

  async refreshRoles(): Promise<void> {
    roleVersionCache.clear();
    await recomputeRbacForActiveContext();
  },

  can,
  canAny,
  canAll,
  hasPanelAccess,
  hasRouteAccess,
  isModuleEnabled,
  checkAccess,

  cleanup(): void {
    if (contextUnsub) {
      contextUnsub();
      contextUnsub = null;
    }
    if (authUnsub) {
      authUnsub();
      authUnsub = null;
    }
    if (signOutUnsub) {
      signOutUnsub();
      signOutUnsub = null;
    }
  },
};

export function useRbacStore(): RbacStoreState & {
  can: typeof can;
  canAny: typeof canAny;
  canAll: typeof canAll;
  hasPanelAccess: typeof hasPanelAccess;
  hasRouteAccess: typeof hasRouteAccess;
  isModuleEnabled: typeof isModuleEnabled;
  checkAccess: typeof checkAccess;
} {
  const state = useSyncExternalStore(
    rbacStore.subscribe,
    rbacStore.getState,
    rbacStore.getState
  );
  return {
    ...state,
    can,
    canAny,
    canAll,
    hasPanelAccess,
    hasRouteAccess,
    isModuleEnabled,
    checkAccess,
  };
}
