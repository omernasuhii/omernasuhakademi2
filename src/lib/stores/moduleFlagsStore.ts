// FILE: src/lib/stores/moduleFlagsStore.ts
import { useSyncExternalStore } from 'react';
import { firestoreService } from '@/lib/services/firestore.service';
import type { FirestoreTimestamp } from '@/lib/types/primitives';
import {
  buildDefaultGlobalModuleFlags,
  GLOBAL_MODULE_CATALOG,
  type GlobalModuleFlagEntry,
  type GlobalModuleFlagsMap,
} from '@/lib/utils/rbac-policy';
import { authStore } from './auth.store';

export const MODULE_FLAGS_SETTING_DOC_ID = 'module_flags' as const;

export interface ModuleFlagsStoreState {
  flags: GlobalModuleFlagsMap;
  isLoaded: boolean;
  isLoading: boolean;
  updatedAt: FirestoreTimestamp | null;
}

type ModuleFlagsListener = (state: ModuleFlagsStoreState) => void;

let currentState: ModuleFlagsStoreState = {
  flags: buildDefaultGlobalModuleFlags(),
  isLoaded: false,
  isLoading: false,
  updatedAt: null,
};

const listeners = new Set<ModuleFlagsListener>();
let inflightLoad: Promise<GlobalModuleFlagsMap> | null = null;
let authUnsub: (() => void) | null = null;
let signOutUnsub: (() => void) | null = null;

function emit(): void {
  for (const listener of listeners) {
    listener(currentState);
  }
}

function setState(patch: Partial<ModuleFlagsStoreState>): void {
  currentState = { ...currentState, ...patch };
  emit();
}

function parseModuleFlagsDocument(rawDoc: unknown): {
  flags: GlobalModuleFlagsMap;
  updatedAt: FirestoreTimestamp | null;
} {
  const defaults = buildDefaultGlobalModuleFlags();
  if (!rawDoc || typeof rawDoc !== 'object') {
    return { flags: defaults, updatedAt: null };
  }

  const docObj = rawDoc as Record<string, unknown>;
  const configObj =
    docObj.config && typeof docObj.config === 'object'
      ? (docObj.config as Record<string, unknown>)
      : null;

  const rawFlagsMap =
    (docObj.flags && typeof docObj.flags === 'object'
      ? (docObj.flags as Record<string, unknown>)
      : configObj?.flags && typeof configObj.flags === 'object'
        ? (configObj.flags as Record<string, unknown>)
        : null) ?? {};

  const merged = { ...defaults };
  for (const item of GLOBAL_MODULE_CATALOG) {
    const rawEntry = rawFlagsMap[item.moduleKey];
    if (rawEntry && typeof rawEntry === 'object') {
      const entryObj = rawEntry as Record<string, unknown>;
      merged[item.moduleKey] = {
        enabled: entryObj.enabled !== false,
        maintenanceMessage:
          typeof entryObj.maintenanceMessage === 'string' &&
          entryObj.maintenanceMessage.trim().length > 0
            ? entryObj.maintenanceMessage.trim()
            : null,
      };
    }
  }

  const updatedAt = (docObj.updatedAt as FirestoreTimestamp | undefined) ?? null;
  return { flags: merged, updatedAt };
}

async function fetchModuleFlagsInternal(): Promise<GlobalModuleFlagsMap> {
  if (!authStore.getState().firebaseUser) {
    const defaults = buildDefaultGlobalModuleFlags();
    setState({
      flags: defaults,
      isLoaded: false,
      isLoading: false,
      updatedAt: null,
    });
    return defaults;
  }

  setState({ isLoading: true });
  try {
    const rawDoc = await firestoreService
      .getById('system_settings', MODULE_FLAGS_SETTING_DOC_ID)
      .catch(() => null);
    const parsed = parseModuleFlagsDocument(rawDoc);
    setState({
      flags: parsed.flags,
      isLoaded: true,
      isLoading: false,
      updatedAt: parsed.updatedAt,
    });
    return parsed.flags;
  } catch {
    const defaults = buildDefaultGlobalModuleFlags();
    setState({
      flags: defaults,
      isLoaded: true,
      isLoading: false,
    });
    return defaults;
  }
}

export async function loadModuleFlagsOnce(): Promise<GlobalModuleFlagsMap> {
  if (currentState.isLoaded) {
    return currentState.flags;
  }
  if (inflightLoad) {
    return inflightLoad;
  }
  inflightLoad = fetchModuleFlagsInternal().finally(() => {
    inflightLoad = null;
  });
  return inflightLoad;
}

export async function refreshModuleFlags(): Promise<GlobalModuleFlagsMap> {
  inflightLoad = fetchModuleFlagsInternal().finally(() => {
    inflightLoad = null;
  });
  return inflightLoad;
}

export function applyOptimisticModuleFlags(
  nextFlags: Partial<Record<string, GlobalModuleFlagEntry>>
): void {
  const merged = { ...currentState.flags };
  for (const item of GLOBAL_MODULE_CATALOG) {
    const patch = nextFlags[item.moduleKey];
    if (patch) {
      merged[item.moduleKey] = {
        enabled: patch.enabled,
        maintenanceMessage: patch.maintenanceMessage ?? null,
      };
    }
  }
  setState({ flags: merged, isLoaded: true });
}

export const moduleFlagsStore = {
  getState(): ModuleFlagsStoreState {
    return currentState;
  },

  subscribe(listener: ModuleFlagsListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  init(): () => void {
    if (!authUnsub) {
      if (authStore.getState().firebaseUser) {
        void loadModuleFlagsOnce();
      }
      authUnsub = authStore.subscribe((state) => {
        if (state.firebaseUser && !currentState.isLoaded && !inflightLoad) {
          void loadModuleFlagsOnce();
        }
      });
    }

    if (!signOutUnsub) {
      signOutUnsub = authStore.registerSignOutHook(() => {
        inflightLoad = null;
        setState({
          flags: buildDefaultGlobalModuleFlags(),
          isLoaded: false,
          isLoading: false,
          updatedAt: null,
        });
      });
    }

    return () => {
      this.cleanup();
    };
  },

  loadModuleFlagsOnce,
  refreshModuleFlags,
  applyOptimisticModuleFlags,

  cleanup(): void {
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

export function useModuleFlagsStore(): ModuleFlagsStoreState & {
  loadModuleFlagsOnce: typeof loadModuleFlagsOnce;
  refreshModuleFlags: typeof refreshModuleFlags;
} {
  const state = useSyncExternalStore(
    moduleFlagsStore.subscribe,
    moduleFlagsStore.getState,
    moduleFlagsStore.getState
  );
  return {
    ...state,
    loadModuleFlagsOnce,
    refreshModuleFlags,
  };
}
