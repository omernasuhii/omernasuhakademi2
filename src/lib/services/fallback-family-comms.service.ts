// FILE: src/lib/services/fallback-family-comms.service.ts
import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import type { FamilyLinkStatus } from '@/lib/types/constants';
import type { FamilyPermissions } from '@/lib/types/domains/identity';
import { AppError } from './error.service';
import {
  assertValidSegment,
  requireCurrentUid,
  resolveFullName,
  resolveUserByIdentifier,
} from './fallback-helpers';
import type {
  AcceptFamilyKvkkConsentInput,
  AcceptFamilyKvkkConsentResult,
  OpenParentCoachConversationResult,
  OpenTutorParentConversationInput,
  OpenTutorParentConversationResult,
  RequestFamilyLinkInput,
  RequestFamilyLinkResult,
  RespondToFamilyLinkInput,
  RespondToFamilyLinkResult,
  RevokeFamilyLinkInput,
  RevokeFamilyLinkResult,
} from './functions-client.service';

const DEFAULT_FAMILY_PERMISSIONS: Required<FamilyPermissions> = {
  canViewExams: true,
  canViewPrograms: true,
  canViewPsychologyReports: false,
  canViewTurnstileLogs: true,
  canManagePayments: true,
};

export async function fallbackRequestFamilyLink(
  input: RequestFamilyLinkInput
): Promise<RequestFamilyLinkResult> {
  const parentUserId = requireCurrentUid();
  const resolved = await resolveUserByIdentifier(input.studentIdentifier);
  if (!resolved) {
    throw new AppError(
      'STUDENT_NOT_FOUND',
      'Girilen e-posta adresi veya davet kodu ile eşleşen aktif bir öğrenci hesabı bulunamadı.',
      'warning'
    );
  }

  const studentUserId = resolved.uid;
  if (studentUserId === parentUserId) {
    throw new AppError(
      'SELF_LINK_NOT_ALLOWED',
      'Kendi hesabınızı çocuk olarak bağlayamazsınız.',
      'warning'
    );
  }

  const linkId = `${parentUserId}_${studentUserId}`;
  const linkRef = doc(db, 'family_links', linkId);
  try {
    const existingSnap = await getDoc(linkRef);
    if (existingSnap.exists()) {
      const existing = existingSnap.data() as Record<string, unknown>;
      if (
        existing.isDeleted === false &&
        (existing.status === 'active' || existing.status === 'pending')
      ) {
        throw new AppError(
          'FAMILY_LINK_ALREADY_EXISTS',
          'Bu öğrenci ile zaten aktif veya onay bekleyen bir veli bağlantınız bulunuyor.',
          'warning'
        );
      }
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
  }

  const studentFullName = resolveFullName(resolved.data, 'Öğrenci');
  const now = Timestamp.now();

  await setDoc(linkRef, {
    id: linkId,
    parentUserId,
    studentUserId,
    orgId:
      typeof resolved.data.activeCourseOrgId === 'string'
        ? resolved.data.activeCourseOrgId
        : null,
    relationType: input.relationType,
    status: 'pending',
    kvkkConsent: {
      accepted: false,
      acceptedAt: null,
      policyVersion: '2026.1',
    },
    permissions: DEFAULT_FAMILY_PERMISSIONS,
    studentSnapshot: {
      uid: studentUserId,
      fullName: studentFullName,
      firstName:
        typeof resolved.data.firstName === 'string'
          ? resolved.data.firstName
          : '',
      lastName:
        typeof resolved.data.lastName === 'string'
          ? resolved.data.lastName
          : '',
      email:
        typeof resolved.data.email === 'string' ? resolved.data.email : undefined,
      avatarUrl:
        typeof resolved.data.avatarUrl === 'string'
          ? resolved.data.avatarUrl
          : null,
      city: typeof resolved.data.city === 'string' ? resolved.data.city : '',
    },
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
    createdAt: now,
    updatedAt: now,
  });

  return {
    linkId,
    studentUserId,
    status: 'pending',
    studentFullName,
  };
}

export async function fallbackRespondToFamilyLink(
  input: RespondToFamilyLinkInput
): Promise<RespondToFamilyLinkResult> {
  const actorUid = requireCurrentUid();
  const linkId = assertValidSegment(input.linkId, 'linkId', true);
  const linkRef = doc(db, 'family_links', linkId);
  const snap = await getDoc(linkRef);

  if (!snap.exists()) {
    throw new AppError('NOT_FOUND', 'Veli bağlantı talebi bulunamadı.', 'warning');
  }

  const data = snap.data() as Record<string, unknown>;
  if (data.studentUserId !== actorUid) {
    throw new AppError(
      'PERMISSION_DENIED',
      'Yalnızca ilgili öğrenci bu talebi yanıtlayabilir.',
      'warning'
    );
  }

  const nextStatus: FamilyLinkStatus =
    input.decision === 'approve' ? 'active' : 'revoked';
  const mergedPermissions: Required<FamilyPermissions> = {
    canViewExams:
      input.permissions?.canViewExams ?? DEFAULT_FAMILY_PERMISSIONS.canViewExams,
    canViewPrograms:
      input.permissions?.canViewPrograms ??
      DEFAULT_FAMILY_PERMISSIONS.canViewPrograms,
    canViewPsychologyReports:
      input.permissions?.canViewPsychologyReports ??
      DEFAULT_FAMILY_PERMISSIONS.canViewPsychologyReports,
    canViewTurnstileLogs:
      input.permissions?.canViewTurnstileLogs ??
      DEFAULT_FAMILY_PERMISSIONS.canViewTurnstileLogs,
    canManagePayments:
      input.permissions?.canManagePayments ??
      DEFAULT_FAMILY_PERMISSIONS.canManagePayments,
  };

  await updateDoc(linkRef, {
    status: nextStatus,
    permissions: mergedPermissions,
    updatedAt: Timestamp.now(),
  });

  return {
    linkId,
    status: nextStatus,
    permissions: mergedPermissions,
  };
}

export async function fallbackAcceptFamilyKvkkConsent(
  input: AcceptFamilyKvkkConsentInput
): Promise<AcceptFamilyKvkkConsentResult> {
  const actorUid = requireCurrentUid();
  const linkId = assertValidSegment(input.linkId, 'linkId', true);
  const linkRef = doc(db, 'family_links', linkId);
  const snap = await getDoc(linkRef);

  if (!snap.exists()) {
    throw new AppError('NOT_FOUND', 'Veli bağlantısı bulunamadı.', 'warning');
  }

  const data = snap.data() as Record<string, unknown>;
  if (data.parentUserId !== actorUid) {
    throw new AppError(
      'PERMISSION_DENIED',
      'KVKK açık rıza onayını yalnızca ilgili veli verebilir.',
      'warning'
    );
  }

  const acceptedAt = new Date().toISOString();
  const policyVersion = input.consentVersion.trim() || '2026.1';

  await updateDoc(linkRef, {
    kvkkConsent: {
      accepted: true,
      acceptedAt,
      policyVersion,
    },
    updatedAt: Timestamp.now(),
  });

  return {
    linkId,
    accepted: true,
    acceptedAt,
    policyVersion,
  };
}

export async function fallbackRevokeFamilyLink(
  input: RevokeFamilyLinkInput
): Promise<RevokeFamilyLinkResult> {
  const actorUid = requireCurrentUid();
  const linkId = assertValidSegment(input.linkId, 'linkId', true);
  const linkRef = doc(db, 'family_links', linkId);
  const snap = await getDoc(linkRef);

  if (!snap.exists()) {
    throw new AppError('NOT_FOUND', 'Veli bağlantısı bulunamadı.', 'warning');
  }

  const data = snap.data() as Record<string, unknown>;
  if (data.parentUserId !== actorUid && data.studentUserId !== actorUid) {
    throw new AppError(
      'PERMISSION_DENIED',
      'Bu bağlantıyı kaldırma yetkiniz bulunmuyor.',
      'warning'
    );
  }

  const now = Timestamp.now();
  await updateDoc(linkRef, {
    status: 'revoked',
    isDeleted: true,
    deletedAt: now,
    deletedBy: actorUid,
    updatedAt: now,
  });

  return {
    linkId,
    status: 'revoked',
  };
}

export async function fallbackOpenParentCoachConversation(
  studentId: string
): Promise<OpenParentCoachConversationResult> {
  const parentUid = requireCurrentUid();
  const cleanStudentId = assertValidSegment(studentId, 'studentId');

  const familySnap = await getDoc(
    doc(db, 'family_links', `${parentUid}_${cleanStudentId}`)
  );
  if (!familySnap.exists()) {
    throw new AppError(
      'KVKK_CONSENT_REQUIRED',
      'Bu işlem için aktif veli bağlantısı ve KVKK açık rıza onayı zorunludur.',
      'warning'
    );
  }
  const familyData = familySnap.data() as Record<string, unknown>;
  const kvkk = (familyData.kvkkConsent ?? {}) as Record<string, unknown>;
  if (
    familyData.status !== 'active' ||
    familyData.isDeleted === true ||
    kvkk.accepted !== true
  ) {
    throw new AppError(
      'KVKK_CONSENT_REQUIRED',
      'Bu işlem için aktif veli bağlantısı ve KVKK açık rıza onayı zorunludur.',
      'warning'
    );
  }

  const studentSnap = await getDoc(doc(db, 'users', cleanStudentId));
  if (!studentSnap.exists()) {
    throw new AppError('NOT_FOUND', 'Öğrenci kaydı bulunamadı.', 'warning');
  }
  const studentData = studentSnap.data() as Record<string, unknown>;
  const coachId =
    typeof studentData.activeCoachId === 'string'
      ? studentData.activeCoachId.trim()
      : '';
  if (!coachId) {
    throw new AppError(
      'NO_ACTIVE_COACH',
      'Öğrencinin şu anda iletişim kurulabilecek aktif bir eğitim koçu bulunmuyor.',
      'warning'
    );
  }

  const orgId =
    typeof studentData.activeCoachOrgId === 'string'
      ? studentData.activeCoachOrgId
      : null;
  const conversationId = `parent_coach_${parentUid}_${coachId}_${cleanStudentId}`;
  const convRef = doc(db, 'conversations', conversationId);
  const existingConv = await getDoc(convRef);
  if (existingConv.exists()) {
    return { conversationId, coachId, orgId, created: false };
  }

  const [parentSnap, coachSnap] = await Promise.all([
    getDoc(doc(db, 'users', parentUid)),
    getDoc(doc(db, 'users', coachId)).catch(() => null),
  ]);
  const parentName = resolveFullName(
    parentSnap.exists() ? (parentSnap.data() as Record<string, unknown>) : null,
    'Veli'
  );
  const coachName = resolveFullName(
    coachSnap && coachSnap.exists()
      ? (coachSnap.data() as Record<string, unknown>)
      : null,
    'Eğitim Koçu'
  );
  const now = Timestamp.now();

  await setDoc(convRef, {
    id: conversationId,
    orgId,
    conversationType: 'parent_teacher',
    participantIds: [parentUid, coachId],
    participantMeta: {
      [parentUid]: { uid: parentUid, fullName: parentName, roleId: 'parent' },
      [coachId]: { uid: coachId, fullName: coachName, roleId: 'coach' },
    },
    unreadCounts: { [parentUid]: 0, [coachId]: 0 },
    contactMaskingEnabled: false,
    lastMessageText: null,
    lastMessageAt: null,
    createdAt: now,
    updatedAt: now,
  });

  return { conversationId, coachId, orgId, created: true };
}

export async function fallbackOpenTutorParentConversation(
  input: OpenTutorParentConversationInput
): Promise<OpenTutorParentConversationResult> {
  const tutorId = requireCurrentUid();
  const studentId = assertValidSegment(input.studentId, 'studentId');
  const parentUserId = assertValidSegment(input.parentUserId, 'parentUserId');

  const familySnap = await getDoc(
    doc(db, 'family_links', `${parentUserId}_${studentId}`)
  );
  if (
    !familySnap.exists() ||
    (familySnap.data() as Record<string, unknown>).status !== 'active'
  ) {
    throw new AppError(
      'KVKK_CONSENT_REQUIRED',
      'Veli ile sohbet başlatmak için aktif veli bağlantısı gereklidir.',
      'warning'
    );
  }

  const linksSnap = await getDocs(
    query(
      collection(db, 'student_provider_links'),
      where('providerId', '==', tutorId),
      where('studentId', '==', studentId),
      where('isDeleted', '==', false),
      limit(5)
    )
  );
  if (linksSnap.empty) {
    throw new AppError(
      'PERMISSION_DENIED',
      'Bu öğrenci ile aktif eğitimci bağlantınız bulunmuyor.',
      'warning'
    );
  }

  const conversationId = `parent_tutor_${parentUserId}_${tutorId}_${studentId}`;
  const convRef = doc(db, 'conversations', conversationId);
  const existingConv = await getDoc(convRef);
  let created = false;
  const now = Timestamp.now();

  if (!existingConv.exists()) {
    const [tutorSnap, parentSnap] = await Promise.all([
      getDoc(doc(db, 'users', tutorId)),
      getDoc(doc(db, 'users', parentUserId)).catch(() => null),
    ]);
    await setDoc(convRef, {
      id: conversationId,
      orgId: null,
      conversationType: 'parent_teacher',
      participantIds: [parentUserId, tutorId],
      participantMeta: {
        [parentUserId]: {
          uid: parentUserId,
          fullName: resolveFullName(
            parentSnap && parentSnap.exists()
              ? (parentSnap.data() as Record<string, unknown>)
              : null,
            'Veli'
          ),
          roleId: 'parent',
        },
        [tutorId]: {
          uid: tutorId,
          fullName: resolveFullName(
            tutorSnap.exists()
              ? (tutorSnap.data() as Record<string, unknown>)
              : null,
            'Özel Ders Öğretmeni'
          ),
          roleId: 'private_tutor',
        },
      },
      unreadCounts: { [parentUserId]: 0, [tutorId]: 0 },
      contactMaskingEnabled: false,
      lastMessageText: input.initialMessage?.trim() || null,
      lastMessageAt: input.initialMessage?.trim() ? now : null,
      createdAt: now,
      updatedAt: now,
    });
    created = true;
  }

  if (input.initialMessage?.trim()) {
    const msgRef = doc(collection(db, 'conversations', conversationId, 'messages'));
    await setDoc(msgRef, {
      id: msgRef.id,
      conversationId,
      senderId: tutorId,
      messageText: input.initialMessage.trim(),
      attachmentUrl: null,
      attachmentType: null,
      readBy: [tutorId],
      createdAt: now,
    });
  }

  return { conversationId, created, tutorId, parentUserId, studentId };
}
