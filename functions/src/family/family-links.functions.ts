// FILE: functions/src/family/family-links.functions.ts
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { db, Timestamp } from '../infra/firebase-admin.js';
import { assertValidSegment, buildTtlTimestamp } from '../utils/link-guards.js';

const FUNCTION_OPTIONS = {
  region: 'europe-west1' as const,
  cors: true,
};

export type FamilyRelationType = 'mother' | 'father' | 'guardian';
export type FamilyLinkStatus = 'pending' | 'active' | 'revoked';

export interface FamilyPermissionsInput {
  canViewExams?: boolean;
  canViewPrograms?: boolean;
  canViewPsychologyReports?: boolean;
  canViewTurnstileLogs?: boolean;
  canManagePayments?: boolean;
}

const VALID_RELATIONS: ReadonlySet<FamilyRelationType> = new Set([
  'mother',
  'father',
  'guardian',
]);

const DEFAULT_FAMILY_PERMISSIONS: Required<FamilyPermissionsInput> = {
  canViewExams: true,
  canViewPrograms: true,
  canViewPsychologyReports: false,
  canViewTurnstileLogs: true,
  canManagePayments: false,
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

function isSuperAdminToken(token?: Record<string, unknown> | null): boolean {
  if (!token) return false;
  const bootstrapEmail =
    process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL?.trim().toLowerCase() ?? '';
  const email = typeof token.email === 'string' ? token.email.trim().toLowerCase() : '';
  return (
    token.isSuperAdmin === true ||
    token.role === 'super_admin' ||
    token.super_admin === true ||
    (bootstrapEmail.length > 0 &&
      email === bootstrapEmail &&
      token.email_verified === true)
  );
}

function resolveFullName(
  userData: Record<string, unknown>,
  fallback: string
): string {
  const first =
    typeof userData.firstName === 'string' ? userData.firstName.trim() : '';
  const last =
    typeof userData.lastName === 'string' ? userData.lastName.trim() : '';
  const combined = `${first} ${last}`.trim();
  if (combined) return combined;
  if (typeof userData.displayName === 'string' && userData.displayName.trim()) {
    return userData.displayName.trim();
  }
  return fallback;
}

function sanitizeFamilyPermissions(
  raw: unknown,
  fallback: Required<FamilyPermissionsInput> = DEFAULT_FAMILY_PERMISSIONS
): Required<FamilyPermissionsInput> {
  if (!raw || typeof raw !== 'object') {
    return { ...fallback };
  }
  const obj = raw as Record<string, unknown>;
  return {
    canViewExams:
      typeof obj.canViewExams === 'boolean'
        ? obj.canViewExams
        : fallback.canViewExams,
    canViewPrograms:
      typeof obj.canViewPrograms === 'boolean'
        ? obj.canViewPrograms
        : fallback.canViewPrograms,
    canViewPsychologyReports:
      typeof obj.canViewPsychologyReports === 'boolean'
        ? obj.canViewPsychologyReports
        : fallback.canViewPsychologyReports,
    canViewTurnstileLogs:
      typeof obj.canViewTurnstileLogs === 'boolean'
        ? obj.canViewTurnstileLogs
        : fallback.canViewTurnstileLogs,
    canManagePayments:
      typeof obj.canManagePayments === 'boolean'
        ? obj.canManagePayments
        : fallback.canManagePayments,
  };
}

function buildFamilyLinkId(parentUid: string, studentUid: string): string {
  const cleanParent = assertValidSegment(parentUid, 'parentUserId');
  const cleanStudent = assertValidSegment(studentUid, 'studentUserId');
  return `${cleanParent}_${cleanStudent}`;
}

export const requestFamilyLink = onCall(FUNCTION_OPTIONS, async (request) => {
  const parentUid = requireAuthUid(request.auth);
  const raw = (request.data ?? {}) as {
    studentIdentifier?: unknown;
    relationType?: unknown;
  };

  if (
    typeof raw.studentIdentifier !== 'string' ||
    !raw.studentIdentifier.trim() ||
    raw.studentIdentifier.trim().length > 254
  ) {
    throw new HttpsError(
      'invalid-argument',
      'Öğrenci e-posta adresi veya davet kodu gereklidir.'
    );
  }

  const relationType = raw.relationType as FamilyRelationType;
  if (!VALID_RELATIONS.has(relationType)) {
    throw new HttpsError(
      'invalid-argument',
      'Yakınlık derecesi "mother", "father" veya "guardian" olmalıdır.'
    );
  }

  const trimmedIdentifier = raw.studentIdentifier.trim();
  const isEmailLookup = trimmedIdentifier.includes('@');

  const usersCol = db.collection('users');
  let studentSnap = isEmailLookup
    ? await usersCol
        .where('email', '==', trimmedIdentifier.toLowerCase())
        .where('isDeleted', '==', false)
        .limit(2)
        .get()
    : await usersCol
        .where('referralCode', '==', trimmedIdentifier.toUpperCase())
        .where('isDeleted', '==', false)
        .limit(2)
        .get();

  if (studentSnap.empty && isEmailLookup) {
    studentSnap = await usersCol
      .where('email', '==', trimmedIdentifier)
      .where('isDeleted', '==', false)
      .limit(2)
      .get();
  }

  if (studentSnap.empty) {
    throw new HttpsError('not-found', 'STUDENT_NOT_FOUND');
  }

  const studentDoc = studentSnap.docs[0];
  const studentUid = studentDoc.id;
  const studentData = studentDoc.data() ?? {};

  if (studentUid === parentUid) {
    throw new HttpsError(
      'invalid-argument',
      'SELF_LINK_NOT_ALLOWED: Kendi hesabınızı çocuk olarak bağlayamazsınız.'
    );
  }

  const linkId = buildFamilyLinkId(parentUid, studentUid);
  const linkRef = db.collection('family_links').doc(linkId);
  const parentRef = db.collection('users').doc(parentUid);

  const [existingLinkSnap, parentSnap] = await Promise.all([
    linkRef.get(),
    parentRef.get(),
  ]);

  if (existingLinkSnap.exists) {
    const existingData = existingLinkSnap.data() ?? {};
    if (
      existingData.isDeleted !== true &&
      (existingData.status === 'active' || existingData.status === 'pending')
    ) {
      throw new HttpsError(
        'already-exists',
        'FAMILY_LINK_ALREADY_EXISTS: Bu öğrenci ile zaten aktif veya bekleyen bir bağlantınız bulunuyor.'
      );
    }
  }

  const parentData = parentSnap.exists ? parentSnap.data() ?? {} : {};
  const parentFullName = resolveFullName(parentData, 'Veli');
  const studentFullName = resolveFullName(studentData, 'Öğrenci');
  const studentProfile = (studentData.studentProfile ?? {}) as Record<
    string,
    unknown
  >;
  const orgId =
    typeof studentData.activeCourseOrgId === 'string' &&
    studentData.activeCourseOrgId.trim()
      ? studentData.activeCourseOrgId.trim()
      : null;

  const now = Timestamp.now();
  const batch = db.batch();

  batch.set(linkRef, {
    id: linkId,
    parentUserId: parentUid,
    studentUserId: studentUid,
    orgId,
    relationType,
    status: 'pending' as FamilyLinkStatus,
    kvkkConsent: {
      accepted: false,
      acceptedAt: null,
      policyVersion: '',
    },
    permissions: { ...DEFAULT_FAMILY_PERMISSIONS },
    studentSnapshot: {
      uid: studentUid,
      firstName:
        typeof studentData.firstName === 'string' ? studentData.firstName : '',
      lastName:
        typeof studentData.lastName === 'string' ? studentData.lastName : '',
      fullName: studentFullName,
      avatarUrl:
        typeof studentData.avatarUrl === 'string'
          ? studentData.avatarUrl
          : null,
      city: typeof studentData.city === 'string' ? studentData.city : '',
      gradeId:
        typeof studentProfile.gradeId === 'string'
          ? studentProfile.gradeId
          : null,
    },
    createdAt: existingLinkSnap.exists
      ? (existingLinkSnap.data()?.createdAt ?? now)
      : now,
    updatedAt: now,
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
  });

  const notifRef = db.collection('notifications').doc();
  batch.set(notifRef, {
    id: notifRef.id,
    userId: studentUid,
    orgId,
    notifType: 'family_link',
    title: 'Yeni Veli Bağlantı İsteği',
    message: `${parentFullName} size veli bağlantı isteği gönderdi. Profilim ekranından onaylayabilirsiniz.`,
    actionLink: '/ogrenci/profilim',
    isRead: false,
    expiresAt: buildTtlTimestamp(90),
    createdAt: now,
  });

  const auditRef = db.collection('audit_logs').doc();
  batch.set(auditRef, {
    id: auditRef.id,
    orgId,
    performedBy: parentUid,
    actionType: 'link_status_change',
    targetCollection: 'family_links',
    targetDocId: linkId,
    changesDiff: {
      status: { from: null, to: 'pending' },
      relationType: { from: null, to: relationType },
    },
    expiresAt: buildTtlTimestamp(365),
    createdAt: now,
  });

  await batch.commit();

  return {
    linkId,
    studentUserId: studentUid,
    status: 'pending' as FamilyLinkStatus,
    studentFullName,
  };
});

export const respondToFamilyLink = onCall(FUNCTION_OPTIONS, async (request) => {
  const actorUid = requireAuthUid(request.auth);
  const raw = (request.data ?? {}) as {
    linkId?: unknown;
    decision?: unknown;
    permissions?: unknown;
  };

  const linkId = assertValidSegment(raw.linkId, 'linkId', true);
  if (raw.decision !== 'approve' && raw.decision !== 'reject') {
    throw new HttpsError(
      'invalid-argument',
      'Karar "approve" veya "reject" olmalıdır.'
    );
  }
  const decision = raw.decision;
  const isSuperAdmin = isSuperAdminToken(
    (request.auth?.token ?? {}) as Record<string, unknown>
  );

  const linkRef = db.collection('family_links').doc(linkId);

  return db.runTransaction(async (tx) => {
    const linkSnap = await tx.get(linkRef);
    if (!linkSnap.exists) {
      throw new HttpsError('not-found', 'Veli bağlantı kaydı bulunamadı.');
    }

    const linkData = linkSnap.data() ?? {};
    if (linkData.isDeleted === true) {
      throw new HttpsError(
        'failed-precondition',
        'Bu veli bağlantısı kaldırılmış.'
      );
    }
    if (linkData.status !== 'pending') {
      throw new HttpsError(
        'failed-precondition',
        'Yalnızca onay bekleyen veli bağlantı istekleri yanıtlanabilir.'
      );
    }

    const studentUserId = String(linkData.studentUserId ?? '');
    const parentUserId = String(linkData.parentUserId ?? '');
    const orgId = typeof linkData.orgId === 'string' ? linkData.orgId : null;

    let isAuthorizedOrgAdmin = false;
    if (!isSuperAdmin && actorUid !== studentUserId && orgId) {
      const memRef = db.collection('memberships').doc(`${orgId}_${actorUid}`);
      const memSnap = await tx.get(memRef);
      const memData = memSnap.exists ? memSnap.data() ?? {} : {};
      if (
        memSnap.exists &&
        memData.isDeleted !== true &&
        memData.status === 'active' &&
        memData.roleId === 'institution_admin'
      ) {
        isAuthorizedOrgAdmin = true;
      }
    }

    if (actorUid !== studentUserId && !isSuperAdmin && !isAuthorizedOrgAdmin) {
      throw new HttpsError(
        'permission-denied',
        'Bu veli bağlantı isteğini yanıtlama yetkiniz bulunmuyor.'
      );
    }

    const now = Timestamp.now();

    if (decision === 'reject') {
      tx.update(linkRef, {
        status: 'revoked' as FamilyLinkStatus,
        isDeleted: true,
        deletedAt: now,
        deletedBy: actorUid,
        updatedAt: now,
      });

      const notifRef = db.collection('notifications').doc();
      tx.set(notifRef, {
        id: notifRef.id,
        userId: parentUserId,
        orgId,
        notifType: 'family_link',
        title: 'Veli Bağlantı İsteği Yanıtlandı',
        message: 'Gönderdiğiniz veli bağlantı isteği öğrenci tarafından reddedildi.',
        actionLink: '/veli/profil-ayarlar',
        isRead: false,
        expiresAt: buildTtlTimestamp(90),
        createdAt: now,
      });

      const auditRef = db.collection('audit_logs').doc();
      tx.set(auditRef, {
        id: auditRef.id,
        orgId,
        performedBy: actorUid,
        actionType: 'link_status_change',
        targetCollection: 'family_links',
        targetDocId: linkId,
        changesDiff: {
          status: { from: 'pending', to: 'revoked' },
        },
        expiresAt: buildTtlTimestamp(365),
        createdAt: now,
      });

      return {
        linkId,
        status: 'revoked' as FamilyLinkStatus,
        permissions: sanitizeFamilyPermissions(linkData.permissions),
      };
    }

    const existingPerms = sanitizeFamilyPermissions(linkData.permissions);
    const nextPermissions = sanitizeFamilyPermissions(
      raw.permissions,
      existingPerms
    );

    tx.update(linkRef, {
      status: 'active' as FamilyLinkStatus,
      permissions: nextPermissions,
      updatedAt: now,
    });

    const notifRef = db.collection('notifications').doc();
    tx.set(notifRef, {
      id: notifRef.id,
      userId: parentUserId,
      orgId,
      notifType: 'family_link',
      title: 'Veli Bağlantınız Onaylandı',
      message:
        'Öğrenci bağlantıyı onayladı. Akademik verileri görüntülemek için KVKK açık rızasını tamamlayın.',
      actionLink: '/veli/genel-bakis',
      isRead: false,
      expiresAt: buildTtlTimestamp(90),
      createdAt: now,
    });

    const auditRef = db.collection('audit_logs').doc();
    tx.set(auditRef, {
      id: auditRef.id,
      orgId,
      performedBy: actorUid,
      actionType: 'link_status_change',
      targetCollection: 'family_links',
      targetDocId: linkId,
      changesDiff: {
        status: { from: 'pending', to: 'active' },
        permissions: { from: existingPerms, to: nextPermissions },
      },
      expiresAt: buildTtlTimestamp(365),
      createdAt: now,
    });

    return {
      linkId,
      status: 'active' as FamilyLinkStatus,
      permissions: nextPermissions,
    };
  });
});

export const acceptFamilyKvkkConsent = onCall(
  FUNCTION_OPTIONS,
  async (request) => {
    const parentUid = requireAuthUid(request.auth);
    const raw = (request.data ?? {}) as {
      linkId?: unknown;
      consentVersion?: unknown;
    };

    const linkId = assertValidSegment(raw.linkId, 'linkId', true);
    const consentVersion =
      typeof raw.consentVersion === 'string' && raw.consentVersion.trim()
        ? raw.consentVersion.trim().slice(0, 64)
        : 'kvkk_parent_v1';

    const linkRef = db.collection('family_links').doc(linkId);

    return db.runTransaction(async (tx) => {
      const linkSnap = await tx.get(linkRef);
      if (!linkSnap.exists) {
        throw new HttpsError('not-found', 'Veli bağlantı kaydı bulunamadı.');
      }

      const linkData = linkSnap.data() ?? {};
      if (linkData.parentUserId !== parentUid) {
        throw new HttpsError(
          'permission-denied',
          'KVKK açık rızasını yalnızca bağlantının sahibi veli onaylayabilir.'
        );
      }
      if (linkData.isDeleted === true || linkData.status !== 'active') {
        throw new HttpsError(
          'failed-precondition',
          'KVKK açık rızası yalnızca aktif veli bağlantıları için onaylanabilir.'
        );
      }

      const now = Timestamp.now();
      const acceptedAtIso = now.toDate().toISOString();
      const prevConsent = (linkData.kvkkConsent ?? {}) as Record<string, unknown>;
      const nextConsent = {
        accepted: true,
        acceptedAt: acceptedAtIso,
        policyVersion: consentVersion,
      };

      tx.update(linkRef, {
        kvkkConsent: nextConsent,
        updatedAt: now,
      });

      const orgId = typeof linkData.orgId === 'string' ? linkData.orgId : null;
      const auditRef = db.collection('audit_logs').doc();
      tx.set(auditRef, {
        id: auditRef.id,
        orgId,
        performedBy: parentUid,
        actionType: 'kvkk_consent_change',
        targetCollection: 'family_links',
        targetDocId: linkId,
        changesDiff: {
          kvkkConsent: { from: prevConsent, to: nextConsent },
        },
        expiresAt: buildTtlTimestamp(365),
        createdAt: now,
      });

      return {
        linkId,
        accepted: true,
        acceptedAt: acceptedAtIso,
        policyVersion: consentVersion,
      };
    });
  }
);

export const revokeFamilyLink = onCall(FUNCTION_OPTIONS, async (request) => {
  const actorUid = requireAuthUid(request.auth);
  const raw = (request.data ?? {}) as { linkId?: unknown };
  const linkId = assertValidSegment(raw.linkId, 'linkId', true);
  const isSuperAdmin = isSuperAdminToken(
    (request.auth?.token ?? {}) as Record<string, unknown>
  );

  const linkRef = db.collection('family_links').doc(linkId);

  return db.runTransaction(async (tx) => {
    const linkSnap = await tx.get(linkRef);
    if (!linkSnap.exists) {
      throw new HttpsError('not-found', 'Veli bağlantı kaydı bulunamadı.');
    }

    const linkData = linkSnap.data() ?? {};
    const parentUserId = String(linkData.parentUserId ?? '');
    const studentUserId = String(linkData.studentUserId ?? '');
    const orgId = typeof linkData.orgId === 'string' ? linkData.orgId : null;

    if (
      actorUid !== parentUserId &&
      actorUid !== studentUserId &&
      !isSuperAdmin
    ) {
      throw new HttpsError(
        'permission-denied',
        'Bu veli bağlantısını sonlandırma yetkiniz bulunmuyor.'
      );
    }

    if (linkData.isDeleted === true && linkData.status === 'revoked') {
      return {
        linkId,
        status: 'revoked' as FamilyLinkStatus,
      };
    }

    const prevStatus = String(linkData.status ?? 'active');
    const now = Timestamp.now();

    tx.update(linkRef, {
      status: 'revoked' as FamilyLinkStatus,
      isDeleted: true,
      deletedAt: now,
      deletedBy: actorUid,
      updatedAt: now,
    });

    const recipientUid =
      actorUid === parentUserId ? studentUserId : parentUserId;
    if (recipientUid && recipientUid !== actorUid) {
      const notifRef = db.collection('notifications').doc();
      tx.set(notifRef, {
        id: notifRef.id,
        userId: recipientUid,
        orgId,
        notifType: 'family_link',
        title: 'Veli Bağlantısı Sonlandırıldı',
        message: 'Mevcut veli-öğrenci bağlantısı sonlandırıldı.',
        actionLink:
          recipientUid === studentUserId
            ? '/ogrenci/profilim'
            : '/veli/profil-ayarlar',
        isRead: false,
        expiresAt: buildTtlTimestamp(90),
        createdAt: now,
      });
    }

    const auditRef = db.collection('audit_logs').doc();
    tx.set(auditRef, {
      id: auditRef.id,
      orgId,
      performedBy: actorUid,
      actionType: 'soft_delete',
      targetCollection: 'family_links',
      targetDocId: linkId,
      changesDiff: {
        status: { from: prevStatus, to: 'revoked' },
        isDeleted: { from: false, to: true },
      },
      expiresAt: buildTtlTimestamp(365),
      createdAt: now,
    });

    return {
      linkId,
      status: 'revoked' as FamilyLinkStatus,
    };
  });
});
