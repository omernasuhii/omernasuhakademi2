// FILE: src/lib/services/coaching-lifecycle-fallback.service.ts
import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  where,
  writeBatch,
  type Transaction,
} from 'firebase/firestore';
import { auth, db } from '@/lib/infra/firebase';
import type {
  ContextType,
  PrepaidTierCode,
  ProviderRole,
} from '@/lib/types/constants';
import { maskContactInfo } from '@/lib/utils/contact-masker';
import { AppError } from './error.service';
import type {
  EndProviderLinkInput,
  EndProviderLinkResult,
  RenewCoachingPeriodInput,
  RenewCoachingPeriodResult,
  RequestProviderLinkInput,
  RequestProviderLinkResult,
  RespondToProviderLinkInput,
  RespondToProviderLinkResult,
  SendDiscoveryMessageInput,
  SendDiscoveryMessageResult,
  TopUpWalletSandboxInput,
  TopUpWalletSandboxResult,
} from './functions-client.service';

const VALID_ROLES: ReadonlySet<ProviderRole> = new Set([
  'coach',
  'private_tutor',
  'counselor',
]);

const VALID_TIERS: ReadonlySet<PrepaidTierCode> = new Set([
  'bronze',
  'silver',
  'gold',
]);

interface CoachCyclePricing {
  currency: string;
  coachPrepaid28dPerStudent: number;
  gracePeriodDays: number;
  prepaidTiers: Record<PrepaidTierCode, number>;
}

const DEFAULT_PRICING: CoachCyclePricing = {
  currency: 'TRY',
  coachPrepaid28dPerStudent: 250,
  gracePeriodDays: 7,
  prepaidTiers: {
    bronze: 250,
    silver: 450,
    gold: 750,
  },
};

function requireCurrentUid(): string {
  const uid = auth.currentUser?.uid?.trim();
  if (!uid) {
    throw new AppError(
      'UNAUTHENTICATED',
      'Bu işlem için oturum açmanız gerekir.',
      'warning'
    );
  }
  return uid;
}

function assertValidSegment(
  value: unknown,
  label: string,
  allowUnderscore = false
): string {
  if (typeof value !== 'string') {
    throw new AppError('INVALID_ARGUMENT', `${label} metin olmalıdır.`, 'warning');
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 160) {
    throw new AppError(
      'INVALID_ARGUMENT',
      `${label} geçerli uzunlukta olmalıdır.`,
      'warning'
    );
  }
  if (trimmed.includes('/')) {
    throw new AppError(
      'INVALID_ARGUMENT',
      `${label} "/" karakteri içeremez.`,
      'warning'
    );
  }
  if (!allowUnderscore && trimmed.includes('_')) {
    throw new AppError(
      'INVALID_ARGUMENT',
      `${label} "_" karakteri içeremez.`,
      'warning'
    );
  }
  return trimmed;
}

function addDaysToTimestamp(baseTs: Timestamp, days: number): Timestamp {
  return Timestamp.fromMillis(baseTs.toMillis() + Math.max(0, days) * 86_400_000);
}

function buildTtlTimestamp(days: number): Timestamp {
  return Timestamp.fromMillis(Date.now() + Math.max(1, days) * 86_400_000);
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

async function readCoachCyclePricing(tx?: Transaction): Promise<CoachCyclePricing> {
  const ref = doc(db, 'system_settings', 'financial');
  try {
    const snap = tx ? await tx.get(ref) : await getDoc(ref);
    if (!snap.exists()) {
      return DEFAULT_PRICING;
    }
    const rawData = snap.data() as Record<string, unknown>;
    const config = (rawData.config ?? {}) as Record<string, unknown>;
    const rawTiers = (config.prepaidTiers ?? {}) as Record<string, unknown>;

    const baseFee =
      typeof config.coachPrepaid28dPerStudent === 'number'
        ? config.coachPrepaid28dPerStudent
        : typeof config.perStudentCycleFee === 'number'
          ? config.perStudentCycleFee
          : DEFAULT_PRICING.coachPrepaid28dPerStudent;

    const graceDays =
      typeof config.gracePeriodDays === 'number' && config.gracePeriodDays >= 1
        ? Math.round(config.gracePeriodDays)
        : DEFAULT_PRICING.gracePeriodDays;

    return {
      currency:
        typeof config.currency === 'string' && config.currency.trim()
          ? config.currency.trim()
          : DEFAULT_PRICING.currency,
      coachPrepaid28dPerStudent: Math.max(0, baseFee),
      gracePeriodDays: graceDays,
      prepaidTiers: {
        bronze:
          typeof rawTiers.bronze === 'number' && rawTiers.bronze >= 0
            ? rawTiers.bronze
            : baseFee,
        silver:
          typeof rawTiers.silver === 'number' && rawTiers.silver >= 0
            ? rawTiers.silver
            : DEFAULT_PRICING.prepaidTiers.silver,
        gold:
          typeof rawTiers.gold === 'number' && rawTiers.gold >= 0
            ? rawTiers.gold
            : DEFAULT_PRICING.prepaidTiers.gold,
      },
    };
  } catch {
    return DEFAULT_PRICING;
  }
}

async function readDiscoveryMaskingEnabled(): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'system_settings', 'security'));
    if (!snap.exists()) {
      return true;
    }
    const data = snap.data() as Record<string, unknown>;
    const config = (data.config ?? {}) as Record<string, unknown>;
    return config.discoveryContactMaskingEnabled !== false;
  } catch {
    return true;
  }
}

async function assertAntiPoachingSafe(
  studentData: Record<string, unknown>,
  providerProfileData: Record<string, unknown>,
  contextType: ContextType,
  tx?: Transaction
): Promise<void> {
  if (contextType !== 'independent') {
    return;
  }
  const orgIdsSet = new Set<string>();
  for (const rawId of [studentData.activeCourseOrgId, studentData.activeCoachOrgId]) {
    if (typeof rawId === 'string' && rawId.trim()) {
      orgIdsSet.add(rawId.trim());
    }
  }
  const orgIdsToCheck = Array.from(orgIdsSet);
  if (orgIdsToCheck.length === 0) {
    return;
  }

  const affiliatedOrgIds = Array.isArray(providerProfileData.affiliatedOrgIds)
    ? providerProfileData.affiliatedOrgIds.filter(
        (item): item is string => typeof item === 'string'
      )
    : [];

  for (const orgId of orgIdsToCheck) {
    if (!affiliatedOrgIds.includes(orgId)) {
      continue;
    }

    try {
      const orgRef = doc(db, 'organizations', orgId);
      const orgSnap = tx ? await tx.get(orgRef) : await getDoc(orgRef);
      if (!orgSnap.exists()) {
        continue;
      }
      const orgData = orgSnap.data() as Record<string, unknown>;
      if (orgData.isDeleted !== true && orgData.antiPoachingEnabled === true) {
        throw new AppError(
          'ANTI_POACHING_BLOCKED',
          'Kurum İçi Engelleme (Anti-Poaching): Bağlı olduğunuz kurumun eğitimcisine bağımsız kanaldan koçluk talebi gönderemezsiniz.',
          'warning'
        );
      }
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
    }
  }
}

export async function fallbackRequestProviderLink(
  input: RequestProviderLinkInput
): Promise<RequestProviderLinkResult> {
  const studentId = requireCurrentUid();
  const providerId = assertValidSegment(input.providerId, 'providerId');

  if (studentId === providerId) {
    throw new AppError(
      'INVALID_ARGUMENT',
      'Kendi kendinize eğitimci talebi gönderemezsiniz.',
      'warning'
    );
  }

  if (!VALID_ROLES.has(input.providerRole)) {
    throw new AppError(
      'INVALID_ARGUMENT',
      'Geçersiz eğitimci rolü.',
      'warning'
    );
  }
  const providerRole = input.providerRole;
  const contextType: ContextType =
    input.contextType === 'organization' ? 'organization' : 'independent';
  const orgId =
    contextType === 'organization' && typeof input.orgId === 'string'
      ? assertValidSegment(input.orgId, 'orgId')
      : null;

  if (contextType === 'organization' && !orgId) {
    throw new AppError(
      'INVALID_ARGUMENT',
      'Kurumsal talep için kurum kimliği (orgId) zorunludur.',
      'warning'
    );
  }

  const subjectIds = Array.isArray(input.subjectIds)
    ? input.subjectIds
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim())
        .slice(0, 20)
    : [];

  const rawMessage =
    typeof input.requestMessage === 'string'
      ? input.requestMessage.trim().slice(0, 1000)
      : '';

  const contextKey = orgId ?? 'independent';
  const linkId = `${studentId}_${providerId}_${providerRole}_${contextKey}`;
  const conversationId = `discovery_${linkId}`;

  const linkRef = doc(db, 'student_provider_links', linkId);
  const convRef = doc(db, 'conversations', conversationId);

  const [
    studentSnap,
    providerProfileSnap,
    existingLinkSnap,
    existingConvSnap,
    maskingEnabled,
    orgSnap,
  ] = await Promise.all([
    getDoc(doc(db, 'users', studentId)),
    getDoc(doc(db, 'provider_profiles', providerId)),
    getDoc(linkRef),
    getDoc(convRef),
    readDiscoveryMaskingEnabled(),
    orgId ? getDoc(doc(db, 'organizations', orgId)) : Promise.resolve(null),
  ]);

  if (!studentSnap.exists()) {
    throw new AppError('NOT_FOUND', 'Öğrenci profili bulunamadı.', 'warning');
  }
  if (!providerProfileSnap.exists()) {
    throw new AppError('NOT_FOUND', 'Eğitimci vitrin profili bulunamadı.', 'warning');
  }

  const studentData = studentSnap.data() as Record<string, unknown>;
  const providerProfileData = providerProfileSnap.data() as Record<string, unknown>;

  if (
    providerProfileData.isDeleted === true ||
    providerProfileData.isDiscoverable !== true
  ) {
    throw new AppError(
      'FAILED_PRECONDITION',
      'Bu eğitimci şu anda keşfe açık değil.',
      'warning'
    );
  }

  await assertAntiPoachingSafe(studentData, providerProfileData, contextType);

  if (providerRole === 'coach') {
    if (
      typeof studentData.activeCoachId === 'string' &&
      studentData.activeCoachId.trim().length > 0 &&
      studentData.activeCoachId !== providerId
    ) {
      throw new AppError(
        'MAX_ACTIVE_COACH_EXCEEDED',
        'Aynı anda yalnızca 1 aktif koç ile çalışabilirsiniz. Yeni koç seçmek için mevcut koçluk bağınızı sonlandırmalısınız.',
        'warning'
      );
    }

    const activeCoachQuery = query(
      collection(db, 'student_provider_links'),
      where('studentId', '==', studentId),
      where('providerRole', '==', 'coach'),
      where('isDeleted', '==', false),
      limit(10)
    );
    const activeLinksSnap = await getDocs(activeCoachQuery);
    const hasAnotherActiveCoach = activeLinksSnap.docs.some((docItem) => {
      const data = docItem.data() as Record<string, unknown>;
      return (
        docItem.id !== linkId &&
        (data.accessStatus === 'active' || data.accessStatus === 'grace_period')
      );
    });
    if (hasAnotherActiveCoach) {
      throw new AppError(
        'MAX_ACTIVE_COACH_EXCEEDED',
        'Aynı anda yalnızca 1 aktif koç ile çalışabilirsiniz.',
        'warning'
      );
    }
  }

  if (existingLinkSnap.exists()) {
    const existingData = existingLinkSnap.data() as Record<string, unknown>;
    const status = existingData.accessStatus;
    if (
      existingData.isDeleted !== true &&
      (status === 'pending_approval' ||
        status === 'active' ||
        status === 'grace_period')
    ) {
      throw new AppError(
        'ALREADY_EXISTS',
        'Bu eğitimci ile zaten bekleyen veya aktif bir bağlantınız bulunuyor.',
        'warning'
      );
    }
  }

  const maskedResult = maskingEnabled
    ? maskContactInfo(rawMessage)
    : { sanitizedText: rawMessage, wasMasked: false };

  const studentFullName = resolveFullName(studentData, 'Öğrenci');
  const providerDisplayName =
    typeof providerProfileData.displayName === 'string' &&
    providerProfileData.displayName.trim()
      ? providerProfileData.displayName.trim()
      : null;
  const providerHeadline =
    typeof providerProfileData.headline === 'string' &&
    providerProfileData.headline.trim()
      ? providerProfileData.headline.trim()
      : null;
  const providerFullName = providerDisplayName || providerHeadline || 'Eğitimci';
  const orgName =
    orgSnap && orgSnap.exists()
      ? typeof (orgSnap.data() as Record<string, unknown>).name === 'string'
        ? ((orgSnap.data() as Record<string, unknown>).name as string)
        : null
      : null;

  const billingModel =
    contextType === 'organization'
      ? 'org_seat_license'
      : providerRole === 'coach'
        ? 'prepaid_28d_per_student'
        : 'provider_quota_slot';

  const now = Timestamp.now();
  const batch = writeBatch(db);

  if (existingLinkSnap.exists()) {
    batch.update(linkRef, {
      subjectIds,
      requestSource: 'student_discovery_cta',
      requestMessage: maskedResult.sanitizedText || null,
      billingModel,
      prepaidTierCode:
        providerRole === 'coach' && contextType === 'independent' ? 'bronze' : null,
      accessStatus: 'pending_approval',
      currentPeriodStart: null,
      currentPeriodEnd: null,
      gracePeriodEnd: null,
      lockedAt: null,
      lockedFeatures: [],
      startedAt: null,
      endedAt: null,
      updatedAt: now,
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
    });
  } else {
    batch.set(linkRef, {
      id: linkId,
      studentId,
      providerId,
      providerRole,
      contextType,
      orgId,
      subjectIds,
      requestSource: 'student_discovery_cta',
      requestMessage: maskedResult.sanitizedText || null,
      billingModel,
      prepaidTierCode:
        providerRole === 'coach' && contextType === 'independent' ? 'bronze' : null,
      accessStatus: 'pending_approval',
      currentPeriodStart: null,
      currentPeriodEnd: null,
      gracePeriodEnd: null,
      lockedAt: null,
      lockedFeatures: [],
      lastPrepaidDeductionTxId: null,
      permissions: {
        canViewAllExams: true,
        canViewPsychometrics: false,
        canAssignTasks: true,
        canViewOtherTutorsTasks: false,
      },
      studentSnapshot: {
        uid: studentId,
        firstName: typeof studentData.firstName === 'string' ? studentData.firstName : '',
        lastName: typeof studentData.lastName === 'string' ? studentData.lastName : '',
        fullName: studentFullName,
        avatarUrl: typeof studentData.avatarUrl === 'string' ? studentData.avatarUrl : null,
        city: typeof studentData.city === 'string' ? studentData.city : '',
        gradeId:
          studentData.studentProfile &&
          typeof (studentData.studentProfile as Record<string, unknown>).gradeId ===
            'string'
            ? ((studentData.studentProfile as Record<string, unknown>)
                .gradeId as string)
            : null,
      },
      providerSnapshot: {
        uid: providerId,
        firstName: '',
        lastName: '',
        fullName: providerFullName,
        avatarUrl: null,
        headline: providerHeadline,
        city:
          typeof providerProfileData.city === 'string'
            ? providerProfileData.city
            : '',
        providerRole,
        orgId,
        orgName,
      },
      startedAt: null,
      endedAt: null,
      createdAt: now,
      updatedAt: now,
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
    });
  }

  const previewText =
    maskedResult.sanitizedText.slice(0, 140) ||
    `${studentFullName} yeni koçluk talebi gönderdi.`;

  if (existingConvSnap.exists()) {
    batch.update(convRef, {
      conversationType: 'discovery_pre_link',
      contactMaskingEnabled: maskingEnabled,
      unreadCounts: {
        [studentId]: 0,
        [providerId]: 1,
      },
      lastMessageText: previewText,
      lastMessageAt: now,
      updatedAt: now,
    });
  } else {
    batch.set(convRef, {
      id: conversationId,
      orgId,
      conversationType: 'discovery_pre_link',
      participantIds: [studentId, providerId],
      participantMeta: {
        [studentId]: {
          uid: studentId,
          fullName: studentFullName,
          roleId: 'student',
          avatarUrl:
            typeof studentData.avatarUrl === 'string' ? studentData.avatarUrl : null,
        },
        [providerId]: {
          uid: providerId,
          fullName: providerFullName,
          roleId: providerRole,
          avatarUrl: null,
        },
      },
      unreadCounts: {
        [studentId]: 0,
        [providerId]: 1,
      },
      contactMaskingEnabled: maskingEnabled,
      lastMessageText: previewText,
      lastMessageAt: now,
      createdAt: now,
      updatedAt: now,
    });
  }

  if (maskedResult.sanitizedText) {
    const msgRef = doc(collection(db, 'conversations', conversationId, 'messages'));
    batch.set(msgRef, {
      id: msgRef.id,
      conversationId,
      senderId: studentId,
      messageText: maskedResult.sanitizedText,
      attachmentUrl: null,
      attachmentType: null,
      readBy: [studentId],
      createdAt: now,
    });
  }

  const notifRef = doc(collection(db, 'notifications'));
  batch.set(notifRef, {
    id: notifRef.id,
    userId: providerId,
    orgId,
    notifType: 'coaching',
    title: 'Yeni Öğrenci Talebi',
    message: `${studentFullName} size ${providerRole === 'coach' ? 'koçluk' : 'özel ders'} talebi gönderdi.`,
    actionLink: '/koc/talepler',
    isRead: false,
    expiresAt: buildTtlTimestamp(90),
    createdAt: now,
  });

  const auditRef = doc(collection(db, 'audit_logs'));
  batch.set(auditRef, {
    id: auditRef.id,
    orgId,
    performedBy: studentId,
    actionType: 'link_status_change',
    targetCollection: 'student_provider_links',
    targetDocId: linkId,
    changesDiff: {
      accessStatus: { from: null, to: 'pending_approval' },
      providerRole: { from: null, to: providerRole },
    },
    expiresAt: buildTtlTimestamp(365),
    createdAt: now,
  });

  await batch.commit();

  return {
    linkId,
    conversationId,
    accessStatus: 'pending_approval',
    wasMasked: maskedResult.wasMasked,
  };
}

export async function fallbackSendDiscoveryMessage(
  input: SendDiscoveryMessageInput
): Promise<SendDiscoveryMessageResult> {
  const uid = requireCurrentUid();
  const conversationId = assertValidSegment(
    input.conversationId,
    'conversationId',
    true
  );
  if (typeof input.messageText !== 'string' || !input.messageText.trim()) {
    throw new AppError('INVALID_ARGUMENT', 'Mesaj metni boş olamaz.', 'warning');
  }
  const cleanRawText = input.messageText.trim().slice(0, 2000);

  const convRef = doc(db, 'conversations', conversationId);
  const [convSnap, globalMasking] = await Promise.all([
    getDoc(convRef),
    readDiscoveryMaskingEnabled(),
  ]);

  if (!convSnap.exists()) {
    throw new AppError('NOT_FOUND', 'Sohbet kaydı bulunamadı.', 'warning');
  }
  const convData = convSnap.data() as Record<string, unknown>;
  const participantIds = Array.isArray(convData.participantIds)
    ? convData.participantIds.filter((id): id is string => typeof id === 'string')
    : [];

  if (!participantIds.includes(uid)) {
    throw new AppError(
      'PERMISSION_DENIED',
      'Bu sohbete mesaj gönderme yetkiniz yok.',
      'warning'
    );
  }

  const shouldMask =
    convData.conversationType === 'discovery_pre_link' &&
    (convData.contactMaskingEnabled !== false || globalMasking);

  const masked = shouldMask
    ? maskContactInfo(cleanRawText)
    : { sanitizedText: cleanRawText, wasMasked: false };

  const existingUnread =
    convData.unreadCounts && typeof convData.unreadCounts === 'object'
      ? (convData.unreadCounts as Record<string, unknown>)
      : {};

  const nextUnreadCounts: Record<string, number> = {};
  for (const participantId of participantIds) {
    if (participantId === uid) {
      nextUnreadCounts[participantId] = 0;
    } else {
      const prev =
        typeof existingUnread[participantId] === 'number'
          ? (existingUnread[participantId] as number)
          : 0;
      nextUnreadCounts[participantId] = prev + 1;
    }
  }

  const now = Timestamp.now();
  const msgRef = doc(collection(db, 'conversations', conversationId, 'messages'));
  const batch = writeBatch(db);

  batch.set(msgRef, {
    id: msgRef.id,
    conversationId,
    senderId: uid,
    messageText: masked.sanitizedText,
    attachmentUrl: null,
    attachmentType: null,
    readBy: [uid],
    createdAt: now,
  });

  batch.update(convRef, {
    lastMessageText: masked.sanitizedText.slice(0, 140),
    lastMessageAt: now,
    updatedAt: now,
    unreadCounts: nextUnreadCounts,
  });

  await batch.commit();

  return {
    messageId: msgRef.id,
    sanitizedText: masked.sanitizedText,
    wasMasked: masked.wasMasked,
  };
}

export async function fallbackRespondToProviderLink(
  input: RespondToProviderLinkInput
): Promise<RespondToProviderLinkResult> {
  const providerUid = requireCurrentUid();
  const linkId = assertValidSegment(input.linkId, 'linkId', true);

  if (input.decision !== 'approve' && input.decision !== 'reject') {
    throw new AppError(
      'INVALID_ARGUMENT',
      'Karar "approve" veya "reject" olmalıdır.',
      'warning'
    );
  }
  const decision = input.decision;
  const rejectionReason =
    typeof input.rejectionReason === 'string'
      ? input.rejectionReason.trim().slice(0, 500)
      : '';

  const linkRef = doc(db, 'student_provider_links', linkId);
  const convRef = doc(db, 'conversations', `discovery_${linkId}`);
  const providerProfileRef = doc(db, 'provider_profiles', providerUid);

  return runTransaction(db, async (tx) => {
    const linkSnap = await tx.get(linkRef);
    if (!linkSnap.exists()) {
      throw new AppError('NOT_FOUND', 'Bağlantı talebi bulunamadı.', 'warning');
    }
    const linkData = linkSnap.data() as Record<string, unknown>;

    if (linkData.providerId !== providerUid) {
      throw new AppError(
        'PERMISSION_DENIED',
        'Yalnızca talebin yöneltildiği eğitimci işlem yapabilir.',
        'warning'
      );
    }
    if (linkData.isDeleted === true) {
      throw new AppError('FAILED_PRECONDITION', 'Bu talep silinmiş.', 'warning');
    }
    if (linkData.accessStatus !== 'pending_approval') {
      throw new AppError(
        'FAILED_PRECONDITION',
        'Yalnızca onay bekleyen talepler yanıtlanabilir.',
        'warning'
      );
    }

    const studentId = String(linkData.studentId ?? '');
    const providerRole = String(linkData.providerRole ?? 'coach') as ProviderRole;
    const contextType: ContextType =
      linkData.contextType === 'organization' ? 'organization' : 'independent';
    const billingModel = String(linkData.billingModel ?? 'prepaid_28d_per_student');
    const orgId = typeof linkData.orgId === 'string' ? linkData.orgId : null;
    const now = Timestamp.now();

    if (decision === 'reject') {
      tx.update(linkRef, {
        accessStatus: 'rejected',
        endedAt: now,
        updatedAt: now,
      });

      const notifRef = doc(collection(db, 'notifications'));
      tx.set(notifRef, {
        id: notifRef.id,
        userId: studentId,
        orgId,
        notifType: 'coaching',
        title: 'Koçluk Talebiniz Yanıtlandı',
        message: rejectionReason
          ? `Talebiniz uygun bulunmadı: ${rejectionReason}`
          : 'Gönderdiğiniz eğitimci talebi eğitimci tarafından reddedildi.',
        actionLink: '/ogrenci/kesif',
        isRead: false,
        expiresAt: buildTtlTimestamp(90),
        createdAt: now,
      });

      const auditRef = doc(collection(db, 'audit_logs'));
      tx.set(auditRef, {
        id: auditRef.id,
        orgId,
        performedBy: providerUid,
        actionType: 'link_status_change',
        targetCollection: 'student_provider_links',
        targetDocId: linkId,
        changesDiff: {
          accessStatus: { from: 'pending_approval', to: 'rejected' },
        },
        expiresAt: buildTtlTimestamp(365),
        createdAt: now,
      });

      return {
        linkId,
        accessStatus: 'rejected',
        deductionAmount: 0,
        transactionId: null,
      };
    }

    const studentRef = doc(db, 'users', studentId);
    const providerUserRef = doc(db, 'users', providerUid);
    const [studentSnap, providerUserSnap, providerProfileSnap, convSnap] =
      await Promise.all([
        tx.get(studentRef),
        tx.get(providerUserRef),
        tx.get(providerProfileRef),
        tx.get(convRef),
      ]);

    if (!studentSnap.exists()) {
      throw new AppError('NOT_FOUND', 'Öğrenci dokümanı bulunamadı.', 'warning');
    }
    const studentData = studentSnap.data() as Record<string, unknown>;
    const providerUserData = providerUserSnap.exists()
      ? (providerUserSnap.data() as Record<string, unknown>)
      : {};
    const providerProfileData = providerProfileSnap.exists()
      ? (providerProfileSnap.data() as Record<string, unknown>)
      : {};

    if (
      providerRole === 'coach' &&
      typeof studentData.activeCoachId === 'string' &&
      studentData.activeCoachId.trim().length > 0 &&
      studentData.activeCoachId !== providerUid
    ) {
      throw new AppError(
        'STUDENT_ALREADY_HAS_ACTIVE_COACH',
        'Bu öğrenci şu anda başka bir aktif koç ile çalışmaktadır.',
        'warning'
      );
    }

    await assertAntiPoachingSafe(studentData, providerProfileData, contextType, tx);

    const isInstitutionalStudent =
      contextType === 'organization' ||
      billingModel === 'org_seat_license' ||
      (typeof studentData.activeCoachOrgId === 'string' &&
        studentData.activeCoachOrgId.trim().length > 0);
    const subStatus = String(studentData.subscriptionStatus ?? 'none');
    const rawSubEnd = studentData.subscriptionEndDate as
      | { toMillis?: () => number }
      | null
      | undefined;
    const subEndMs =
      rawSubEnd && typeof rawSubEnd.toMillis === 'function'
        ? rawSubEnd.toMillis()
        : null;
    const activeSubEndTs =
      (subStatus === 'active' || subStatus === 'trial') &&
      subEndMs !== null &&
      subEndMs > now.toMillis()
        ? Timestamp.fromMillis(subEndMs)
        : null;

    const shouldUnlockImmediately =
      providerRole !== 'coach' ||
      isInstitutionalStudent ||
      activeSubEndTs !== null;

    const nextAccessStatus = shouldUnlockImmediately ? 'active' : 'frozen_locked';
    const nextPeriodStart = shouldUnlockImmediately ? now : null;
    const nextPeriodEnd = shouldUnlockImmediately
      ? (activeSubEndTs ?? addDaysToTimestamp(now, 28))
      : null;
    const nextGraceEnd = shouldUnlockImmediately ? nextPeriodEnd : null;
    const nextLockedAt = shouldUnlockImmediately ? null : now;
    const nextLockedFeatures = shouldUnlockImmediately
      ? []
      : ['awaiting_student_subscription'];

    const resolvedProviderFullName = resolveFullName(providerUserData, '');
    const providerFirstName =
      typeof providerUserData.firstName === 'string' && providerUserData.firstName.trim()
        ? providerUserData.firstName.trim()
        : null;
    const providerLastName =
      typeof providerUserData.lastName === 'string' && providerUserData.lastName.trim()
        ? providerUserData.lastName.trim()
        : null;
    const existingProviderSnap =
      linkData.providerSnapshot && typeof linkData.providerSnapshot === 'object'
        ? (linkData.providerSnapshot as Record<string, unknown>)
        : {};
    const providerAvatarUrl =
      typeof providerUserData.avatarUrl === 'string' && providerUserData.avatarUrl.trim()
        ? providerUserData.avatarUrl.trim()
        : (typeof existingProviderSnap.avatarUrl === 'string'
            ? existingProviderSnap.avatarUrl
            : null);

    tx.update(linkRef, {
      accessStatus: nextAccessStatus,
      prepaidTierCode: null,
      currentPeriodStart: nextPeriodStart,
      currentPeriodEnd: nextPeriodEnd,
      gracePeriodEnd: nextGraceEnd,
      lockedAt: nextLockedAt,
      lockedFeatures: nextLockedFeatures,
      lastPrepaidDeductionTxId: null,
      ...(resolvedProviderFullName
        ? {
            providerSnapshot: {
              ...existingProviderSnap,
              uid: providerUid,
              ...(providerFirstName ? { firstName: providerFirstName } : {}),
              ...(providerLastName ? { lastName: providerLastName } : {}),
              fullName: resolvedProviderFullName,
              avatarUrl: providerAvatarUrl,
            },
          }
        : {}),
      startedAt: linkData.startedAt ?? now,
      endedAt: null,
      updatedAt: now,
    });

    if (providerRole === 'coach') {
      tx.update(studentRef, {
        activeCoachId: providerUid,
        activeCoachOrgId: orgId,
        activeCoachLinkId: linkId,
        updatedAt: now,
      });
    }

    if (providerProfileSnap.exists()) {
      const currentCount =
        typeof providerProfileData.activeStudentCount === 'number'
          ? providerProfileData.activeStudentCount
          : 0;
      tx.update(providerProfileRef, {
        activeStudentCount: Math.max(0, currentCount) + 1,
        updatedAt: now,
      });
    }

    if (convSnap.exists()) {
      tx.update(convRef, {
        conversationType: 'direct',
        contactMaskingEnabled: false,
        updatedAt: now,
      });
    }

    const notifRef = doc(collection(db, 'notifications'));
    tx.set(notifRef, {
      id: notifRef.id,
      userId: studentId,
      orgId,
      notifType: 'coaching',
      title: shouldUnlockImmediately
        ? 'Koçluk Bağlantınız Aktifleştirildi'
        : 'Koçluk Talebiniz Ücretsiz Onaylandı',
      message: shouldUnlockImmediately
        ? 'Talebiniz ücretsiz olarak onaylandı ve koçluk çalışma alanınız açıldı.'
        : 'Koçunuz talebinizi ücretsiz olarak onayladı! Koçluk işlemlerini başlatmak için Abonelikler sayfasından 7 günlük ücretsiz denemenizi veya 28 günlük paketinizi seçebilirsiniz.',
      actionLink: shouldUnlockImmediately
        ? '/ogrenci/kocluk'
        : '/ogrenci/abonelikler',
      isRead: false,
      expiresAt: buildTtlTimestamp(90),
      createdAt: now,
    });

    const auditRef = doc(collection(db, 'audit_logs'));
    tx.set(auditRef, {
      id: auditRef.id,
      orgId,
      performedBy: providerUid,
      actionType: 'link_status_change',
      targetCollection: 'student_provider_links',
      targetDocId: linkId,
      changesDiff: {
        accessStatus: { from: 'pending_approval', to: nextAccessStatus },
        deductionAmount: { from: 0, to: 0 },
      },
      expiresAt: buildTtlTimestamp(365),
      createdAt: now,
    });

    return {
      linkId,
      accessStatus: nextAccessStatus,
      deductionAmount: 0,
      transactionId: null,
    };
  });
}

export async function fallbackRenewCoachingPeriod(
  input: RenewCoachingPeriodInput
): Promise<RenewCoachingPeriodResult> {
  const providerUid = requireCurrentUid();
  const linkId = assertValidSegment(input.linkId, 'linkId', true);
  const requestedTier: PrepaidTierCode | null =
    input.tierCode && VALID_TIERS.has(input.tierCode) ? input.tierCode : null;

  const linkRef = doc(db, 'student_provider_links', linkId);
  const walletRef = doc(db, 'wallets', providerUid);

  return runTransaction(db, async (tx) => {
    const [linkSnap, walletSnap, pricing] = await Promise.all([
      tx.get(linkRef),
      tx.get(walletRef),
      readCoachCyclePricing(tx),
    ]);

    if (!linkSnap.exists()) {
      throw new AppError('NOT_FOUND', 'Koçluk bağlantısı bulunamadı.', 'warning');
    }
    const linkData = linkSnap.data() as Record<string, unknown>;

    if (linkData.providerId !== providerUid) {
      throw new AppError(
        'PERMISSION_DENIED',
        'Yalnızca bağlantının sahibi koç dönem yenileyebilir.',
        'warning'
      );
    }
    if (linkData.isDeleted === true) {
      throw new AppError(
        'FAILED_PRECONDITION',
        'Silinmiş bağlantı yenilenemez.',
        'warning'
      );
    }
    const status = String(linkData.accessStatus ?? '');
    if (
      status !== 'active' &&
      status !== 'grace_period' &&
      status !== 'frozen_locked'
    ) {
      throw new AppError(
        'FAILED_PRECONDITION',
        'Yalnızca aktif, ek sürede veya dondurulmuş bağlantılar yenilenebilir.',
        'warning'
      );
    }
    if (linkData.billingModel !== 'prepaid_28d_per_student') {
      throw new AppError(
        'FAILED_PRECONDITION',
        'Bu bağlantı ön ödemeli 28 günlük modelde değil.',
        'warning'
      );
    }

    const tierCode: PrepaidTierCode =
      requestedTier ??
      (VALID_TIERS.has(linkData.prepaidTierCode as PrepaidTierCode)
        ? (linkData.prepaidTierCode as PrepaidTierCode)
        : 'bronze');

    const fee =
      pricing.prepaidTiers[tierCode] ?? pricing.coachPrepaid28dPerStudent;
    const walletData = walletSnap.exists()
      ? (walletSnap.data() as Record<string, unknown>)
      : {};
    const cashBalance =
      typeof walletData.cashBalance === 'number' ? walletData.cashBalance : 0;
    const bonusBalance =
      typeof walletData.bonusBalance === 'number' ? walletData.bonusBalance : 0;

    if (cashBalance + bonusBalance < fee) {
      throw new AppError(
        'INSUFFICIENT_WALLET_BALANCE',
        `Dönem yenileme için ${fee} ${pricing.currency} bakiye gerekiyor.`,
        'warning'
      );
    }

    const now = Timestamp.now();
    const cashUsed = Math.min(cashBalance, fee);
    const bonusUsed = fee - cashUsed;
    const nextCash = cashBalance - cashUsed;
    const nextBonus = bonusBalance - bonusUsed;

    if (walletSnap.exists()) {
      tx.update(walletRef, {
        cashBalance: nextCash,
        bonusBalance: nextBonus,
        updatedAt: now,
      });
    }

    let lastTxId: string | null = null;
    if (cashUsed > 0) {
      const txRef = doc(collection(db, 'wallet_transactions'));
      lastTxId = txRef.id;
      tx.set(txRef, {
        id: txRef.id,
        walletId: providerUid,
        transactionType: 'coach_28d_activation',
        balanceBucket: 'cash',
        amount: -cashUsed,
        balanceAfter: nextCash,
        referenceType: 'student_provider_link',
        referenceId: linkId,
        description: `28 günlük koçluk dönem yenileme (${tierCode})`,
        createdAt: now,
      });
    }
    if (bonusUsed > 0) {
      const bonusTxRef = doc(collection(db, 'wallet_transactions'));
      lastTxId = lastTxId ?? bonusTxRef.id;
      tx.set(bonusTxRef, {
        id: bonusTxRef.id,
        walletId: providerUid,
        transactionType: 'coach_28d_activation',
        balanceBucket: 'bonus',
        amount: -bonusUsed,
        balanceAfter: nextBonus,
        referenceType: 'student_provider_link',
        referenceId: linkId,
        description: `28 günlük koçluk dönem yenileme bonus kullanımı (${tierCode})`,
        createdAt: now,
      });
    }

    const existingEnd = linkData.currentPeriodEnd as Timestamp | null | undefined;
    const anchorBase =
      existingEnd &&
      typeof existingEnd.toMillis === 'function' &&
      existingEnd.toMillis() > now.toMillis()
        ? existingEnd
        : now;

    const nextPeriodEnd = addDaysToTimestamp(anchorBase, 28);
    const nextGraceEnd = addDaysToTimestamp(
      nextPeriodEnd,
      pricing.gracePeriodDays
    );

    tx.update(linkRef, {
      accessStatus: 'active',
      prepaidTierCode: tierCode,
      currentPeriodStart: now,
      currentPeriodEnd: nextPeriodEnd,
      gracePeriodEnd: nextGraceEnd,
      lockedAt: null,
      lockedFeatures: [],
      lastPrepaidDeductionTxId: lastTxId,
      updatedAt: now,
    });

    const studentId = String(linkData.studentId ?? '');
    const orgId = typeof linkData.orgId === 'string' ? linkData.orgId : null;

    const notifRef = doc(collection(db, 'notifications'));
    tx.set(notifRef, {
      id: notifRef.id,
      userId: studentId,
      orgId,
      notifType: 'coaching',
      title: 'Koçluk Döneminiz Yenilendi',
      message: '28 günlük koçluk döneminiz koçunuz tarafından uzatıldı.',
      actionLink: '/ogrenci/abonelikler',
      isRead: false,
      expiresAt: buildTtlTimestamp(90),
      createdAt: now,
    });

    const auditRef = doc(collection(db, 'audit_logs'));
    tx.set(auditRef, {
      id: auditRef.id,
      orgId,
      performedBy: providerUid,
      actionType: 'wallet_transaction',
      targetCollection: 'student_provider_links',
      targetDocId: linkId,
      changesDiff: {
        accessStatus: { from: status, to: 'active' },
        deductionAmount: { from: 0, to: fee },
      },
      expiresAt: buildTtlTimestamp(365),
      createdAt: now,
    });

    return {
      linkId,
      accessStatus: 'active',
      deductionAmount: fee,
      transactionId: lastTxId,
      currentPeriodEndMillis: nextPeriodEnd.toMillis(),
    };
  });
}

export async function fallbackEndProviderLink(
  input: EndProviderLinkInput
): Promise<EndProviderLinkResult> {
  const actorUid = requireCurrentUid();
  const linkId = assertValidSegment(input.linkId, 'linkId', true);
  const linkRef = doc(db, 'student_provider_links', linkId);

  return runTransaction(db, async (tx) => {
    const linkSnap = await tx.get(linkRef);
    if (!linkSnap.exists()) {
      throw new AppError('NOT_FOUND', 'Bağlantı kaydı bulunamadı.', 'warning');
    }
    const linkData = linkSnap.data() as Record<string, unknown>;

    const studentId = String(linkData.studentId ?? '');
    const providerId = String(linkData.providerId ?? '');
    const providerRole = String(linkData.providerRole ?? 'coach');
    const orgId = typeof linkData.orgId === 'string' ? linkData.orgId : null;

    if (actorUid !== studentId && actorUid !== providerId) {
      throw new AppError(
        'PERMISSION_DENIED',
        'Bu bağlantıyı sonlandırma yetkiniz yok.',
        'warning'
      );
    }

    const prevStatus = String(linkData.accessStatus ?? '');
    if (
      prevStatus !== 'pending_approval' &&
      prevStatus !== 'active' &&
      prevStatus !== 'grace_period' &&
      prevStatus !== 'frozen_locked'
    ) {
      throw new AppError(
        'FAILED_PRECONDITION',
        'Bu bağlantı zaten sonlandırılmış durumda.',
        'warning'
      );
    }

    const studentRef = doc(db, 'users', studentId);
    const providerProfileRef = doc(db, 'provider_profiles', providerId);
    const [studentSnap, providerProfileSnap] = await Promise.all([
      tx.get(studentRef),
      tx.get(providerProfileRef),
    ]);

    const now = Timestamp.now();
    const nextStatus =
      actorUid === studentId ? 'ended_by_student' : 'ended_by_provider';

    tx.update(linkRef, {
      accessStatus: nextStatus,
      endedAt: now,
      updatedAt: now,
    });

    const wasCountedActive =
      prevStatus === 'active' ||
      prevStatus === 'grace_period' ||
      prevStatus === 'frozen_locked';

    if (wasCountedActive && providerRole === 'coach' && studentSnap.exists()) {
      const sData = studentSnap.data() as Record<string, unknown>;
      if (
        sData.activeCoachLinkId === linkId ||
        sData.activeCoachId === providerId
      ) {
        tx.update(studentRef, {
          activeCoachId: null,
          activeCoachOrgId: null,
          activeCoachLinkId: null,
          updatedAt: now,
        });
      }
    }

    if (wasCountedActive && providerProfileSnap.exists()) {
      const pData = providerProfileSnap.data() as Record<string, unknown>;
      const pCount =
        typeof pData.activeStudentCount === 'number'
          ? pData.activeStudentCount
          : 0;
      if (pCount > 0) {
        tx.update(providerProfileRef, {
          activeStudentCount: pCount - 1,
          updatedAt: now,
        });
      }
    }

    const recipientUid = actorUid === studentId ? providerId : studentId;
    const notifRef = doc(collection(db, 'notifications'));
    tx.set(notifRef, {
      id: notifRef.id,
      userId: recipientUid,
      orgId,
      notifType: 'coaching',
      title: 'Eğitimci Bağlantısı Sonlandırıldı',
      message: 'Mevcut öğrenci-eğitimci bağlantısı sonlandırıldı.',
      actionLink: actorUid === studentId ? '/koc/talepler' : '/ogrenci/kesif',
      isRead: false,
      expiresAt: buildTtlTimestamp(90),
      createdAt: now,
    });

    const auditRef = doc(collection(db, 'audit_logs'));
    tx.set(auditRef, {
      id: auditRef.id,
      orgId,
      performedBy: actorUid,
      actionType: 'link_status_change',
      targetCollection: 'student_provider_links',
      targetDocId: linkId,
      changesDiff: {
        accessStatus: { from: prevStatus, to: nextStatus },
      },
      expiresAt: buildTtlTimestamp(365),
      createdAt: now,
    });

    return {
      linkId,
      accessStatus: nextStatus,
    };
  });
}

export async function fallbackTopUpWalletSandbox(
  input: TopUpWalletSandboxInput
): Promise<TopUpWalletSandboxResult> {
  const uid = requireCurrentUid();
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 50000) {
    throw new AppError(
      'INVALID_ARGUMENT',
      'Yükleme tutarı 1 ile 50.000 TRY arasında olmalıdır.',
      'warning'
    );
  }
  const roundedAmount = Math.round(amount * 100) / 100;
  const bucket = input.bucket === 'bonus' ? 'bonus' : 'cash';
  const walletRef = doc(db, 'wallets', uid);

  return runTransaction(db, async (tx) => {
    const walletSnap = await tx.get(walletRef);
    const now = Timestamp.now();

    const prevData = walletSnap.exists()
      ? (walletSnap.data() as Record<string, unknown>)
      : {};
    const prevCash =
      typeof prevData.cashBalance === 'number' ? prevData.cashBalance : 0;
    const prevBonus =
      typeof prevData.bonusBalance === 'number' ? prevData.bonusBalance : 0;

    const nextCash = bucket === 'cash' ? prevCash + roundedAmount : prevCash;
    const nextBonus = bucket === 'bonus' ? prevBonus + roundedAmount : prevBonus;

    if (walletSnap.exists()) {
      tx.update(walletRef, {
        cashBalance: nextCash,
        bonusBalance: nextBonus,
        updatedAt: now,
      });
    } else {
      tx.set(walletRef, {
        id: uid,
        ownerType: 'user',
        ownerUserId: uid,
        ownerOrgId: null,
        cashBalance: nextCash,
        bonusBalance: nextBonus,
        currency: 'TRY',
        updatedAt: now,
      });
    }

    const txRef = doc(collection(db, 'wallet_transactions'));
    tx.set(txRef, {
      id: txRef.id,
      walletId: uid,
      transactionType: 'deposit',
      balanceBucket: bucket,
      amount: roundedAmount,
      balanceAfter: bucket === 'cash' ? nextCash : nextBonus,
      referenceType: null,
      referenceId: null,
      description: 'Sandbox test bakiye yüklemesi',
      createdAt: now,
    });

    const auditRef = doc(collection(db, 'audit_logs'));
    tx.set(auditRef, {
      id: auditRef.id,
      orgId: null,
      performedBy: uid,
      actionType: 'wallet_transaction',
      targetCollection: 'wallets',
      targetDocId: uid,
      changesDiff: {
        bucket: { from: bucket, to: bucket },
        amount: { from: 0, to: roundedAmount },
      },
      expiresAt: buildTtlTimestamp(365),
      createdAt: now,
    });

    return {
      walletId: uid,
      cashBalance: nextCash,
      bonusBalance: nextBonus,
      transactionId: txRef.id,
    };
  });
}
