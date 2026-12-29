// FILE: functions/src/catalog/catalog-import.functions.ts
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { db, FieldValue } from '../infra/firebase-admin.js';
import { assertStaffPermission, isSuperAdminClaims } from '../auth/staff-permissions.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';
import {
  CATALOG_COLLECTIONS,
  computePreviewDigest,
  computeServerCollectionDiff,
  MAX_BATCH_SIZE,
  MAX_RECORDS_PER_REQUEST,
  MAX_RETURNED_ISSUES,
  sanitizeCurriculumBatch,
  sanitizeRagBatch,
  sanitizeTercihBatch,
  sanitizeYoutubeBatch,
  stripUndefinedDeepServer,
  type CatalogImportDiffSampleItem,
  type CatalogImportDomain,
  type DryRunDiffSummary,
  type ServerCollectionDiff,
  type ServerImportIssue,
} from './catalog-import-sanitizer.js';

const REGION = 'europe-west1' as const;
const VALID_DOMAINS = new Set<CatalogImportDomain>(['curriculum', 'youtube', 'tercih', 'rag']);

export interface CatalogImportCollectionPreview {
  collectionName: string; summary: DryRunDiffSummary;
  sampleCreates: CatalogImportDiffSampleItem[]; sampleUpdates: CatalogImportDiffSampleItem[];
}
export interface PreviewCatalogImportDryRunResult {
  domain: CatalogImportDomain; previewDigest: string; totals: DryRunDiffSummary;
  collections: CatalogImportCollectionPreview[]; invalidCount: number; issues: ServerImportIssue[]; hasMoreIssues: boolean;
}
export interface CommitCatalogImportBatchCollectionResult {
  collectionName: string; created: number; updated: number; unchanged: number; invalid: number; written: number; batchCount: number;
}
export interface CommitCatalogImportBatchResult {
  committed: true; domain: CatalogImportDomain; previewDigest: string;
  totals: { created: number; updated: number; unchanged: number; invalid: number; written: number };
  collections: CommitCatalogImportBatchCollectionResult[]; invalidCount: number; issues: ServerImportIssue[]; auditLogId: string | null;
}

interface ParsedImportInput {
  domain: CatalogImportDomain; levels: unknown[]; subjects: unknown[]; topics: unknown[];
  youtubeItems: unknown[]; tercihItems: unknown[]; ragChunks: unknown[];
  sourceLabel: string | null; expectedPreviewDigest: string | null; chunkIndex: number | null; totalChunks: number | null;
}
interface CollectionPlan { collectionName: string; diff: ServerCollectionDiff<{ id: string; contentHash: string }>; }

const isPlain = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

async function assertCanImportCatalog(
  auth: CallableRequest<unknown>['auth'],
  domain: CatalogImportDomain
): Promise<{ actorUid: string; actorRoleId: string; isSuperAdmin: boolean }> {
  if (!auth?.uid) throw new HttpsError('unauthenticated', 'AUTH_REQUIRED');
  const claims = (auth.token ?? {}) as Record<string, unknown>;
  if (claims['isSuperAdmin'] === true || claims['roleId'] === 'super_admin' || isSuperAdminClaims(claims)) {
    return { actorUid: auth.uid, actorRoleId: 'super_admin', isSuperAdmin: true };
  }
  try {
    if (domain === 'curriculum' || domain === 'rag') {
      const res = await assertStaffPermission(db, auth.uid, claims, 'curriculum.manage');
      return { actorUid: res.actorUid, actorRoleId: res.roleId, isSuperAdmin: res.isSuperAdmin };
    }
    try {
      const res = await assertStaffPermission(db, auth.uid, claims, 'catalog.approve');
      return { actorUid: res.actorUid, actorRoleId: res.roleId, isSuperAdmin: res.isSuperAdmin };
    } catch (err) {
      if (err instanceof HttpsError && err.code === 'permission-denied') {
        const res = await assertStaffPermission(db, auth.uid, claims, 'curriculum.manage');
        return { actorUid: res.actorUid, actorRoleId: res.roleId, isSuperAdmin: res.isSuperAdmin };
      }
      throw err;
    }
  } catch (err) {
    if (err instanceof HttpsError && err.code === 'permission-denied') throw new HttpsError('permission-denied', 'CATALOG_IMPORT_FORBIDDEN');
    throw err;
  }
}

function parseCatalogImportRequest(rawData: unknown): ParsedImportInput {
  if (!isPlain(rawData)) throw new HttpsError('invalid-argument', 'INVALID_IMPORT_PAYLOAD');
  const domain = rawData['domain'];
  if (typeof domain !== 'string' || !VALID_DOMAINS.has(domain as CatalogImportDomain)) {
    throw new HttpsError('invalid-argument', 'INVALID_CATALOG_DOMAIN');
  }
  const typedDomain = domain as CatalogImportDomain;
  const curObj = isPlain(rawData['curriculum']) ? rawData['curriculum'] : {};
  const ytObj = isPlain(rawData['youtube']) ? rawData['youtube'] : {};
  const terObj = isPlain(rawData['tercih']) ? rawData['tercih'] : {};
  const ragObj = isPlain(rawData['rag']) ? rawData['rag'] : {};

  const levels = Array.isArray(curObj['levels']) ? curObj['levels'] : [];
  const subjects = Array.isArray(curObj['subjects']) ? curObj['subjects'] : [];
  const topics = Array.isArray(curObj['topics']) ? curObj['topics'] : [];
  const youtubeItems = Array.isArray(ytObj['items']) ? ytObj['items'] : [];
  const tercihItems = Array.isArray(terObj['items']) ? terObj['items'] : [];
  const ragChunks = Array.isArray(ragObj['chunks']) ? ragObj['chunks'] : [];

  const totalCount =
    typedDomain === 'curriculum' ? levels.length + subjects.length + topics.length
      : typedDomain === 'youtube' ? youtubeItems.length
        : typedDomain === 'tercih' ? tercihItems.length : ragChunks.length;

  if (totalCount === 0) throw new HttpsError('invalid-argument', 'EMPTY_IMPORT_BATCH');
  if (totalCount > MAX_RECORDS_PER_REQUEST) {
    throw new HttpsError('invalid-argument', `MAX_RECORDS_PER_REQUEST_EXCEEDED: Tek çağrıda en fazla ${MAX_RECORDS_PER_REQUEST} kayıt gönderilebilir.`);
  }
  const rawLabel = typeof rawData['sourceLabel'] === 'string' ? rawData['sourceLabel'].replace(/[<>]/g, '').trim() : '';
  const rawDigest = typeof rawData['expectedPreviewDigest'] === 'string' ? rawData['expectedPreviewDigest'].trim() : '';
  const chunkIndex = typeof rawData['chunkIndex'] === 'number' && Number.isFinite(rawData['chunkIndex']) ? Math.max(1, Math.trunc(rawData['chunkIndex'])) : null;
  const totalChunks = typeof rawData['totalChunks'] === 'number' && Number.isFinite(rawData['totalChunks']) ? Math.max(1, Math.trunc(rawData['totalChunks'])) : null;

  return {
    domain: typedDomain, levels, subjects, topics, youtubeItems, tercihItems, ragChunks,
    sourceLabel: rawLabel ? rawLabel.slice(0, 120) : null,
    expectedPreviewDigest: rawDigest ? rawDigest.slice(0, 64) : null, chunkIndex, totalChunks,
  };
}

/** Yalnızca `contentHash` ve `isDeleted` projeksiyonuyla mevcut koleksiyon özetini okur. */
async function loadCollectionContentHashMap(collectionName: string): Promise<Map<string, string>> {
  const snap = await db.collection(collectionName).select('contentHash', 'isDeleted').get();
  const map = new Map<string, string>();
  for (const doc of snap.docs) {
    const data = doc.data() as { isDeleted?: unknown; contentHash?: unknown };
    if (data.isDeleted !== true && typeof data.contentHash === 'string' && data.contentHash.length > 0) map.set(doc.id, data.contentHash);
  }
  return map;
}

async function buildServerPreviewPlan(parsed: ParsedImportInput): Promise<{ preview: PreviewCatalogImportDryRunResult; plans: CollectionPlan[] }> {
  const plans: CollectionPlan[] = [];
  let issues: ServerImportIssue[] = [];

  if (parsed.domain === 'curriculum') {
    const san = sanitizeCurriculumBatch({ levels: parsed.levels, subjects: parsed.subjects, topics: parsed.topics });
    issues = san.issues;
    const countCol = (col: string) => issues.filter((i) => i.collectionName === col).length;
    const [lvlMap, subMap, topMap] = await Promise.all([
      loadCollectionContentHashMap(CATALOG_COLLECTIONS.curriculumLevels),
      loadCollectionContentHashMap(CATALOG_COLLECTIONS.curriculumSubjects),
      loadCollectionContentHashMap(CATALOG_COLLECTIONS.curriculumTopics),
    ]);
    plans.push(
      { collectionName: CATALOG_COLLECTIONS.curriculumLevels, diff: computeServerCollectionDiff(san.levels, lvlMap, countCol(CATALOG_COLLECTIONS.curriculumLevels)) },
      { collectionName: CATALOG_COLLECTIONS.curriculumSubjects, diff: computeServerCollectionDiff(san.subjects, subMap, countCol(CATALOG_COLLECTIONS.curriculumSubjects)) },
      { collectionName: CATALOG_COLLECTIONS.curriculumTopics, diff: computeServerCollectionDiff(san.topics, topMap, countCol(CATALOG_COLLECTIONS.curriculumTopics)) }
    );
  } else if (parsed.domain === 'youtube') {
    const san = sanitizeYoutubeBatch(parsed.youtubeItems);
    issues = san.issues;
    const existing = await loadCollectionContentHashMap(CATALOG_COLLECTIONS.curatedResources);
    plans.push({ collectionName: CATALOG_COLLECTIONS.curatedResources, diff: computeServerCollectionDiff(san.items, existing, issues.length) });
  } else if (parsed.domain === 'tercih') {
    const san = sanitizeTercihBatch(parsed.tercihItems);
    issues = san.issues;
    const existing = await loadCollectionContentHashMap(CATALOG_COLLECTIONS.guidanceDepartments);
    plans.push({
      collectionName: CATALOG_COLLECTIONS.guidanceDepartments,
      diff: computeServerCollectionDiff(san.items, existing, issues.length, (i) => `${i.universityName} - ${i.departmentName}`),
    });
  } else {
    const san = sanitizeRagBatch(parsed.ragChunks);
    issues = san.issues;
    const existing = await loadCollectionContentHashMap(CATALOG_COLLECTIONS.ragKnowledgeChunks);
    plans.push({ collectionName: CATALOG_COLLECTIONS.ragKnowledgeChunks, diff: computeServerCollectionDiff(san.items, existing, issues.length) });
  }

  const totals = plans.reduce<DryRunDiffSummary>(
    (acc, p) => ({
      toCreate: acc.toCreate + p.diff.summary.toCreate, toUpdate: acc.toUpdate + p.diff.summary.toUpdate,
      unchanged: acc.unchanged + p.diff.summary.unchanged, invalid: acc.invalid + p.diff.summary.invalid,
      totalIncoming: acc.totalIncoming + p.diff.summary.totalIncoming,
    }),
    { toCreate: 0, toUpdate: 0, unchanged: 0, invalid: 0, totalIncoming: 0 }
  );

  const previewDigest = computePreviewDigest(parsed.domain, plans);
  const collections: CatalogImportCollectionPreview[] = plans.map((p) => ({
    collectionName: p.collectionName, summary: p.diff.summary, sampleCreates: p.diff.sampleCreates, sampleUpdates: p.diff.sampleUpdates,
  }));

  return {
    plans,
    preview: {
      domain: parsed.domain, previewDigest, totals, collections,
      invalidCount: issues.length, issues: issues.slice(0, MAX_RETURNED_ISSUES), hasMoreIssues: issues.length > MAX_RETURNED_ISSUES,
    },
  };
}

/** 1) Firestore'a yazmadan sunucu doğrulaması, SHA-256 diff ve `previewDigest` üretir. */
export const previewCatalogImportDryRun = onCall(
  { region: REGION, memory: '512MiB', timeoutSeconds: 120, maxInstances: 10, cors: true },
  async (request: CallableRequest<unknown>): Promise<PreviewCatalogImportDryRunResult> => {
    const parsed = parseCatalogImportRequest(request.data);
    await assertCanImportCatalog(request.auth, parsed.domain);
    const { preview } = await buildServerPreviewPlan(parsed);
    return preview;
  }
);

/** 2) Değişmeyenleri atlayıp yalnızca yeni/değişen kayıtları 400'lü atomik WriteBatch ile yazar. */
export const commitCatalogImportBatch = onCall(
  { region: REGION, memory: '512MiB', timeoutSeconds: 120, maxInstances: 5, cors: true },
  async (request: CallableRequest<unknown>): Promise<CommitCatalogImportBatchResult> => {
    const parsed = parseCatalogImportRequest(request.data);
    const actor = await assertCanImportCatalog(request.auth, parsed.domain);
    const { plans, preview } = await buildServerPreviewPlan(parsed);

    if (parsed.expectedPreviewDigest && parsed.expectedPreviewDigest !== preview.previewDigest) {
      throw new HttpsError('aborted', 'PREVIEW_DIGEST_MISMATCH: Önizlemeden sonra katalog verisi değişmiş; lütfen yeniden önizleme alın.');
    }

    const collectionResults: CommitCatalogImportBatchCollectionResult[] = [];
    for (const plan of plans) {
      const work = [
        ...plan.diff.createItems.map((record) => ({ record, isCreate: true })),
        ...plan.diff.updateItems.map((record) => ({ record, isCreate: false })),
      ];
      let written = 0;
      let batchCount = 0;

      for (let i = 0; i < work.length; i += MAX_BATCH_SIZE) {
        const chunk = work.slice(i, i + MAX_BATCH_SIZE);
        const batch = db.batch();
        for (const { record, isCreate } of chunk) {
          const clean = stripUndefinedDeepServer(record as Record<string, unknown>);
          const ragExtras =
            parsed.domain === 'rag'
              ? isCreate
                ? { embeddingStatus: 'pending', embeddingModel: null, embeddingVector: null, vectorRefId: null, embeddingUpdatedAt: null, lastIndexedAt: FieldValue.serverTimestamp(), expiresAt: buildTtlTimestamp(365) }
                : { embeddingStatus: 'pending', embeddingUpdatedAt: null, lastIndexedAt: FieldValue.serverTimestamp(), expiresAt: buildTtlTimestamp(365) }
              : {};
          const payload = isCreate
            ? { ...clean, ...ragExtras, importSourceLabel: parsed.sourceLabel, updatedByUid: actor.actorUid, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() }
            : { ...clean, ...ragExtras, importSourceLabel: parsed.sourceLabel, updatedByUid: actor.actorUid, updatedAt: FieldValue.serverTimestamp() };
          batch.set(db.collection(plan.collectionName).doc(record.id), payload, { merge: true });
        }
        await batch.commit();
        written += chunk.length;
        batchCount += 1;
      }

      collectionResults.push({
        collectionName: plan.collectionName, created: plan.diff.summary.toCreate, updated: plan.diff.summary.toUpdate,
        unchanged: plan.diff.summary.unchanged, invalid: plan.diff.summary.invalid, written, batchCount,
      });
    }

    const totals = collectionResults.reduce(
      (acc, c) => ({
        created: acc.created + c.created, updated: acc.updated + c.updated,
        unchanged: acc.unchanged + c.unchanged, invalid: acc.invalid + c.invalid, written: acc.written + c.written,
      }),
      { created: 0, updated: 0, unchanged: 0, invalid: 0, written: 0 }
    );

    let auditLogId: string | null = null;
    if (totals.written > 0) {
      const auditRef = db.collection(CATALOG_COLLECTIONS.auditLogs).doc();
      auditLogId = auditRef.id;
      await auditRef.set({
        id: auditRef.id, orgId: null, action: 'catalog_import_committed', actionType: 'catalog_import_committed',
        actorUid: actor.actorUid, actorRoleId: actor.actorRoleId, performedBy: actor.actorUid,
        domain: parsed.domain, sourceLabel: parsed.sourceLabel, chunkIndex: parsed.chunkIndex, totalChunks: parsed.totalChunks,
        previewDigest: preview.previewDigest, totals, collections: collectionResults,
        createdAt: FieldValue.serverTimestamp(), expiresAt: buildTtlTimestamp(365),
      });
    }

    return {
      committed: true, domain: parsed.domain, previewDigest: preview.previewDigest, totals,
      collections: collectionResults, invalidCount: preview.invalidCount, issues: preview.issues, auditLogId,
    };
  }
);
