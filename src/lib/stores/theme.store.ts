// FILE: src/lib/stores/theme.store.ts
import { useSyncExternalStore } from 'react';

export type ThemeMode = 'dark' | 'light' | 'system';
export type ResolvedTheme = 'dark' | 'light';

export interface ThemeStoreState {
  theme: ThemeMode;
  resolvedTheme: ResolvedTheme;
}

const THEME_STORAGE_KEY = 'ui_theme_preference';

export const FOUC_THEME_INIT_SCRIPT = `(function () {
  try {
    var saved = localStorage.getItem('${THEME_STORAGE_KEY}') || 'dark';
    var resolved =
      saved === 'system'
        ? window.matchMedia('(prefers-color-scheme: light)').matches
          ? 'light'
          : 'dark'
        : saved === 'light'
          ? 'light'
          : 'dark';
    document.documentElement.dataset.theme = resolved;
  } catch (_e) {
    document.documentElement.dataset.theme = 'dark';
  }
})();`;

type ThemeListener = (state: ThemeStoreState) => void;

function readStoredThemeMode(): ThemeMode {
  if (typeof window === 'undefined') {
    return 'dark';
  }
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') {
      return raw;
    }
  } catch {
    // localStorage erişilemezse varsayılan 'dark' kullanılır
  }
  return 'dark';
}

function resolveSystemPreference(): ResolvedTheme {
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function'
  ) {
    return window.matchMedia('(prefers-color-scheme: light)').matches
      ? 'light'
      : 'dark';
  }
  return 'dark';
}

function computeResolvedTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === 'system') {
    return resolveSystemPreference();
  }
  return mode;
}

function applyThemeToDocument(resolved: ResolvedTheme): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.dataset.theme = resolved;
  }
}

const initialMode = readStoredThemeMode();
const initialResolved = computeResolvedTheme(initialMode);
applyThemeToDocument(initialResolved);

let currentThemeState: ThemeStoreState = {
  theme: initialMode,
  resolvedTheme: initialResolved,
};

const listeners = new Set<ThemeListener>();
let mediaQueryUnsubscribe: (() => void) | null = null;

function emitThemeState(): void {
  for (const listener of listeners) {
    listener(currentThemeState);
  }
}

export function setTheme(mode: ThemeMode): void {
  const resolved = computeResolvedTheme(mode);
  currentThemeState = {
    theme: mode,
    resolvedTheme: resolved,
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      // Depolama kotası veya gizli sekme hatası yoksayılır
    }
  }

  applyThemeToDocument(resolved);
  emitThemeState();
}

export function toggleTheme(): void {
  const next: ThemeMode =
    currentThemeState.resolvedTheme === 'dark' ? 'light' : 'dark';
  setTheme(next);
}

export const themeStore = {
  getState(): ThemeStoreState {
    return currentThemeState;
  },

  subscribe(listener: ThemeListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  init(): () => void {
    const mode = readStoredThemeMode();
    const resolved = computeResolvedTheme(mode);
    currentThemeState = { theme: mode, resolvedTheme: resolved };
    applyThemeToDocument(resolved);

    if (
      !mediaQueryUnsubscribe &&
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function'
    ) {
      const mql = window.matchMedia('(prefers-color-scheme: light)');
      const handleChange = (): void => {
        if (currentThemeState.theme === 'system') {
          const nextResolved = resolveSystemPreference();
          currentThemeState = {
            ...currentThemeState,
            resolvedTheme: nextResolved,
          };
          applyThemeToDocument(nextResolved);
          emitThemeState();
        }
      };
      mql.addEventListener('change', handleChange);
      mediaQueryUnsubscribe = () => {
        mql.removeEventListener('change', handleChange);
      };
    }

    return () => {
      this.cleanup();
    };
  },

  setTheme,
  toggleTheme,

  cleanup(): void {
    if (mediaQueryUnsubscribe) {
      mediaQueryUnsubscribe();
      mediaQueryUnsubscribe = null;
    }
  },
};

export function useThemeStore(): ThemeStoreState & {
  setTheme: typeof setTheme;
  toggleTheme: typeof toggleTheme;
} {
  const state = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getState,
    themeStore.getState
  );
  return {
    ...state,
    setTheme,
    toggleTheme,
  };
}
