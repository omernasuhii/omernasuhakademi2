// FILE: src/lib/services/online-courses.service.ts
import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDocs,
  limit as firestoreLimit,
  orderBy,
  query,
  serverTimestamp,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import {
  AUDIT_ACTION_TYPES,
  CONTEXT_TYPES,
  COURSE_TYPES,
  type ContextType,
  type CourseType,
} from '@/lib/types/constants';
import type {
  CourseDoc,
  CourseEnrollmentDoc,
  CourseLessonAttachment,
  CourseLessonDoc,
} from '@/lib/types/domains/academic';
import type { PaginatedResult } from '@/lib/types/primitives';
import {
  computeCourseTotalStats,
  validateSafeCourseUrl,
} from '@/lib/utils/course-media';
import { computeChangesDiff } from '@/lib/utils/service-guards';
import { auditService } from './audit.service';
import { AppError, errorService } from './error.service';
import { firestoreService, type WhereClause } from './firestore.service';
import {
  CATALOG_COVER_ALLOWED_MIMES,
  CATALOG_COVER_MAX_BYTES,
  CATALOG_PDF_ALLOWED_MIMES,
  CATALOG_PDF_MAX_BYTES,
  uploadMediaAsset,
  type UploadMediaAssetResult,
} from './media-upload.service';

export type CourseStatusValue = 'draft' | 'published' | 'archived';

export interface PublishedCoursesFilters {
  courseType?: CourseType | 'all';
  subjectId?: string | 'all';
  levelId?: string | 'all';
  instructorId?: string;
  search?: string;
  limit?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}

export interface UpsertOnlineCourseInput {
  id?: string;
  instructorId: string;
  orgId: string | null;
  contextType: ContextType;
  title: string;
  description: string | null;
  thumbnailUrl: string | null;
  levelId: string | null;
  subjectId: string | null;
  courseType: CourseType;
  price: number;
  status: CourseStatusValue;
}

export interface UpsertCourseLessonInput {
  id?: string;
  courseId: string;
  title: string;
  description: string | null;
  videoUrl: string | null;
  liveMeetingUrl: string | null;
  attachments: CourseLessonAttachment[];
  durationSeconds: number;
  sortOrder: number;
  isFreePreview: boolean;
}

function isMissingIndexError(err: unknown): boolean {
  if (err instanceof AppError) {
    return (
      err.code === 'FAILED_PRECONDITION' ||
      err.message.toLowerCase().includes('index')
    );
  }
  return (
    err instanceof Error &&
    (err.message.toLowerCase().includes('index') ||
      err.message.toLowerCase().includes('failed_precondition'))
  );
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? '').trim().toLocaleLowerCase('tr-TR');
}

function sanitizeAttachment(raw: CourseLessonAttachment): CourseLessonAttachment {
  const checked = validateSafeCourseUrl(raw.fileUrl, { allowEmpty: false });
  if (!checked.valid || !checked.normalizedUrl) {
    throw new AppError(
      'INVALID_ARGUMENT',
      checked.reason ?? 'Ders eki için geçerli bir https:// bağlantısı zorunludur.'
    );
  }
  const cleanTitle = raw.title.trim().slice(0, 140);
  if (!cleanTitle) {
    throw new AppError('INVALID_ARGUMENT', 'Ders eki başlığı zorunludur.');
  }
  return {
    id: raw.id?.trim() || `att_${Date.now()}`,
    title: cleanTitle,
    fileUrl: checked.normalizedUrl,
    mimeType: raw.mimeType?.trim() || 'application/pdf',
  };
}

class OnlineCoursesService {
  async listPublishedCoursesPaginated(
    filters: PublishedCoursesFilters = {}
  ): Promise<PaginatedResult<CourseDoc, QueryDocumentSnapshot<DocumentData>>> {
    const safeLimit = filters.limit ?? 24;
    const whereClauses: WhereClause[] = [
      { field: 'status', op: '==', value: 'published' },
    ];
    if (filters.courseType && filters.courseType !== 'all') {
      whereClauses.push({
        field: 'courseType',
        op: '==',
        value: filters.courseType,
      });
    }
    if (filters.subjectId && filters.subjectId !== 'all') {
      whereClauses.push({
        field: 'subjectId',
        op: '==',
        value: filters.subjectId,
      });
    }
    if (filters.levelId && filters.levelId !== 'all') {
      whereClauses.push({
        field: 'levelId',
        op: '==',
        value: filters.levelId,
      });
    }

    let rawPage: PaginatedResult<CourseDoc, QueryDocumentSnapshot<DocumentData>>;
    try {
      rawPage = await firestoreService.getPaginated('courses', {
        where: whereClauses,
        orderBy: [{ field: 'updatedAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch (err) {
      if (isMissingIndexError(err)) {
        rawPage = await firestoreService.getPaginated('courses', {
          where: [{ field: 'status', op: '==', value: 'published' }],
          limit: Math.min(safeLimit * 2, 60),
          cursor: filters.cursor ?? null,
        });
      } else {
        throw err;
      }
    }

    const searchNorm = normalizeText(filters.search);
    const filtered = rawPage.items.filter((c) => {
      if (
        filters.courseType &&
        filters.courseType !== 'all' &&
        c.courseType !== filters.courseType
      ) {
        return false;
      }
      if (
        filters.subjectId &&
        filters.subjectId !== 'all' &&
        c.subjectId !== filters.subjectId
      ) {
        return false;
      }
      if (
        filters.levelId &&
        filters.levelId !== 'all' &&
        c.levelId !== filters.levelId
      ) {
        return false;
      }
      if (filters.instructorId && c.instructorId !== filters.instructorId) {
        return false;
      }
      if (searchNorm) {
        const hay = normalizeText(`${c.title} ${c.description ?? ''}`);
        if (!hay.includes(searchNorm)) return false;
      }
      return true;
    });

    return {
      items: filtered,
      nextCursor: rawPage.nextCursor,
      lastCursor: rawPage.lastCursor,
      hasMore: rawPage.hasMore,
    };
  }

  async listInstructorCoursesPaginated(
    instructorId: string,
    limitCount = 25,
    cursor: QueryDocumentSnapshot<DocumentData> | null = null
  ): Promise<PaginatedResult<CourseDoc, QueryDocumentSnapshot<DocumentData>>> {
    const cleanId = instructorId.trim();
    if (!cleanId) {
      return { items: [], nextCursor: null, lastCursor: null, hasMore: false };
    }
    try {
      return await firestoreService.getPaginated('courses', {
        where: [{ field: 'instructorId', op: '==', value: cleanId }],
        orderBy: [{ field: 'updatedAt', direction: 'desc' }],
        limit: limitCount,
        cursor,
      });
    } catch (err) {
      if (isMissingIndexError(err)) {
        const fallback = await firestoreService.getPaginated('courses', {
          where: [{ field: 'instructorId', op: '==', value: cleanId }],
          limit: limitCount,
          cursor,
        });
        return fallback;
      }
      throw err;
    }
  }

  async listStudentCourseEnrollmentsPaginated(
    studentId: string,
    limitCount = 30,
    cursor: QueryDocumentSnapshot<DocumentData> | null = null
  ): Promise<
    PaginatedResult<CourseEnrollmentDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const cleanId = studentId.trim();
    if (!cleanId) {
      return { items: [], nextCursor: null, lastCursor: null, hasMore: false };
    }
    try {
      return await firestoreService.getPaginated('course_enrollments', {
        where: [{ field: 'studentId', op: '==', value: cleanId }],
        orderBy: [{ field: 'enrolledAt', direction: 'desc' }],
        limit: limitCount,
        cursor,
      });
    } catch (err) {
      if (isMissingIndexError(err)) {
        return firestoreService.getPaginated('course_enrollments', {
          where: [{ field: 'studentId', op: '==', value: cleanId }],
          limit: limitCount,
          cursor,
        });
      }
      throw err;
    }
  }

  async listCourseEnrollmentsByCoursePaginated(
    courseId: string,
    limitCount = 40,
    cursor: QueryDocumentSnapshot<DocumentData> | null = null
  ): Promise<
    PaginatedResult<CourseEnrollmentDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const cleanCourse = courseId.trim();
    if (!cleanCourse) {
      return { items: [], nextCursor: null, lastCursor: null, hasMore: false };
    }
    return firestoreService.getPaginated('course_enrollments', {
      where: [{ field: 'courseId', op: '==', value: cleanCourse }],
      limit: limitCount,
      cursor,
    });
  }

  async getCourseEnrollmentCount(courseId: string): Promise<number> {
    const cleanCourse = courseId.trim();
    if (!cleanCourse) return 0;
    try {
      const q = query(
        collection(db, 'course_enrollments'),
        where('courseId', '==', cleanCourse)
      );
      const snap = await getCountFromServer(q);
      return snap.data().count;
    } catch {
      const fallback = await firestoreService
        .getPaginated('course_enrollments', {
          where: [{ field: 'courseId', op: '==', value: cleanCourse }],
          limit: 100,
        })
        .catch(() => ({ items: [] as CourseEnrollmentDoc[] }));
      return fallback.items.length;
    }
  }

  async getCourseEnrollment(
    courseId: string,
    studentId: string
  ): Promise<CourseEnrollmentDoc | null> {
    if (!courseId.trim() || !studentId.trim()) return null;
    return firestoreService
      .getById('course_enrollments', `${courseId.trim()}_${studentId.trim()}`)
      .catch(() => null);
  }

  async getCourseWithLessons(
    courseId: string,
    options: { previewOnly?: boolean } = {}
  ): Promise<{ course: CourseDoc | null; lessons: CourseLessonDoc[] }> {
    const cleanId = courseId.trim();
    if (!cleanId) {
      return { course: null, lessons: [] };
    }

    const course = await firestoreService
      .getById('courses', cleanId)
      .catch(() => null);
    if (!course) {
      return { course: null, lessons: [] };
    }

    try {
      const page = await firestoreService.getSubcollectionPaginated(
        'courses__lessons',
        cleanId,
        {
          where: options.previewOnly
            ? [{ field: 'isFreePreview', op: '==', value: true }]
            : undefined,
          orderBy: [{ field: 'sortOrder', direction: 'asc' }],
          limit: 100,
        }
      );
      return { course, lessons: page.items };
    } catch (err) {
      if (isMissingIndexError(err) || options.previewOnly) {
        const colRef = collection(db, 'courses', cleanId, 'lessons');
        const q = options.previewOnly
          ? query(
              colRef,
              where('isFreePreview', '==', true),
              firestoreLimit(100)
            )
          : query(colRef, orderBy('sortOrder', 'asc'), firestoreLimit(100));
        const snap = await getDocs(q).catch(() => null);
        if (!snap) return { course, lessons: [] };
        const lessons = snap.docs
          .map(
            (d) =>
              ({
                id: d.id,
                ...(d.data() as Omit<CourseLessonDoc, 'id'>),
              }) satisfies CourseLessonDoc
          )
          .sort((a, b) => a.sortOrder - b.sortOrder);
        return { course, lessons };
      }
      throw err;
    }
  }

  async upsertOnlineCourse(input: UpsertOnlineCourseInput): Promise<CourseDoc> {
    const cleanTitle = input.title.trim();
    if (cleanTitle.length < 3 || cleanTitle.length > 180) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Eğitim başlığı 3 ile 180 karakter arasında olmalıdır.'
      );
    }
    const cleanInstructor = input.instructorId.trim();
    if (!cleanInstructor) {
      throw new AppError('INVALID_ARGUMENT', 'Eğitmen kimliği eksik.');
    }

    const thumbCheck = validateSafeCourseUrl(input.thumbnailUrl, {
      allowEmpty: true,
    });
    if (!thumbCheck.valid) {
      throw new AppError(
        'INVALID_ARGUMENT',
        thumbCheck.reason ?? 'Kapak görseli için geçerli bir https:// bağlantısı giriniz.'
      );
    }

    const validType =
      input.courseType === COURSE_TYPES.LIVE ||
      input.courseType === COURSE_TYPES.HYBRID
        ? input.courseType
        : COURSE_TYPES.RECORDED;
    const safePrice = Math.max(0, Math.round(Number(input.price) || 0));
    const safeOrgId = input.orgId?.trim() || null;
    const safeContextType =
      safeOrgId && input.contextType === CONTEXT_TYPES.ORGANIZATION
        ? CONTEXT_TYPES.ORGANIZATION
        : CONTEXT_TYPES.INDEPENDENT;

    const targetId = input.id?.trim() ?? '';
    if (targetId) {
      const existing = await firestoreService.getById('courses', targetId);
      if (!existing) {
        throw new AppError('NOT_FOUND', 'Güncellenecek kurs bulunamadı.');
      }
      await firestoreService.update('courses', targetId, {
        title: cleanTitle,
        description: input.description?.trim().slice(0, 3000) || null,
        thumbnailUrl: thumbCheck.normalizedUrl,
        levelId: input.levelId?.trim() || null,
        subjectId: input.subjectId?.trim() || null,
        courseType: validType,
        price: safePrice,
        status: input.status,
      });
      const updated = await firestoreService.getById('courses', targetId);
      if (!updated) {
        throw new AppError('NOT_FOUND', 'Güncellenen kurs okunamadı.');
      }
      return updated;
    }

    const createdId = await firestoreService.create('courses', {
      orgId: safeOrgId,
      contextType: safeContextType,
      instructorId: cleanInstructor,
      title: cleanTitle,
      description: input.description?.trim().slice(0, 3000) || null,
      thumbnailUrl: thumbCheck.normalizedUrl,
      levelId: input.levelId?.trim() || null,
      subjectId: input.subjectId?.trim() || null,
      courseType: validType,
      price: safePrice,
      totalLessons: 0,
      totalDurationMinutes: 0,
      status: input.status,
      isDeleted: false,
    });

    const created = await firestoreService.getById('courses', createdId);
    if (!created) {
      throw new AppError('NOT_FOUND', 'Oluşturulan kurs doğrulanamadı.');
    }
    return created;
  }

  async changeCourseStatus(
    courseId: string,
    status: CourseStatusValue
  ): Promise<void> {
    await firestoreService.update('courses', courseId.trim(), { status });
  }

  async softDeleteOnlineCourse(courseId: string): Promise<void> {
    await firestoreService.softDelete('courses', courseId.trim());
  }

  private async recalculateAndPersistCourseTotals(
    courseId: string
  ): Promise<{ totalLessons: number; totalDurationMinutes: number }> {
    const lessonsPage = await firestoreService.getSubcollectionPaginated(
      'courses__lessons',
      courseId,
      {
        orderBy: [{ field: 'sortOrder', direction: 'asc' }],
        limit: 100,
      }
    );
    const stats = computeCourseTotalStats(lessonsPage.items);
    await firestoreService.update(
      'courses',
      courseId,
      {
        totalLessons: stats.totalLessons,
        totalDurationMinutes: stats.totalDurationMinutes,
      },
      { audit: false }
    );
    return stats;
  }

  async upsertCourseLesson(
    input: UpsertCourseLessonInput
  ): Promise<CourseLessonDoc> {
    const cleanCourseId = input.courseId.trim();
    const cleanTitle = input.title.trim();
    if (!cleanCourseId) {
      throw new AppError('INVALID_ARGUMENT', 'Kurs kimliği eksik.');
    }
    if (cleanTitle.length < 2 || cleanTitle.length > 180) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Ders başlığı 2 ile 180 karakter arasında olmalıdır.'
      );
    }

    const videoCheck = validateSafeCourseUrl(input.videoUrl, { allowEmpty: true });
    if (!videoCheck.valid) {
      throw new AppError(
        'INVALID_ARGUMENT',
        videoCheck.reason ?? 'Video bağlantısı geçerli bir https:// adresi olmalıdır.'
      );
    }
    const liveCheck = validateSafeCourseUrl(input.liveMeetingUrl, {
      allowEmpty: true,
    });
    if (!liveCheck.valid) {
      throw new AppError(
        'INVALID_ARGUMENT',
        liveCheck.reason ??
          'Canlı ders bağlantısı geçerli bir https:// adresi olmalıdır.'
      );
    }

    if (!videoCheck.normalizedUrl && !liveCheck.normalizedUrl) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Ders içeriği için en az bir Video URL veya Canlı Ders URL bağlantısı girilmelidir.'
      );
    }

    const cleanAttachments = (input.attachments ?? [])
      .slice(0, 12)
      .map(sanitizeAttachment);

    const safeDurationSeconds = Math.max(
      0,
      Math.min(43200, Math.round(Number(input.durationSeconds) || 0))
    );
    const safeSortOrder = Math.max(
      1,
      Math.min(500, Math.round(Number(input.sortOrder) || 1))
    );

    const lessonId = input.id?.trim() ?? '';
    let savedId = lessonId;

    if (lessonId) {
      await firestoreService.updateInSubcollection(
        'courses__lessons',
        cleanCourseId,
        lessonId,
        {
          title: cleanTitle,
          description: input.description?.trim().slice(0, 2000) || null,
          videoUrl: videoCheck.normalizedUrl,
          liveMeetingUrl: liveCheck.normalizedUrl,
          attachments: cleanAttachments,
          durationSeconds: safeDurationSeconds,
          sortOrder: safeSortOrder,
          isFreePreview: Boolean(input.isFreePreview),
        }
      );
    } else {
      savedId = await firestoreService.createInSubcollection(
        'courses__lessons',
        cleanCourseId,
        {
          courseId: cleanCourseId,
          title: cleanTitle,
          description: input.description?.trim().slice(0, 2000) || null,
          videoUrl: videoCheck.normalizedUrl,
          liveMeetingUrl: liveCheck.normalizedUrl,
          attachments: cleanAttachments,
          durationSeconds: safeDurationSeconds,
          sortOrder: safeSortOrder,
          isFreePreview: Boolean(input.isFreePreview),
        }
      );
    }

    await this.recalculateAndPersistCourseTotals(cleanCourseId);

    const refreshed = await this.getCourseWithLessons(cleanCourseId);
    const match = refreshed.lessons.find((l) => l.id === savedId);
    if (!match) {
      return {
        id: savedId,
        courseId: cleanCourseId,
        title: cleanTitle,
        description: input.description?.trim().slice(0, 2000) || null,
        videoUrl: videoCheck.normalizedUrl,
        liveMeetingUrl: liveCheck.normalizedUrl,
        attachments: cleanAttachments,
        durationSeconds: safeDurationSeconds,
        sortOrder: safeSortOrder,
        isFreePreview: Boolean(input.isFreePreview),
        updatedAt: serverTimestamp() as unknown as CourseLessonDoc['updatedAt'],
      };
    }
    return match;
  }

  async deleteCourseLesson(
    courseId: string,
    lessonId: string
  ): Promise<void> {
    const cleanCourseId = courseId.trim();
    const cleanLessonId = lessonId.trim();
    if (!cleanCourseId || !cleanLessonId) {
      throw new AppError('INVALID_ARGUMENT', 'Kurs veya ders kimliği eksik.');
    }

    const actor = firestoreService.getActiveActorContext();
    try {
      await deleteDoc(doc(db, 'courses', cleanCourseId, 'lessons', cleanLessonId));
      await this.recalculateAndPersistCourseTotals(cleanCourseId);
      await auditService.record({
        orgId: actor?.orgId ?? null,
        performedBy: actor?.uid ?? null,
        actionType: AUDIT_ACTION_TYPES.UPDATE,
        targetCollection: 'courses__lessons',
        targetDocId: `${cleanCourseId}/${cleanLessonId}`,
        changesDiff: computeChangesDiff(
          { deletedLessonId: cleanLessonId },
          { deletedLessonId: null }
        ),
      });
    } catch (error) {
      throw await errorService.capture(error, {
        userId: actor?.uid ?? null,
        routePath: actor?.routePath ?? null,
        collection: 'courses__lessons',
        docId: `${cleanCourseId}/${cleanLessonId}`,
        operation: 'deleteCourseLesson',
      });
    }
  }

  async uploadCourseAsset(params: {
    instructorId: string;
    courseId: string;
    file: File;
    kind: 'thumbnail' | 'attachment';
    orgId?: string | null;
    onProgress?: (pct: number) => void;
  }): Promise<UploadMediaAssetResult> {
    const allowedMimeTypes =
      params.kind === 'thumbnail'
        ? CATALOG_COVER_ALLOWED_MIMES
        : CATALOG_PDF_ALLOWED_MIMES;
    const maxSizeBytes =
      params.kind === 'thumbnail'
        ? CATALOG_COVER_MAX_BYTES
        : Math.min(15 * 1024 * 1024, CATALOG_PDF_MAX_BYTES);

    return uploadMediaAsset({
      file: params.file,
      folder: 'general',
      storagePrefix: `courses/${params.instructorId.trim()}/${params.courseId.trim()}`,
      allowedMimeTypes,
      maxSizeBytes,
      orgId: params.orgId ?? null,
      onProgress: params.onProgress,
    });
  }
}

export const onlineCoursesService = new OnlineCoursesService();
