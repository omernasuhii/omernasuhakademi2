// FILE: src/lib/services/i18n.service.ts
import {
  DEFAULT_LOCALE,
  I18N_FALLBACK_DICTIONARY,
} from '@/lib/config/i18n-fallbacks';
import { auth } from '@/lib/infra/firebase';
import { buildTranslationId } from '@/lib/utils/ids';
import { firestoreService } from './firestore.service';

export interface CachedTranslationBundle {
  locale: string;
  namespace: string;
  version: number;
  entries: Record<string, string>;
  loadedAt: number;
}

const translationCache = new Map<string, CachedTranslationBundle>();
const inFlightRequests = new Map<string, Promise<Record<string, string>>>();
const warnedMissingKeys = new Set<string>();

export function interpolateParams(
  template: string,
  params?: Record<string, string | number>
): string {
  if (!params) {
    return template;
  }
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (fullMatch, paramKey: string) => {
    const val = params[paramKey];
    return val !== undefined ? String(val) : fullMatch;
  });
}

export function splitTranslationKey(fullKey: string): {
  namespace: string;
  entryKey: string;
} {
  const trimmed = fullKey.trim();
  const dotIndex = trimmed.indexOf('.');
  if (dotIndex <= 0 || dotIndex === trimmed.length - 1) {
    return { namespace: 'common', entryKey: trimmed };
  }
  return {
    namespace: trimmed.slice(0, dotIndex),
    entryKey: trimmed.slice(dotIndex + 1),
  };
}

export function humanizeFallbackSegment(entryKey: string): string {
  const lastSegment = entryKey.includes('.')
    ? entryKey.slice(entryKey.lastIndexOf('.') + 1)
    : entryKey;
  return lastSegment
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim();
}

export const i18nService = {
  getCachedBundle(
    locale: string,
    namespace: string
  ): CachedTranslationBundle | undefined {
    const docId = buildTranslationId(locale, namespace);
    return translationCache.get(docId);
  },

  async loadNamespace(
    locale: string,
    namespace: string,
    options?: { forceReload?: boolean; expectedVersion?: number }
  ): Promise<Record<string, string>> {
    const docId = buildTranslationId(locale, namespace);
    const cached = translationCache.get(docId);
    const isSignedIn = Boolean(auth.currentUser);

    if (
      cached &&
      !options?.forceReload &&
      (!isSignedIn || cached.version > 0) &&
      (options?.expectedVersion === undefined ||
        cached.version >= options.expectedVersion)
    ) {
      return cached.entries;
    }

    const existingPromise = inFlightRequests.get(docId);
    if (existingPromise) {
      return existingPromise;
    }

    const loadPromise = (async (): Promise<Record<string, string>> => {
      if (isSignedIn) {
        try {
          const docData = await firestoreService.getById(
            'i18n_translations',
            docId
          );
          if (docData && docData.entries) {
            translationCache.set(docId, {
              locale: docData.locale,
              namespace: docData.namespace,
              version: docData.version ?? 1,
              entries: docData.entries,
              loadedAt: Date.now(),
            });
            return docData.entries;
          }
        } catch {
          // Firestore'da çeviri dokümanı yoksa veya çevrimdışıysa yerel fallback sözlüğe düşer.
        }
      }

      const fallbackEntries =
        I18N_FALLBACK_DICTIONARY[locale]?.[namespace] ??
        I18N_FALLBACK_DICTIONARY[DEFAULT_LOCALE]?.[namespace] ??
        {};

      translationCache.set(docId, {
        locale,
        namespace,
        version: 0,
        entries: fallbackEntries,
        loadedAt: Date.now(),
      });

      return fallbackEntries;
    })();

    inFlightRequests.set(docId, loadPromise);
    try {
      return await loadPromise;
    } finally {
      inFlightRequests.delete(docId);
    }
  },

  resolveText(
    locale: string,
    fullKey: string,
    params?: Record<string, string | number>
  ): string {
    const { namespace, entryKey } = splitTranslationKey(fullKey);
    const docId = buildTranslationId(locale, namespace);
    const cached = translationCache.get(docId);

    const dynamicHit = cached?.entries?.[entryKey];
    if (typeof dynamicHit === 'string' && dynamicHit.length > 0) {
      return interpolateParams(dynamicHit, params);
    }

    const localeFallback = I18N_FALLBACK_DICTIONARY[locale]?.[namespace]?.[entryKey];
    if (typeof localeFallback === 'string' && localeFallback.length > 0) {
      return interpolateParams(localeFallback, params);
    }

    const trFallback =
      I18N_FALLBACK_DICTIONARY[DEFAULT_LOCALE]?.[namespace]?.[entryKey];
    if (typeof trFallback === 'string' && trFallback.length > 0) {
      return interpolateParams(trFallback, params);
    }

    if (import.meta.env.DEV && !warnedMissingKeys.has(`${locale}:${fullKey}`)) {
      warnedMissingKeys.add(`${locale}:${fullKey}`);
      console.warn(`[i18n] Eksik çeviri anahtarı: "${fullKey}" (locale: ${locale})`);
    }

    return interpolateParams(humanizeFallbackSegment(entryKey), params);
  },

  clearCache(): void {
    translationCache.clear();
    inFlightRequests.clear();
  },
};
