// FILE: functions/src/institution/institution-ops.functions.ts
import type { Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { isSuperAdminActor } from '../auth/staff-permissions.js';
import { db, FieldValue, Timestamp } from '../infra/firebase-admin.js';
import {
  assertValidSegment,
  buildDeterministicLinkId,
  buildTtlTimestamp,
} from '../utils/link-guards.js';

const FUNCTION_OPTIONS = {
  region: 'europe-west1' as const,
  cors: true,
};

const ALLOWED_STAFF_ROLES = new Set<string>([
  'coach',
  'private_tutor',
  'counselor',
  'receptionist',
  'institution_admin',
]);

const FORBIDDEN_PRIVILEGED_ROLES = new Set<string>([
  'super_admin',
  'hq_admin',
  'hq_support',
  'hq_finance',
]);

function requireAuthUid(auth: { uid?: string } | undefined): string {
  const uid = auth?.uid?.trim();
  if (!uid) {
    throw new HttpsError(
      'unauthenticated',
      'Bu işlem için oturum açmanız gerekir.'
    );
  }
  return uid;
}

function resolveFullName(
  userData: Record<string, unknown> | undefined,
  fallback = 'Kullanıcı'
): string {
  const first =
    typeof userData?.firstName === 'string' ? userData.firstName.trim() : '';
  const last =
    typeof userData?.lastName === 'string' ? userData.lastName.trim() : '';
  const combined = `${first} ${last}`.trim();
  return combined || fallback;
}

export interface VerifiedInstitutionContext {
  orgId: string;
  orgData: Record<string, unknown>;
  isSuperAdmin: boolean;
}

/**
 * Ortak Yetki & Kiracı Doğrulayıcı
 * Çağıran kullanıcının `super_admin` olduğunu VEYA `memberships/{orgId}_{actorUid}`
 * dokümanında aktif `institution_admin` / `org.manage` yetkisine sahip olduğunu doğrular.
 */
export async function assertInstitutionAdmin(
  firestoreDb: Firestore,
  actorUid: string,
  actorClaims: Record<string, unknown> | undefined,
  orgId: string
): Promise<VerifiedInstitutionContext> {
  const cleanOrgId = assertValidSegment(orgId, 'orgId');
  const orgRef = firestoreDb.collection('organizations').doc(cleanOrgId);
  const actorUserRef = firestoreDb.collection('users').doc(actorUid);
  const membershipRef = firestoreDb
    .collection('memberships')
    .doc(`${cleanOrgId}_${actorUid}`);

  const [orgSnap, actorUserSnap, membershipSnap] = await Promise.all([
    orgRef.get(),
    actorUserRef.get(),
    membershipRef.get(),
  ]);

  if (!orgSnap.exists) {
    throw new HttpsError('not-found', 'Kurum kaydı bulunamadı.');
  }
  const orgData = orgSnap.data() ?? {};
  if (orgData.isDeleted === true) {
    throw new HttpsError('not-found', 'Kurum kaydı silinmiş.');
  }
  if (orgData.status === 'suspended') {
    throw new HttpsError(
      'failed-precondition',
      'ORG_SUSPENDED: Kurum hesabı askıya alınmış durumda; kurumsal mutasyon yapılamaz.'
    );
  }

  const actorUserData = actorUserSnap.exists ? (actorUserSnap.data() ?? {}) : {};
  const isSuperAdmin =
    actorUserData.primaryRoleId === 'super_admin' ||
    (await isSuperAdminActor(firestoreDb, actorUid, actorClaims));

  if (isSuperAdmin) {
    return { orgId: cleanOrgId, orgData, isSuperAdmin: true };
  }

  if (!membershipSnap.exists) {
    throw new HttpsError(
      'permission-denied',
      'INSTITUTION_ADMIN_REQUIRED: Bu kurumda aktif yönetici üyeliğiniz bulunmamaktadır.'
    );
  }

  const memData = membershipSnap.data() ?? {};
  const isMemActive =
    memData.isDeleted !== true && memData.status === 'active';
  const roleId = typeof memData.roleId === 'string' ? memData.roleId : '';
  const overrides = (memData.permissionOverrides ?? {}) as {
    grant?: unknown[];
  };
  const grantedList = Array.isArray(overrides.grant)
    ? overrides.grant.filter((g): g is string => typeof g === 'string')
    : [];

  const hasAdminRoleOrPerm =
    roleId === 'institution_admin' ||
    grantedList.includes('org.manage') ||
    grantedList.includes('org.members.manage');

  if (!isMemActive || !hasAdminRoleOrPerm) {
    throw new HttpsError(
      'permission-denied',
      'INSTITUTION_ADMIN_REQUIRED: Bu işlem için Kurum Yöneticisi (institution_admin) yetkisi gereklidir.'
    );
  }

  return { orgId: cleanOrgId, orgData, isSuperAdmin: false };
}

async function findTargetUserByEmailOrCode(
  rawIdentifier: string
): Promise<{ uid: string; data: Record<string, unknown> } | null> {
  const clean = rawIdentifier.trim();
  if (!clean) return null;

  // 1. Doğrudan UID ile kontrol
  if (!clean.includes('@')) {
    const directSnap = await db.collection('users').doc(clean).get();
    if (directSnap.exists) {
      const d = directSnap.data() ?? {};
      if (d.isDeleted !== true) {
        return { uid: directSnap.id, data: d };
      }
    }
  }

  // 2. E-posta ile kontrol (küçük harf normalize)
  const emailCandidate = clean.toLowerCase();
  const byEmailSnap = await db
    .collection('users')
    .where('email', '==', emailCandidate)
    .limit(5)
    .get();

  for (const docSnap of byEmailSnap.docs) {
    const d = docSnap.data() ?? {};
    if (d.isDeleted !== true) {
      return { uid: docSnap.id, data: d };
    }
  }

  // 3. Orijinal case e-posta ile kontrol
  if (emailCandidate !== clean) {
    const byExactEmailSnap = await db
      .collection('users')
      .where('email', '==', clean)
      .limit(5)
      .get();
    for (const docSnap of byExactEmailSnap.docs) {
      const d = docSnap.data() ?? {};
      if (d.isDeleted !== true) {
        return { uid: docSnap.id, data: d };
      }
    }
  }

  return null;
}

/**
 * 1. enrollOrgStudent
 * Kuruma öğrenci kaydı:
 * - Tek aktif dershane kuralı (`users.activeCourseOrgId`)
 * - Kurum lisans öğrenci koltuk kotası (`organizations.license.maxStudents`)
 * - Deterministik üyelik (`memberships/{orgId}_{studentUid}`)
 */
export const enrollOrgStudent = onCall(FUNCTION_OPTIONS, async (request) => {
  const actorUid = requireAuthUid(request.auth);
  const raw = (request.data ?? {}) as {
    orgId?: unknown;
    studentEmailOrCode?: unknown;
    branchId?: unknown;
    classId?: unknown;
  };

  const orgId = assertValidSegment(raw.orgId, 'orgId');
  const studentEmailOrCode =
    typeof raw.studentEmailOrCode === 'string'
      ? raw.studentEmailOrCode.trim()
      : '';
  if (!studentEmailOrCode) {
    throw new HttpsError(
      'invalid-argument',
      'Öğrenci e-posta adresi veya kullanıcı kodu zorunludur.'
    );
  }

  const branchId =
    typeof raw.branchId === 'string' && raw.branchId.trim()
      ? raw.branchId.trim()
      : null;
  const classId =
    typeof raw.classId === 'string' && raw.classId.trim()
      ? raw.classId.trim()
      : null;

  await assertInstitutionAdmin(
    db,
    actorUid,
    request.auth?.token as Record<string, unknown> | undefined,
    orgId
  );

  const targetUser = await findTargetUserByEmailOrCode(studentEmailOrCode);
  if (!targetUser) {
    throw new HttpsError(
      'not-found',
      'STUDENT_NOT_FOUND: Girilen e-posta adresi veya kod ile eşleşen aktif bir öğrenci hesabı bulunamadı.'
    );
  }

  const studentUid = targetUser.uid;
  const primaryRole =
    typeof targetUser.data.primaryRoleId === 'string'
      ? targetUser.data.primaryRoleId
      : 'student';
  if (primaryRole !== 'student') {
    throw new HttpsError(
      'failed-precondition',
      'STUDENT_NOT_FOUND: Belirtilen kullanıcı bir öğrenci hesabına sahip değil.'
    );
  }

  const membershipId = `${orgId}_${studentUid}`;
  const orgRef = db.collection('organizations').doc(orgId);
  const studentRef = db.collection('users').doc(studentUid);
  const membershipRef = db.collection('memberships').doc(membershipId);
  const activeStudentsQuery = db
    .collection('memberships')
    .where('orgId', '==', orgId)
    .where('roleId', '==', 'student')
    .where('status', '==', 'active');

  const result = await db.runTransaction(async (tx) => {
    const [orgSnap, studentSnap, existingMemSnap, activeMembersSnap] =
      await Promise.all([
        tx.get(orgRef),
        tx.get(studentRef),
        tx.get(membershipRef),
        tx.get(activeStudentsQuery),
      ]);

    if (!orgSnap.exists) {
      throw new HttpsError('not-found', 'Kurum kaydı bulunamadı.');
    }
    const orgData = orgSnap.data() ?? {};
    if (orgData.status === 'suspended' || orgData.isDeleted === true) {
      throw new HttpsError(
        'failed-precondition',
        'ORG_SUSPENDED: Kurum hesabı askıda olduğu için öğrenci kaydı yapılamaz.'
      );
    }

    if (!studentSnap.exists) {
      throw new HttpsError('not-found', 'STUDENT_NOT_FOUND: Öğrenci bulunamadı.');
    }
    const studentData = studentSnap.data() ?? {};

    // Tek Aktif Dershane Kuralı
    const currentActiveOrgId =
      typeof studentData.activeCourseOrgId === 'string' &&
      studentData.activeCourseOrgId.trim()
        ? studentData.activeCourseOrgId.trim()
        : null;

    if (currentActiveOrgId && currentActiveOrgId !== orgId) {
      const otherMemRef = db
        .collection('memberships')
        .doc(`${currentActiveOrgId}_${studentUid}`);
      const otherMemSnap = await tx.get(otherMemRef);
      const otherMemData = otherMemSnap.data() ?? {};
      if (
        otherMemSnap.exists &&
        otherMemData.isDeleted !== true &&
        otherMemData.status === 'active'
      ) {
        throw new HttpsError(
          'failed-precondition',
          'STUDENT_ALREADY_IN_ANOTHER_ORG: Bu öğrenci şu anda başka bir aktif eğitim kurumuna (dershane/kolej) kayıtlıdır. Aynı anda yalnızca 1 aktif kurum üyeliği olabilir.'
        );
      }
    }

    const existingMemData = existingMemSnap.exists
      ? (existingMemSnap.data() ?? {})
      : null;
    const isAlreadyActiveInOrg =
      existingMemData !== null &&
      existingMemData.isDeleted !== true &&
      existingMemData.status === 'active';

    // Aktif öğrenci sayısını hesapla (isDeleted !== true)
    const activeStudentDocs = activeMembersSnap.docs.filter((d) => {
      const data = d.data();
      return data.isDeleted !== true && d.id !== membershipId;
    });
    const currentActiveStudentsCount = activeStudentDocs.length;

    const licenseObj = (orgData.license ?? {}) as { maxStudents?: unknown };
    const maxStudents =
      typeof licenseObj.maxStudents === 'number' &&
      Number.isFinite(licenseObj.maxStudents)
        ? licenseObj.maxStudents
        : 100;

    if (!isAlreadyActiveInOrg && currentActiveStudentsCount >= maxStudents) {
      throw new HttpsError(
        'resource-exhausted',
        `ORG_STUDENT_QUOTA_EXCEEDED: Kurum öğrenci lisans kotası (${currentActiveStudentsCount}/${maxStudents}) dolmuştur.`
      );
    }

    const now = Timestamp.now();
    const fullName = resolveFullName(studentData, 'Öğrenci');
    const email =
      typeof studentData.email === 'string' ? studentData.email : null;
    const avatarUrl =
      typeof studentData.avatarUrl === 'string' ? studentData.avatarUrl : null;

    const previousClassId =
      existingMemData && typeof existingMemData.classId === 'string'
        ? existingMemData.classId
        : null;

    tx.set(
      membershipRef,
      {
        id: membershipId,
        orgId,
        userId: studentUid,
        userSnapshot: {
          fullName,
          email,
          avatarUrl,
        },
        roleId: 'student',
        membershipScope: 'full_course',
        secondaryRoleIds: [],
        branchId,
        classId,
        permissionOverrides: existingMemData?.permissionOverrides ?? {
          grant: [],
          revoke: [],
        },
        status: 'active',
        joinedAt: existingMemData?.joinedAt ?? now,
        isDeleted: false,
        createdAt: existingMemData?.createdAt ?? now,
        updatedAt: now,
      },
      { merge: true }
    );

    tx.set(
      studentRef,
      {
        activeCourseOrgId: orgId,
        defaultOrgId:
          typeof studentData.defaultOrgId === 'string' &&
          studentData.defaultOrgId
            ? studentData.defaultOrgId
            : orgId,
        updatedAt: now,
      },
      { merge: true }
    );

    if (classId && classId !== previousClassId) {
      const newClassRef = db.collection('organization_classes').doc(classId);
      tx.set(
        newClassRef,
        {
          studentCount: FieldValue.increment(1),
          updatedAt: now,
        },
        { merge: true }
      );
    }

    const orgName =
      typeof orgData.name === 'string' ? orgData.name : 'Eğitim Kurumu';

    const notifRef = db.collection('notifications').doc();
    tx.set(notifRef, {
      id: notifRef.id,
      userId: studentUid,
      orgId,
      title: 'Kurumsal Öğrenci Kaydınız Tamamlandı',
      body: `${orgName} kurumuna öğrenci kaydınız aktif edildi.`,
      type: 'institution_enrollment',
      actionUrl: '/ogrenci/ozet',
      isRead: false,
      createdAt: now,
      expiresAt: buildTtlTimestamp(60),
    });

    const auditRef = db.collection('audit_logs').doc();
    tx.set(auditRef, {
      id: auditRef.id,
      orgId,
      actorId: actorUid,
      actionType: 'ENROLL_ORG_STUDENT',
      targetCollection: 'memberships',
      targetId: membershipId,
      changes: {
        before: existingMemData
          ? { status: existingMemData.status, isDeleted: existingMemData.isDeleted }
          : null,
        after: {
          studentUid,
          roleId: 'student',
          branchId,
          classId,
          status: 'active',
        },
      },
      ipHash: null,
      userAgent: 'cloud-functions/enrollOrgStudent',
      createdAt: now,
      expiresAt: buildTtlTimestamp(365),
    });

    return {
      membershipId,
      studentId: studentUid,
      studentName: fullName,
      activeStudentCount: currentActiveStudentsCount + 1,
      maxStudents,
    };
  });

  return result;
});

/**
 * 2. manageOrgStaffMembership
 * Kurum eğitimci ve personel kadro yönetimi + `provider_profiles.affiliatedOrgIds` anti-poaching senkronizasyonu.
 */
export const manageOrgStaffMembership = onCall(
  FUNCTION_OPTIONS,
  async (request) => {
    const actorUid = requireAuthUid(request.auth);
    const raw = (request.data ?? {}) as {
      orgId?: unknown;
      targetEmailOrUid?: unknown;
      roleId?: unknown;
      secondaryRoleIds?: unknown;
      branchId?: unknown;
      status?: unknown;
    };

    const orgId = assertValidSegment(raw.orgId, 'orgId');
    const targetEmailOrUid =
      typeof raw.targetEmailOrUid === 'string'
        ? raw.targetEmailOrUid.trim()
        : '';
    if (!targetEmailOrUid) {
      throw new HttpsError(
        'invalid-argument',
        'Personel e-posta adresi veya kullanıcı ID zorunludur.'
      );
    }

    const roleId = typeof raw.roleId === 'string' ? raw.roleId.trim() : '';
    if (
      FORBIDDEN_PRIVILEGED_ROLES.has(roleId) ||
      !ALLOWED_STAFF_ROLES.has(roleId)
    ) {
      throw new HttpsError(
        'invalid-argument',
        'ROLE_NOT_ALLOWED: Kurum kadrosuna yalnızca coach, private_tutor, counselor, receptionist veya institution_admin rolleri atanabilir.'
      );
    }

    const secondaryRoleIds = Array.isArray(raw.secondaryRoleIds)
      ? Array.from(
          new Set(
            raw.secondaryRoleIds
              .filter((r): r is string => typeof r === 'string')
              .map((r) => r.trim())
              .filter(
                (r) =>
                  ALLOWED_STAFF_ROLES.has(r) &&
                  !FORBIDDEN_PRIVILEGED_ROLES.has(r) &&
                  r !== roleId
              )
          )
        )
      : [];

    const branchId =
      typeof raw.branchId === 'string' && raw.branchId.trim()
        ? raw.branchId.trim()
        : null;
    const status =
      raw.status === 'suspended' ? ('suspended' as const) : ('active' as const);

    const { orgData } = await assertInstitutionAdmin(
      db,
      actorUid,
      request.auth?.token as Record<string, unknown> | undefined,
      orgId
    );

    const targetUser = await findTargetUserByEmailOrCode(targetEmailOrUid);
    if (!targetUser) {
      throw new HttpsError(
        'not-found',
        'STAFF_USER_NOT_FOUND: Girilen e-posta veya kullanıcı ID ile eşleşen aktif bir hesap bulunamadı.'
      );
    }

    const targetUid = targetUser.uid;
    if (
      status === 'suspended' &&
      typeof orgData.ownerUserId === 'string' &&
      orgData.ownerUserId === targetUid
    ) {
      throw new HttpsError(
        'failed-precondition',
        'OWNER_SELF_LOCKOUT_PREVENTED: Kurum sahibinin kadro üyeliği askıya alınamaz.'
      );
    }

    const membershipId = `${orgId}_${targetUid}`;
    const membershipRef = db.collection('memberships').doc(membershipId);
    const providerProfileRef = db.collection('provider_profiles').doc(targetUid);
    const userRef = db.collection('users').doc(targetUid);

    const [existingMemSnap, providerProfileSnap] = await Promise.all([
      membershipRef.get(),
      providerProfileRef.get(),
    ]);

    const existingMemData = existingMemSnap.exists
      ? (existingMemSnap.data() ?? {})
      : null;

    const now = Timestamp.now();
    const fullName = resolveFullName(targetUser.data, 'Eğitimci / Personel');
    const email =
      typeof targetUser.data.email === 'string' ? targetUser.data.email : null;
    const avatarUrl =
      typeof targetUser.data.avatarUrl === 'string'
        ? targetUser.data.avatarUrl
        : null;

    const batch = db.batch();

    batch.set(
      membershipRef,
      {
        id: membershipId,
        orgId,
        userId: targetUid,
        userSnapshot: {
          fullName,
          email,
          avatarUrl,
        },
        roleId,
        secondaryRoleIds,
        branchId,
        classId: null,
        permissionOverrides: existingMemData?.permissionOverrides ?? {
          grant: [],
          revoke: [],
        },
        status,
        joinedAt: existingMemData?.joinedAt ?? now,
        isDeleted: false,
        createdAt: existingMemData?.createdAt ?? now,
        updatedAt: now,
      },
      { merge: true }
    );

    if (!targetUser.data.defaultOrgId && status === 'active') {
      batch.set(
        userRef,
        {
          defaultOrgId: orgId,
          updatedAt: now,
        },
        { merge: true }
      );
    }

    // Anti-Poaching Senkronizasyonu: coach veya private_tutor ise provider_profiles.affiliatedOrgIds güncelle
    const allAssignedRoles = new Set([roleId, ...secondaryRoleIds]);
    const isEducatorRole =
      allAssignedRoles.has('coach') ||
      allAssignedRoles.has('private_tutor') ||
      allAssignedRoles.has('counselor');

    let affiliatedSynced = false;
    if (status === 'active' && isEducatorRole) {
      affiliatedSynced = true;
      if (providerProfileSnap.exists) {
        batch.set(
          providerProfileRef,
          {
            affiliatedOrgIds: FieldValue.arrayUnion(orgId),
            updatedAt: now,
          },
          { merge: true }
        );
      } else {
        batch.set(
          providerProfileRef,
          {
            id: targetUid,
            providerTypes: Array.from(allAssignedRoles).filter((r) =>
              ['coach', 'private_tutor', 'counselor'].includes(r)
            ),
            headline: `${fullName} — Kurumsal Eğitimci`,
            bio: null,
            city:
              typeof orgData.city === 'string'
                ? orgData.city
                : typeof targetUser.data.city === 'string'
                  ? targetUser.data.city
                  : 'İstanbul',
            district:
              typeof orgData.district === 'string' ? orgData.district : null,
            geoLat: null,
            geoLng: null,
            deliveryModes: ['online', 'face_to_face'],
            levelIds: ['tyt', 'ayt', 'lgs'],
            subjectIds: [],
            experienceYears: 1,
            displayHourlyRate: null,
            ratingAvg: 5,
            reviewCount: 0,
            activeStudentCount: 0,
            affiliatedOrgIds: [orgId],
            isVerified: true,
            isDiscoverable: true,
            isDeleted: false,
            createdAt: now,
            updatedAt: now,
          },
          { merge: true }
        );
      }
    } else if (providerProfileSnap.exists) {
      batch.set(
        providerProfileRef,
        {
          affiliatedOrgIds: FieldValue.arrayRemove(orgId),
          updatedAt: now,
        },
        { merge: true }
      );
    }

    const orgName =
      typeof orgData.name === 'string' ? orgData.name : 'Eğitim Kurumu';
    const notifRef = db.collection('notifications').doc();
    batch.set(notifRef, {
      id: notifRef.id,
      userId: targetUid,
      orgId,
      title:
        status === 'active'
          ? 'Kurumsal Kadro Atamanız Güncellendi'
          : 'Kurumsal Kadro Üyeliğiniz Askıya Alındı',
      body: `${orgName} kurumundaki kadro rolünüz (${roleId}) ${status === 'active' ? 'aktif edildi' : 'askıya alındı'}.`,
      type: 'institution_staff_update',
      actionUrl: '/kurum/ozet',
      isRead: false,
      createdAt: now,
      expiresAt: buildTtlTimestamp(60),
    });

    const auditRef = db.collection('audit_logs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      orgId,
      actorId: actorUid,
      actionType: 'MANAGE_ORG_STAFF_MEMBERSHIP',
      targetCollection: 'memberships',
      targetId: membershipId,
      changes: {
        before: existingMemData
          ? {
              roleId: existingMemData.roleId,
              status: existingMemData.status,
              branchId: existingMemData.branchId,
            }
          : null,
        after: {
          targetUid,
          roleId,
          secondaryRoleIds,
          branchId,
          status,
          affiliatedSynced,
        },
      },
      ipHash: null,
      userAgent: 'cloud-functions/manageOrgStaffMembership',
      createdAt: now,
      expiresAt: buildTtlTimestamp(365),
    });

    await batch.commit();

    return {
      membershipId,
      targetUid,
      staffName: fullName,
      roleId,
      secondaryRoleIds,
      status,
      affiliatedSynced,
    };
  }
);

/**
 * 3. assignOrgCoachToStudent
 * Kurum içi öğrenciye kurumsal koç atama (Bireysel 28 günlük ön ödemeli cüzdandan KESİNLİKLE düşmez,
 * `contextType: 'organization'`, `billingModel: 'org_quota'`).
 */
export const assignOrgCoachToStudent = onCall(
  FUNCTION_OPTIONS,
  async (request) => {
    const actorUid = requireAuthUid(request.auth);
    const raw = (request.data ?? {}) as {
      orgId?: unknown;
      studentId?: unknown;
      coachId?: unknown;
      subjectIds?: unknown;
    };

    const orgId = assertValidSegment(raw.orgId, 'orgId');
    const studentId = assertValidSegment(raw.studentId, 'studentId');
    const coachId = assertValidSegment(raw.coachId, 'coachId');
    const subjectIds = Array.isArray(raw.subjectIds)
      ? Array.from(
          new Set(
            raw.subjectIds
              .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
              .map((s) => s.trim())
          )
        )
      : [];

    await assertInstitutionAdmin(
      db,
      actorUid,
      request.auth?.token as Record<string, unknown> | undefined,
      orgId
    );

    const orgRef = db.collection('organizations').doc(orgId);
    const studentMemRef = db
      .collection('memberships')
      .doc(`${orgId}_${studentId}`);
    const coachMemRef = db.collection('memberships').doc(`${orgId}_${coachId}`);
    const studentUserRef = db.collection('users').doc(studentId);
    const coachUserRef = db.collection('users').doc(coachId);
    const linkId = buildDeterministicLinkId(
      studentId,
      coachId,
      'coach',
      orgId
    );
    const linkRef = db.collection('student_provider_links').doc(linkId);

    const activeCoachLinksQuery = db
      .collection('student_provider_links')
      .where('studentId', '==', studentId)
      .where('providerRole', '==', 'coach')
      .where('accessStatus', '==', 'active');

    const result = await db.runTransaction(async (tx) => {
      const [
        orgSnap,
        studentMemSnap,
        coachMemSnap,
        studentUserSnap,
        coachUserSnap,
        existingLinkSnap,
        activeCoachLinksSnap,
      ] = await Promise.all([
        tx.get(orgRef),
        tx.get(studentMemRef),
        tx.get(coachMemRef),
        tx.get(studentUserRef),
        tx.get(coachUserRef),
        tx.get(linkRef),
        tx.get(activeCoachLinksQuery),
      ]);

      if (!orgSnap.exists) {
        throw new HttpsError('not-found', 'Kurum kaydı bulunamadı.');
      }
      const orgData = orgSnap.data() ?? {};
      const enabledModules = (orgData.enabledModules ?? {}) as {
        coaching?: unknown;
      };
      if (enabledModules.coaching === false) {
        throw new HttpsError(
          'failed-precondition',
          'Kurum paketinde Koçluk (coaching) modülü aktif değildir.'
        );
      }

      if (!studentMemSnap.exists) {
        throw new HttpsError(
          'failed-precondition',
          'Öğrenci bu kurumun aktif üyesi değildir.'
        );
      }
      const studentMemData = studentMemSnap.data() ?? {};
      if (
        studentMemData.isDeleted === true ||
        studentMemData.status !== 'active' ||
        studentMemData.roleId !== 'student'
      ) {
        throw new HttpsError(
          'failed-precondition',
          'Öğrencinin kurum üyeliği aktif durumda değildir.'
        );
      }

      if (!coachMemSnap.exists) {
        throw new HttpsError(
          'failed-precondition',
          'Seçilen eğitimci bu kurumun aktif kadrosunda yer almamaktadır.'
        );
      }
      const coachMemData = coachMemSnap.data() ?? {};
      const coachRole =
        typeof coachMemData.roleId === 'string' ? coachMemData.roleId : '';
      const coachSecRoles = Array.isArray(coachMemData.secondaryRoleIds)
        ? coachMemData.secondaryRoleIds
        : [];
      const isCoachCapable =
        coachRole === 'coach' ||
        coachRole === 'counselor' ||
        coachSecRoles.includes('coach') ||
        coachSecRoles.includes('counselor');

      if (
        coachMemData.isDeleted === true ||
        coachMemData.status !== 'active' ||
        !isCoachCapable
      ) {
        throw new HttpsError(
          'failed-precondition',
          'Seçilen personel aktif bir koç veya rehber öğretmen rolüne sahip değildir.'
        );
      }

      // Tek Aktif Koç Kontrolü
      const conflictingCoachLink = activeCoachLinksSnap.docs.find((docSnap) => {
        const d = docSnap.data();
        return d.providerId !== coachId;
      });
      if (conflictingCoachLink) {
        throw new HttpsError(
          'failed-precondition',
          'STUDENT_ALREADY_HAS_ACTIVE_COACH: Bu öğrenci şu anda başka bir aktif koç ile çalışmaktadır. Yeni atama için mevcut koçluk bağı sonlandırılmalıdır.'
        );
      }

      const studentUserData = studentUserSnap.exists
        ? (studentUserSnap.data() ?? {})
        : {};
      const coachUserData = coachUserSnap.exists
        ? (coachUserSnap.data() ?? {})
        : {};

      const studentName = resolveFullName(studentUserData, 'Öğrenci');
      const coachName = resolveFullName(coachUserData, 'Eğitim Koçu');
      const studentGrade =
        studentUserData.studentProfile &&
        typeof (studentUserData.studentProfile as { gradeLevel?: unknown })
          .gradeLevel === 'string'
          ? ((studentUserData.studentProfile as { gradeLevel: string }).gradeLevel)
          : null;

      const existingLinkData = existingLinkSnap.exists
        ? (existingLinkSnap.data() ?? {})
        : null;
      const now = Timestamp.now();

      // Sıfır Cüzdan Kesintisi: wallets/{coachId} dokunulmaz, billingModel: 'org_quota' yazılır
      tx.set(
        linkRef,
        {
          id: linkId,
          studentId,
          studentSnapshot: {
            fullName: studentName,
            avatarUrl:
              typeof studentUserData.avatarUrl === 'string'
                ? studentUserData.avatarUrl
                : null,
            gradeId: studentGrade,
          },
          providerId: coachId,
          providerRole: 'coach',
          contextType: 'organization',
          orgId,
          subjectIds,
          billingModel: 'org_quota',
          appliedTier: null,
          cycleFeePaid: 0,
          cycleNumber:
            typeof existingLinkData?.cycleNumber === 'number'
              ? existingLinkData.cycleNumber
              : 1,
          accessStatus: 'active',
          startedAt: existingLinkData?.startedAt ?? now,
          cycleStartsAt: now,
          cycleEndsAt: null,
          autoRenew: false,
          endedAt: null,
          endReason: null,
          createdAt: existingLinkData?.createdAt ?? now,
          updatedAt: now,
        },
        { merge: true }
      );

      tx.set(
        studentUserRef,
        {
          activeCoachId: coachId,
          activeCoachContext: 'organization',
          activeCoachOrgId: orgId,
          activeCoachLinkId: linkId,
          updatedAt: now,
        },
        { merge: true }
      );

      const orgName =
        typeof orgData.name === 'string' ? orgData.name : 'Eğitim Kurumu';

      const studentNotifRef = db.collection('notifications').doc();
      tx.set(studentNotifRef, {
        id: studentNotifRef.id,
        userId: studentId,
        orgId,
        title: 'Kurumsal Eğitim Koçunuz Atandı',
        body: `${orgName} bünyesinde eğitim koçunuz olarak ${coachName} atandı.`,
        type: 'org_coach_assigned',
        actionUrl: '/ogrenci/ozet',
        isRead: false,
        createdAt: now,
        expiresAt: buildTtlTimestamp(60),
      });

      const coachNotifRef = db.collection('notifications').doc();
      tx.set(coachNotifRef, {
        id: coachNotifRef.id,
        userId: coachId,
        orgId,
        title: 'Yeni Kurumsal Öğrenci Ataması',
        body: `${orgName} yönetimi tarafından ${studentName} portföyünüze kurumsal öğrenci olarak atandı.`,
        type: 'org_coach_assigned',
        actionUrl: '/koc/ogrenciler',
        isRead: false,
        createdAt: now,
        expiresAt: buildTtlTimestamp(60),
      });

      const auditRef = db.collection('audit_logs').doc();
      tx.set(auditRef, {
        id: auditRef.id,
        orgId,
        actorId: actorUid,
        actionType: 'ASSIGN_ORG_COACH_TO_STUDENT',
        targetCollection: 'student_provider_links',
        targetId: linkId,
        changes: {
          before: existingLinkData
            ? { accessStatus: existingLinkData.accessStatus }
            : null,
          after: {
            studentId,
            coachId,
            contextType: 'organization',
            billingModel: 'org_quota',
            cycleFeePaid: 0,
            accessStatus: 'active',
          },
        },
        ipHash: null,
        userAgent: 'cloud-functions/assignOrgCoachToStudent',
        createdAt: now,
        expiresAt: buildTtlTimestamp(365),
      });

      return {
        linkId,
        studentId,
        coachId,
        studentName,
        coachName,
        billingModel: 'org_quota' as const,
      };
    });

    return result;
  }
);

/**
 * 4. removeOrgMemberSafe
 * Kurumdan öğrenci veya personel çıkarma (Soft Delete + Aktif Bağ ve `affiliatedOrgIds` Temizliği).
 */
export const removeOrgMemberSafe = onCall(
  FUNCTION_OPTIONS,
  async (request) => {
    const actorUid = requireAuthUid(request.auth);
    const raw = (request.data ?? {}) as {
      orgId?: unknown;
      targetUserId?: unknown;
      reason?: unknown;
    };

    const orgId = assertValidSegment(raw.orgId, 'orgId');
    const targetUserId = assertValidSegment(raw.targetUserId, 'targetUserId');
    const reason =
      typeof raw.reason === 'string' && raw.reason.trim()
        ? raw.reason.trim().slice(0, 300)
        : 'Kurum yöneticisi tarafından üyelik sonlandırıldı.';

    const { orgData } = await assertInstitutionAdmin(
      db,
      actorUid,
      request.auth?.token as Record<string, unknown> | undefined,
      orgId
    );

    if (
      typeof orgData.ownerUserId === 'string' &&
      orgData.ownerUserId === targetUserId
    ) {
      throw new HttpsError(
        'failed-precondition',
        'OWNER_SELF_LOCKOUT_PREVENTED: Kurum sahibi (ownerUserId) kendi kurumsal üyeliğini silemez.'
      );
    }

    const membershipId = `${orgId}_${targetUserId}`;
    const membershipRef = db.collection('memberships').doc(membershipId);
    const targetUserRef = db.collection('users').doc(targetUserId);
    const providerProfileRef = db
      .collection('provider_profiles')
      .doc(targetUserId);

    const [memSnap, targetUserSnap, providerProfileSnap, studentLinksSnap, providerLinksSnap] =
      await Promise.all([
        membershipRef.get(),
        targetUserRef.get(),
        providerProfileRef.get(),
        db
          .collection('student_provider_links')
          .where('orgId', '==', orgId)
          .where('studentId', '==', targetUserId)
          .where('accessStatus', '==', 'active')
          .get(),
        db
          .collection('student_provider_links')
          .where('orgId', '==', orgId)
          .where('providerId', '==', targetUserId)
          .where('accessStatus', '==', 'active')
          .get(),
      ]);

    if (!memSnap.exists) {
      throw new HttpsError(
        'not-found',
        'Kurum üyelik kaydı bulunamadı.'
      );
    }

    const memData = memSnap.data() ?? {};
    const now = Timestamp.now();
    const batch = db.batch();

    // 1. Üyeliği Soft-Delete olarak işaretle
    batch.set(
      membershipRef,
      {
        status: 'suspended',
        isDeleted: true,
        updatedAt: now,
      },
      { merge: true }
    );

    // 2. Sınıf öğrenci sayacını düşür
    if (
      memData.roleId === 'student' &&
      typeof memData.classId === 'string' &&
      memData.classId.trim()
    ) {
      const classRef = db
        .collection('organization_classes')
        .doc(memData.classId.trim());
      batch.set(
        classRef,
        {
          studentCount: FieldValue.increment(-1),
          updatedAt: now,
        },
        { merge: true }
      );
    }

    // 3. Kullanıcı dokümanındaki kurumsal bağları temizle
    if (targetUserSnap.exists) {
      const uData = targetUserSnap.data() ?? {};
      const userUpdates: Record<string, unknown> = { updatedAt: now };
      if (uData.activeCourseOrgId === orgId) {
        userUpdates.activeCourseOrgId = null;
      }
      if (uData.activeCoachOrgId === orgId) {
        userUpdates.activeCoachId = null;
        userUpdates.activeCoachContext = null;
        userUpdates.activeCoachOrgId = null;
      }
      batch.set(targetUserRef, userUpdates, { merge: true });
    }

    // 4. Öğrencinin bu kuruma ait aktif student_provider_links kayıtlarını kapat
    let closedLinksCount = 0;
    for (const linkDoc of studentLinksSnap.docs) {
      batch.set(
        linkDoc.ref,
        {
          accessStatus: 'ended_by_provider',
          endedAt: now,
          endReason: reason,
          updatedAt: now,
        },
        { merge: true }
      );
      closedLinksCount += 1;
    }

    // 5. Eğitimcinin bu kuruma ait aktif student_provider_links kayıtlarını kapat ve öğrencilerin activeCoachId'sini sıfırla
    for (const linkDoc of providerLinksSnap.docs) {
      const lData = linkDoc.data() ?? {};
      batch.set(
        linkDoc.ref,
        {
          accessStatus: 'ended_by_provider',
          endedAt: now,
          endReason: reason,
          updatedAt: now,
        },
        { merge: true }
      );
      closedLinksCount += 1;

      if (
        typeof lData.studentId === 'string' &&
        lData.studentId.trim() &&
        lData.providerRole === 'coach'
      ) {
        const affectedStudentRef = db
          .collection('users')
          .doc(lData.studentId.trim());
        batch.set(
          affectedStudentRef,
          {
            activeCoachId: null,
            activeCoachContext: null,
            activeCoachOrgId: null,
            updatedAt: now,
          },
          { merge: true }
        );
      }
    }

    // 6. provider_profiles.affiliatedOrgIds içinden orgId çıkar
    if (providerProfileSnap.exists) {
      batch.set(
        providerProfileRef,
        {
          affiliatedOrgIds: FieldValue.arrayRemove(orgId),
          updatedAt: now,
        },
        { merge: true }
      );
    }

    // 7. Audit Log
    const auditRef = db.collection('audit_logs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      orgId,
      actorId: actorUid,
      actionType: 'REMOVE_ORG_MEMBER_SAFE',
      targetCollection: 'memberships',
      targetId: membershipId,
      changes: {
        before: {
          roleId: memData.roleId,
          status: memData.status,
          isDeleted: memData.isDeleted ?? false,
        },
        after: {
          status: 'suspended',
          isDeleted: true,
          closedLinksCount,
          reason,
        },
      },
      ipHash: null,
      userAgent: 'cloud-functions/removeOrgMemberSafe',
      createdAt: now,
      expiresAt: buildTtlTimestamp(365),
    });

    await batch.commit();

    return {
      membershipId,
      targetUserId,
      closedLinksCount,
    };
  }
);

const EXT_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function createExternalCoachingCodeCandidate(): string {
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    const idx = Math.floor(Math.random() * EXT_CODE_ALPHABET.length);
    suffix += EXT_CODE_ALPHABET[idx];
  }
  return `KKOC-${suffix}`;
}

async function generateUniqueExternalCoachingCode(
  excludeOrgId: string
): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = createExternalCoachingCodeCandidate();
    const existing = await db
      .collection('organizations')
      .where('externalCoachingCode', '==', candidate)
      .where('isDeleted', '==', false)
      .limit(1)
      .get();
    if (existing.empty || existing.docs[0].id === excludeOrgId) {
      return candidate;
    }
  }
  return `KKOC-${Date.now().toString(36).slice(-6).toUpperCase()}`;
}

/**
 * 5. generateOrUpdateOrgExternalCoachingCode (Faz 6.13)
 * Kurum yöneticisinin dış kurumsal koçluk kodunu (`KKOC-XXXXXX`), varsayılan koçunu,
 * dış koçluk satış iznini ve kapalı bahçe (`blockExternalCoachingCodes`) politikasını yönetir.
 */
export const generateOrUpdateOrgExternalCoachingCode = onCall(
  FUNCTION_OPTIONS,
  async (request) => {
    const actorUid = requireAuthUid(request.auth);
    const raw = (request.data ?? {}) as {
      orgId?: unknown;
      regenerateCode?: unknown;
      allowExternalCoachingSales?: unknown;
      externalCoachingDefaultCoachId?: unknown;
      blockExternalCoachingCodes?: unknown;
    };

    const orgId = assertValidSegment(raw.orgId, 'orgId');
    await assertInstitutionAdmin(
      db,
      actorUid,
      request.auth?.token as Record<string, unknown> | undefined,
      orgId
    );

    const orgRef = db.collection('organizations').doc(orgId);
    const orgSnap = await orgRef.get();
    if (!orgSnap.exists || orgSnap.data()?.isDeleted === true) {
      throw new HttpsError('not-found', 'Kurum kaydı bulunamadı.');
    }
    const orgData = orgSnap.data() ?? {};

    const defaultCoachId =
      raw.externalCoachingDefaultCoachId === undefined
        ? (typeof orgData.externalCoachingDefaultCoachId === 'string'
            ? orgData.externalCoachingDefaultCoachId
            : null)
        : typeof raw.externalCoachingDefaultCoachId === 'string' &&
            raw.externalCoachingDefaultCoachId.trim()
          ? raw.externalCoachingDefaultCoachId.trim()
          : null;

    if (defaultCoachId) {
      const coachMemSnap = await db
        .collection('memberships')
        .doc(`${orgId}_${defaultCoachId}`)
        .get();
      const cMem = coachMemSnap.exists ? (coachMemSnap.data() ?? {}) : null;
      const roleId = String(cMem?.roleId ?? '');
      const secondary = Array.isArray(cMem?.secondaryRoleIds)
        ? (cMem.secondaryRoleIds as string[])
        : [];
      const isValidCoach =
        cMem &&
        cMem.isDeleted !== true &&
        cMem.status === 'active' &&
        (roleId === 'coach' ||
          roleId === 'counselor' ||
          roleId === 'institution_admin' ||
          secondary.includes('coach') ||
          secondary.includes('counselor'));

      if (!isValidCoach) {
        throw new HttpsError(
          'failed-precondition',
          'Varsayılan dış koçluk koçu bu kurumda aktif bir koç/rehber personel olmalıdır.'
        );
      }
    }

    const allowExternalCoachingSales =
      typeof raw.allowExternalCoachingSales === 'boolean'
        ? raw.allowExternalCoachingSales
        : orgData.allowExternalCoachingSales !== false;

    const existingCode =
      typeof orgData.externalCoachingCode === 'string' &&
      orgData.externalCoachingCode.trim()
        ? orgData.externalCoachingCode.trim()
        : null;

    const shouldGenerateCode =
      raw.regenerateCode === true ||
      (!existingCode && allowExternalCoachingSales);

    const nextCode = shouldGenerateCode
      ? await generateUniqueExternalCoachingCode(orgId)
      : existingCode;

    const currentUiPolicy =
      orgData.uiPolicy && typeof orgData.uiPolicy === 'object'
        ? (orgData.uiPolicy as Record<string, unknown>)
        : {};
    const nextBlockExternal =
      typeof raw.blockExternalCoachingCodes === 'boolean'
        ? raw.blockExternalCoachingCodes
        : currentUiPolicy.blockExternalCoachingCodes === true;

    const now = Timestamp.now();
    const batch = db.batch();
    batch.set(
      orgRef,
      {
        externalCoachingCode: nextCode,
        allowExternalCoachingSales,
        externalCoachingDefaultCoachId: defaultCoachId,
        uiPolicy: {
          ...currentUiPolicy,
          blockExternalCoachingCodes: nextBlockExternal,
        },
        updatedAt: now,
      },
      { merge: true }
    );

    const auditRef = db.collection('audit_logs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      orgId,
      performedBy: actorUid,
      actionType: 'UPDATE_ORG_EXTERNAL_COACHING_CODE',
      targetCollection: 'organizations',
      targetDocId: orgId,
      changesDiff: {
        externalCoachingCode: { before: existingCode, after: nextCode },
        allowExternalCoachingSales,
        externalCoachingDefaultCoachId: defaultCoachId,
        blockExternalCoachingCodes: nextBlockExternal,
      },
      createdAt: now,
      expiresAt: buildTtlTimestamp(365),
    });

    await batch.commit();

    return {
      orgId,
      externalCoachingCode: nextCode,
      allowExternalCoachingSales,
      externalCoachingDefaultCoachId: defaultCoachId,
      blockExternalCoachingCodes: nextBlockExternal,
    };
  }
);
