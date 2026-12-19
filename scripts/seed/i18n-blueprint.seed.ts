// FILE: scripts/seed/i18n-blueprint.seed.ts
import type { Firestore } from 'firebase-admin/firestore';
import { FieldValue } from 'firebase-admin/firestore';
import { BLUEPRINT_PAGES } from '../../src/lib/config/blueprint';
import {
  DEFAULT_LOCALE,
  I18N_FALLBACK_DICTIONARY,
} from '../../src/lib/config/i18n-fallbacks';
import { buildTranslationId } from '../../src/lib/utils/ids';

export interface I18nTranslationSeedRecord {
  id: string;
  locale: string;
  namespace: string;
  entries: Record<string, string>;
  version: number;
}

export interface SiteBlueprintSeedRecord {
  id: string;
  panelKey: string;
  pageKey: string;
  routePath: string;
  connectedCollections: string[];
  dataBindings: {
    section: string;
    title: string;
    titleKey: string;
    isParametric: boolean;
    parentRoutePath: string | null;
    directFields: string[];
    computedValues: string[];
    conditionalRules: string[];
    requiredModule: string | undefined;
    lockableFeatureKey: string | undefined;
  };
  requiredPermissions: string[];
  ragSummary: string | null;
}

const MAX_BATCH_SIZE = 450;

export function buildI18nTranslationsSeedData(): I18nTranslationSeedRecord[] {
  const locale = DEFAULT_LOCALE;
  const namespaces = I18N_FALLBACK_DICTIONARY[locale] ?? {};
  const records: I18nTranslationSeedRecord[] = [];

  for (const [namespace, entries] of Object.entries(namespaces)) {
    records.push({
      id: buildTranslationId(locale, namespace),
      locale,
      namespace,
      entries: { ...entries },
      version: 1,
    });
  }

  return records;
}

export function buildSiteBlueprintSeedData(): SiteBlueprintSeedRecord[] {
  return BLUEPRINT_PAGES.map((page) => ({
    id: page.id,
    panelKey: page.panelKey,
    pageKey: page.pageKey,
    routePath: page.routePath,
    connectedCollections: [...page.connectedCollections],
    dataBindings: {
      section: page.section,
      title: page.title,
      titleKey: page.titleKey,
      isParametric: page.isParametric,
      parentRoutePath: page.parentRoutePath ?? null,
      directFields: [...page.directFields],
      computedValues: [...page.computedValues],
      conditionalRules: [...page.conditionalRules],
      requiredModule: page.requiredModule,
      lockableFeatureKey: page.lockableFeatureKey,
    },
    requiredPermissions: [...page.requiredPermissions],
    ragSummary: page.ragSummary ?? null,
  }));
}

export async function seedI18nAndBlueprint(
  db: Firestore,
  options: { dryRun?: boolean; actorUid?: string } = {}
): Promise<{
  i18nCount: number;
  blueprintCount: number;
  translationIds: string[];
}> {
  const i18nRecords = buildI18nTranslationsSeedData();
  const blueprintRecords = buildSiteBlueprintSeedData();

  if (options.dryRun) {
    return {
      i18nCount: i18nRecords.length,
      blueprintCount: blueprintRecords.length,
      translationIds: i18nRecords.map((r) => r.id),
    };
  }

  const actorUid = options.actorUid ?? 'system_phase0_seed';

  // 1. i18n_translations yazımı
  const i18nBatch = db.batch();
  for (const record of i18nRecords) {
    const ref = db.collection('i18n_translations').doc(record.id);
    i18nBatch.set(
      ref,
      {
        ...record,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  await i18nBatch.commit();

  // 2. system_site_blueprint (126 sayfa) 500 altı güvenli WriteBatch parçalarıyla yazımı
  for (let i = 0; i < blueprintRecords.length; i += MAX_BATCH_SIZE) {
    const chunk = blueprintRecords.slice(i, i + MAX_BATCH_SIZE);
    const batch = db.batch();
    for (const bp of chunk) {
      const ref = db.collection('system_site_blueprint').doc(bp.id);
      batch.set(
        ref,
        {
          ...bp,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: actorUid,
        },
        { merge: true }
      );
    }
    await batch.commit();
  }

  return {
    i18nCount: i18nRecords.length,
    blueprintCount: blueprintRecords.length,
    translationIds: i18nRecords.map((r) => r.id),
  };
}
