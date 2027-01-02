// FILE: src/lib/services/student-books.service.ts
import { Timestamp } from 'firebase/firestore';
import { firestoreService } from '@/lib/services/firestore.service';
import { auditService } from '@/lib/services/audit.service';
import { errorService } from '@/lib/services/error.service';
import type {
  ResourceCatalogDoc,
  StudentBookDoc,
} from '@/lib/types/domains/library';

export interface EnrichedStudentBook {
  book: StudentBookDoc;
  resource: ResourceCatalogDoc | null;
  title: string;
  subjectId: string | null;
  levelId: string | null;
  coverImageUrl: string | null;
  totalQuestions: number;
  solvedQuestions: number;
  completionPercentage: number;
  isCompleted: boolean;
}

export interface AssignCatalogBookToStudentInput {
  studentId: string;
  assignedByProviderId: string | null;
  orgId: string | null;
  resource: ResourceCatalogDoc;
  actorId: string;
}

export interface AssignCustomBookToStudentInput {
  studentId: string;
  assignedByProviderId: string | null;
  orgId: string | null;
  customTitle: string;
  subjectId?: string | null;
  actorId: string;
}

export interface UpdateStudentBookProgressInput {
  bookId: string;
  actorId: string;
  orgId: string | null;
  solvedCountsByTopic: Record<string, number>;
  completedTopicIds: string[];
  watchedVideoIds?: string[];
  topicQuestionCounts?: Record<string, number>;
}

export function buildDeterministicStudentBookId(
  studentId: string,
  resourceId: string
): string {
  return `sbook_${studentId}_${resourceId}`;
}

export function computeBookStatsFromMaps(params: {
  solvedCountsByTopic: Record<string, number>;
  completedTopicIds: readonly string[];
  topicQuestionCounts?: Record<string, number>;
  coveredTopicIds?: readonly string[];
}): {
  solvedQuestions: number;
  totalQuestions: number;
  completionPercentage: number;
} {
  const solvedQuestions = Object.values(params.solvedCountsByTopic).reduce(
    (sum, n) => sum + (typeof n === 'number' && n > 0 ? Math.round(n) : 0),
    0
  );
  const totalQuestions = params.topicQuestionCounts
    ? Object.values(params.topicQuestionCounts).reduce(
        (sum, n) => sum + (typeof n === 'number' && n > 0 ? Math.round(n) : 0),
        0
      )
    : 0;

  const totalTopicCount = Math.max(
    params.coveredTopicIds?.length ?? 0,
    Object.keys(params.solvedCountsByTopic).length,
    params.completedTopicIds.length
  );

  let completionPercentage = 0;
  if (totalQuestions > 0) {
    completionPercentage = Math.min(
      100,
      Math.round((solvedQuestions / totalQuestions) * 100)
    );
  } else if (totalTopicCount > 0) {
    completionPercentage = Math.min(
      100,
      Math.round((params.completedTopicIds.length / totalTopicCount) * 100)
    );
  }

  return {
    solvedQuestions,
    totalQuestions,
    completionPercentage,
  };
}

export function enrichStudentBook(
  book: StudentBookDoc,
  catalogById: ReadonlyMap<string, ResourceCatalogDoc>
): EnrichedStudentBook {
  const resource = catalogById.get(book.resourceId) ?? null;
  const stats = computeBookStatsFromMaps({
    solvedCountsByTopic: book.solvedCountsByTopic ?? {},
    completedTopicIds: book.completedTopicIds ?? [],
    topicQuestionCounts: resource?.topicQuestionCounts,
    coveredTopicIds: resource?.coveredTopicIds,
  });

  const completionPercentage =
    typeof book.completionPercentage === 'number'
      ? Math.min(100, Math.max(0, Math.round(book.completionPercentage)))
      : stats.completionPercentage;

  const fallbackTitle = book.resourceId.startsWith('custom_')
    ? book.resourceId.replace(/^custom_/, '').replace(/_/g, ' ')
    : book.resourceId;

  return {
    book,
    resource,
    title: resource?.title ?? fallbackTitle,
    subjectId: resource?.subjectId ?? null,
    levelId: resource?.levelId ?? null,
    coverImageUrl: resource?.coverImageUrl ?? null,
    totalQuestions: stats.totalQuestions,
    solvedQuestions: stats.solvedQuestions,
    completionPercentage,
    isCompleted: completionPercentage >= 100,
  };
}

export async function listActiveCatalogResources(filters?: {
  levelId?: string;
  subjectId?: string;
  limit?: number;
}): Promise<ResourceCatalogDoc[]> {
  try {
    const page = await firestoreService.getPaginated('resources_catalog', {
      where: [{ field: 'verificationStatus', op: '==', value: 'verified' }],
      limit: filters?.limit ?? 60,
    });
    return page.items.filter((item) => {
      if (item.isDeleted) return false;
      if (filters?.levelId && item.levelId !== filters.levelId) return false;
      if (filters?.subjectId && item.subjectId !== filters.subjectId) {
        return false;
      }
      return true;
    });
  } catch (error) {
    void errorService.capture(error, {
      source: 'client',
      operation: 'listActiveCatalogResources',
    });
    return [];
  }
}

/** `resources_catalog` içinde ISBN alanıyla tekil kitap eşleşmesi arar (tireli ve tiresiz destekli). */
export async function findCatalogResourceByIsbn(
  rawIsbn: string
): Promise<ResourceCatalogDoc | null> {
  const clean = rawIsbn.replace(/[^0-9Xx]/g, '').toUpperCase();
  if (clean.length !== 10 && clean.length !== 13) return null;

  try {
    const directPage = await firestoreService.getPaginated('resources_catalog', {
      where: [{ field: 'isbn', op: '==', value: clean }],
      limit: 5,
    });
    const directMatch = directPage.items.find((item) => !item.isDeleted);
    if (directMatch) return directMatch;

    const trimmedRaw = rawIsbn.trim();
    if (trimmedRaw && trimmedRaw !== clean) {
      const formattedPage = await firestoreService.getPaginated('resources_catalog', {
        where: [{ field: 'isbn', op: '==', value: trimmedRaw }],
        limit: 5,
      });
      const formattedMatch = formattedPage.items.find((item) => !item.isDeleted);
      if (formattedMatch) return formattedMatch;
    }
    return null;
  } catch (error) {
    void errorService.capture(error, {
      source: 'client',
      operation: 'findCatalogResourceByIsbn',
    });
    return null;
  }
}

export async function listStudentBooks(
  studentId: string,
  options?: { limit?: number }
): Promise<StudentBookDoc[]> {
  try {
    const result = await firestoreService.getPaginated('student_books', {
      where: [{ field: 'studentId', op: '==', value: studentId }],
      orderBy: [{ field: 'sortOrder', direction: 'asc' }],
      limit: options?.limit ?? 50,
    });
    return result.items;
  } catch {
    const fallback = await firestoreService
      .getPaginated('student_books', {
        where: [{ field: 'studentId', op: '==', value: studentId }],
        limit: options?.limit ?? 50,
      })
      .catch(() => ({ items: [] as StudentBookDoc[] }));
    return fallback.items;
  }
}

export async function listEnrichedStudentBooks(
  studentId: string
): Promise<{
  enrichedBooks: EnrichedStudentBook[];
  catalogResources: ResourceCatalogDoc[];
}> {
  const [books, catalogResources] = await Promise.all([
    listStudentBooks(studentId),
    listActiveCatalogResources({ limit: 80 }),
  ]);

  const catalogMap = new Map<string, ResourceCatalogDoc>();
  for (const res of catalogResources) {
    catalogMap.set(res.id, res);
  }

  const missingResourceIds = Array.from(
    new Set(
      books
        .map((b) => b.resourceId)
        .filter((rid) => Boolean(rid && !rid.startsWith('custom_') && !catalogMap.has(rid)))
    )
  ).slice(0, 30);

  if (missingResourceIds.length > 0) {
    await Promise.all(
      missingResourceIds.map(async (rid) => {
        const docItem = await firestoreService
          .getById('resources_catalog', rid)
          .catch(() => null);
        if (docItem && !docItem.isDeleted) {
          catalogMap.set(docItem.id, docItem);
        }
      })
    );
  }

  const enrichedBooks = books.map((b) => enrichStudentBook(b, catalogMap));
  return { enrichedBooks, catalogResources };
}

export async function assignCatalogBookToStudent(
  input: AssignCatalogBookToStudentInput
): Promise<StudentBookDoc> {
  const bookId = buildDeterministicStudentBookId(
    input.studentId,
    input.resource.id
  );
  const existing = await firestoreService
    .getById('student_books', bookId)
    .catch(() => null);
  if (existing) {
    return existing;
  }

  const initialSolvedCounts: Record<string, number> = {};
  for (const topicId of input.resource.coveredTopicIds ?? []) {
    initialSolvedCounts[topicId] = 0;
  }

  await firestoreService.setWithId('student_books', bookId, {
    orgId: input.orgId,
    studentId: input.studentId,
    assignedByProviderId: input.assignedByProviderId,
    resourceId: input.resource.id,
    completedTopicIds: [],
    solvedCountsByTopic: initialSolvedCounts,
    watchedVideoIds: [],
    completionPercentage: 0,
    sortOrder: Date.now() % 100000,
    updatedAt: Timestamp.now(),
  });

  await auditService.record({
    orgId: input.orgId,
    performedBy: input.actorId,
    actionType: 'create',
    targetCollection: 'student_books',
    targetDocId: bookId,
    changesDiff: {
      resourceId: {
        from: null,
        to: input.resource.id,
        before: null,
        after: input.resource.title,
      },
    },
  });

  const saved = await firestoreService.getById('student_books', bookId);
  if (!saved) throw new Error('Katalog kitabı öğrenciye atanamadı.');
  return saved;
}

export async function assignCustomBookToStudent(
  input: AssignCustomBookToStudentInput
): Promise<StudentBookDoc> {
  const transliterated = input.customTitle
    .trim()
    .toLowerCase()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/İ/gi, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');
  const slug = transliterated
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  const resourceId = `custom_${slug || Date.now()}`;
  const bookId = buildDeterministicStudentBookId(input.studentId, resourceId);

  await firestoreService.setWithId('student_books', bookId, {
    orgId: input.orgId,
    studentId: input.studentId,
    assignedByProviderId: input.assignedByProviderId,
    resourceId,
    completedTopicIds: [],
    solvedCountsByTopic: {},
    watchedVideoIds: [],
    completionPercentage: 0,
    sortOrder: Date.now() % 100000,
    updatedAt: Timestamp.now(),
  });

  const saved = await firestoreService.getById('student_books', bookId);
  if (!saved) throw new Error('Özel kitap kaydı oluşturulamadı.');
  return saved;
}

export async function updateStudentBookTopicProgress(
  input: UpdateStudentBookProgressInput
): Promise<StudentBookDoc> {
  const existing = await firestoreService.getById(
    'student_books',
    input.bookId
  );
  if (!existing) throw new Error('Kitap kaydı bulunamadı.');

  const stats = computeBookStatsFromMaps({
    solvedCountsByTopic: input.solvedCountsByTopic,
    completedTopicIds: input.completedTopicIds,
    topicQuestionCounts: input.topicQuestionCounts,
  });

  await firestoreService.update('student_books', input.bookId, {
    solvedCountsByTopic: input.solvedCountsByTopic,
    completedTopicIds: input.completedTopicIds,
    watchedVideoIds: input.watchedVideoIds ?? existing.watchedVideoIds ?? [],
    completionPercentage: stats.completionPercentage,
    updatedAt: Timestamp.now(),
  });

  const saved = await firestoreService.getById('student_books', input.bookId);
  if (!saved) throw new Error('Kitap ilerlemesi güncellenemedi.');
  return saved;
}
