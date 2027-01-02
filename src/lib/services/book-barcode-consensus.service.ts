// FILE: src/lib/services/book-barcode-consensus.service.ts
import {
  Timestamp,
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  type DocumentData,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import type { ResourceType } from '@/lib/types/constants';
import type { ResourceCatalogDoc, StudentBookDoc } from '@/lib/types/domains/library';
import {
  BOOK_QUESTION_CONSENSUS_THRESHOLD,
  buildCanonicalBarcodeResourceId,
  computeNextTopicConsensusState,
  isValidBookBarcode,
  normalizeBookBarcode,
  sanitizeTopicQuestionCount,
  type TopicQuestionMetaMap,
  type TopicQuestionProposalsMap,
} from '@/lib/utils/book-question-consensus';
import { auditService } from './audit.service';
import { invalidateDynamicCatalogCache } from './dynamic-catalog.service';
import { AppError, errorService } from './error.service';
import { findCatalogResourceByIsbn } from './student-books.service';
import type { StudentActiveBookOption } from './weekly-program.service';

const ALLOWED_COMMUNITY_BOOK_TYPES = new Set<ResourceType>([
  'question_bank',
  'topic_book',
  'mock_exam',
  'ebook_pdf',
  'past_exam',
]);

export interface BarcodeLookupResult {
  normalizedIsbn: string;
  isValid: boolean;
  resource: ResourceCatalogDoc | null;
}

export interface SubmitCommunityBarcodeBookInput {
  actorUid: string;
  isbn: string;
  title: string;
  publisher?: string | null;
  resourceType?: ResourceType;
  levelId?: string | null;
  subjectId?: string | null;
  subjectTitle?: string | null;
}

export interface SubmitCommunityBarcodeBookResult {
  resource: ResourceCatalogDoc;
  alreadyExisted: boolean;
}

export interface VoteBookTopicQuestionCountInput {
  catalogId: string;
  topicId: string;
  actorUid: string;
  proposedCount: number;
}

export interface VoteBookTopicQuestionCountResult {
  lockedByAdmin: boolean;
  reachedConsensus: boolean;
  appliedCount: number;
  agreementCount: number;
  resource: ResourceCatalogDoc;
}

export interface AdminConfirmTopicQuestionCountInput {
  catalogId: string;
  topicId: string;
  confirmedCount: number;
  adminUid: string;
}

function trimOrNull(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const s = val.trim();
  return s.length > 0 ? s : null;
}

function parseTopicCountsMap(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const cleanKey = k.trim();
    const num = sanitizeTopicQuestionCount(v);
    if (cleanKey && num !== null) {
      result[cleanKey] = num;
    }
  }
  return result;
}

function parseProposalsMap(raw: unknown): TopicQuestionProposalsMap {
  if (!raw || typeof raw !== 'object') return {};
  const result: TopicQuestionProposalsMap = {};
  for (const [topicId, votesRaw] of Object.entries(raw as Record<string, unknown>)) {
    if (!topicId.trim() || !votesRaw || typeof votesRaw !== 'object') continue;
    const topicVotes: Record<string, number> = {};
    for (const [uid, rawCount] of Object.entries(votesRaw as Record<string, unknown>)) {
      const count = sanitizeTopicQuestionCount(rawCount);
      if (uid.trim() && count !== null) {
        topicVotes[uid.trim()] = count;
      }
    }
    if (Object.keys(topicVotes).length > 0) {
      result[topicId.trim()] = topicVotes;
    }
  }
  return result;
}

function parseMetaMap(raw: unknown): TopicQuestionMetaMap {
  if (!raw || typeof raw !== 'object') return {};
  const result: TopicQuestionMetaMap = {};
  for (const [topicId, entryRaw] of Object.entries(raw as Record<string, unknown>)) {
    if (!topicId.trim() || !entryRaw || typeof entryRaw !== 'object') continue;
    const e = entryRaw as Record<string, unknown>;
    const status =
      e.status === 'admin_verified' ||
      e.status === 'consensus_verified' ||
      e.status === 'pending'
        ? e.status
        : 'pending';
    const confirmedCount = sanitizeTopicQuestionCount(e.confirmedCount) ?? 0;
    const agreementCount =
      typeof e.agreementCount === 'number' && Number.isFinite(e.agreementCount)
        ? Math.max(0, Math.round(e.agreementCount))
        : 0;
    result[topicId.trim()] = {
      status,
      confirmedCount,
      agreementCount,
      updatedByUid: trimOrNull(e.updatedByUid),
      updatedAtMs:
        typeof e.updatedAtMs === 'number' && Number.isFinite(e.updatedAtMs)
          ? e.updatedAtMs
          : undefined,
    };
  }
  return result;
}

function hydrateResourceDoc(id: string, data: DocumentData): ResourceCatalogDoc {
  const coveredTopicIds = Array.isArray(data.coveredTopicIds)
    ? data.coveredTopicIds.map(String).filter(Boolean)
    : [];
  return {
    ...(data as ResourceCatalogDoc),
    id: trimOrNull(data.id) ?? id,
    publisherOrgId: trimOrNull(data.publisherOrgId),
    isbn: trimOrNull(data.isbn),
    title: trimOrNull(data.title) ?? id,
    publisher: trimOrNull(data.publisher),
    resourceType: (data.resourceType as ResourceType) ?? 'question_bank',
    levelId: trimOrNull(data.levelId),
    subjectId: trimOrNull(data.subjectId),
    subjectTitle: trimOrNull(data.subjectTitle),
    difficulty: data.difficulty ?? null,
    coveredTopicIds,
    topicQuestionCounts: parseTopicCountsMap(data.topicQuestionCounts),
    topicQuestionProposals: parseProposalsMap(data.topicQuestionProposals),
    topicQuestionMeta: parseMetaMap(data.topicQuestionMeta),
    videos: Array.isArray(data.videos) ? data.videos : [],
    digitalFileUrl: trimOrNull(data.digitalFileUrl),
    coverImageUrl: trimOrNull(data.coverImageUrl),
    verificationStatus:
      data.verificationStatus === 'verified' ||
      data.verificationStatus === 'rejected' ||
      data.verificationStatus === 'pending'
        ? data.verificationStatus
        : 'pending',
    isDefault: Boolean(data.isDefault),
    isDeleted: Boolean(data.isDeleted),
    submittedByUid: trimOrNull(data.submittedByUid),
    updatedAt: data.updatedAt ?? Timestamp.now(),
  };
}

/**
 * Verilen barkod/ISBN için önce deterministik ortak katalog dokümanını (`book_isbn_{cleanIsbn}`),
 * ardından legacy yayıncı kayıtlarını sorgular.
 */
export async function lookupBookByBarcode(
  rawBarcode: string
): Promise<BarcodeLookupResult> {
  const normalizedIsbn = normalizeBookBarcode(rawBarcode);
  const isValid = isValidBookBarcode(normalizedIsbn);
  if (!isValid) {
    return { normalizedIsbn, isValid: false, resource: null };
  }

  try {
    const canonicalId = buildCanonicalBarcodeResourceId(normalizedIsbn);
    const directSnap = await getDoc(doc(db, 'resources_catalog', canonicalId));
    if (directSnap.exists()) {
      const data = directSnap.data();
      if (data.isDeleted !== true) {
        return {
          normalizedIsbn,
          isValid: true,
          resource: hydrateResourceDoc(directSnap.id, data),
        };
      }
    }

    const queried = await findCatalogResourceByIsbn(normalizedIsbn);
    if (queried && !queried.isDeleted) {
      return {
        normalizedIsbn,
        isValid: true,
        resource: queried,
      };
    }

    return { normalizedIsbn, isValid: true, resource: null };
  } catch (error) {
    void errorService.capture(error, {
      source: 'client',
      collection: 'resources_catalog',
      docId: buildCanonicalBarcodeResourceId(normalizedIsbn),
      operation: 'lookupBookByBarcode',
    });
    return { normalizedIsbn, isValid: true, resource: null };
  }
}

/**
 * Barkodlu yeni bir kitabı ortak `resources_catalog` havuzuna `pending` olarak ekler.
 * Aynı barkod zaten varsa mükerrer kayıt açmaz; mevcut ortak kitabı döndürür.
 */
export async function submitCommunityBarcodeBook(
  input: SubmitCommunityBarcodeBookInput
): Promise<SubmitCommunityBarcodeBookResult> {
  const cleanUid = input.actorUid.trim();
  const normalizedIsbn = normalizeBookBarcode(input.isbn);
  const cleanTitle = input.title.trim();

  if (!cleanUid) {
    throw new AppError('AUTH_REQUIRED', 'Kitap eklemek için oturum açmalısınız.');
  }
  if (!isValidBookBarcode(normalizedIsbn)) {
    throw new AppError(
      'VALIDATION_ERROR',
      'Geçerli bir 10 veya 13 haneli kitap barkodu (ISBN) girmelisiniz.'
    );
  }
  if (cleanTitle.length < 2) {
    throw new AppError('VALIDATION_ERROR', 'Kitap adı en az 2 karakter olmalıdır.');
  }

  const existing = await lookupBookByBarcode(normalizedIsbn);
  if (existing.resource) {
    return { resource: existing.resource, alreadyExisted: true };
  }

  const resourceType: ResourceType =
    input.resourceType && ALLOWED_COMMUNITY_BOOK_TYPES.has(input.resourceType)
      ? input.resourceType
      : 'question_bank';

  const canonicalId = buildCanonicalBarcodeResourceId(normalizedIsbn);
  const docRef = doc(db, 'resources_catalog', canonicalId);
  const cleanPublisher = trimOrNull(input.publisher);

  const payload = {
    id: canonicalId,
    publisherOrgId: null,
    isbn: normalizedIsbn,
    title: cleanTitle.slice(0, 220),
    publisher: cleanPublisher ? cleanPublisher.slice(0, 120) : null,
    resourceType,
    levelId: trimOrNull(input.levelId),
    subjectId: trimOrNull(input.subjectId),
    subjectTitle: trimOrNull(input.subjectTitle),
    difficulty: null,
    coveredTopicIds: [] as string[],
    topicQuestionCounts: {} as Record<string, number>,
    topicQuestionProposals: {} as TopicQuestionProposalsMap,
    topicQuestionMeta: {} as TopicQuestionMetaMap,
    videos: [],
    digitalFileUrl: null,
    coverImageUrl: null,
    verificationStatus: 'pending' as const,
    isDefault: false,
    submittedByUid: cleanUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    isDeleted: false,
  };

  try {
    await setDoc(docRef, payload);
    invalidateDynamicCatalogCache();

    const savedSnap = await getDoc(docRef);
    const hydrated = savedSnap.exists()
      ? hydrateResourceDoc(savedSnap.id, savedSnap.data())
      : hydrateResourceDoc(canonicalId, { ...payload, updatedAt: Timestamp.now() });

    return { resource: hydrated, alreadyExisted: false };
  } catch (error) {
    void errorService.capture(error, {
      source: 'client',
      collection: 'resources_catalog',
      docId: canonicalId,
      operation: 'submitCommunityBarcodeBook',
    });
    throw new AppError(
      'WRITE_FAILED',
      'Barkodlu kitap ortak kataloğa kaydedilemedi. Lütfen tekrar deneyin.'
    );
  }
}

/**
 * Bir barkodlu kitabın belirli bir konusundaki toplam soru sayısı için kullanıcı oyunu
 * atomik Firestore Transaction içinde kaydeder. 3 farklı kullanıcı aynı sayıda buluşursa
 * konu otomatik olarak `consensus_verified` durumuna yükseltilir.
 */
export async function voteBookTopicQuestionCount(
  input: VoteBookTopicQuestionCountInput
): Promise<VoteBookTopicQuestionCountResult> {
  const cleanCatalogId = input.catalogId.trim();
  const cleanTopicId = input.topicId.trim();
  const cleanUid = input.actorUid.trim();
  const sanitizedCount = sanitizeTopicQuestionCount(input.proposedCount);

  if (!cleanCatalogId || !cleanTopicId || !cleanUid || sanitizedCount === null) {
    throw new AppError(
      'VALIDATION_ERROR',
      'Konu soru sayısı 1 ile 5000 arasında geçerli bir tam sayı olmalıdır.'
    );
  }

  const docRef = doc(db, 'resources_catalog', cleanCatalogId);

  try {
    const result = await runTransaction(db, async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists()) {
        throw new AppError('NOT_FOUND', 'Ortak katalog kitabı bulunamadı.');
      }
      const data = snap.data();
      if (data.isDeleted === true) {
        throw new AppError('NOT_FOUND', 'Bu kitap kaydı artık aktif değil.');
      }

      const currentCounts = parseTopicCountsMap(data.topicQuestionCounts);
      const currentCovered = Array.isArray(data.coveredTopicIds)
        ? data.coveredTopicIds.map(String).filter(Boolean)
        : [];
      const currentProposals = parseProposalsMap(data.topicQuestionProposals);
      const currentMeta = parseMetaMap(data.topicQuestionMeta);

      const next = computeNextTopicConsensusState({
        currentCounts,
        currentCoveredTopicIds: currentCovered,
        currentProposals,
        currentMeta,
        topicId: cleanTopicId,
        voterUid: cleanUid,
        proposedCount: sanitizedCount,
        nowMs: Date.now(),
      });

      if (!next.lockedByAdmin) {
        tx.update(docRef, {
          topicQuestionCounts: next.nextCounts,
          coveredTopicIds: next.nextCoveredTopicIds,
          topicQuestionProposals: next.nextProposals,
          topicQuestionMeta: next.nextMeta,
          updatedAt: serverTimestamp(),
        });
      }

      const hydrated = hydrateResourceDoc(snap.id, {
        ...data,
        topicQuestionCounts: next.nextCounts,
        coveredTopicIds: next.nextCoveredTopicIds,
        topicQuestionProposals: next.nextProposals,
        topicQuestionMeta: next.nextMeta,
        updatedAt: Timestamp.now(),
      });

      return {
        lockedByAdmin: next.lockedByAdmin,
        reachedConsensus: next.reachedConsensus,
        appliedCount: next.appliedCount,
        agreementCount: next.agreementCount,
        resource: hydrated,
      };
    });

    invalidateDynamicCatalogCache();
    return result;
  } catch (error) {
    if (error instanceof AppError) throw error;
    void errorService.capture(error, {
      source: 'client',
      collection: 'resources_catalog',
      docId: cleanCatalogId,
      operation: 'voteBookTopicQuestionCount',
    });
    throw new AppError(
      'WRITE_FAILED',
      'Konu soru sayısı önerisi kaydedilemedi. Lütfen tekrar deneyin.'
    );
  }
}

/**
 * HQ Admin'in bir kitabın konu soru sayısını kesin olarak onaylayıp kilitlemesini sağlar.
 */
export async function adminConfirmBookTopicQuestionCount(
  input: AdminConfirmTopicQuestionCountInput
): Promise<ResourceCatalogDoc> {
  const cleanCatalogId = input.catalogId.trim();
  const cleanTopicId = input.topicId.trim();
  const cleanAdminUid = input.adminUid.trim();
  const sanitizedCount = sanitizeTopicQuestionCount(input.confirmedCount);

  if (!cleanCatalogId || !cleanTopicId || !cleanAdminUid || sanitizedCount === null) {
    throw new AppError(
      'VALIDATION_ERROR',
      'Geçerli bir konu ve 1-5000 aralığında soru sayısı girilmelidir.'
    );
  }

  const docRef = doc(db, 'resources_catalog', cleanCatalogId);

  try {
    let previousCount: number | null = null;
    const updatedResource = await runTransaction(db, async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists()) {
        throw new AppError('NOT_FOUND', 'Kaynak kaydı bulunamadı.');
      }
      const data = snap.data();
      const nextCounts = parseTopicCountsMap(data.topicQuestionCounts);
      previousCount = nextCounts[cleanTopicId] ?? null;
      nextCounts[cleanTopicId] = sanitizedCount;

      const nextCovered = Array.from(
        new Set([
          ...(Array.isArray(data.coveredTopicIds)
            ? data.coveredTopicIds.map(String).filter(Boolean)
            : []),
          cleanTopicId,
        ])
      );

      const nextMeta = parseMetaMap(data.topicQuestionMeta);
      nextMeta[cleanTopicId] = {
        status: 'admin_verified',
        confirmedCount: sanitizedCount,
        agreementCount: Math.max(
          BOOK_QUESTION_CONSENSUS_THRESHOLD,
          nextMeta[cleanTopicId]?.agreementCount ?? BOOK_QUESTION_CONSENSUS_THRESHOLD
        ),
        updatedByUid: cleanAdminUid,
        updatedAtMs: Date.now(),
      };

      tx.update(docRef, {
        topicQuestionCounts: nextCounts,
        coveredTopicIds: nextCovered,
        topicQuestionMeta: nextMeta,
        updatedAt: serverTimestamp(),
      });

      return hydrateResourceDoc(snap.id, {
        ...data,
        topicQuestionCounts: nextCounts,
        coveredTopicIds: nextCovered,
        topicQuestionMeta: nextMeta,
        updatedAt: Timestamp.now(),
      });
    });

    invalidateDynamicCatalogCache();

    await auditService.record({
      orgId: null,
      performedBy: cleanAdminUid,
      actionType: 'update',
      targetCollection: 'resources_catalog',
      targetDocId: cleanCatalogId,
      changesDiff: {
        [`topicQuestionCounts.${cleanTopicId}`]: {
          from: previousCount,
          to: sanitizedCount,
          before: previousCount,
          after: sanitizedCount,
        },
      },
    });

    return updatedResource;
  } catch (error) {
    if (error instanceof AppError) throw error;
    void errorService.capture(error, {
      source: 'client',
      collection: 'resources_catalog',
      docId: cleanCatalogId,
      operation: 'adminConfirmBookTopicQuestionCount',
    });
    throw new AppError('WRITE_FAILED', 'Konu soru sayısı yönetici tarafından kilitlenemedi.');
  }
}

/** `student_books` + `resources_catalog` çiftini haftalık program kitap seçeneğine dönüştürür. */
export function toStudentActiveBookOption(
  studentBook: StudentBookDoc,
  resource: ResourceCatalogDoc | null,
  fallback?: {
    subjectId?: string | null;
    subjectTitle?: string | null;
    publisher?: string | null;
  }
): StudentActiveBookOption {
  return {
    id: studentBook.id,
    title: resource?.title ?? studentBook.resourceId,
    subjectId: resource?.subjectId ?? fallback?.subjectId ?? null,
    subjectTitle: resource?.subjectTitle ?? fallback?.subjectTitle ?? null,
    publisher: resource?.publisher ?? fallback?.publisher ?? null,
    progressPercent: Math.min(100, Math.max(0, Math.round(studentBook.completionPercentage ?? 0))),
    resourceId: resource?.id ?? studentBook.resourceId,
    resourceType: resource?.resourceType ?? 'question_bank',
    isbn: resource?.isbn ?? null,
    levelId: resource?.levelId ?? null,
    verificationStatus: resource?.verificationStatus ?? null,
    topicQuestionCounts: resource?.topicQuestionCounts ?? {},
    topicQuestionProposals: resource?.topicQuestionProposals ?? {},
    topicQuestionMeta: resource?.topicQuestionMeta ?? {},
    solvedCountsByTopic: studentBook.solvedCountsByTopic ?? {},
    completedTopicIds: studentBook.completedTopicIds ?? [],
  };
}
