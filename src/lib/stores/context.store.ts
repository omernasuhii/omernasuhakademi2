// FILE: src/lib/stores/context.store.ts
import { useSyncExternalStore } from 'react';
import { firestoreService } from '@/lib/services';
import {
  CONTEXT_TYPES,
  LINK_ACCESS_STATUSES,
  ORG_TYPES,
  PROVIDER_ROLES,
  ROLE_IDS,
  type ContextType,
  type LinkAccessStatus,
  type OrgType,
  type RoleId,
} from '@/lib/types/constants';
import type {
  MembershipDoc,
  OrganizationDoc,
  StudentProviderLinkDoc,
} from '@/lib/types/domains/identity';
import type { FirestoreTimestamp } from '@/lib/types/primitives';
import type { PanelKey } from '@/lib/config/blueprint/types';
import { authStore, type AuthStoreState } from './auth.store';

export type { PanelKey };

export const ALL_PANEL_KEYS: ReadonlyArray<PanelKey> = [
  'student',
  'coach',
  'parent',
  'private_tutor',
  'institution',
  'library',
  'store',
  'publisher',
  'turnstile',
  'hq',
  'admin',
  'demo',
];

export const PANEL_DEFAULT_ROLE_MAP: Record<PanelKey, RoleId> = {
  student: ROLE_IDS.STUDENT,
  coach: ROLE_IDS.COACH,
  parent: ROLE_IDS.PARENT,
  private_tutor: ROLE_IDS.PRIVATE_TUTOR,
  institution: ROLE_IDS.INSTITUTION_ADMIN,
  library: ROLE_IDS.LIBRARY_ADMIN,
  store: ROLE_IDS.STORE_ADMIN,
  publisher: ROLE_IDS.PUBLISHER,
  turnstile: ROLE_IDS.TURNSTILE_DESK,
  hq: ROLE_IDS.HQ_ADMIN,
  admin: ROLE_IDS.SUPER_ADMIN,
  demo: ROLE_IDS.DEMO_USER,
};

export interface AvailableContext {
  contextKey: string;
  panelKey: PanelKey;
  roleId: RoleId;
  contextType: ContextType;
  orgId: string | null;
  orgName: string | null;
  orgType: OrgType | null;
  membershipId: string | null;
  isImpersonationPreview?: boolean;
}

export interface CoachingLockState {
  accessStatus: LinkAccessStatus | 'none';
  lockedFeatures: string[];
  gracePeriodEnd: FirestoreTimestamp | null;
  currentPeriodEnd: FirestoreTimestamp | null;
  activeLinkId: string | null;
}

export interface ContextStoreState {
  availableContexts: AvailableContext[];
  activePanelKey: PanelKey;
  activeOrgId: string | null;
  activeRoleId: RoleId;
  activeContextType: ContextType;
  activeMembership: MembershipDoc | null;
  activeOrganization: OrganizationDoc | null;
  impersonatedPanelKey: PanelKey | null;
  coachingLockState: CoachingLockState;
  routePath: string;
}

type ContextListener = (state: ContextStoreState) => void;
type ContextResetHook = (prev: {
  orgId: string | null;
  roleId: RoleId;
  panelKey: PanelKey;
}) => void;

const DEFAULT_LOCK_STATE: CoachingLockState = {
  accessStatus: 'none',
  lockedFeatures: [],
  gracePeriodEnd: null,
  currentPeriodEnd: null,
  activeLinkId: null,
};

const INITIAL_CONTEXT_STATE: ContextStoreState = {
  availableContexts: [],
  activePanelKey: 'student',
  activeOrgId: null,
  activeRoleId: ROLE_IDS.STUDENT,
  activeContextType: CONTEXT_TYPES.INDEPENDENT,
  activeMembership: null,
  activeOrganization: null,
  impersonatedPanelKey: null,
  coachingLockState: DEFAULT_LOCK_STATE,
  routePath: typeof window !== 'undefined' ? window.location.pathname : '/',
};

let currentContextState: ContextStoreState = INITIAL_CONTEXT_STATE;
const contextListeners = new Set<ContextListener>();
const contextResetHooks = new Set<ContextResetHook>();
const organizationCache = new Map<string, OrganizationDoc>();
let authSubUnsubscribe: (() => void) | null = null;
let orgLoadGeneration = 0;

function emitContextState(): void {
  for (const listener of contextListeners) {
    listener(currentContextState);
  }
}

export function resolvePanelKeyForRole(
  roleId: RoleId,
  orgType?: OrgType | null
): PanelKey {
  switch (roleId) {
    case ROLE_IDS.SUPER_ADMIN:
      return 'admin';
    case ROLE_IDS.HQ_ADMIN:
      return 'hq';
    case ROLE_IDS.INSTITUTION_ADMIN:
      return 'institution';
    case ROLE_IDS.LIBRARY_ADMIN:
      return 'library';
    case ROLE_IDS.STORE_ADMIN:
      return 'store';
    case ROLE_IDS.PUBLISHER:
      return 'publisher';
    case ROLE_IDS.TURNSTILE_DESK:
      return 'turnstile';
    case ROLE_IDS.COACH:
      return 'coach';
    case ROLE_IDS.PRIVATE_TUTOR:
      return 'private_tutor';
    case ROLE_IDS.PARENT:
      return 'parent';
    case ROLE_IDS.DEMO_USER:
      return 'demo';
    case ROLE_IDS.STUDENT:
    default:
      if (orgType === ORG_TYPES.LIBRARY) return 'student';
      return 'student';
  }
}

function buildAvailableContexts(authState: AuthStoreState): AvailableContext[] {
  const list: AvailableContext[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (ctx: AvailableContext): void => {
    if (seenKeys.has(ctx.contextKey)) {
      return;
    }
    seenKeys.add(ctx.contextKey);
    list.push(ctx);
  };

  if (authState.claims.isSuperAdmin) {
    pushUnique({
      contextKey: `global::${ROLE_IDS.SUPER_ADMIN}::admin`,
      panelKey: 'admin',
      roleId: ROLE_IDS.SUPER_ADMIN,
      contextType: CONTEXT_TYPES.INDEPENDENT,
      orgId: null,
      orgName: null,
      orgType: null,
      membershipId: null,
    });
  }

  if (authState.claims.isHqAdmin) {
    pushUnique({
      contextKey: `global::${ROLE_IDS.HQ_ADMIN}::hq`,
      panelKey: 'hq',
      roleId: ROLE_IDS.HQ_ADMIN,
      contextType: CONTEXT_TYPES.ORGANIZATION,
      orgId: authState.profile?.defaultOrgId ?? null,
      orgName: null,
      orgType: ORG_TYPES.HQ,
      membershipId: null,
    });
  }

  for (const membership of authState.memberships) {
    const primaryPanel = resolvePanelKeyForRole(
      membership.roleId,
      membership.orgType
    );
    pushUnique({
      contextKey: `org::${membership.orgId}::${membership.roleId}::${primaryPanel}`,
      panelKey: primaryPanel,
      roleId: membership.roleId,
      contextType: CONTEXT_TYPES.ORGANIZATION,
      orgId: membership.orgId,
      orgName: membership.orgSnapshot?.name ?? membership.orgId,
      orgType: membership.orgType,
      membershipId: membership.id,
    });

    if (Array.isArray(membership.secondaryRoleIds)) {
      for (const secRole of membership.secondaryRoleIds) {
        const secPanel = resolvePanelKeyForRole(secRole, membership.orgType);
        pushUnique({
          contextKey: `org::${membership.orgId}::${secRole}::${secPanel}`,
          panelKey: secPanel,
          roleId: secRole,
          contextType: CONTEXT_TYPES.ORGANIZATION,
          orgId: membership.orgId,
          orgName: membership.orgSnapshot?.name ?? membership.orgId,
          orgType: membership.orgType,
          membershipId: membership.id,
        });
      }
    }
  }

  const activeProfileRole = authState.profile?.activeRoleContext?.roleId ?? null;

  if (authState.providerProfile) {
    for (const pRole of authState.providerProfile.providerRoles) {
      if (pRole === PROVIDER_ROLES.COACH) {
        pushUnique({
          contextKey: `independent::${ROLE_IDS.COACH}::coach`,
          panelKey: 'coach',
          roleId: ROLE_IDS.COACH,
          contextType: CONTEXT_TYPES.INDEPENDENT,
          orgId: null,
          orgName: null,
          orgType: null,
          membershipId: null,
        });
      } else if (pRole === PROVIDER_ROLES.PRIVATE_TUTOR) {
        pushUnique({
          contextKey: `independent::${ROLE_IDS.PRIVATE_TUTOR}::private_tutor`,
          panelKey: 'private_tutor',
          roleId: ROLE_IDS.PRIVATE_TUTOR,
          contextType: CONTEXT_TYPES.INDEPENDENT,
          orgId: null,
          orgName: null,
          orgType: null,
          membershipId: null,
        });
      }
    }
  } else if (activeProfileRole === ROLE_IDS.COACH) {
    pushUnique({
      contextKey: `independent::${ROLE_IDS.COACH}::coach`,
      panelKey: 'coach',
      roleId: ROLE_IDS.COACH,
      contextType: CONTEXT_TYPES.INDEPENDENT,
      orgId: null,
      orgName: null,
      orgType: null,
      membershipId: null,
    });
  } else if (activeProfileRole === ROLE_IDS.PRIVATE_TUTOR) {
    pushUnique({
      contextKey: `independent::${ROLE_IDS.PRIVATE_TUTOR}::private_tutor`,
      panelKey: 'private_tutor',
      roleId: ROLE_IDS.PRIVATE_TUTOR,
      contextType: CONTEXT_TYPES.INDEPENDENT,
      orgId: null,
      orgName: null,
      orgType: null,
      membershipId: null,
    });
  }

  if (
    authState.familyLinks.length > 0 ||
    activeProfileRole === ROLE_IDS.PARENT
  ) {
    pushUnique({
      contextKey: `independent::${ROLE_IDS.PARENT}::parent`,
      panelKey: 'parent',
      roleId: ROLE_IDS.PARENT,
      contextType: CONTEXT_TYPES.INDEPENDENT,
      orgId: null,
      orgName: null,
      orgType: null,
      membershipId: null,
    });
  }

  if (
    authState.profile?.studentProfile ||
    authState.studentLinks.length > 0 ||
    activeProfileRole === ROLE_IDS.STUDENT ||
    list.length === 0
  ) {
    pushUnique({
      contextKey: `independent::${ROLE_IDS.STUDENT}::student`,
      panelKey: 'student',
      roleId: ROLE_IDS.STUDENT,
      contextType: CONTEXT_TYPES.INDEPENDENT,
      orgId: authState.profile?.activeCourseOrgId ?? null,
      orgName: null,
      orgType: null,
      membershipId: null,
    });
  }

  if (authState.isDemo) {
    pushUnique({
      contextKey: `independent::${ROLE_IDS.DEMO_USER}::demo`,
      panelKey: 'demo',
      roleId: ROLE_IDS.DEMO_USER,
      contextType: CONTEXT_TYPES.INDEPENDENT,
      orgId: authState.profile?.defaultOrgId ?? null,
      orgName: null,
      orgType: null,
      membershipId: null,
    });
  }

  // Süper Admin 12 Panel Önizleme Desteği
  if (authState.claims.isSuperAdmin) {
    for (const pKey of ALL_PANEL_KEYS) {
      const targetRole = PANEL_DEFAULT_ROLE_MAP[pKey];
      pushUnique({
        contextKey: `preview::${targetRole}::${pKey}`,
        panelKey: pKey,
        roleId: targetRole,
        contextType: CONTEXT_TYPES.INDEPENDENT,
        orgId: authState.profile?.defaultOrgId ?? null,
        orgName: null,
        orgType: null,
        membershipId: null,
        isImpersonationPreview: pKey !== 'admin',
      });
    }
  }

  return list;
}

export function deriveCoachingLockState(
  profileActiveLinkId: string | null | undefined,
  studentLinks: readonly StudentProviderLinkDoc[]
): CoachingLockState {
  const coachLinks = studentLinks.filter(
    (link) => link.providerRole === PROVIDER_ROLES.COACH
  );
  if (coachLinks.length === 0) {
    return DEFAULT_LOCK_STATE;
  }

  const matchedLink =
    (profileActiveLinkId
      ? coachLinks.find((l) => l.id === profileActiveLinkId)
      : undefined) ??
    coachLinks.find((l) => l.accessStatus === LINK_ACCESS_STATUSES.ACTIVE) ??
    coachLinks.find(
      (l) => l.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD
    ) ??
    coachLinks.find(
      (l) => l.accessStatus === LINK_ACCESS_STATUSES.FROZEN_LOCKED
    ) ??
    coachLinks[0];

  return {
    accessStatus: matchedLink.accessStatus,
    lockedFeatures: Array.isArray(matchedLink.lockedFeatures)
      ? [...matchedLink.lockedFeatures]
      : [],
    gracePeriodEnd: matchedLink.gracePeriodEnd ?? null,
    currentPeriodEnd: matchedLink.currentPeriodEnd ?? null,
    activeLinkId: matchedLink.id,
  };
}

function triggerContextResetHooks(prev: {
  orgId: string | null;
  roleId: RoleId;
  panelKey: PanelKey;
}): void {
  for (const hook of contextResetHooks) {
    try {
      hook(prev);
    } catch {
      // Kanca hataları ana bağlam geçişini kesmez
    }
  }
}

async function loadActiveOrganizationDoc(orgId: string | null): Promise<void> {
  if (!orgId) {
    if (currentContextState.activeOrganization !== null) {
      currentContextState = {
        ...currentContextState,
        activeOrganization: null,
      };
      emitContextState();
    }
    return;
  }

  const cached = organizationCache.get(orgId);
  if (cached) {
    currentContextState = {
      ...currentContextState,
      activeOrganization: cached,
    };
    emitContextState();
    return;
  }

  orgLoadGeneration += 1;
  const gen = orgLoadGeneration;
  const orgDoc = await firestoreService
    .getById('organizations', orgId)
    .catch(() => null);

  if (gen !== orgLoadGeneration) {
    return;
  }

  if (orgDoc) {
    organizationCache.set(orgId, orgDoc);
  }

  currentContextState = {
    ...currentContextState,
    activeOrganization: orgDoc,
  };
  emitContextState();
}

function syncFromAuthState(authState: AuthStoreState): void {
  if (!authState.firebaseUser) {
    organizationCache.clear();
    currentContextState = {
      ...INITIAL_CONTEXT_STATE,
      routePath:
        typeof window !== 'undefined' ? window.location.pathname : '/',
    };
    emitContextState();
    return;
  }

  const available = buildAvailableContexts(authState);
  const preferredRoleContext = authState.profile?.activeRoleContext;

  const selected =
    available.find(
      (c) =>
        (!preferredRoleContext?.panelKey ||
          preferredRoleContext.panelKey === c.panelKey) &&
        (preferredRoleContext?.orgId ?? null) === c.orgId &&
        Boolean(preferredRoleContext?.roleId) &&
        preferredRoleContext?.roleId === c.roleId
    ) ??
    available.find(
      (c) =>
        c.panelKey === currentContextState.activePanelKey &&
        c.orgId === currentContextState.activeOrgId &&
        c.roleId === currentContextState.activeRoleId
    ) ??
    available[0];

  const activeMembership =
    selected?.membershipId
      ? (authState.memberships.find((m) => m.id === selected.membershipId) ??
        null)
      : (authState.memberships.find((m) => m.orgId === selected?.orgId) ??
        null);

  const coachingLockState = deriveCoachingLockState(
    authState.profile?.activeCoachLinkId,
    authState.studentLinks
  );

  currentContextState = {
    ...currentContextState,
    availableContexts: available,
    activePanelKey: selected?.panelKey ?? 'student',
    activeOrgId: selected?.orgId ?? null,
    activeRoleId: selected?.roleId ?? ROLE_IDS.STUDENT,
    activeContextType:
      selected?.contextType ?? CONTEXT_TYPES.INDEPENDENT,
    activeMembership,
    coachingLockState,
  };

  emitContextState();
  void loadActiveOrganizationDoc(currentContextState.activeOrgId);
}

export const contextStore = {
  getState(): ContextStoreState {
    return currentContextState;
  },

  subscribe(listener: ContextListener): () => void {
    contextListeners.add(listener);
    return () => {
      contextListeners.delete(listener);
    };
  },

  registerContextResetHook(hook: ContextResetHook): () => void {
    contextResetHooks.add(hook);
    return () => {
      contextResetHooks.delete(hook);
    };
  },

  init(): () => void {
    if (!authSubUnsubscribe) {
      // Faz 0.3 Servis Köprüsü: firestoreService.setActorContextProvider bağlantısı
      firestoreService.setActorContextProvider(() => {
        const authState = authStore.getState();
        const uid = authState.firebaseUser?.uid;
        if (!uid) {
          return null;
        }
        return {
          uid,
          orgId: currentContextState.activeOrgId,
          roleId: currentContextState.activeRoleId,
          isDemo: authState.isDemo,
          routePath: currentContextState.routePath,
        };
      });

      syncFromAuthState(authStore.getState());
      authSubUnsubscribe = authStore.subscribe((nextAuth) => {
        syncFromAuthState(nextAuth);
      });
    }

    return () => {
      this.cleanup();
    };
  },

  setRoutePath(routePath: string): void {
    if (currentContextState.routePath === routePath) {
      return;
    }
    currentContextState = {
      ...currentContextState,
      routePath,
    };
    emitContextState();
  },

  async switchContext(target: {
    panelKey?: PanelKey;
    orgId?: string | null;
    roleId?: RoleId;
  }): Promise<void> {
    const prevSnapshot = {
      orgId: currentContextState.activeOrgId,
      roleId: currentContextState.activeRoleId,
      panelKey: currentContextState.activePanelKey,
    };

    const authState = authStore.getState();
    const matched = currentContextState.availableContexts.find((ctx) => {
      const panelMatch =
        target.panelKey === undefined || ctx.panelKey === target.panelKey;
      const orgMatch =
        target.orgId === undefined || ctx.orgId === target.orgId;
      const roleMatch =
        target.roleId === undefined || ctx.roleId === target.roleId;
      return panelMatch && orgMatch && roleMatch;
    });

    if (!matched && !authState.claims.isSuperAdmin) {
      return;
    }

    const nextPanelKey =
      matched?.panelKey ?? target.panelKey ?? currentContextState.activePanelKey;
    const nextRoleId =
      matched?.roleId ??
      target.roleId ??
      PANEL_DEFAULT_ROLE_MAP[nextPanelKey];
    const nextOrgId =
      matched !== undefined
        ? matched.orgId
        : target.orgId !== undefined
          ? target.orgId
          : currentContextState.activeOrgId;
    const nextContextType =
      matched?.contextType ??
      (nextOrgId ? CONTEXT_TYPES.ORGANIZATION : CONTEXT_TYPES.INDEPENDENT);

    const activeMembership =
      authState.memberships.find((m) => m.orgId === nextOrgId) ?? null;

    const didContextChange =
      prevSnapshot.orgId !== nextOrgId ||
      prevSnapshot.roleId !== nextRoleId ||
      prevSnapshot.panelKey !== nextPanelKey;

    if (didContextChange) {
      triggerContextResetHooks(prevSnapshot);
    }

    currentContextState = {
      ...currentContextState,
      activePanelKey: nextPanelKey,
      activeOrgId: nextOrgId,
      activeRoleId: nextRoleId,
      activeContextType: nextContextType,
      activeMembership,
      impersonatedPanelKey: authState.claims.isSuperAdmin
        ? nextPanelKey
        : null,
    };

    emitContextState();
    await loadActiveOrganizationDoc(nextOrgId);
  },

  impersonatePanelAsSuperAdmin(panelKey: PanelKey | null): void {
    const authState = authStore.getState();
    if (!authState.claims.isSuperAdmin) {
      return;
    }
    if (!panelKey) {
      void this.switchContext({
        panelKey: 'admin',
        roleId: ROLE_IDS.SUPER_ADMIN,
        orgId: null,
      });
      return;
    }
    void this.switchContext({
      panelKey,
      roleId: PANEL_DEFAULT_ROLE_MAP[panelKey],
    });
  },

  cleanup(): void {
    if (authSubUnsubscribe) {
      authSubUnsubscribe();
      authSubUnsubscribe = null;
    }
  },
};

export function useContextStore(): ContextStoreState {
  return useSyncExternalStore(
    contextStore.subscribe,
    contextStore.getState,
    contextStore.getState
  );
}
