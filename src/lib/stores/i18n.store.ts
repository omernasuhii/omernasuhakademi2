// FILE: src/lib/stores/i18n.store.ts
import { useSyncExternalStore } from 'react';
import { DEFAULT_LOCALE, type I18nNamespace } from '@/lib/config/i18n-fallbacks';
import { i18nService } from '@/lib/services/i18n.service';
import type { FirestoreTimestamp } from '@/lib/types/primitives';
import { authStore } from './auth.store';

export interface I18nStoreState {
  locale: string;
  loadedNamespaces: string[];
  revision: number;
}

type I18nListener = (state: I18nStoreState) => void;
type DateLikeInput = FirestoreTimestamp | Date | string | number | null | undefined;

const CORE_NAMESPACES: ReadonlyArray<I18nNamespace> = [
  'common',
  'auth',
  'panels',
  'states',
  'errors',
  'lockReasons',
  'demo',
];

let currentI18nState: I18nStoreState = {
  locale: DEFAULT_LOCALE,
  loadedNamespaces: [],
  revision: 0,
};

const listeners = new Set<I18nListener>();
let authSubUnsub: (() => void) | null = null;

function emitI18nState(): void {
  for (const listener of listeners) {
    listener(currentI18nState);
  }
}

function toValidDate(input: DateLikeInput): Date | null {
  if (input === null || input === undefined) {
    return null;
  }
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input;
  }
  if (
    typeof input === 'object' &&
    'toDate' in input &&
    typeof (input as { toDate: unknown }).toDate === 'function'
  ) {
    const converted = (input as { toDate: () => Date }).toDate();
    return Number.isNaN(converted.getTime()) ? null : converted;
  }
  const parsed = new Date(input as string | number);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function toBcp47Locale(locale: string): string {
  const clean = locale.trim().toLowerCase();
  if (clean === 'tr') return 'tr-TR';
  if (clean === 'en') return 'en-US';
  return locale;
}

/**
 * Merkezi çeviri fonksiyonu (`namespace.key` biçimini ve `{param}` yer tutucularını destekler).
 */
export function t(
  key: string,
  params?: Record<string, string | number>
): string {
  return i18nService.resolveText(currentI18nState.locale, key, params);
}

export async function loadNamespace(
  namespace: I18nNamespace,
  options?: { forceReload?: boolean }
): Promise<void> {
  await i18nService.loadNamespace(
    currentI18nState.locale,
    namespace,
    options
  );
  const nextSet = new Set([...currentI18nState.loadedNamespaces, namespace]);
  currentI18nState = {
    ...currentI18nState,
    loadedNamespaces: Array.from(nextSet),
    revision: currentI18nState.revision + 1,
  };
  emitI18nState();
}

export async function setLocale(
  nextLocale: string,
  options?: { forceReload?: boolean }
): Promise<void> {
  const clean = nextLocale.trim() || DEFAULT_LOCALE;
  if (
    !options?.forceReload &&
    clean === currentI18nState.locale &&
    currentI18nState.loadedNamespaces.length > 0
  ) {
    return;
  }
  currentI18nState = {
    ...currentI18nState,
    locale: clean,
    loadedNamespaces: [],
    revision: currentI18nState.revision + 1,
  };
  emitI18nState();

  await Promise.all(
    CORE_NAMESPACES.map((ns) =>
      i18nService.loadNamespace(clean, ns, { forceReload: options?.forceReload })
    )
  );

  currentI18nState = {
    ...currentI18nState,
    loadedNamespaces: [...CORE_NAMESPACES],
    revision: currentI18nState.revision + 1,
  };
  emitI18nState();
}

export function formatDate(
  ts: DateLikeInput,
  options?: Intl.DateTimeFormatOptions
): string {
  const date = toValidDate(ts);
  if (!date) return '—';
  return new Intl.DateTimeFormat(
    toBcp47Locale(currentI18nState.locale),
    options ?? { day: '2-digit', month: 'short', year: 'numeric' }
  ).format(date);
}

export function formatDateTime(ts: DateLikeInput): string {
  const date = toValidDate(ts);
  if (!date) return '—';
  return new Intl.DateTimeFormat(toBcp47Locale(currentI18nState.locale), {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatCurrency(amount: number, currency = 'TRY'): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat(toBcp47Locale(currentI18nState.locale), {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safeAmount);
}

export function formatNumber(value: number): string {
  const safeVal = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat(toBcp47Locale(currentI18nState.locale)).format(
    safeVal
  );
}

export const i18nStore = {
  getState(): I18nStoreState {
    return currentI18nState;
  },

  subscribe(listener: I18nListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  init(): () => void {
    void setLocale(currentI18nState.locale);

    if (!authSubUnsub) {
      let wasAuthenticated = Boolean(authStore.getState().firebaseUser);
      authSubUnsub = authStore.subscribe((authState) => {
        const isNowAuthenticated = Boolean(authState.firebaseUser);
        const userLocale = authState.profile?.locale;
        if (userLocale && userLocale !== currentI18nState.locale) {
          wasAuthenticated = isNowAuthenticated;
          void setLocale(userLocale, { forceReload: isNowAuthenticated });
          return;
        }
        if (isNowAuthenticated && !wasAuthenticated) {
          wasAuthenticated = true;
          void setLocale(currentI18nState.locale, { forceReload: true });
        } else if (!isNowAuthenticated) {
          wasAuthenticated = false;
        }
      });
    }

    return () => {
      this.cleanup();
    };
  },

  t,
  setLocale,
  loadNamespace,
  formatDate,
  formatDateTime,
  formatCurrency,
  formatNumber,

  cleanup(): void {
    if (authSubUnsub) {
      authSubUnsub();
      authSubUnsub = null;
    }
  },
};

export function useI18nStore(): I18nStoreState & {
  t: typeof t;
  setLocale: typeof setLocale;
  loadNamespace: typeof loadNamespace;
  formatDate: typeof formatDate;
  formatDateTime: typeof formatDateTime;
  formatCurrency: typeof formatCurrency;
  formatNumber: typeof formatNumber;
} {
  const state = useSyncExternalStore(
    i18nStore.subscribe,
    i18nStore.getState,
    i18nStore.getState
  );
  return {
    ...state,
    t,
    setLocale,
    loadNamespace,
    formatDate,
    formatDateTime,
    formatCurrency,
    formatNumber,
  };
}
