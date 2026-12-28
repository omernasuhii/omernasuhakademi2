// FILE: src/lib/services/fallback-org-courses.service.ts
import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import type { OrgType } from '@/lib/types/constants';
import { AppError } from './error.service';
import {
  assertValidSegment,
  hasOrgAdminRole,
  isHqAdminActor,
  requireCurrentUid,
  resolveFullName,
  resolveUserByIdentifier,
} from './fallback-helpers';
import type {
  ApproveThirdPartyCourseEnrollmentInput,
  ApproveThirdPartyCourseEnrollmentResult,
  AssignOrgCoachToStudentInput,
  AssignOrgCoachToStudentResult,
  CourseEnrollmentPaymentStatusValue,
  CourseEnrollmentStatusValue,
  EnrollInOnlineCourseInput,
  EnrollInOnlineCourseResult,
  EnrollOrgStudentInput,
  EnrollOrgStudentResult,
  ManageOrgStaffMembershipInput,
  ManageOrgStaffMembershipResult,
  RemoveOrgMemberSafeInput,
  RemoveOrgMemberSafeResult,
  UpdateCourseLessonProgressInput,
  UpdateCourseLessonProgressResult,
} from './functions-client.service';

async function requireOrgAdminOrHq(orgId: string): Promise<string> {
  const actorUid = requireCurrentUid();
  const allowed = await hasOrgAdminRole(actorUid, orgId, ['institution_admin']);
  if (!allowed) {
    throw new AppError(
      'INSTITUTION_ADMIN_REQUIRED',
      'Bu işlem için aktif Kurum Yöneticisi (institution_admin) yetkisi gereklidir.',
      'warning'
    );
  }
  return actorUid;
}

export async function fallbackEnrollOrgStudent(
  input: EnrollOrgStudentInput
): Promise<EnrollOrgStudentResult> {
  const orgId = assertValidSegment(input.orgId, 'orgId');
  await requireOrgAdminOrHq(orgId);

  const orgRef = doc(db, 'organizations', orgId);
  const orgSnap = await getDoc(orgRef);
  if (!orgSnap.exists()) {
    throw new AppError('NOT_FOUND', 'Kurum kaydı bulunamadı.', 'warning');
  }
  const orgData = orgSnap.data() as Record<string, unknown>;
  if (orgData.status === 'suspended' || orgData.isDeleted === true) {
    throw new AppError(
      'ORG_SUSPENDED',
      'Kurum hesabı askıda olduğu için öğrenci kaydı yapılamaz.',
      'warning'
    );
  }

  const license = (orgData.license ?? {}) as Record<string, unknown>;
  const maxStudents = Number(license.maxStudents ?? 100);
  const activeStudentCount = Number(license.activeStudentCount ?? 0);

  const resolved = await resolveUserByIdentifier(input.studentEmailOrCode);
  if (!resolved) {
    throw new AppError(
      'STUDENT_NOT_FOUND',
      'Girilen e-posta veya davet kodu ile eşleşen aktif bir öğrenci bulunamadı.',
      'warning'
    );
  }

  const studentId = resolved.uid;
  const studentData = resolved.data;
  const existingCourseOrgId =
    typeof studentData.activeCourseOrgId === 'string'
      ? studentData.activeCourseOrgId
      : null;
  if (existingCourseOrgId && existingCourseOrgId !== orgId) {
    throw new AppError(
      'STUDENT_ALREADY_IN_ANOTHER_ORG',
      'Bu öğrenci şu anda başka bir aktif eğitim kurumuna kayıtlıdır.',
      'warning'
    );
  }

  const membershipId = `${orgId}_${studentId}`;
  const membershipRef = doc(db, 'memberships', membershipId);
  const existingMem = await getDoc(membershipRef).catch(() => null);
  const alreadyMember = Boolean(
    existingMem &&
      existingMem.exists() &&
      (existingMem.data() as Record<string, unknown>).status === 'active' &&
      (existingMem.data() as Record<string, unknown>).isDeleted !== true
  );

  if (!alreadyMember && activeStudentCount >= maxStudents) {
    throw new AppError(
      'ORG_STUDENT_QUOTA_EXCEEDED',
      'Kurum lisans öğrenci koltuk kotası dolmuştur.',
      'warning'
    );
  }

  const now = Timestamp.now();
  const studentName = resolveFullName(studentData, 'Öğrenci');
  const orgType = (orgData.orgType as OrgType) ?? 'institution';

  await setDoc(membershipRef, {
    id: membershipId,
    orgId,
    orgType,
    userId: studentId,
    roleId: 'student',
    membershipScope: 'full_course',
    secondaryRoleIds: [],
    branchId: input.branchId ?? null,
    classId: input.classId ?? null,
    permissionOverrides: { grant: [], revoke: [] },
    status: 'active',
    isDemo: studentData.isDemo === true,
    expiresAt: null,
    userSnapshot: {
      uid: studentId,
      fullName: studentName,
      email: typeof studentData.email === 'string' ? studentData.email : undefined,
      avatarUrl:
        typeof studentData.avatarUrl === 'string' ? studentData.avatarUrl : null,
    },
    orgSnapshot: {
      id: orgId,
      name: String(orgData.name ?? 'Kurum'),
      slug: String(orgData.slug ?? orgId),
      orgType,
    },
    joinedAt: now,
    updatedAt: now,
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
  });

  const nextCount = alreadyMember ? activeStudentCount : activeStudentCount + 1;
  await updateDoc(orgRef, {
    'license.activeStudentCount': nextCount,
    updatedAt: now,
  }).catch(() => undefined);

  await updateDoc(doc(db, 'users', studentId), {
    activeCourseOrgId: orgId,
    ...(studentData.defaultOrgId ? {} : { defaultOrgId: orgId }),
    updatedAt: now,
  }).catch(() => undefined);

  if (input.classId && !alreadyMember) {
    await updateDoc(doc(db, 'organization_classes', input.classId), {
      studentCount: increment(1),
      updatedAt: now,
    }).catch(() => undefined);
  }

  return {
    membershipId,
    studentId,
    studentName,
    activeStudentCount: nextCount,
    maxStudents,
  };
}

export async function fallbackManageOrgStaffMembership(
  input: ManageOrgStaffMembershipInput
): Promise<ManageOrgStaffMembershipResult> {
  const orgId = assertValidSegment(input.orgId, 'orgId');
  await requireOrgAdminOrHq(orgId);

  const orgSnap = await getDoc(doc(db, 'organizations', orgId));
  if (!orgSnap.exists()) {
    throw new AppError('NOT_FOUND', 'Kurum kaydı bulunamadı.', 'warning');
  }
  const orgData = orgSnap.data() as Record<string, unknown>;
  const resolved = await resolveUserByIdentifier(input.targetEmailOrUid);
  if (!resolved) {
    throw new AppError(
      'STAFF_USER_NOT_FOUND',
      'Belirtilen e-posta veya kullanıcı ID ile eşleşen aktif bir hesap bulunamadı.',
      'warning'
    );
  }

  const targetUid = resolved.uid;
  const targetData = resolved.data;
  const status = input.status ?? 'active';

  if (orgData.ownerUserId === targetUid && status !== 'active') {
    throw new AppError(
      'OWNER_SELF_LOCKOUT_PREVENTED',
      'Kurum sahibi kendi kurumsal yönetici üyeliğini askıya alamaz.',
      'warning'
    );
  }

  const membershipId = `${orgId}_${targetUid}`;
  const staffName = resolveFullName(targetData, 'Personel');
  const now = Timestamp.now();
  const orgType = (orgData.orgType as OrgType) ?? 'institution';
  const secondaryRoleIds = (input.secondaryRoleIds ?? []).filter(
    (r) => r !== input.roleId
  );

  await setDoc(doc(db, 'memberships', membershipId), {
    id: membershipId,
    orgId,
    orgType,
    userId: targetUid,
    roleId: input.roleId,
    secondaryRoleIds,
    branchId: input.branchId ?? null,
    classId: null,
    permissionOverrides: { grant: [], revoke: [] },
    status,
    isDemo: targetData.isDemo === true,
    expiresAt: null,
    userSnapshot: {
      uid: targetUid,
      fullName: staffName,
      email: typeof targetData.email === 'string' ? targetData.email : undefined,
      avatarUrl:
        typeof targetData.avatarUrl === 'string' ? targetData.avatarUrl : null,
    },
    orgSnapshot: {
      id: orgId,
      name: String(orgData.name ?? 'Kurum'),
      slug: String(orgData.slug ?? orgId),
      orgType,
    },
    joinedAt: now,
    updatedAt: now,
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
  });

  return {
    membershipId,
    targetUid,
    staffName,
    roleId: input.roleId,
    secondaryRoleIds,
    status,
    affiliatedSynced: false,
  };
}

export async function fallbackAssignOrgCoachToStudent(
  input: AssignOrgCoachToStudentInput
): Promise<AssignOrgCoachToStudentResult> {
  const orgId = assertValidSegment(input.orgId, 'orgId');
  const studentId = assertValidSegment(input.studentId, 'studentId');
  const coachId = assertValidSegment(input.coachId, 'coachId');
  await requireOrgAdminOrHq(orgId);

  const [studentSnap, coachSnap, orgSnap] = await Promise.all([
    getDoc(doc(db, 'users', studentId)),
    getDoc(doc(db, 'users', coachId)),
    getDoc(doc(db, 'organizations', orgId)),
  ]);

  const studentData = studentSnap.exists()
    ? (studentSnap.data() as Record<string, unknown>)
    : {};
  const coachData = coachSnap.exists()
    ? (coachSnap.data() as Record<string, unknown>)
    : {};
  const orgData = orgSnap.exists()
    ? (orgSnap.data() as Record<string, unknown>)
    : {};

  const studentName = resolveFullName(studentData, 'Öğrenci');
  const coachName = resolveFullName(coachData, 'Koç');
  const linkId = `${studentId}_${coachId}_coach_${orgId}`;
  const now = Timestamp.now();

  await setDoc(doc(db, 'student_provider_links', linkId), {
    id: linkId,
    studentId,
    providerId: coachId,
    providerRole: 'coach',
    contextType: 'organization',
    orgId,
    subjectIds: input.subjectIds ?? [],
    requestSource: 'org_assigned',
    requestMessage: null,
    billingModel: 'org_quota',
    prepaidTierCode: null,
    accessStatus: 'active',
    currentPeriodStart: now,
    currentPeriodEnd: null,
    gracePeriodEnd: null,
    lockedAt: null,
    lockedFeatures: [],
    lastPrepaidDeductionTxId: null,
    permissions: {
      canViewAllExams: true,
      canViewPsychometrics: true,
      canAssignTasks: true,
      canViewOtherTutorsTasks: true,
    },
    studentSnapshot: {
      uid: studentId,
      fullName: studentName,
      avatarUrl: null,
    },
    providerSnapshot: {
      uid: coachId,
      fullName: coachName,
      providerRole: 'coach',
      orgId,
      orgName: String(orgData.name ?? 'Kurum'),
    },
    startedAt: now,
    endedAt: null,
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
    createdAt: now,
    updatedAt: now,
  });

  await updateDoc(doc(db, 'users', studentId), {
    activeCoachId: coachId,
    activeCoachOrgId: orgId,
    activeCoachLinkId: linkId,
    updatedAt: now,
  }).catch(() => undefined);

  return {
    linkId,
    studentId,
    coachId,
    studentName,
    coachName,
    billingModel: 'org_quota',
  };
}

export async function fallbackRemoveOrgMemberSafe(
  input: RemoveOrgMemberSafeInput
): Promise<RemoveOrgMemberSafeResult> {
  const orgId = assertValidSegment(input.orgId, 'orgId');
  const targetUserId = assertValidSegment(input.targetUserId, 'targetUserId');
  const actorUid = await requireOrgAdminOrHq(orgId);

  const orgSnap = await getDoc(doc(db, 'organizations', orgId));
  if (orgSnap.exists()) {
    const orgData = orgSnap.data() as Record<string, unknown>;
    if (orgData.ownerUserId === targetUserId) {
      throw new AppError(
        'OWNER_SELF_LOCKOUT_PREVENTED',
        'Kurum sahibi kendi kurumsal yönetici üyeliğini kaldıramaz.',
        'warning'
      );
    }
  }

  const membershipId = `${orgId}_${targetUserId}`;
  const now = Timestamp.now();

  await updateDoc(doc(db, 'memberships', membershipId), {
    status: 'suspended',
    isDeleted: true,
    deletedAt: now,
    deletedBy: actorUid,
    updatedAt: now,
  });

  let closedLinksCount = 0;
  try {
    const linksSnap = await getDocs(
      query(
        collection(db, 'student_provider_links'),
        where('orgId', '==', orgId),
        where('studentId', '==', targetUserId),
        limit(20)
      )
    );
    for (const d of linksSnap.docs) {
      await updateDoc(d.ref, {
        accessStatus: 'ended_by_provider',
        endedAt: now,
        updatedAt: now,
      }).catch(() => undefined);
      closedLinksCount += 1;
    }
  } catch {
    // Ignore if no active links to close
  }

  return {
    membershipId,
    targetUserId,
    closedLinksCount,
  };
}

export async function fallbackEnrollInOnlineCourse(
  input: EnrollInOnlineCourseInput
): Promise<EnrollInOnlineCourseResult> {
  const studentId = requireCurrentUid();
  const courseId = assertValidSegment(input.courseId, 'courseId');
  const courseSnap = await getDoc(doc(db, 'courses', courseId));
  if (!courseSnap.exists()) {
    throw new AppError('NOT_FOUND', 'Online eğitim bulunamadı.', 'warning');
  }
  const course = courseSnap.data() as Record<string, unknown>;
  const price = Number(course.price ?? 0);
  const orgId = typeof course.orgId === 'string' ? course.orgId : null;
  const isPlatformFirstParty =
    course.isPlatformOwned === true ||
    course.ownerType === 'platform' ||
    course.sellerType === 'platform';

  if (price > 0 && isPlatformFirstParty) {
    throw new AppError(
      'PAYMENT_REQUIRED_USE_CHECKOUT',
      'Ücretli platform eğitimi için ödeme adımını tamamlayınız.',
      'warning'
    );
  }

  const enrollmentId = `${courseId}_${studentId}`;
  const enrollmentRef = doc(db, 'course_enrollments', enrollmentId);
  const existing = await getDoc(enrollmentRef).catch(() => null);
  if (existing && existing.exists()) {
    const eData = existing.data() as Record<string, unknown>;
    return {
      enrollmentId,
      courseId,
      studentId,
      orgId,
      alreadyEnrolled: true,
      progressPercent: Number(eData.progressPercent ?? 0),
      pricePaid: Number(eData.pricePaid ?? 0),
      status:
        (eData.enrollmentStatus as CourseEnrollmentStatusValue) ?? 'active',
      paymentStatus:
        eData.paymentStatus === 'pay_to_instructor'
          ? 'direct_to_instructor'
          : ((eData.paymentStatus as CourseEnrollmentPaymentStatusValue) ??
              'free'),
    };
  }

  const isFree = price <= 0;
  const enrollmentStatus: CourseEnrollmentStatusValue = isFree
    ? 'active'
    : 'pending_instructor_approval';
  const firestorePaymentStatus = isFree ? 'free' : 'pay_to_instructor';
  const resultPaymentStatus: CourseEnrollmentPaymentStatusValue = isFree
    ? 'free'
    : 'direct_to_instructor';
  const now = Timestamp.now();

  await setDoc(enrollmentRef, {
    id: enrollmentId,
    courseId,
    studentId,
    orgId,
    enrollmentStatus,
    paymentStatus: firestorePaymentStatus,
    pricePaid: 0,
    completedLessonIds: [],
    progressPercent: 0,
    isCompleted: false,
    enrolledAt: now,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
  });

  return {
    enrollmentId,
    courseId,
    studentId,
    orgId,
    alreadyEnrolled: false,
    progressPercent: 0,
    pricePaid: 0,
    status: enrollmentStatus,
    paymentStatus: resultPaymentStatus,
  };
}

export async function fallbackApproveThirdPartyCourseEnrollment(
  input: ApproveThirdPartyCourseEnrollmentInput
): Promise<ApproveThirdPartyCourseEnrollmentResult> {
  const actorUid = requireCurrentUid();
  const courseId = assertValidSegment(input.courseId, 'courseId');
  const studentId = assertValidSegment(input.studentId, 'studentId');

  const courseSnap = await getDoc(doc(db, 'courses', courseId));
  if (!courseSnap.exists()) {
    throw new AppError('NOT_FOUND', 'Eğitim kaydı bulunamadı.', 'warning');
  }
  const course = courseSnap.data() as Record<string, unknown>;
  const isInstructor = course.instructorId === actorUid;
  const isHq = await isHqAdminActor(actorUid);
  const isOrgAdmin =
    typeof course.orgId === 'string'
      ? await hasOrgAdminRole(actorUid, course.orgId, ['institution_admin'])
      : false;

  if (!isInstructor && !isHq && !isOrgAdmin) {
    throw new AppError(
      'PERMISSION_DENIED',
      'Bu eğitim kaydını yalnızca ilgili eğitmen veya kurum yöneticisi onaylayabilir.',
      'warning'
    );
  }

  const enrollmentId = `${courseId}_${studentId}`;
  const nextStatus: 'active' | 'rejected' =
    input.decision === 'approve' ? 'active' : 'rejected';

  await updateDoc(doc(db, 'course_enrollments', enrollmentId), {
    enrollmentStatus: nextStatus,
    status: nextStatus,
    instructorNote: input.note?.trim() || null,
    approvedBy: actorUid,
    approvedAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
  });

  return {
    enrollmentId,
    courseId,
    studentId,
    status: nextStatus,
    decision: input.decision,
  };
}

export async function fallbackUpdateCourseLessonProgress(
  input: UpdateCourseLessonProgressInput
): Promise<UpdateCourseLessonProgressResult> {
  const studentId = requireCurrentUid();
  const courseId = assertValidSegment(input.courseId, 'courseId');
  const lessonId = assertValidSegment(input.lessonId, 'lessonId');
  const enrollmentId = `${courseId}_${studentId}`;
  const enrollmentRef = doc(db, 'course_enrollments', enrollmentId);

  const [enrollSnap, lessonsSnap] = await Promise.all([
    getDoc(enrollmentRef),
    getDocs(query(collection(db, 'courses', courseId, 'lessons'), limit(100))),
  ]);

  if (!enrollSnap.exists()) {
    throw new AppError('NOT_FOUND', 'Aktif eğitim kaydınız bulunamadı.', 'warning');
  }

  const data = enrollSnap.data() as Record<string, unknown>;
  const currentIds = Array.isArray(data.completedLessonIds)
    ? data.completedLessonIds.map(String)
    : [];
  const nextSet = new Set(currentIds);
  if (input.completed) {
    nextSet.add(lessonId);
  } else {
    nextSet.delete(lessonId);
  }
  const completedLessonIds = Array.from(nextSet);
  const totalLessons = Math.max(lessonsSnap.size, completedLessonIds.length, 1);
  const progressPercent = Math.min(
    100,
    Math.round((completedLessonIds.length / totalLessons) * 100)
  );
  const isCompleted = progressPercent >= 100;
  const now = Timestamp.now();

  await updateDoc(enrollmentRef, {
    completedLessonIds,
    progressPercent,
    isCompleted,
    completedAt: isCompleted ? now : null,
    updatedAt: now,
  });

  return {
    enrollmentId,
    courseId,
    lessonId,
    completedLessonIds,
    progressPercent,
    isCompleted,
  };
}
