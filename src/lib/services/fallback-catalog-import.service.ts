// FILE: src/lib/services/fallback-catalog-import.service.ts
import {
  Timestamp,
  collection,
  doc,
  documentId,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  writeBatch,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import {
  CATALOG_IMPORT_COLLECTIONS,
  MAX_CATALOG_RECORDS_PER_REQUEST,
  MAX_CATALOG_RETURNED_ISSUES,
  MAX_CATALOG_WRITE_BATCH_SIZE,
  computeClientCollectionDiff,
  computeClientPreviewDigest,
  sanitizeCurriculumBatchClient,
  sanitizeRagBatchClient,
  sanitizeTercihBatchClient,
  sanitizeYoutubeBatchClient,
  type ClientCollectionDiff,
  type ClientDryRunDiffSummary,
  type ClientImportIssue,
} from '@/lib/utils/catalog-import-sanitizer';
import { stripUndefinedDeep } from '@/lib/utils/firestore-safe';
import type { CatalogImportDomain } from '@/lib/utils/legacy-data-normalizer';
import { AppError } from './error.service';
import {
  isHqAdminActor,
  isSuperAdminActor,
  requireCurrentUid,
} from './fallback-helpers';
import type {
  CatalogImportCollectionPreviewDto,
  CommitCatalogImportBatchCollectionResultDto,
  CommitCatalogImportBatchInput,
  CommitCatalogImportBatchResult,
  PreviewCatalogImportDryRunInput,
  PreviewCatalogImportDryRunResult,
} from './functions-client.service';

const HASH_SCAN_PAGE_SIZE = 500;
const HASH_SCAN_MAX_PAGES = 40;
const VALID_DOMAINS = new Set<CatalogImportDomain>(['curriculum', 'youtube', 'tercih', 'rag']);

interface CollectionPlan {
  collectionName: string;
  diff: ClientCollectionDiff<{ id: string; contentHash: string }>;
}

interface ParsedClientImportInput {
  domain: CatalogImportDomain;
  levels: readonly unknown[];
  subjects: readonly unknown[];
  topics: readonly unknown[];
  youtubeItems: readonly unknown[];
  tercihItems: readonly unknown[];
  ragChunks: readonly unknown[];
  sourceLabel: string | null;
  expectedPreviewDigest: string | null;
  chunkIndex: number | null;
  totalChunks: number | null;
}

function buildTtlTimestamp(days: number): Timestamp {
  return Timestamp.fromMillis(Date.now() + Math.max(1, days) * 86_400_000);
}

async function assertCanImportCatalogClient(
  domain: CatalogImportDomain
): Promise<{ actorUid: string; actorRoleId: string; isSuperAdmin: boolean }> {
  const actorUid = requireCurrentUid();
  if (await isSuperAdminActor(actorUid)) {
    return { actorUid, actorRoleId: 'super_admin', isSuperAdmin: true };
  }
  if (domain === 'rag') {
    throw new AppError(
      'PERMISSION_DENIED',
      'RAG bilgi havuzu içe aktarımı yalnızca Süper Admin yetkisiyle gerçekleştirilebilir.',
      'warning'
    );
  }
  if (await isHqAdminActor(actorUid)) {
    return { actorUid, actorRoleId: 'hq_admin', isSuperAdmin: false };
  }
  throw new AppError(
    'PERMISSION_DENIED',
    'Katalog toplu içe aktarma işlemi yalnızca HQ / Süper Admin yetkisiyle yapılabilir.',
    'warning'
  );
}

function parseClientImportRequest(
  raw: PreviewCatalogImportDryRunInput & Partial<CommitCatalogImportBatchInput>
): ParsedClientImportInput {
  if (!raw || !VALID_DOMAINS.has(raw.domain)) {
    throw new AppError('INVALID_ARGUMENT', 'Geçersiz katalog içe aktarma alanı seçildi.', 'warning');
  }
  const levels = Array.isArray(raw.curriculum?.levels) ? raw.curriculum.levels : [];
  const subjects = Array.isArray(raw.curriculum?.subjects) ? raw.curriculum.subjects : [];
  const topics = Array.isArray(raw.curriculum?.topics) ? raw.curriculum.topics : [];
  const youtubeItems = Array.isArray(raw.youtube?.items) ? raw.youtube.items : [];
  const tercihItems = Array.isArray(raw.tercih?.items) ? raw.tercih.items : [];
  const ragChunks = Array.isArray(raw.rag?.chunks) ? raw.rag.chunks : [];

  const totalCount =
    raw.domain === 'curriculum'
      ? levels.length + subjects.length + topics.length
      : raw.domain === 'youtube'
        ? youtubeItems.length
        : raw.domain === 'tercih'
          ? tercihItems.length
          : ragChunks.length;

  if (totalCount === 0) {
    throw new AppError('EMPTY_IMPORT_BATCH', 'İçe aktarılacak geçerli kayıt bulunamadı.', 'warning');
  }
  if (totalCount > MAX_CATALOG_RECORDS_PER_REQUEST) {
    throw new AppError(
      'MAX_RECORDS_PER_REQUEST_EXCEEDED',
      `Tek çağrıda en fazla ${MAX_CATALOG_RECORDS_PER_REQUEST} kayıt gönderilebilir.`,
      'warning'
    );
  }

  const rawLabel = typeof raw.sourceLabel === 'string' ? raw.sourceLabel.replace(/[<>]/g, '').trim() : '';
  const rawDigest = typeof raw.expectedPreviewDigest === 'string' ? raw.expectedPreviewDigest.trim() : '';
  const chunkIndex =
    typeof raw.chunkIndex === 'number' && Number.isFinite(raw.chunkIndex)
      ? Math.max(1, Math.trunc(raw.chunkIndex))
      : null;
  const totalChunks =
    typeof raw.totalChunks === 'number' && Number.isFinite(raw.totalChunks)
      ? Math.max(1, Math.trunc(raw.totalChunks))
      : null;

  return {
    domain: raw.domain,
    levels,
    subjects,
    topics,
    youtubeItems,
    tercihItems,
    ragChunks,
    sourceLabel: rawLabel ? rawLabel.slice(0, 120) : null,
    expectedPreviewDigest: rawDigest ? rawDigest.slice(0, 64) : null,
    chunkIndex,
    totalChunks,
  };
}

/** Koleksiyonun mevcut `contentHash` haritasını imleç tabanlı sayfalamayla (bounded limit) okur. */
async function loadCollectionContentHashMapClient(collectionName: string): Promise<Map<string, string>> {
  const hashMap = new Map<string, string>();
  const colRef = collection(db, collectionName);
  let lastDoc: QueryDocumentSnapshot<DocumentData> | null = null;

  for (let page = 0; page < HASH_SCAN_MAX_PAGES; page += 1) {
    const q: Query<DocumentData> = lastDoc
      ? query(colRef, orderBy(documentId()), startAfter(lastDoc), limit(HASH_SCAN_PAGE_SIZE))
      : query(colRef, orderBy(documentId()), limit(HASH_SCAN_PAGE_SIZE));
    const snap: QuerySnapshot<DocumentData> = await getDocs(q);
    for (const d of snap.docs) {
      const data = d.data() as { isDeleted?: unknown; contentHash?: unknown };
      if (data.isDeleted !== true && typeof data.contentHash === 'string' && data.contentHash.length > 0) {
        hashMap.set(d.id, data.contentHash);
      }
    }
    if (snap.docs.length < HASH_SCAN_PAGE_SIZE) break;
    lastDoc = snap.docs[snap.docs.length - 1] ?? null;
    if (!lastDoc) break;
  }

  return hashMap;
}

async function buildClientPreviewPlan(
  parsed: ParsedClientImportInput
): Promise<{ preview: PreviewCatalogImportDryRunResult; plans: CollectionPlan[] }> {
  const plans: CollectionPlan[] = [];
  let issues: ClientImportIssue[] = [];

  if (parsed.domain === 'curriculum') {
    const san = sanitizeCurriculumBatchClient({
      levels: parsed.levels,
      subjects: parsed.subjects,
      topics: parsed.topics,
    });
    issues = san.issues;
    const countCol = (col: string) => issues.filter((i) => i.collectionName === col).length;
    const [lvlMap, subMap, topMap] = await Promise.all([
      loadCollectionContentHashMapClient(CATALOG_IMPORT_COLLECTIONS.curriculumLevels),
      loadCollectionContentHashMapClient(CATALOG_IMPORT_COLLECTIONS.curriculumSubjects),
      loadCollectionContentHashMapClient(CATALOG_IMPORT_COLLECTIONS.curriculumTopics),
    ]);
    plans.push(
      {
        collectionName: CATALOG_IMPORT_COLLECTIONS.curriculumLevels,
        diff: computeClientCollectionDiff(san.levels, lvlMap, countCol(CATALOG_IMPORT_COLLECTIONS.curriculumLevels)),
      },
      {
        collectionName: CATALOG_IMPORT_COLLECTIONS.curriculumSubjects,
        diff: computeClientCollectionDiff(san.subjects, subMap, countCol(CATALOG_IMPORT_COLLECTIONS.curriculumSubjects)),
      },
      {
        collectionName: CATALOG_IMPORT_COLLECTIONS.curriculumTopics,
        diff: computeClientCollectionDiff(san.topics, topMap, countCol(CATALOG_IMPORT_COLLECTIONS.curriculumTopics)),
      }
    );
  } else if (parsed.domain === 'youtube') {
    const san = sanitizeYoutubeBatchClient(parsed.youtubeItems);
    issues = san.issues;
    const existing = await loadCollectionContentHashMapClient(CATALOG_IMPORT_COLLECTIONS.curatedResources);
    plans.push({
      collectionName: CATALOG_IMPORT_COLLECTIONS.curatedResources,
      diff: computeClientCollectionDiff(san.items, existing, issues.length),
    });
  } else if (parsed.domain === 'tercih') {
    const san = sanitizeTercihBatchClient(parsed.tercihItems);
    issues = san.issues;
    const existing = await loadCollectionContentHashMapClient(CATALOG_IMPORT_COLLECTIONS.guidanceDepartments);
    plans.push({
      collectionName: CATALOG_IMPORT_COLLECTIONS.guidanceDepartments,
      diff: computeClientCollectionDiff(
        san.items,
        existing,
        issues.length,
        (i) => `${i.universityName} - ${i.departmentName}`
      ),
    });
  } else {
    const san = sanitizeRagBatchClient(parsed.ragChunks);
    issues = san.issues;
    const existing = await loadCollectionContentHashMapClient(CATALOG_IMPORT_COLLECTIONS.ragKnowledgeChunks);
    plans.push({
      collectionName: CATALOG_IMPORT_COLLECTIONS.ragKnowledgeChunks,
      diff: computeClientCollectionDiff(san.items, existing, issues.length),
    });
  }

  const totals = plans.reduce<ClientDryRunDiffSummary>(
    (acc, p) => ({
      toCreate: acc.toCreate + p.diff.summary.toCreate,
      toUpdate: acc.toUpdate + p.diff.summary.toUpdate,
      unchanged: acc.unchanged + p.diff.summary.unchanged,
      invalid: acc.invalid + p.diff.summary.invalid,
      totalIncoming: acc.totalIncoming + p.diff.summary.totalIncoming,
    }),
    { toCreate: 0, toUpdate: 0, unchanged: 0, invalid: 0, totalIncoming: 0 }
  );

  const previewDigest = computeClientPreviewDigest(parsed.domain, plans);
  const collections: CatalogImportCollectionPreviewDto[] = plans.map((p) => ({
    collectionName: p.collectionName,
    summary: p.diff.summary,
    sampleCreates: p.diff.sampleCreates,
    sampleUpdates: p.diff.sampleUpdates,
  }));

  return {
    plans,
    preview: {
      domain: parsed.domain,
      previewDigest,
      totals,
      collections,
      invalidCount: issues.length,
      issues: issues.slice(0, MAX_CATALOG_RETURNED_ISSUES),
      hasMoreIssues: issues.length > MAX_CATALOG_RETURNED_ISSUES,
    },
  };
}

/** Cloud Function erişilemediğinde istemci tarafı güvenli Dry-Run önizleme ve `previewDigest` üretir. */
export async function fallbackPreviewCatalogImportDryRun(
  input: PreviewCatalogImportDryRunInput
): Promise<PreviewCatalogImportDryRunResult> {
  const parsed = parseClientImportRequest(input);
  await assertCanImportCatalogClient(parsed.domain);
  const { preview } = await buildClientPreviewPlan(parsed);
  return preview;
}

/** Cloud Function erişilemediğinde `previewDigest` doğrulayıp 400'lü atomik `writeBatch` ile yazar. */
export async function fallbackCommitCatalogImportBatch(
  input: CommitCatalogImportBatchInput
): Promise<CommitCatalogImportBatchResult> {
  const parsed = parseClientImportRequest(input);
  const actor = await assertCanImportCatalogClient(parsed.domain);
  const { plans, preview } = await buildClientPreviewPlan(parsed);

  if (parsed.expectedPreviewDigest && parsed.expectedPreviewDigest !== preview.previewDigest) {
    throw new AppError(
      'PREVIEW_DIGEST_MISMATCH',
      'Önizlemeden sonra katalog verisi değişmiş; lütfen yeniden önizleme alın.',
      'warning'
    );
  }

  const collectionResults: CommitCatalogImportBatchCollectionResultDto[] = [];

  for (const plan of plans) {
    const work = [
      ...plan.diff.createItems.map((record) => ({ record, isCreate: true })),
      ...plan.diff.updateItems.map((record) => ({ record, isCreate: false })),
    ];
    let written = 0;
    let batchCount = 0;

    for (let i = 0; i < work.length; i += MAX_CATALOG_WRITE_BATCH_SIZE) {
      const chunk = work.slice(i, i + MAX_CATALOG_WRITE_BATCH_SIZE);
      const batch = writeBatch(db);
      for (const { record, isCreate } of chunk) {
        const clean = stripUndefinedDeep(record as Record<string, unknown>, {
          replaceNonFiniteNumbersWithNull: true,
        });
        const ragExtras =
          parsed.domain === 'rag'
            ? isCreate
              ? {
                  embeddingStatus: 'pending',
                  embeddingModel: null,
                  embeddingVector: null,
                  vectorRefId: null,
                  embeddingUpdatedAt: null,
                  lastIndexedAt: serverTimestamp(),
                  expiresAt: buildTtlTimestamp(365),
                }
              : {
                  embeddingStatus: 'pending',
                  embeddingUpdatedAt: null,
                  lastIndexedAt: serverTimestamp(),
                  expiresAt: buildTtlTimestamp(365),
                }
            : {};
        const payload = isCreate
          ? {
              ...clean,
              ...ragExtras,
              importSourceLabel: parsed.sourceLabel,
              updatedByUid: actor.actorUid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }
          : {
              ...clean,
              ...ragExtras,
              importSourceLabel: parsed.sourceLabel,
              updatedByUid: actor.actorUid,
              updatedAt: serverTimestamp(),
            };
        batch.set(doc(db, plan.collectionName, record.id), payload, { merge: true });
      }
      await batch.commit();
      written += chunk.length;
      batchCount += 1;
    }

    collectionResults.push({
      collectionName: plan.collectionName,
      created: plan.diff.summary.toCreate,
      updated: plan.diff.summary.toUpdate,
      unchanged: plan.diff.summary.unchanged,
      invalid: plan.diff.summary.invalid,
      written,
      batchCount,
    });
  }

  const totals = collectionResults.reduce(
    (acc, c) => ({
      created: acc.created + c.created,
      updated: acc.updated + c.updated,
      unchanged: acc.unchanged + c.unchanged,
      invalid: acc.invalid + c.invalid,
      written: acc.written + c.written,
    }),
    { created: 0, updated: 0, unchanged: 0, invalid: 0, written: 0 }
  );

  let auditLogId: string | null = null;
  if (totals.written > 0) {
    const primaryTargetCollection = plans[0]?.collectionName ?? CATALOG_IMPORT_COLLECTIONS.curriculumTopics;
    const auditRef = doc(collection(db, CATALOG_IMPORT_COLLECTIONS.auditLogs));
    auditLogId = auditRef.id;
    try {
      await setDoc(auditRef, {
        id: auditRef.id,
        orgId: null,
        action: 'catalog_import_committed',
        actionType: 'catalog_import_committed',
        targetCollection: primaryTargetCollection,
        targetDocId: `${parsed.domain}_${preview.previewDigest}`,
        actorUid: actor.actorUid,
        actorRoleId: actor.actorRoleId,
        performedBy: actor.actorUid,
        domain: parsed.domain,
        sourceLabel: parsed.sourceLabel,
        chunkIndex: parsed.chunkIndex,
        totalChunks: parsed.totalChunks,
        previewDigest: preview.previewDigest,
        totals,
        collections: collectionResults,
        createdAt: serverTimestamp(),
        expiresAt: buildTtlTimestamp(365),
      });
    } catch {
      auditLogId = null;
    }
  }

  return {
    committed: totals.written > 0,
    domain: parsed.domain,
    previewDigest: preview.previewDigest,
    totals,
    collections: collectionResults,
    invalidCount: preview.invalidCount,
    issues: preview.issues,
    auditLogId,
  };
}
