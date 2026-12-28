// FILE: src/lib/stores/bootstrap.ts
import { firestoreService } from '@/lib/services/firestore.service';
import { authStore } from './auth.store';
import { contextStore } from './context.store';
import { i18nStore } from './i18n.store';
import { moduleFlagsStore } from './moduleFlagsStore';
import { rbacStore } from './rbac.store';

export interface InitCoreRuntimeOptions {
  getRoutePath?: () => string;
}

export interface CoreRuntimeHandle {
  destroy: () => void;
}

/**
 * Uygulama açılışında çağrılacak tekil başlatıcı:
 * `authStore` -> `contextStore` -> `rbacStore` -> `moduleFlagsStore` -> `i18nStore` ve
 * `firestoreService.setActorContextProvider` bağlantısını sırayla kurar.
 */
export function initCoreRuntime(
  options?: InitCoreRuntimeOptions
): CoreRuntimeHandle {
  const resolveRoutePath = (): string => {
    if (options?.getRoutePath) {
      return options.getRoutePath();
    }
    if (typeof window !== 'undefined' && window.location) {
      return window.location.pathname;
    }
    return '/';
  };

  contextStore.setRoutePath(resolveRoutePath());

  const cleanupAuth = authStore.init();
  const cleanupContext = contextStore.init();
  const cleanupRbac = rbacStore.init();
  const cleanupModuleFlags = moduleFlagsStore.init();
  const cleanupI18n = i18nStore.init();

  firestoreService.setActorContextProvider(() => {
    const authState = authStore.getState();
    const ctxState = contextStore.getState();
    const uid = authState.firebaseUser?.uid;
    if (!uid) {
      return null;
    }
    return {
      uid,
      orgId: ctxState.activeOrgId,
      roleId: ctxState.activeRoleId,
      isDemo: authState.isDemo,
      routePath: options?.getRoutePath
        ? options.getRoutePath()
        : ctxState.routePath,
    };
  });

  const handlePopState = (): void => {
    contextStore.setRoutePath(resolveRoutePath());
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('popstate', handlePopState);
  }

  return {
    destroy(): void {
      if (typeof window !== 'undefined') {
        window.removeEventListener('popstate', handlePopState);
      }
      cleanupI18n();
      cleanupModuleFlags();
      cleanupRbac();
      cleanupContext();
      cleanupAuth();
    },
  };
}
