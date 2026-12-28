// FILE: src/lib/utils/legacy-data-normalizer.ts

export * from './catalog-key-utils';
export * from './legacy-curriculum-normalizer';
export * from './legacy-youtube-tercih-normalizer';
export * from './legacy-rag-diff-normalizer';

export type CatalogImportDomain = 'curriculum' | 'youtube' | 'tercih' | 'rag';

export const CATALOG_IMPORT_DOMAINS: readonly CatalogImportDomain[] = [
  'curriculum',
  'youtube',
  'tercih',
  'rag',
] as const;

/** Verilen değerin desteklenen 4 katalog içe aktarma alanından biri olup olmadığını doğrular. */
export function isCatalogImportDomain(value: unknown): value is CatalogImportDomain {
  return (
    typeof value === 'string' &&
    (CATALOG_IMPORT_DOMAINS as readonly string[]).includes(value)
  );
}
