// FILE: functions/src/courses/online-courses.functions.ts
import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { isHqAdminClaims, isHqOrSuperAdminActor } from '../auth/staff-permissions.js';
import { Timestamp, db } from '../infra/firebase-admin.js';
import { isDocumentOwnedByPlatform } from '../payments/platform-ownership.js';
import { assertValidSegment, buildTtlTimestamp } from '../utils/link-guards.js';

const FUNCTION_OPTIONS = {
  region: 'europe-west1' as const,
  cors: true,
};

function requireAuthUid(auth?: { uid?: string } | null): string {
  const uid = auth?.uid?.trim();
  if (!uid) {
    throw new HttpsError(
      'unauthenticated',
      'Bu işlem için oturum açmanız gerekir.'
    );
  }
  return uid;
}

function isHqOrSuperAdminToken(token: Record<string, unknown>): boolean {
  return isHqAdminClaims(token);
}

export type CourseEnrollmentStatus =
  | 'active'
  | 'pending_instructor_approval'
  | 'rejected';

export type CourseEnrollmentPaymentStatus =
  | 'free'
  | 'paid'
  | 'direct_to_instructor';

export interface EnrollInOnlineCourseResult {
  enrollmentId: string;
  courseId: string;
  studentId: string;
  orgId: string | null;
  alreadyEnrolled: boolean;
  progressPercent: number;
  pricePaid: number;
  status: CourseEnrollmentStatus;
  paymentStatus: CourseEnrollmentPaymentStatus;
}

export interface UpdateCourseLessonProgressResult {
  enrollmentId: string;
  courseId: string;
  lessonId: string;
  completedLessonIds: string[];
  progressPercent: number;
  isCourseCompleted: boolean;
  newlyCompletedCourse: boolean;
}

export interface ApproveThirdPartyCourseEnrollmentResult {
  enrollmentId: string;
  courseId: string;
  studentId: string;
  status: 'active' | 'rejected';
  decision: 'approve' | 'reject';
}

/**
 * Zero-Trust Online Kurs Kayıt Fonksiyonu (Faz 6.5 — 1. Taraf vs 3. Taraf Ayrımı):
 * - Ücretsiz (`price <= 0`) kurslar: Doğrudan `status: 'active'`, `paymentStatus: 'free'` kaydı açılır.
 * - Ücretli + 1. Taraf Platform (FocusON Akademi / HQ) kursu:
 *   `PAYMENT_REQUIRED_USE_CHECKOUT` döner; öğrenci `PaymentCheckoutModal` (`platform_online_course`) ile öder.
 * - Ücretli + 3. Taraf (Bağımsız Özel Ders Hocası / Kurum) kursu:
 *   Platform ödeme almaz; `status: 'pending_instructor_approval'`, `paymentStatus: 'direct_to_instructor'`
 *   ön kayıt talebi oluşturur ve eğitmene bildirim gönderir.
 */
export const enrollInOnlineCourse = onCall(
  FUNCTION_OPTIONS,
  async (request): Promise<EnrollInOnlineCourseResult> => {
    const studentId = requireAuthUid(request.auth);
    const raw = (request.data ?? {}) as {
      courseId?: unknown;
    };
    const courseId = assertValidSegment(raw.courseId, 'courseId');
    const enrollmentId = `${courseId}_${studentId}`;

    const courseRef = db.collection('courses').doc(courseId);
    const enrollmentRef = db.collection('course_enrollments').doc(enrollmentId);
    const studentRef = db.collection('users').doc(studentId);

    // 1. taraf sahiplik kontrolünü transaction dışında sunucu tarafında yap
    const preCourseSnap = await courseRef.get();
    if (!preCourseSnap.exists) {
      throw new HttpsError('not-found', 'Kurs bulunamadı.');
    }
    const preCourseData = (preCourseSnap.data() ?? {}) as Record<string, unknown>;
    const isPlatformOwned = await isDocumentOwnedByPlatform(
      preCourseData,
      'instructorId'
    );

    return db.runTransaction(async (tx) => {
      const [courseSnap, enrollmentSnap, studentSnap] = await Promise.all([
        tx.get(courseRef),
        tx.get(enrollmentRef),
        tx.get(studentRef),
      ]);

      if (!courseSnap.exists) {
        throw new HttpsError('not-found', 'Kurs bulunamadı.');
      }

      const courseData = courseSnap.data() ?? {};
      if (courseData.isDeleted === true || courseData.status !== 'published') {
        throw new HttpsError(
          'failed-precondition',
          'Bu kurs şu anda kayıt kabul etmiyor.'
        );
      }

      const orgId =
        typeof courseData.orgId === 'string' && courseData.orgId.trim()
          ? courseData.orgId.trim()
          : null;

      if (enrollmentSnap.exists) {
        const existingData = enrollmentSnap.data() ?? {};
        const existingStatus = String(
          existingData.status ?? 'active'
        ) as CourseEnrollmentStatus;
        if (existingStatus !== 'rejected') {
          return {
            enrollmentId,
            courseId,
            studentId,
            orgId,
            alreadyEnrolled: true,
            progressPercent:
              typeof existingData.progressPercent === 'number'
                ? existingData.progressPercent
                : 0,
            pricePaid:
              typeof existingData.pricePaid === 'number'
                ? existingData.pricePaid
                : 0,
            status: existingStatus,
            paymentStatus: (existingData.paymentStatus ??
              'free') as CourseEnrollmentPaymentStatus,
          };
        }
      }

      if (studentSnap.exists) {
        const sData = studentSnap.data() ?? {};
        if (sData.isDeleted === true || sData.status !== 'active') {
          throw new HttpsError(
            'failed-precondition',
            'Kayıt için öğrenci hesabınızın aktif olması gerekir.'
          );
        }
      }

      const coursePrice =
        typeof courseData.price === 'number' ? Math.max(0, courseData.price) : 0;

      // 1. taraf platform ücretli kursu -> Çevrimiçi ödeme zorunlu
      if (coursePrice > 0 && isPlatformOwned) {
        throw new HttpsError(
          'failed-precondition',
          'PAYMENT_REQUIRED_USE_CHECKOUT: FocusON Akademi ücretli eğitimi için ödeme adımını tamamlayın.'
        );
      }

      const instructorId =
        typeof courseData.instructorId === 'string'
          ? courseData.instructorId.trim()
          : '';
      const courseTitle =
        typeof courseData.title === 'string' && courseData.title.trim()
          ? courseData.title.trim()
          : 'Online Eğitim';
      const now = Timestamp.now();

      const isThirdPartyPaid = coursePrice > 0 && !isPlatformOwned;
      const enrollmentStatus: CourseEnrollmentStatus = isThirdPartyPaid
        ? 'pending_instructor_approval'
        : 'active';
      const paymentStatus: CourseEnrollmentPaymentStatus = isThirdPartyPaid
        ? 'direct_to_instructor'
        : 'free';

      tx.set(enrollmentRef, {
        id: enrollmentId,
        courseId,
        studentId,
        orgId,
        status: enrollmentStatus,
        paymentStatus,
        pricePaid: 0,
        completedLessonIds: [],
        progressPercent: 0,
        lastLessonId: null,
        enrolledAt: now,
        completedAt: null,
        updatedAt: now,
      });

      if (enrollmentStatus === 'active') {
        tx.update(courseRef, {
          enrolledCount: FieldValue.increment(1),
          updatedAt: now,
        });
      }

      const auditRef = db.collection('audit_logs').doc();
      tx.set(auditRef, {
        id: auditRef.id,
        orgId,
        performedBy: studentId,
        actionType: 'create',
        targetCollection: 'course_enrollments',
        targetDocId: enrollmentId,
        changesDiff: {
          courseId: { from: null, to: courseId },
          status: { from: null, to: enrollmentStatus },
          paymentStatus: { from: null, to: paymentStatus },
          price: { from: null, to: coursePrice },
        },
        expiresAt: buildTtlTimestamp(365),
        createdAt: now,
      });

      const studentNotifRef = db.collection('notifications').doc();
      tx.set(studentNotifRef, {
        id: studentNotifRef.id,
        userId: studentId,
        orgId,
        notifType: isThirdPartyPaid ? 'course_enrollment_requested' : 'course_enrolled',
        title: isThirdPartyPaid
          ? 'Ön Kayıt Talebiniz Eğitmene İletildi'
          : 'Online Eğitime Kaydoldunuz',
        message: isThirdPartyPaid
          ? `"${courseTitle}" eğitimi için ön kayıt talebiniz gönderildi. Ücret ödemesi doğrudan eğitmen/kurum ile yapılır; onay sonrası ders erişiminiz açılır.`
          : `"${courseTitle}" eğitimine kaydınız tamamlandı. Derslere hemen başlayabilirsiniz.`,
        actionLink: '/ogrenci/online-egitimler',
        isRead: false,
        expiresAt: buildTtlTimestamp(90),
        createdAt: now,
      });

      if (instructorId && instructorId !== studentId) {
        const instructorNotifRef = db.collection('notifications').doc();
        tx.set(instructorNotifRef, {
          id: instructorNotifRef.id,
          userId: instructorId,
          orgId,
          notifType: isThirdPartyPaid
            ? 'course_approval_requested'
            : 'course_student_joined',
          title: isThirdPartyPaid
            ? 'Yeni Eğitim Ön Kayıt Talebi (Onay Bekliyor)'
            : 'Eğitiminize Yeni Katılımcı',
          message: isThirdPartyPaid
            ? `"${courseTitle}" eğitiminiz için yeni bir öğrenci ön kayıt talebi oluşturdu. Katılımcılar panelinden erişimi onaylayabilirsiniz.`
            : `"${courseTitle}" eğitiminize yeni bir öğrenci kaydoldu.`,
          actionLink: '/ogretmen/profil-ayarlari',
          isRead: false,
          expiresAt: buildTtlTimestamp(90),
          createdAt: now,
        });
      }

      return {
        enrollmentId,
        courseId,
        studentId,
        orgId,
        alreadyEnrolled: false,
        progressPercent: 0,
        pricePaid: 0,
        status: enrollmentStatus,
        paymentStatus,
      };
    });
  }
);

/**
 * 3. Taraf Ücretli Online Eğitim Ön Kayıt Onay / Red Fonksiyonu:
 * - Yalnızca kursun sahibi eğitmen (`course.instructorId`), ilgili kurumun yöneticisi (`institution_admin`)
 *   veya platform yöneticisi (`super_admin` / `hq_admin`) tarafından çağrılabilir.
 * - `decision === 'approve'`: `status = 'active'`, `enrolledCount` artırılır ve öğrenciye bildirim gider.
 * - `decision === 'reject'`: `status = 'rejected'` olarak güncellenir ve denetim izine yazılır.
 */
export const approveThirdPartyCourseEnrollment = onCall(
  FUNCTION_OPTIONS,
  async (request): Promise<ApproveThirdPartyCourseEnrollmentResult> => {
    const actorUid = requireAuthUid(request.auth);
    const token = (request.auth?.token ?? {}) as Record<string, unknown>;
    const raw = (request.data ?? {}) as {
      courseId?: unknown;
      studentId?: unknown;
      decision?: unknown;
      note?: unknown;
    };

    const courseId = assertValidSegment(raw.courseId, 'courseId');
    const studentId = assertValidSegment(raw.studentId, 'studentId');
    const decision =
      raw.decision === 'approve' || raw.decision === 'reject'
        ? raw.decision
        : null;
    if (!decision) {
      throw new HttpsError(
        'invalid-argument',
        'Geçerli bir karar (approve | reject) belirtilmelidir.'
      );
    }

    const note =
      typeof raw.note === 'string' && raw.note.trim()
        ? raw.note.trim().slice(0, 300)
        : null;

    const enrollmentId = `${courseId}_${studentId}`;
    const courseRef = db.collection('courses').doc(courseId);
    const enrollmentRef = db.collection('course_enrollments').doc(enrollmentId);

    const preCourseSnap = await courseRef.get();
    if (!preCourseSnap.exists) {
      throw new HttpsError('not-found', 'Eğitim kaydı bulunamadı.');
    }
    const preCourse = preCourseSnap.data() ?? {};
    const orgId =
      typeof preCourse.orgId === 'string' && preCourse.orgId.trim()
        ? preCourse.orgId.trim()
        : null;
    const isInstructorOwner = preCourse.instructorId === actorUid;

    const adminAccess = await isHqOrSuperAdminActor(db, actorUid, token);
    const isPrivilegedAdmin = adminAccess.isSuperAdmin || adminAccess.isHqAdmin;

    let isAuthorizedOrgAdmin = false;
    if (!isInstructorOwner && !isPrivilegedAdmin && orgId) {
      const memSnap = await db
        .collection('memberships')
        .doc(`${orgId}_${actorUid}`)
        .get();
      const memData = memSnap.data();
      const roleId = String(memData?.roleId ?? '');
      isAuthorizedOrgAdmin =
        memSnap.exists &&
        memData?.isDeleted !== true &&
        memData?.status === 'active' &&
        ['institution_admin', 'org_admin', 'super_admin', 'hq_admin'].includes(
          roleId
        );
    }

    if (
      !isInstructorOwner &&
      !isAuthorizedOrgAdmin &&
      !isPrivilegedAdmin &&
      !isHqOrSuperAdminToken(token)
    ) {
      throw new HttpsError(
        'permission-denied',
        'Bu eğitimin katılımcı taleplerini onaylama/reddetme yetkiniz yok.'
      );
    }

    return db.runTransaction(async (tx) => {
      const [courseSnap, enrollmentSnap] = await Promise.all([
        tx.get(courseRef),
        tx.get(enrollmentRef),
      ]);

      if (!courseSnap.exists) {
        throw new HttpsError('not-found', 'Eğitim kaydı bulunamadı.');
      }
      if (!enrollmentSnap.exists) {
        throw new HttpsError('not-found', 'Öğrenci ön kayıt talebi bulunamadı.');
      }

      const courseData = courseSnap.data() ?? {};
      const enrData = enrollmentSnap.data() ?? {};
      const previousStatus = String(enrData.status ?? 'pending_instructor_approval');
      const nextStatus: 'active' | 'rejected' =
        decision === 'approve' ? 'active' : 'rejected';
      const now = Timestamp.now();

      tx.update(enrollmentRef, {
        status: nextStatus,
        approvedBy: actorUid,
        approvedAt: decision === 'approve' ? now : null,
        approvalNote: note,
        updatedAt: now,
      });

      if (decision === 'approve' && previousStatus !== 'active') {
        tx.update(courseRef, {
          enrolledCount: FieldValue.increment(1),
          updatedAt: now,
        });
      }

      const courseTitle =
        typeof courseData.title === 'string' && courseData.title.trim()
          ? courseData.title.trim()
          : 'Online Eğitim';

      const notifRef = db.collection('notifications').doc();
      tx.set(notifRef, {
        id: notifRef.id,
        userId: studentId,
        orgId,
        notifType:
          decision === 'approve'
            ? 'course_enrollment_approved'
            : 'course_enrollment_rejected',
        title:
          decision === 'approve'
            ? 'Eğitim Erişiminiz Onaylandı'
            : 'Eğitim Ön Kayıt Talebi Sonuçlandı',
        message:
          decision === 'approve'
            ? `"${courseTitle}" eğitimi için eğitmen onayı tamamlandı. Tüm derslere hemen erişebilirsiniz.`
            : `"${courseTitle}" eğitimi ön kayıt talebiniz eğitmen tarafından onaylanmadı.${note ? ` Not: ${note}` : ''}`,
        actionLink: '/ogrenci/online-egitimler',
        isRead: false,
        expiresAt: buildTtlTimestamp(90),
        createdAt: now,
      });

      const auditRef = db.collection('audit_logs').doc();
      tx.set(auditRef, {
        id: auditRef.id,
        orgId,
        performedBy: actorUid,
        actionType: 'update',
        targetCollection: 'course_enrollments',
        targetDocId: enrollmentId,
        changesDiff: {
          status: { from: previousStatus, to: nextStatus },
          approvalNote: { from: null, to: note },
        },
        expiresAt: buildTtlTimestamp(365),
        createdAt: now,
      });

      return {
        enrollmentId,
        courseId,
        studentId,
        status: nextStatus,
        decision,
      };
    });
  }
);

/**
 * Zero-Trust Ders Tamamlama & İlerleme Güncelleme Fonksiyonu:
 * - Öğrencinin `course_enrollments/{courseId}_{studentId}` kaydını ve `status === 'active'` olduğunu doğrular.
 * - Dersin `courses/{courseId}/lessons` alt koleksiyonunda yer aldığını doğrular.
 * - İlerleme yüzdesini (`progressPercent`) ve %100 bitiş zamanını (`completedAt`) sunucuda hesaplar.
 */
export const updateCourseLessonProgress = onCall(
  FUNCTION_OPTIONS,
  async (request): Promise<UpdateCourseLessonProgressResult> => {
    const studentId = requireAuthUid(request.auth);
    const raw = (request.data ?? {}) as {
      courseId?: unknown;
      lessonId?: unknown;
      isCompleted?: unknown;
      completed?: unknown;
    };

    const courseId = assertValidSegment(raw.courseId, 'courseId');
    const lessonId = assertValidSegment(raw.lessonId, 'lessonId', true);
    const isCompleted =
      raw.completed !== undefined
        ? raw.completed !== false
        : raw.isCompleted !== false;

    const enrollmentId = `${courseId}_${studentId}`;
    const courseRef = db.collection('courses').doc(courseId);
    const lessonsColRef = courseRef.collection('lessons');
    const enrollmentRef = db.collection('course_enrollments').doc(enrollmentId);

    return db.runTransaction(async (tx) => {
      const [courseSnap, enrollmentSnap, lessonsSnap] = await Promise.all([
        tx.get(courseRef),
        tx.get(enrollmentRef),
        tx.get(lessonsColRef.limit(200)),
      ]);

      if (!courseSnap.exists || courseSnap.data()?.isDeleted === true) {
        throw new HttpsError('not-found', 'Kurs bulunamadı.');
      }
      if (!enrollmentSnap.exists) {
        throw new HttpsError(
          'permission-denied',
          'Bu derste ilerleme kaydetmek için önce kursa kayıt olmalısınız.'
        );
      }

      const enrollmentData = enrollmentSnap.data() ?? {};
      const enrollmentStatus = String(enrollmentData.status ?? 'active');
      if (enrollmentStatus !== 'active') {
        throw new HttpsError(
          'permission-denied',
          'COURSE_APPROVAL_PENDING: Eğitmen onayından sonra derslere erişebilirsiniz.'
        );
      }

      const validLessonIds = new Set(lessonsSnap.docs.map((d) => d.id));
      if (!validLessonIds.has(lessonId)) {
        throw new HttpsError(
          'not-found',
          'Seçili ders bu kurs müfredatında bulunamadı.'
        );
      }

      const currentCompleted = Array.isArray(enrollmentData.completedLessonIds)
        ? enrollmentData.completedLessonIds.filter(
            (id): id is string => typeof id === 'string' && validLessonIds.has(id)
          )
        : [];

      const nextSet = new Set(currentCompleted);
      if (isCompleted) {
        nextSet.add(lessonId);
      } else {
        nextSet.delete(lessonId);
      }

      const nextCompletedIds = Array.from(nextSet);
      const totalLessons = validLessonIds.size;
      const progressPercent =
        totalLessons > 0
          ? Math.min(100, Math.round((nextCompletedIds.length / totalLessons) * 100))
          : 0;
      const wasAlreadyCompleted =
        enrollmentData.completedAt !== null &&
        enrollmentData.completedAt !== undefined;
      const isCourseCompleted = totalLessons > 0 && progressPercent === 100;
      const newlyCompletedCourse = !wasAlreadyCompleted && isCourseCompleted;

      const now = Timestamp.now();
      const nextCompletedAt = isCourseCompleted
        ? (enrollmentData.completedAt ?? now)
        : null;

      tx.update(enrollmentRef, {
        completedLessonIds: nextCompletedIds,
        progressPercent,
        lastLessonId: lessonId,
        completedAt: nextCompletedAt,
        updatedAt: now,
      });

      const courseData = courseSnap.data() ?? {};
      const orgId =
        typeof courseData.orgId === 'string' && courseData.orgId.trim()
          ? courseData.orgId.trim()
          : null;

      if (newlyCompletedCourse) {
        const courseTitle =
          typeof courseData.title === 'string' && courseData.title.trim()
            ? courseData.title.trim()
            : 'Online Eğitim';

        const notifRef = db.collection('notifications').doc();
        tx.set(notifRef, {
          id: notifRef.id,
          userId: studentId,
          orgId,
          notifType: 'course_completed',
          title: 'Tebrikler! Eğitimi Tamamladınız',
          message: `"${courseTitle}" eğitimindeki tüm dersleri %100 başarıyla tamamladınız.`,
          actionLink: '/ogrenci/online-egitimler',
          isRead: false,
          expiresAt: buildTtlTimestamp(90),
          createdAt: now,
        });

        const auditRef = db.collection('audit_logs').doc();
        tx.set(auditRef, {
          id: auditRef.id,
          orgId,
          performedBy: studentId,
          actionType: 'update',
          targetCollection: 'course_enrollments',
          targetDocId: enrollmentId,
          changesDiff: {
            progressPercent: {
              from: Number(enrollmentData.progressPercent ?? 0),
              to: 100,
            },
          },
          expiresAt: buildTtlTimestamp(365),
          createdAt: now,
        });
      }

      return {
        enrollmentId,
        courseId,
        lessonId,
        completedLessonIds: nextCompletedIds,
        progressPercent,
        isCourseCompleted,
        newlyCompletedCourse,
      };
    });
  }
);
