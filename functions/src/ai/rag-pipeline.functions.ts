// FILE: functions/src/ai/rag-pipeline.functions.ts
import { createHash } from 'node:crypto';
import { onCall, HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { isSuperAdminActor } from '../auth/staff-permissions.js';
import { GEMINI_SECRETS } from '../config/server-secrets.js';
import { db } from '../infra/firebase-admin.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';
import {
  callGeminiStructured,
  type GeminiModelName,
  type GeminiTaskKind,
} from './gemini-client.js';
import {
  chunkTextForRag,
  detectPromptInjectionRisk,
  estimateTokenCount,
  sanitizeForRagAndPrompt,
} from './pii-rag-sanitizer.js';
import { recordAiUsageLog } from './ai-quota.service.js';
import { sanitizeOptionalServerModelKey } from './prompt-registry.service.js';

const REGION = 'europe-west1';
const RAG_INDEX_TTL_DAYS = 180;
const SYNC_QUEUE_TTL_DAYS = 14;
const AUDIT_LOG_TTL_DAYS = 365;
const MAX_RETRY_ATTEMPTS = 3;

export const INDEXABLE_RAG_COLLECTIONS = [
  'curriculum_topics',
  'resources_catalog',
  'assessment_templates',
  'announcements',
  'academy_events',
  'provider_profiles',
  'organizations',
  'periodic_reports',
  'exam_analyses',
] as const;

export type IndexableRagCollection = (typeof INDEXABLE_RAG_COLLECTIONS)[number];

type RagEntityType =
  | 'curriculum_topic'
  | 'book'
  | 'assessment_template'
  | 'announcement'
  | 'academy_event'
  | 'provider'
  | 'organization'
  | 'student_report'
  | 'exam_analysis';

type RagVisibilityScope =
  | 'public_global'
  | 'org_internal'
  | 'student_private'
  | 'role_restricted';

interface ExtractedRagSource {
  entityType: RagEntityType;
  visibilityScope: RagVisibilityScope;
  allowedRoles: string[];
  allowedUserIds: string[];
  orgId: string | null;
  studentId: string | null;
  subjectId: string | null;
  city: string | null;
  rawText: string;
}

export interface BuildRagResult {
  sourceCollection: string;
  sourceDocId: string;
  chunksWritten: number;
  chunksSkippedUnchanged: number;
  status: 'indexed' | 'unchanged' | 'deleted_or_missing';
}

function isIndexableCollection(value: string): value is IndexableRagCollection {
  return (INDEXABLE_RAG_COLLECTIONS as readonly string[]).includes(value);
}

function readStringField(
  data: Record<string, unknown>,
  key: string
): string | null {
  const val = data[key];
  if (typeof val === 'string' && val.trim().length > 0) {
    return val.trim();
  }
  return null;
}

function readStringArray(data: Record<string, unknown>, key: string): string[] {
  const val = data[key];
  if (!Array.isArray(val)) {
    return [];
  }
  return val
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim());
}

function computeSha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function normalizeIdPart(segment: string): string {
  return segment.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
}

async function assertSuperAdminCaller(
  request: CallableRequest<unknown>
): Promise<{ uid: string }> {
  const auth = request.auth;
  if (!auth?.uid) {
    throw new HttpsError(
      'unauthenticated',
      'Bu işlem için yönetici oturumu zorunludur.'
    );
  }

  const token = (auth.token ?? {}) as Record<string, unknown>;
  if (await isSuperAdminActor(db, auth.uid, token)) {
    return { uid: auth.uid };
  }

  throw new HttpsError(
    'permission-denied',
    'Bu işlem yalnızca Süper Yönetici (super_admin) yetkisiyle yapılabilir.'
  );
}

function extractRagSourcePayload(
  sourceCollection: IndexableRagCollection,
  data: Record<string, unknown>
): ExtractedRagSource {
  switch (sourceCollection) {
    case 'curriculum_topics': {
      const title = readStringField(data, 'title') ?? '';
      const description = readStringField(data, 'description') ?? '';
      const outcomes = readStringArray(data, 'learningOutcomes').join('; ');
      return {
        entityType: 'curriculum_topic',
        visibilityScope: 'public_global',
        allowedRoles: ['student', 'coach', 'private_tutor', 'counselor', 'parent', 'org_admin', 'super_admin'],
        allowedUserIds: [],
        orgId: null,
        studentId: null,
        subjectId: readStringField(data, 'subjectId'),
        city: null,
        rawText: [
          `Müfredat Konusu: ${title}`,
          description ? `Açıklama: ${description}` : '',
          outcomes ? `Kazanımlar: ${outcomes}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      };
    }

    case 'resources_catalog': {
      const title = readStringField(data, 'title') ?? '';
      const publisher = readStringField(data, 'publisher') ?? '';
      const author = readStringField(data, 'author') ?? '';
      const difficulty = readStringField(data, 'difficultyLevel') ?? '';
      const resourceType = readStringField(data, 'resourceType') ?? '';
      return {
        entityType: 'book',
        visibilityScope: 'public_global',
        allowedRoles: ['student', 'coach', 'private_tutor', 'counselor', 'parent', 'org_admin', 'super_admin'],
        allowedUserIds: [],
        orgId: null,
        studentId: null,
        subjectId: readStringField(data, 'subjectId'),
        city: null,
        rawText: [
          `Kaynak: ${title}`,
          publisher ? `Yayınevi: ${publisher}` : '',
          author ? `Yazar: ${author}` : '',
          resourceType ? `Tür: ${resourceType}` : '',
          difficulty ? `Zorluk: ${difficulty}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      };
    }

    case 'assessment_templates': {
      const title = readStringField(data, 'title') ?? '';
      const category = readStringField(data, 'category') ?? '';
      const description = readStringField(data, 'description') ?? '';
      return {
        entityType: 'assessment_template',
        visibilityScope: 'role_restricted',
        allowedRoles: ['coach', 'counselor', 'org_admin', 'super_admin'],
        allowedUserIds: [],
        orgId: null,
        studentId: null,
        subjectId: null,
        city: null,
        rawText: [
          `Ölçme & Kişilik Envanteri: ${title}`,
          category ? `Kategori: ${category}` : '',
          description ? `Açıklama: ${description}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      };
    }

    case 'announcements': {
      const title = readStringField(data, 'title') ?? '';
      const body = readStringField(data, 'body') ?? '';
      const targetRoles = readStringArray(data, 'targetRoles');
      const orgId = readStringField(data, 'orgId');
      return {
        entityType: 'announcement',
        visibilityScope: orgId ? 'org_internal' : 'public_global',
        allowedRoles:
          targetRoles.length > 0
            ? targetRoles
            : ['student', 'coach', 'parent', 'org_admin', 'super_admin'],
        allowedUserIds: [],
        orgId,
        studentId: null,
        subjectId: null,
        city: null,
        rawText: [`Duyuru: ${title}`, body].filter(Boolean).join('\n'),
      };
    }

    case 'academy_events': {
      const title = readStringField(data, 'title') ?? '';
      const description = readStringField(data, 'description') ?? '';
      const eventType = readStringField(data, 'eventType') ?? '';
      const orgId = readStringField(data, 'orgId');
      return {
        entityType: 'academy_event',
        visibilityScope: orgId ? 'org_internal' : 'public_global',
        allowedRoles: ['student', 'coach', 'parent', 'org_admin', 'super_admin'],
        allowedUserIds: [],
        orgId,
        studentId: null,
        subjectId: null,
        city: readStringField(data, 'city'),
        rawText: [
          `Akademi Etkinliği: ${title}`,
          eventType ? `Tür: ${eventType}` : '',
          description ? `Detay: ${description}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      };
    }

    case 'provider_profiles': {
      const displayName = readStringField(data, 'displayName') ?? '';
      const headline = readStringField(data, 'headline') ?? '';
      const bio = readStringField(data, 'bio') ?? '';
      const specialties = readStringArray(data, 'specialties').join(', ');
      return {
        entityType: 'provider',
        visibilityScope: 'public_global',
        allowedRoles: ['student', 'parent', 'org_admin', 'super_admin'],
        allowedUserIds: [],
        orgId: null,
        studentId: null,
        subjectId: null,
        city: readStringField(data, 'city'),
        rawText: [
          `Eğitimci Profili: ${displayName}`,
          headline ? `Unvan: ${headline}` : '',
          specialties ? `Uzmanlıklar: ${specialties}` : '',
          bio ? `Hakkında: ${bio}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      };
    }

    case 'organizations': {
      const name = readStringField(data, 'name') ?? '';
      const orgType = readStringField(data, 'orgType') ?? '';
      const description = readStringField(data, 'description') ?? '';
      return {
        entityType: 'organization',
        visibilityScope: 'public_global',
        allowedRoles: ['student', 'parent', 'coach', 'org_admin', 'super_admin'],
        allowedUserIds: [],
        orgId: readStringField(data, 'id'),
        studentId: null,
        subjectId: null,
        city: readStringField(data, 'city'),
        rawText: [
          `Kurum: ${name}`,
          orgType ? `Kurum Tipi: ${orgType}` : '',
          description ? `Açıklama: ${description}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      };
    }

    case 'periodic_reports': {
      const title = readStringField(data, 'periodLabel') ?? readStringField(data, 'periodType') ?? '';
      const coachNotes = readStringField(data, 'coachEvaluationNote') ?? '';
      const aiSummary = readStringField(data, 'aiExecutiveSummary') ?? '';
      const studentId = readStringField(data, 'studentId');
      const coachId = readStringField(data, 'coachId');
      return {
        entityType: 'student_report',
        visibilityScope: 'student_private',
        allowedRoles: ['student', 'coach', 'parent', 'super_admin'],
        allowedUserIds: [studentId, coachId].filter((v): v is string => Boolean(v)),
        orgId: readStringField(data, 'orgId'),
        studentId,
        subjectId: null,
        city: null,
        rawText: [
          `Dönemsel Performans Raporu (${title})`,
          coachNotes ? `Koç Değerlendirmesi: ${coachNotes}` : '',
          aiSummary ? `Özet: ${aiSummary}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      };
    }

    case 'exam_analyses': {
      const studentId = readStringField(data, 'studentId');
      const coachComment = readStringField(data, 'coachComment') ?? '';
      const aiSummary = readStringField(data, 'aiSummary') ?? '';
      const rootCauses = readStringArray(data, 'rootCauses').join(', ');
      return {
        entityType: 'exam_analysis',
        visibilityScope: 'student_private',
        allowedRoles: ['student', 'coach', 'parent', 'super_admin'],
        allowedUserIds: studentId ? [studentId] : [],
        orgId: readStringField(data, 'orgId'),
        studentId,
        subjectId: readStringField(data, 'subjectId'),
        city: null,
        rawText: [
          'Deneme Sınavı Kök Neden Analizi',
          rootCauses ? `Kök Nedenler: ${rootCauses}` : '',
          coachComment ? `Koç Notu: ${coachComment}` : '',
          aiSummary ? `Analiz Özeti: ${aiSummary}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      };
    }
  }
}

/**
 * Transforms a single Firestore source document into PII-cleaned, SHA-256 deduplicated
 * RAG chunks inside locked collection `ai_knowledge_index`.
 */
export async function buildRagDocumentFromSource(
  firestore: Firestore,
  sourceCollection: string,
  sourceDocId: string
): Promise<BuildRagResult> {
  if (!isIndexableCollection(sourceCollection)) {
    throw new HttpsError(
      'invalid-argument',
      `Desteklenmeyen RAG kaynak koleksiyonu: ${sourceCollection}`
    );
  }

  const cleanDocId = sourceDocId.trim();
  if (!cleanDocId || cleanDocId.includes('/')) {
    throw new HttpsError(
      'invalid-argument',
      'Geçersiz kaynak doküman kimliği.'
    );
  }

  const sourceSnap = await firestore
    .collection(sourceCollection)
    .doc(cleanDocId)
    .get();

  if (!sourceSnap.exists || sourceSnap.data()?.isDeleted === true) {
    const staleSnap = await firestore
      .collection('ai_knowledge_index')
      .where('sourceCollection', '==', sourceCollection)
      .where('sourceDocId', '==', cleanDocId)
      .limit(50)
      .get();

    if (!staleSnap.empty) {
      const expireBatch = firestore.batch();
      const immediateExpiry = buildTtlTimestamp(1);
      for (const staleDoc of staleSnap.docs) {
        expireBatch.update(staleDoc.ref, {
          structuredSummary: '[ARCHIVED_SOURCE_DELETED]',
          allowedRoles: ['super_admin'],
          allowedUserIds: [],
          visibilityScope: 'role_restricted',
          expiresAt: immediateExpiry,
          lastIndexedAt: FieldValue.serverTimestamp(),
        });
      }
      await expireBatch.commit();
    }

    return {
      sourceCollection,
      sourceDocId: cleanDocId,
      chunksWritten: 0,
      chunksSkippedUnchanged: 0,
      status: 'deleted_or_missing',
    };
  }

  const rawData = (sourceSnap.data() ?? {}) as Record<string, unknown>;
  const extracted = extractRagSourcePayload(sourceCollection, rawData);
  const sanitizedText = sanitizeForRagAndPrompt(extracted.rawText);

  if (!sanitizedText) {
    return {
      sourceCollection,
      sourceDocId: cleanDocId,
      chunksWritten: 0,
      chunksSkippedUnchanged: 0,
      status: 'unchanged',
    };
  }

  const chunks = chunkTextForRag(sanitizedText, {
    maxChars: 1200,
    overlapChars: 150,
  });

  let chunksWritten = 0;
  let chunksSkippedUnchanged = 0;
  const colSlug = normalizeIdPart(sourceCollection);
  const docSlug = normalizeIdPart(cleanDocId);

  for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex += 1) {
    const chunkText = chunks[chunkIndex] ?? '';
    const contentHash = computeSha256(
      `${sourceCollection}|${cleanDocId}|${chunkIndex}|${chunkText}`
    );
    const indexDocId = `${colSlug}_${docSlug}_c${chunkIndex}`;
    const indexRef = firestore.collection('ai_knowledge_index').doc(indexDocId);
    const existingSnap = await indexRef.get();

    if (
      existingSnap.exists &&
      existingSnap.data()?.contentHash === contentHash
    ) {
      chunksSkippedUnchanged += 1;
      continue;
    }

    await indexRef.set({
      id: indexDocId,
      sourceCollection,
      sourceDocId: cleanDocId,
      entityType: extracted.entityType,
      entityId: cleanDocId,
      visibilityScope: extracted.visibilityScope,
      allowedRoles: extracted.allowedRoles,
      allowedUserIds: extracted.allowedUserIds,
      orgId: extracted.orgId,
      studentId: extracted.studentId,
      subjectId: extracted.subjectId,
      city: extracted.city,
      chunkIndex,
      structuredSummary: chunkText,
      tokenCount: estimateTokenCount(chunkText),
      contentHash,
      embeddingModel: 'gemini-2.5-flash-summary-v1',
      vectorRefId: null,
      lastIndexedAt: FieldValue.serverTimestamp(),
      expiresAt: buildTtlTimestamp(RAG_INDEX_TTL_DAYS),
    });

    chunksWritten += 1;
  }

  return {
    sourceCollection,
    sourceDocId: cleanDocId,
    chunksWritten,
    chunksSkippedUnchanged,
    status: chunksWritten > 0 ? 'indexed' : 'unchanged',
  };
}

interface ProcessQueueSummary {
  scanned: number;
  completed: number;
  failed: number;
  chunksWritten: number;
  chunksSkippedUnchanged: number;
}

async function processPendingAiSyncQueue(
  firestore: Firestore,
  batchSize = 25
): Promise<ProcessQueueSummary> {
  const safeLimit = Math.max(1, Math.min(50, Math.round(batchSize)));
  const pendingSnap = await firestore
    .collection('ai_sync_queue')
    .where('status', '==', 'pending')
    .orderBy('createdAt', 'asc')
    .limit(safeLimit)
    .get();

  const summary: ProcessQueueSummary = {
    scanned: pendingSnap.size,
    completed: 0,
    failed: 0,
    chunksWritten: 0,
    chunksSkippedUnchanged: 0,
  };

  for (const queueDoc of pendingSnap.docs) {
    const data = queueDoc.data();
    const sourceCollection =
      typeof data.sourceCollection === 'string' ? data.sourceCollection : '';
    const sourceDocId =
      typeof data.sourceDocId === 'string' ? data.sourceDocId : '';
    const retryCount =
      typeof data.retryCount === 'number' ? data.retryCount : 0;
    const existingPayload =
      data.payload && typeof data.payload === 'object'
        ? (data.payload as Record<string, unknown>)
        : {};

    await queueDoc.ref.update({
      status: 'processing',
    });

    try {
      const result = await buildRagDocumentFromSource(
        firestore,
        sourceCollection,
        sourceDocId
      );

      await queueDoc.ref.update({
        status: 'completed',
        processedAt: FieldValue.serverTimestamp(),
        payload: {
          ...existingPayload,
          lastResult: result.status,
          chunksWritten: result.chunksWritten,
          chunksSkippedUnchanged: result.chunksSkippedUnchanged,
          lastError: null,
        },
      });

      summary.completed += 1;
      summary.chunksWritten += result.chunksWritten;
      summary.chunksSkippedUnchanged += result.chunksSkippedUnchanged;
    } catch (error) {
      const nextRetry = retryCount + 1;
      const nextStatus = nextRetry >= MAX_RETRY_ATTEMPTS ? 'failed' : 'pending';
      const safeErrorMsg = sanitizeForRagAndPrompt(
        error instanceof Error ? error.message : 'RAG senkronizasyon hatası'
      ).slice(0, 400);

      await queueDoc.ref.update({
        status: nextStatus,
        retryCount: nextRetry,
        processedAt: FieldValue.serverTimestamp(),
        payload: {
          ...existingPayload,
          lastError: safeErrorMsg,
        },
      });

      await firestore.collection('error_logs').add({
        source: 'cloud_function',
        severity: nextStatus === 'failed' ? 'error' : 'warning',
        userId: null,
        routePath: 'functions/ai/rag-pipeline',
        errorCode: 'RAG_SYNC_QUEUE_ERROR',
        message: safeErrorMsg,
        stackTrace: null,
        metadata: {
          queueId: queueDoc.id,
          sourceCollection,
          sourceDocId,
          retryCount: nextRetry,
        },
        status: 'open',
        createdAt: FieldValue.serverTimestamp(),
        expiresAt: buildTtlTimestamp(30),
      });

      summary.failed += 1;
    }
  }

  return summary;
}

export const processAiSyncQueueScheduled = onSchedule(
  {
    schedule: 'every 15 minutes',
    region: REGION,
    timeZone: 'Europe/Istanbul',
    memory: '256MiB',
    secrets: GEMINI_SECRETS,
  },
  async () => {
    await processPendingAiSyncQueue(db, 30);
  }
);

export const runAiSyncQueueNow = onCall(
  { region: REGION, secrets: GEMINI_SECRETS },
  async (request) => {
    const actor = await assertSuperAdminCaller(request);
    const payload = (request.data ?? {}) as { maxBatch?: unknown };
    const maxBatch =
      typeof payload.maxBatch === 'number' && Number.isFinite(payload.maxBatch)
        ? payload.maxBatch
        : 25;

    const summary = await processPendingAiSyncQueue(db, maxBatch);

    await db.collection('audit_logs').add({
      orgId: null,
      performedBy: actor.uid,
      actionType: 'update',
      targetCollection: 'ai_sync_queue',
      targetDocId: 'batch_run',
      changesDiff: {
        scanned: { before: null, after: summary.scanned },
        completed: { before: null, after: summary.completed },
        failed: { before: null, after: summary.failed },
      },
      createdAt: FieldValue.serverTimestamp(),
      expiresAt: buildTtlTimestamp(AUDIT_LOG_TTL_DAYS),
    });

    return summary;
  }
);

export const retryAiSyncQueueItem = onCall(
  { region: REGION, secrets: GEMINI_SECRETS },
  async (request) => {
    const actor = await assertSuperAdminCaller(request);
    const payload = (request.data ?? {}) as { queueId?: unknown };
    const queueId =
      typeof payload.queueId === 'string' ? payload.queueId.trim() : '';

    if (!queueId || queueId.includes('/')) {
      throw new HttpsError(
        'invalid-argument',
        'Geçerli bir kuyruk kaydı ID bilgisi zorunludur.'
      );
    }

    const queueRef = db.collection('ai_sync_queue').doc(queueId);
    const queueSnap = await queueRef.get();
    if (!queueSnap.exists) {
      throw new HttpsError('not-found', 'Kuyruk kaydı bulunamadı.');
    }

    const data = queueSnap.data() ?? {};
    const sourceCollection =
      typeof data.sourceCollection === 'string' ? data.sourceCollection : '';
    const sourceDocId =
      typeof data.sourceDocId === 'string' ? data.sourceDocId : '';
    const existingPayload =
      data.payload && typeof data.payload === 'object'
        ? (data.payload as Record<string, unknown>)
        : {};

    await queueRef.update({
      status: 'processing',
      retryCount: 0,
    });

    try {
      const result = await buildRagDocumentFromSource(
        db,
        sourceCollection,
        sourceDocId
      );

      await queueRef.update({
        status: 'completed',
        processedAt: FieldValue.serverTimestamp(),
        payload: {
          ...existingPayload,
          lastResult: result.status,
          chunksWritten: result.chunksWritten,
          chunksSkippedUnchanged: result.chunksSkippedUnchanged,
          lastError: null,
          retriedBy: actor.uid,
        },
      });

      return {
        queueId,
        status: 'completed' as const,
        result,
      };
    } catch (error) {
      const safeErrorMsg = sanitizeForRagAndPrompt(
        error instanceof Error ? error.message : 'Tekrar deneme hatası'
      ).slice(0, 400);

      await queueRef.update({
        status: 'failed',
        retryCount: MAX_RETRY_ATTEMPTS,
        processedAt: FieldValue.serverTimestamp(),
        payload: {
          ...existingPayload,
          lastError: safeErrorMsg,
          retriedBy: actor.uid,
        },
      });

      throw new HttpsError('internal', safeErrorMsg);
    }
  }
);

export const enqueueManualRagReindex = onCall(
  { region: REGION },
  async (request) => {
    const actor = await assertSuperAdminCaller(request);
    const payload = (request.data ?? {}) as {
      sourceCollection?: unknown;
      limit?: unknown;
    };

    const sourceCollection =
      typeof payload.sourceCollection === 'string'
        ? payload.sourceCollection.trim()
        : '';

    if (!isIndexableCollection(sourceCollection)) {
      throw new HttpsError(
        'invalid-argument',
        'Seçilen koleksiyon RAG indeksleme beyaz listesinde yer almıyor.'
      );
    }

    const requestedLimit =
      typeof payload.limit === 'number' && Number.isFinite(payload.limit)
        ? Math.max(1, Math.min(100, Math.round(payload.limit)))
        : 50;

    const sourceSnap = await db
      .collection(sourceCollection)
      .limit(requestedLimit)
      .get();

    const nowTs = FieldValue.serverTimestamp();
    const expiresAt = buildTtlTimestamp(SYNC_QUEUE_TTL_DAYS);
    let enqueuedCount = 0;

    const batch = db.batch();
    for (const sourceDoc of sourceSnap.docs) {
      if (sourceDoc.data()?.isDeleted === true) {
        continue;
      }
      const queueId = `reindex_${normalizeIdPart(sourceCollection)}_${normalizeIdPart(sourceDoc.id)}`;
      const queueRef = db.collection('ai_sync_queue').doc(queueId);

      batch.set(queueRef, {
        id: queueId,
        eventType: 'manual_reindex',
        sourceCollection,
        sourceDocId: sourceDoc.id,
        payload: {
          requestedBy: actor.uid,
          source: 'admin_ai_rag_panel',
        },
        status: 'pending',
        retryCount: 0,
        createdAt: nowTs,
        processedAt: null,
        expiresAt,
      });
      enqueuedCount += 1;
    }

    if (enqueuedCount > 0) {
      await batch.commit();
    }

    await db.collection('audit_logs').add({
      orgId: null,
      performedBy: actor.uid,
      actionType: 'create',
      targetCollection: 'ai_sync_queue',
      targetDocId: `manual_reindex_${sourceCollection}`,
      changesDiff: {
        sourceCollection: { before: null, after: sourceCollection },
        enqueuedCount: { before: 0, after: enqueuedCount },
      },
      createdAt: FieldValue.serverTimestamp(),
      expiresAt: buildTtlTimestamp(AUDIT_LOG_TTL_DAYS),
    });

    return {
      sourceCollection,
      enqueuedCount,
    };
  }
);

export const testGeminiPromptAdmin = onCall(
  {
    region: REGION,
    secrets: GEMINI_SECRETS,
  },
  async (request) => {
    const actor = await assertSuperAdminCaller(request);
    const data = (request.data ?? {}) as {
      taskKind?: unknown;
      modelOverride?: unknown;
      fallbackModelOverride?: unknown;
      userPrompt?: unknown;
      systemInstruction?: unknown;
      maxOutputTokens?: unknown;
      temperature?: unknown;
    };

    const allowedTasks: readonly GeminiTaskKind[] = [
      'fast_chat',
      'rag_summary',
      'vision_solve',
      'deep_analysis',
    ];
    const taskKind: GeminiTaskKind =
      typeof data.taskKind === 'string' &&
      (allowedTasks as readonly string[]).includes(data.taskKind)
        ? (data.taskKind as GeminiTaskKind)
        : 'fast_chat';

    const modelOverride: GeminiModelName | null =
      sanitizeOptionalServerModelKey(data.modelOverride);
    const fallbackModelOverride: GeminiModelName | null =
      sanitizeOptionalServerModelKey(data.fallbackModelOverride);

    const rawPrompt =
      typeof data.userPrompt === 'string' ? data.userPrompt.trim() : '';

    if (!rawPrompt || rawPrompt.length > 4000) {
      throw new HttpsError(
        'invalid-argument',
        'Test istemi 1 ile 4000 karakter arasında olmalıdır.'
      );
    }

    const injectionCheck = detectPromptInjectionRisk(rawPrompt);

    let effectiveSystemInstruction =
      typeof data.systemInstruction === 'string'
        ? data.systemInstruction.trim()
        : '';

    let effectiveMaxTokens =
      typeof data.maxOutputTokens === 'number' &&
      Number.isFinite(data.maxOutputTokens)
        ? Math.max(128, Math.min(8192, Math.round(data.maxOutputTokens)))
        : 1024;

    if (!effectiveSystemInstruction) {
      const settingsSnap = await db
        .collection('system_settings')
        .doc('system')
        .get();
      const cfg = (settingsSnap.data()?.config ?? {}) as Record<string, unknown>;
      const aiPolicy =
        cfg.aiPolicy && typeof cfg.aiPolicy === 'object'
          ? (cfg.aiPolicy as Record<string, unknown>)
          : {};
      if (typeof aiPolicy.pedagogicalSystemInstruction === 'string') {
        effectiveSystemInstruction = aiPolicy.pedagogicalSystemInstruction;
      }
      if (
        typeof aiPolicy.maxOutputTokens === 'number' &&
        typeof data.maxOutputTokens !== 'number'
      ) {
        effectiveMaxTokens = Math.max(
          128,
          Math.min(8192, Math.round(aiPolicy.maxOutputTokens))
        );
      }
    }

    const temperature =
      typeof data.temperature === 'number' && Number.isFinite(data.temperature)
        ? Math.max(0, Math.min(1.5, data.temperature))
        : 0.4;

    try {
      const result = await callGeminiStructured({
        taskKind,
        modelOverride,
        fallbackModelOverride,
        userPrompt: rawPrompt,
        systemInstruction: effectiveSystemInstruction || undefined,
        maxOutputTokens: effectiveMaxTokens,
        temperature,
        actorUserId: actor.uid,
        routeContext: '/yonetici/yapay-zeka',
      });

      await recordAiUsageLog(db, {
        userId: actor.uid,
        orgId: null,
        featureKey: `admin_prompt_test:${taskKind}`,
        modelUsed: result.modelUsed,
        promptTokens: result.tokenUsage.promptTokens,
        completionTokens: result.tokenUsage.completionTokens,
        totalTokens: result.tokenUsage.totalTokens,
        latencyMs: result.latencyMs,
        status: 'success',
        providerMode: result.providerMode,
        summaryText: result.text.slice(0, 200),
      });

      return {
        ...result,
        injectionCheck,
      };
    } catch (error) {
      const errModel: GeminiModelName =
        modelOverride ??
        (taskKind === 'deep_analysis' ? 'gemini-2.5-pro' : 'gemini-2.5-flash');
      const errCode =
        error instanceof HttpsError ? error.code : 'internal';
      await recordAiUsageLog(db, {
        userId: actor.uid,
        orgId: null,
        featureKey: `admin_prompt_test:${taskKind}`,
        modelUsed: errModel,
        promptTokens: estimateTokenCount(rawPrompt),
        completionTokens: 0,
        totalTokens: estimateTokenCount(rawPrompt),
        latencyMs: 0,
        status: 'error',
        providerMode: 'live',
        errorCode: errCode,
        summaryText:
          error instanceof Error ? error.message.slice(0, 200) : 'AI Test Hatası',
      });
      throw error;
    }
  }
);
