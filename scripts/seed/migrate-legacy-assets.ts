// FILE: scripts/seed/migrate-legacy-assets.ts
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, type Firestore } from 'firebase-admin/firestore';
import { stripUndefinedDeep } from '../../src/lib/utils/firestore-safe';
import {
  computeDryRunDiff,
  normalizeCurriculumImportPayload,
  normalizeRagKnowledgePayload,
  normalizeTercihDepartmentsPayload,
  normalizeYoutubeResourcesPayload,
  type CatalogImportDomain,
  type DryRunDiffResult,
  type HashableCatalogRecord,
  type NormalizedCurriculumLevel,
  type NormalizedCurriculumSubject,
  type NormalizedCurriculumTopic,
  type NormalizedGuidanceDepartment,
  type NormalizedCuratedYoutubeResource,
  type NormalizedRagKnowledgeChunk,
} from '../../src/lib/utils/legacy-data-normalizer';
import {
  discoverLegacyDomainFiles,
  loadCurriculumDomainInput,
  loadRagDomainInput,
  loadTercihDomainInput,
  loadYoutubeDomainInput,
  MIGRATION_CLI_USAGE,
  parseMigrationCliArgs,
  type MigrationCliOptions,
} from './legacy-file-loaders';

export const MIGRATION_COLLECTIONS = {
  curriculumLevels: 'curriculum_levels',
  curriculumSubjects: 'curriculum_subjects',
  curriculumTopics: 'curriculum_topics',
  curatedResources: 'resources_catalog',
  guidanceDepartments: 'guidance_departments',
  ragKnowledgeChunks: 'ai_knowledge_index',
  auditLogs: 'audit_logs',
} as const;

export interface CollectionMigrationReport {
  collectionName: string; toCreate: number; toUpdate: number; unchanged: number;
  invalid: number; writtenCount: number; batchCount: number;
}

export interface MigrationRunReport {
  dryRun: boolean; isEmulator: boolean; projectId: string | null; databaseId: string;
  legacyRoot: string; domains: CatalogImportDomain[]; startedAtIso: string; finishedAtIso: string;
  warnings: string[]; collections: CollectionMigrationReport[];
  totals: { created: number; updated: number; unchanged: number; invalid: number; written: number; warnings: number };
}

async function resolveProjectIdFromAppletConfig(): Promise<string | undefined> {
  try {
    const raw = await readFile(resolve('firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: unknown };
    const pid = typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';
    return pid && pid !== 'remixed-project-id' ? pid : undefined;
  } catch {
    return undefined;
  }
}

/** Firebase Admin Firestore bağlantısını emulator veya ADC kimliğiyle başlatır. */
export async function initializeMigrationFirestore(
  options: MigrationCliOptions
): Promise<{ db: Firestore; isEmulator: boolean; projectId: string | null }> {
  const isEmulator = options.emulator || Boolean(process.env.FIRESTORE_EMULATOR_HOST?.trim());
  if (isEmulator) {
    process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST?.trim() || options.emulatorHost;
  }

  const resolvedProjectId = options.projectId || (!isEmulator ? await resolveProjectIdFromAppletConfig() : 'demo-focuson');
  const app = getApps().length
    ? getApp()
    : initializeApp(resolvedProjectId ? { projectId: resolvedProjectId } : undefined);

  const db =
    options.databaseId && options.databaseId !== '(default)'
      ? getFirestore(app, options.databaseId)
      : getFirestore(app);
  db.settings({ ignoreUndefinedProperties: false });

  if (!options.dryRun) {
    console.log(
      isEmulator
        ? `[EMULATOR YAZMA MODU] Host: ${process.env.FIRESTORE_EMULATOR_HOST} | Proje: ${resolvedProjectId ?? 'demo-focuson'} | DB: ${options.databaseId}`
        : `CANLI FIRESTORE YAZMA MODU AKTİF — Proje: ${resolvedProjectId ?? '(ADC Varsayılan)'} | DB: ${options.databaseId}`
    );
  }
  return { db, isEmulator, projectId: resolvedProjectId ?? null };
}

/** Yalnızca `contentHash` ve `isDeleted` projeksiyonuyla mevcut doküman özetlerini okur. */
export async function loadExistingContentHashMap(db: Firestore, collectionName: string): Promise<Map<string, string>> {
  const snap = await db.collection(collectionName).select('contentHash', 'isDeleted').get();
  const map = new Map<string, string>();
  for (const doc of snap.docs) {
    const data = doc.data() as { isDeleted?: unknown; contentHash?: unknown };
    if (data.isDeleted !== true && typeof data.contentHash === 'string' && data.contentHash.length > 0) {
      map.set(doc.id, data.contentHash);
    }
  }
  return map;
}

/** Değişmeyen kayıtları atlayarak create/update kayıtlarını en fazla 400'lük atomik WriteBatch ile yazar. */
export async function commitCollectionDiff<T extends HashableCatalogRecord>(params: {
  db: Firestore;
  collectionName: string;
  diff: DryRunDiffResult<T>;
  dryRun: boolean;
  batchSize: number;
  extraOnCreate?: Record<string, unknown>;
  extraOnUpdate?: Record<string, unknown>;
}): Promise<CollectionMigrationReport> {
  const { db, collectionName, diff, dryRun, batchSize, extraOnCreate, extraOnUpdate } = params;
  const baseReport: CollectionMigrationReport = {
    collectionName,
    toCreate: diff.summary.toCreate,
    toUpdate: diff.summary.toUpdate,
    unchanged: diff.summary.unchanged,
    invalid: diff.summary.invalid,
    writtenCount: 0,
    batchCount: 0,
  };
  if (dryRun) return baseReport;

  const work: Array<{ record: T; isCreate: boolean }> = [
    ...diff.createItems.map((record) => ({ record, isCreate: true })),
    ...diff.updateItems.map((record) => ({ record, isCreate: false })),
  ];
  if (work.length === 0) return baseReport;

  const safeBatch = Math.min(400, Math.max(1, Math.trunc(batchSize)));
  let writtenCount = 0;
  let batchCount = 0;

  for (let i = 0; i < work.length; i += safeBatch) {
    const chunk = work.slice(i, i + safeBatch);
    const batch = db.batch();
    for (const { record, isCreate } of chunk) {
      const cleanRecord = stripUndefinedDeep(record);
      const payload = isCreate
        ? { ...cleanRecord, ...(extraOnCreate ?? {}), migratedFromLegacy: true, updatedBy: 'cli:migrate-legacy-assets', createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() }
        : { ...cleanRecord, ...(extraOnUpdate ?? {}), migratedFromLegacy: true, updatedBy: 'cli:migrate-legacy-assets', updatedAt: FieldValue.serverTimestamp() };
      batch.set(db.collection(collectionName).doc(record.id), payload, { merge: true });
    }
    await batch.commit();
    writtenCount += chunk.length;
    batchCount += 1;
    console.log(`  [${collectionName}] Batch #${batchCount}: ${writtenCount}/${work.length} doküman yazıldı.`);
  }
  return { ...baseReport, writtenCount, batchCount };
}

function dedupeById<T extends { id: string }>(items: readonly T[]): T[] {
  const m = new Map<string, T>();
  for (const item of items) m.set(item.id, item);
  return Array.from(m.values());
}

async function processCollection<T extends HashableCatalogRecord>(params: {
  db: Firestore;
  collectionName: string;
  incoming: readonly T[];
  invalidCount: number;
  dryRun: boolean;
  batchSize: number;
  extraOnCreate?: Record<string, unknown>;
  extraOnUpdate?: Record<string, unknown>;
}): Promise<CollectionMigrationReport> {
  const existingMap = await loadExistingContentHashMap(params.db, params.collectionName);
  const diff = computeDryRunDiff(params.incoming, existingMap, params.invalidCount);
  return commitCollectionDiff({ ...params, diff });
}

function printSummaryTable(reports: readonly CollectionMigrationReport[]): void {
  const header = `${'Koleksiyon'.padEnd(24)} | ${'Yeni'.padStart(6)} | ${'Güncelleme'.padStart(10)} | ${'Değişmeyen'.padStart(10)} | ${'Geçersiz'.padStart(8)} | ${'Yazılan'.padStart(8)}`;
  console.log(`\n${header}\n${'-'.repeat(header.length)}`);
  for (const r of reports) {
    console.log(
      `${r.collectionName.padEnd(24)} | ${String(r.toCreate).padStart(6)} | ${String(r.toUpdate).padStart(10)} | ${String(r.unchanged).padStart(10)} | ${String(r.invalid).padStart(8)} | ${String(r.writtenCount).padStart(8)}`
    );
  }
}

/** 4 alanlı idempotent göç boru hattını çalıştırır. */
export async function runMigrationCli(argv: readonly string[] = process.argv.slice(2)): Promise<MigrationRunReport | null> {
  const options = parseMigrationCliArgs(argv);
  if (options.help) {
    console.log(MIGRATION_CLI_USAGE);
    return null;
  }

  const startedAtIso = new Date().toISOString();
  const { db, isEmulator, projectId } = await initializeMigrationFirestore(options);
  const discovered = await discoverLegacyDomainFiles(options.legacyRoot);
  const warnings: string[] = [];
  const collections: CollectionMigrationReport[] = [];

  for (const domain of options.domains) {
    const files = discovered[domain];
    if (files.length === 0) {
      const msg = `[${domain}] Kaynak dosya bulunamadı — atlandı.`;
      warnings.push(msg);
      console.log(msg);
      continue;
    }

    if (domain === 'curriculum') {
      const loaded = await loadCurriculumDomainInput(files);
      warnings.push(...loaded.warnings);
      const levels: NormalizedCurriculumLevel[] = [];
      const subjects: NormalizedCurriculumSubject[] = [];
      const topics: NormalizedCurriculumTopic[] = [];
      let invalidCount = 0;
      for (const src of loaded.inputs) {
        const res = normalizeCurriculumImportPayload(src);
        levels.push(...res.levels);
        subjects.push(...res.subjects);
        topics.push(...res.topics);
        invalidCount += res.invalidRows.length;
        warnings.push(...res.warnings.map((w) => `[curriculum:${src.fileName}#${w.rowNumber}] ${w.message}`));
      }
      collections.push(await processCollection({ db, collectionName: MIGRATION_COLLECTIONS.curriculumLevels, incoming: dedupeById(levels), invalidCount: 0, dryRun: options.dryRun, batchSize: options.batchSize }));
      collections.push(await processCollection({ db, collectionName: MIGRATION_COLLECTIONS.curriculumSubjects, incoming: dedupeById(subjects), invalidCount: 0, dryRun: options.dryRun, batchSize: options.batchSize }));
      collections.push(await processCollection({ db, collectionName: MIGRATION_COLLECTIONS.curriculumTopics, incoming: dedupeById(topics), invalidCount, dryRun: options.dryRun, batchSize: options.batchSize }));
    } else if (domain === 'youtube') {
      const loaded = await loadYoutubeDomainInput(files);
      warnings.push(...loaded.warnings);
      const items: Array<NormalizedCuratedYoutubeResource & Record<string, unknown>> = [];
      let invalidCount = 0;
      for (const src of loaded.inputs) {
        const res = normalizeYoutubeResourcesPayload(src);
        for (const yt of res.items) {
          items.push({
            ...yt,
            publisherOrgId: null,
            isbn: null,
            levelId: yt.levelIds[0] ?? null,
            difficulty: null,
            coveredTopicIds: [],
            topicQuestionCounts: {},
            videos: [],
            digitalFileUrl: yt.url,
            coverImageUrl: null,
            verificationStatus: 'verified',
            isDefault: true,
          });
        }
        invalidCount += res.invalidRows.length;
        warnings.push(...res.warnings.map((w) => `[youtube:${src.fileName}#${w.rowNumber}] ${w.message}`));
      }
      collections.push(await processCollection({ db, collectionName: MIGRATION_COLLECTIONS.curatedResources, incoming: dedupeById(items), invalidCount, dryRun: options.dryRun, batchSize: options.batchSize }));
    } else if (domain === 'tercih') {
      const loaded = await loadTercihDomainInput(files);
      warnings.push(...loaded.warnings);
      const items: NormalizedGuidanceDepartment[] = [];
      let invalidCount = 0;
      for (const src of loaded.inputs) {
        const res = normalizeTercihDepartmentsPayload(src);
        items.push(...res.items);
        invalidCount += res.invalidRows.length;
        warnings.push(...res.warnings.map((w) => `[tercih:${src.fileName}#${w.rowNumber}] ${w.message}`));
      }
      collections.push(await processCollection({ db, collectionName: MIGRATION_COLLECTIONS.guidanceDepartments, incoming: dedupeById(items), invalidCount, dryRun: options.dryRun, batchSize: options.batchSize }));
    } else if (domain === 'rag') {
      const loaded = await loadRagDomainInput(files);
      warnings.push(...loaded.warnings);
      const allAuthRoles = [
        'student', 'coach', 'private_tutor', 'parent', 'institution_admin',
        'library_admin', 'store_admin', 'publisher', 'turnstile_desk',
        'hq_admin', 'super_admin', 'demo_user',
      ];
      const chunks: Array<NormalizedRagKnowledgeChunk & Record<string, unknown>> = [];
      let invalidCount = 0;
      for (const src of loaded.inputs) {
        const res = normalizeRagKnowledgePayload(src);
        for (const ch of res.chunks) {
          const allowedRoles = ch.audienceRoles.some((r) => r === 'all_authenticated' || r === 'all' || r === '*')
            ? allAuthRoles
            : Array.from(new Set(['super_admin', 'hq_admin', ...ch.audienceRoles]));
          chunks.push({
            ...ch,
            sourceCollection: 'knowledge_base',
            sourceDocId: ch.sourceKey,
            entityType: 'blueprint_doc',
            entityId: ch.sourceKey,
            visibilityScope: 'system_shared',
            allowedRoles,
            allowedUserIds: [],
            orgId: null,
            studentId: null,
            subjectId: null,
            city: null,
            structuredSummary: `${ch.title}\n${ch.content}`,
            tokenCount: Math.max(1, Math.ceil(ch.content.length / 4)),
          });
        }
        invalidCount += res.invalidRows.length;
        warnings.push(...res.warnings.map((w) => `[rag:${src.fileName}#${w.rowNumber}] ${w.message}`));
      }
      const ragExpiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
      collections.push(
        await processCollection({
          db,
          collectionName: MIGRATION_COLLECTIONS.ragKnowledgeChunks,
          incoming: dedupeById(chunks),
          invalidCount,
          dryRun: options.dryRun,
          batchSize: options.batchSize,
          extraOnCreate: { embeddingStatus: 'pending', embeddingModel: null, embeddingVector: null, vectorRefId: null, embeddingUpdatedAt: null, lastIndexedAt: FieldValue.serverTimestamp(), expiresAt: ragExpiresAt },
          extraOnUpdate: { embeddingStatus: 'pending', embeddingUpdatedAt: null, lastIndexedAt: FieldValue.serverTimestamp(), expiresAt: ragExpiresAt },
        })
      );
    }
  }

  const totals = collections.reduce(
    (acc, c) => ({
      created: acc.created + c.toCreate,
      updated: acc.updated + c.toUpdate,
      unchanged: acc.unchanged + c.unchanged,
      invalid: acc.invalid + c.invalid,
      written: acc.written + c.writtenCount,
      warnings: warnings.length,
    }),
    { created: 0, updated: 0, unchanged: 0, invalid: 0, written: 0, warnings: warnings.length }
  );

  if (!options.dryRun && totals.written > 0) {
    await db.collection(MIGRATION_COLLECTIONS.auditLogs).add({
      action: 'legacy_catalog_cli_migration',
      actorUid: 'cli:migrate-legacy-assets',
      isEmulator,
      domains: options.domains,
      totals,
      collections,
      createdAt: FieldValue.serverTimestamp(),
    });
  }

  printSummaryTable(collections);
  const report: MigrationRunReport = {
    dryRun: options.dryRun,
    isEmulator,
    projectId,
    databaseId: options.databaseId,
    legacyRoot: options.legacyRoot,
    domains: options.domains,
    startedAtIso,
    finishedAtIso: new Date().toISOString(),
    warnings,
    collections,
    totals,
  };

  if (options.reportJsonPath) {
    const outPath = resolve(options.reportJsonPath);
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, JSON.stringify(report, null, 2), 'utf8');
    console.log(`\nJSON rapor diske yazıldı: ${outPath}`);
  }
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runMigrationCli().catch((err) => {
    console.error('Göç betiği hatası:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
