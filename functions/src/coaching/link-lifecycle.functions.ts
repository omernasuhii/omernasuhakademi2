// FILE: functions/src/coaching/link-lifecycle.functions.ts
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { FieldValue, Timestamp, db } from '../infra/firebase-admin.js';
import { maskContactInfo } from '../utils/contact-masker.js';
import {
  addDaysToTimestamp,
  assertNoAntiPoachingViolation,
  assertValidSegment,
  buildDeterministicLinkId,
  buildTtlTimestamp,
  getCoachCyclePricing,
  getDiscoveryMaskingEnabled,
  type ContextType,
  type PrepaidTierCode,
  type ProviderRole,
} from '../utils/link-guards.js';

const FUNCTION_OPTIONS = {
  region: 'europe-west1' as const,
  cors: true,
};

const VALID_PROVIDER_ROLES = new Set<ProviderRole>([
  'coach',
  'private_tutor',
  'counselor',
]);

const VALID_TIERS = new Set<PrepaidTierCode>(['bronze', 'silver', 'gold']);

function requireAuthUid(auth: { uid?: string } | undefined): string {
  const uid = auth?.uid?.trim();
  if (!uid) {
    throw new HttpsError('unauthenticated', 'Bu işlem için oturum açmanız gerekir.');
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

export const getPublicProviderDisplayBatch = onCall(
  FUNCTION_OPTIONS,
  async (request) => {
    requireAuthUid(request.auth);
    const payload = (request.data ?? {}) as { providerIds?: unknown };
    if (!Array.isArray(payload.providerIds)) {
      throw new HttpsError('invalid-argument', 'providerIds dizi olmalıdır.');
    }

    const cleanIds = Array.from(
      new Set(
        payload.providerIds
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          .map((id) => id.trim())
      )
    ).slice(0, 30);

    if (cleanIds.length === 0) {
      return { providers: {} as Record<string, { fullName: string; avatarUrl: string | null }> };
    }

    const userRefs = cleanIds.map((id) => db.collection('users').doc(id));
    const profileRefs = cleanIds.map((id) =>
      db.collection('provider_profiles').doc(id)
    );
    const [userSnaps, profileSnaps] = await Promise.all([
      db.getAll(...userRefs),
      db.getAll(...profileRefs),
    ]);

    const providers: Record<string, { fullName: string; avatarUrl: string | null }> = {};
    for (let i = 0; i < cleanIds.length; i += 1) {
      const pSnap = profileSnaps[i];
      const uSnap = userSnaps[i];
      if (!pSnap?.exists) continue;
      const pData = pSnap.data() ?? {};
      if (pData.isDeleted === true || pData.isDiscoverable !== true) continue;
      const uData = uSnap?.exists ? uSnap.data() ?? {} : {};
      providers[cleanIds[i]] = {
        fullName: resolveFullName(uData, 'Onaylı Eğitimci'),
        avatarUrl: typeof uData.avatarUrl === 'string' ? uData.avatarUrl : null,
      };
    }

    return { providers };
  }
);

export const requestProviderLink = onCall(FUNCTION_OPTIONS, async (request) => {
  const studentId = requireAuthUid(request.auth);
  const raw = (request.data ?? {}) as {
    providerId?: unknown;
    providerRole?: unknown;
    contextType?: unknown;
    orgId?: unknown;
    subjectIds?: unknown;
    requestMessage?: unknown;
  };

  const providerId = assertValidSegment(raw.providerId, 'providerId');
  if (providerId === studentId) {
    throw new HttpsError(
      'invalid-argument',
      'Kendi hesabınıza koçluk veya özel ders talebi gönderemezsiniz.'
    );
  }

  const rawRole = typeof raw.providerRole === 'string' ? raw.providerRole.trim() : '';
  if (!VALID_PROVIDER_ROLES.has(rawRole as ProviderRole)) {
    throw new HttpsError('invalid-argument', 'Geçersiz eğitimci rolü.');
  }
  const providerRole = rawRole as ProviderRole;

  const contextType: ContextType =
    raw.contextType === 'organization' ? 'organization' : 'independent';
  const orgId =
    contextType === 'organization'
      ? assertValidSegment(raw.orgId, 'orgId')
      : null;
  const contextKey = orgId ?? 'independent';

  const subjectIds = Array.isArray(raw.subjectIds)
    ? raw.subjectIds
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim())
        .slice(0, 20)
    : [];

  const rawMessage =
    typeof raw.requestMessage === 'string' ? raw.requestMessage.trim().slice(0, 1500) : '';

  const linkId = buildDeterministicLinkId(
    studentId,
    providerId,
    providerRole,
    contextKey
  );
  const conversationId = `discovery_${linkId}`;

  const [
    studentSnap,
    providerUserSnap,
    providerProfileSnap,
    existingLinkSnap,
    maskingEnabled,
    orgSnap,
  ] = await Promise.all([
    db.collection('users').doc(studentId).get(),
    db.collection('users').doc(providerId).get(),
    db.collection('provider_profiles').doc(providerId).get(),
    db.collection('student_provider_links').doc(linkId).get(),
    getDiscoveryMaskingEnabled(db),
    orgId ? db.collection('organizations').doc(orgId).get() : Promise.resolve(null),
  ]);

  if (!studentSnap.exists) {
    throw new HttpsError('not-found', 'Öğrenci profili bulunamadı.');
  }
  const studentData = studentSnap.data() ?? {};
  if (studentData.isDeleted === true || studentData.status !== 'active') {
    throw new HttpsError('failed-precondition', 'Öğrenci hesabı aktif değil.');
  }

  if (!providerProfileSnap.exists) {
    throw new HttpsError('not-found', 'Eğitimci keşif profili bulunamadı.');
  }
  const providerProfileData = providerProfileSnap.data() ?? {};
  if (
    providerProfileData.isDeleted === true ||
    providerProfileData.isDiscoverable !== true
  ) {
    throw new HttpsError(
      'failed-precondition',
      'Eğitimci şu anda yerel keşifte görünür değil.'
    );
  }
  if (providerProfileData.acceptingNewStudents !== true) {
    throw new HttpsError(
      'failed-precondition',
      'Eğitimci şu anda yeni öğrenci talebi kabul etmiyor.'
    );
  }

  const profileRoles = Array.isArray(providerProfileData.providerRoles)
    ? providerProfileData.providerRoles
    : [];
  if (!profileRoles.includes(providerRole)) {
    throw new HttpsError(
      'failed-precondition',
      'Seçilen eğitimci bu rol için keşif profili tanımlamamış.'
    );
  }

  const maxCap =
    typeof providerProfileData.maxStudentCapacity === 'number'
      ? providerProfileData.maxStudentCapacity
      : 0;
  const activeCount =
    typeof providerProfileData.activeStudentCount === 'number'
      ? providerProfileData.activeStudentCount
      : 0;
  if (maxCap > 0 && activeCount >= maxCap) {
    throw new HttpsError(
      'resource-exhausted',
      'Eğitimcinin öğrenci kontenjanı dolmuştur.'
    );
  }

  if (providerRole === 'coach') {
    if (
      typeof studentData.activeCoachId === 'string' &&
      studentData.activeCoachId.trim().length > 0
    ) {
      throw new HttpsError(
        'failed-precondition',
        'MAX_ACTIVE_COACH_EXCEEDED: Aynı anda yalnızca 1 aktif koç ile çalışabilirsiniz.'
      );
    }

    const activeCoachQuery = await db
      .collection('student_provider_links')
      .where('studentId', '==', studentId)
      .where('providerRole', '==', 'coach')
      .where('isDeleted', '==', false)
      .limit(10)
      .get();

    const hasActiveCoach = activeCoachQuery.docs.some((d) => {
      const status = d.data().accessStatus;
      return status === 'active' || status === 'grace_period';
    });
    if (hasActiveCoach) {
      throw new HttpsError(
        'failed-precondition',
        'MAX_ACTIVE_COACH_EXCEEDED: Zaten aktif bir koçluk bağınız bulunuyor.'
      );
    }
  }

  await assertNoAntiPoachingViolation(db, studentData, providerId, contextType);

  if (existingLinkSnap.exists) {
    const existingData = existingLinkSnap.data() ?? {};
    const status = existingData.accessStatus;
    if (
      existingData.isDeleted !== true &&
      (status === 'pending_approval' ||
        status === 'active' ||
        status === 'grace_period')
    ) {
      throw new HttpsError(
        'already-exists',
        'Bu eğitimci ile zaten bekleyen veya aktif bir bağlantınız bulunuyor.'
      );
    }
  }

  const maskedResult = maskingEnabled
    ? maskContactInfo(rawMessage)
    : { sanitizedText: rawMessage, wasMasked: false };

  const providerUserData = providerUserSnap.exists ? providerUserSnap.data() ?? {} : {};
  const studentFullName = resolveFullName(studentData, 'Öğrenci');
  const providerFullName = resolveFullName(providerUserData, 'Eğitimci');
  const orgName = orgSnap?.exists
    ? typeof orgSnap.data()?.name === 'string'
      ? (orgSnap.data()?.name as string)
      : null
    : null;

  const billingModel =
    contextType === 'organization'
      ? 'org_seat_license'
      : providerRole === 'coach'
        ? 'prepaid_28d_per_student'
        : 'provider_quota_slot';

  const now = Timestamp.now();
  const batch = db.batch();

  const linkRef = db.collection('student_provider_links').doc(linkId);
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
    prepaidTierCode: providerRole === 'coach' && contextType === 'independent' ? 'bronze' : null,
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
        typeof (studentData.studentProfile as Record<string, unknown>).gradeId === 'string'
          ? ((studentData.studentProfile as Record<string, unknown>).gradeId as string)
          : null,
    },
    providerSnapshot: {
      uid: providerId,
      firstName: typeof providerUserData.firstName === 'string' ? providerUserData.firstName : '',
      lastName: typeof providerUserData.lastName === 'string' ? providerUserData.lastName : '',
      fullName: providerFullName,
      avatarUrl: typeof providerUserData.avatarUrl === 'string' ? providerUserData.avatarUrl : null,
      headline:
        typeof providerProfileData.headline === 'string'
          ? providerProfileData.headline
          : null,
      city: typeof providerProfileData.city === 'string' ? providerProfileData.city : '',
      providerRole,
      orgId,
      orgName,
    },
    startedAt: null,
    endedAt: null,
    createdAt: existingLinkSnap.exists
      ? (existingLinkSnap.data()?.createdAt ?? now)
      : now,
    updatedAt: now,
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
  });

  const convRef = db.collection('conversations').doc(conversationId);
  const previewText =
    maskedResult.sanitizedText.slice(0, 140) || `${studentFullName} yeni koçluk talebi gönderdi.`;

  batch.set(
    convRef,
    {
      id: conversationId,
      orgId,
      conversationType: 'discovery_pre_link',
      participantIds: [studentId, providerId],
      participantMeta: {
        [studentId]: {
          uid: studentId,
          fullName: studentFullName,
          roleId: 'student',
          avatarUrl: typeof studentData.avatarUrl === 'string' ? studentData.avatarUrl : null,
        },
        [providerId]: {
          uid: providerId,
          fullName: providerFullName,
          roleId: providerRole,
          avatarUrl:
            typeof providerUserData.avatarUrl === 'string'
              ? providerUserData.avatarUrl
              : null,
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
    },
    { merge: true }
  );

  if (maskedResult.sanitizedText) {
    const msgRef = convRef.collection('messages').doc();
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

  const notifRef = db.collection('notifications').doc();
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

  const auditRef = db.collection('audit_logs').doc();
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
});

export const sendDiscoveryMessage = onCall(FUNCTION_OPTIONS, async (request) => {
  const uid = requireAuthUid(request.auth);
  const raw = (request.data ?? {}) as {
    conversationId?: unknown;
    messageText?: unknown;
  };

  const conversationId = assertValidSegment(raw.conversationId, 'conversationId', true);
  if (typeof raw.messageText !== 'string' || !raw.messageText.trim()) {
    throw new HttpsError('invalid-argument', 'Mesaj metni boş olamaz.');
  }
  const cleanRawText = raw.messageText.trim().slice(0, 2000);

  const convRef = db.collection('conversations').doc(conversationId);
  const [convSnap, globalMasking] = await Promise.all([
    convRef.get(),
    getDiscoveryMaskingEnabled(db),
  ]);

  if (!convSnap.exists) {
    throw new HttpsError('not-found', 'Sohbet kaydı bulunamadı.');
  }
  const convData = convSnap.data() ?? {};
  const participantIds = Array.isArray(convData.participantIds)
    ? convData.participantIds.filter((id): id is string => typeof id === 'string')
    : [];

  if (!participantIds.includes(uid)) {
    throw new HttpsError('permission-denied', 'Bu sohbete mesaj gönderme yetkiniz yok.');
  }

  const shouldMask =
    convData.conversationType === 'discovery_pre_link' &&
    (convData.contactMaskingEnabled !== false || globalMasking);

  const masked = shouldMask
    ? maskContactInfo(cleanRawText)
    : { sanitizedText: cleanRawText, wasMasked: false };

  const now = Timestamp.now();
  const msgRef = convRef.collection('messages').doc();

  const unreadPatch: Record<string, unknown> = {};
  for (const participantId of participantIds) {
    if (participantId !== uid) {
      unreadPatch[`unreadCounts.${participantId}`] = FieldValue.increment(1);
    } else {
      unreadPatch[`unreadCounts.${participantId}`] = 0;
    }
  }

  const batch = db.batch();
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
    ...unreadPatch,
  });

  await batch.commit();

  return {
    messageId: msgRef.id,
    sanitizedText: masked.sanitizedText,
    wasMasked: masked.wasMasked,
  };
});

export const respondToProviderLink = onCall(FUNCTION_OPTIONS, async (request) => {
  const providerUid = requireAuthUid(request.auth);
  const raw = (request.data ?? {}) as {
    linkId?: unknown;
    decision?: unknown;
    tierCode?: unknown;
    rejectionReason?: unknown;
  };

  const linkId = assertValidSegment(raw.linkId, 'linkId', true);
  if (raw.decision !== 'approve' && raw.decision !== 'reject') {
    throw new HttpsError('invalid-argument', 'Karar "approve" veya "reject" olmalıdır.');
  }
  const decision = raw.decision;
  const tierCode: PrepaidTierCode =
    typeof raw.tierCode === 'string' && VALID_TIERS.has(raw.tierCode as PrepaidTierCode)
      ? (raw.tierCode as PrepaidTierCode)
      : 'bronze';
  const rejectionReason =
    typeof raw.rejectionReason === 'string'
      ? raw.rejectionReason.trim().slice(0, 500)
      : '';

  const linkRef = db.collection('student_provider_links').doc(linkId);
  const convRef = db.collection('conversations').doc(`discovery_${linkId}`);
  const providerProfileRef = db.collection('provider_profiles').doc(providerUid);
  const walletRef = db.collection('wallets').doc(providerUid);

  return db.runTransaction(async (tx) => {
    const linkSnap = await tx.get(linkRef);
    if (!linkSnap.exists) {
      throw new HttpsError('not-found', 'Bağlantı talebi bulunamadı.');
    }
    const linkData = linkSnap.data() ?? {};

    if (linkData.providerId !== providerUid) {
      throw new HttpsError(
        'permission-denied',
        'Yalnızca talebin yöneltildiği eğitimci işlem yapabilir.'
      );
    }
    if (linkData.isDeleted === true) {
      throw new HttpsError('failed-precondition', 'Bu talep silinmiş.');
    }
    if (linkData.accessStatus !== 'pending_approval') {
      throw new HttpsError(
        'failed-precondition',
        'Yalnızca onay bekleyen talepler yanıtlanabilir.'
      );
    }

    const studentId = String(linkData.studentId ?? '');
    const providerRole = String(linkData.providerRole ?? 'coach') as ProviderRole;
    const contextType = (linkData.contextType === 'organization'
      ? 'organization'
      : 'independent') as ContextType;
    const billingModel = String(linkData.billingModel ?? 'prepaid_28d_per_student');
    const orgId = typeof linkData.orgId === 'string' ? linkData.orgId : null;

    const now = Timestamp.now();

    if (decision === 'reject') {
      tx.update(linkRef, {
        accessStatus: 'rejected',
        endedAt: now,
        updatedAt: now,
      });

      const notifRef = db.collection('notifications').doc();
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

      const auditRef = db.collection('audit_logs').doc();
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
        transactionId: null as string | null,
      };
    }

    // Karar == 'approve': önce tüm okumalar
    const studentRef = db.collection('users').doc(studentId);
    const [pricing, studentSnap, providerProfileSnap, walletSnap, convSnap] =
      await Promise.all([
        getCoachCyclePricing(db, tx),
        tx.get(studentRef),
        tx.get(providerProfileRef),
        tx.get(walletRef),
        tx.get(convRef),
      ]);

    if (!studentSnap.exists) {
      throw new HttpsError('not-found', 'Öğrenci dokümanı bulunamadı.');
    }
    const studentData = studentSnap.data() ?? {};

    if (
      providerRole === 'coach' &&
      typeof studentData.activeCoachId === 'string' &&
      studentData.activeCoachId.trim().length > 0 &&
      studentData.activeCoachId !== providerUid
    ) {
      throw new HttpsError(
        'failed-precondition',
        'STUDENT_ALREADY_HAS_ACTIVE_COACH: Öğrencinin başka bir aktif koçu bulunuyor.'
      );
    }

    await assertNoAntiPoachingViolation(
      db,
      studentData,
      providerUid,
      contextType,
      tx
    );

    const requiresWalletDeduction = billingModel === 'prepaid_28d_per_student';
    const fee = requiresWalletDeduction
      ? pricing.prepaidTiers[tierCode] ?? pricing.coachPrepaid28dPerStudent
      : 0;

    let lastTxId: string | null = null;
    if (requiresWalletDeduction && fee > 0) {
      const walletData = walletSnap.exists ? walletSnap.data() ?? {} : {};
      const cashBalance =
        typeof walletData.cashBalance === 'number' ? walletData.cashBalance : 0;
      const bonusBalance =
        typeof walletData.bonusBalance === 'number' ? walletData.bonusBalance : 0;

      if (cashBalance + bonusBalance < fee) {
        throw new HttpsError(
          'failed-precondition',
          `INSUFFICIENT_WALLET_BALANCE: 28 günlük aktivasyon için ${fee} ${pricing.currency} bakiye gerekiyor (Mevcut: ${cashBalance + bonusBalance} ${pricing.currency}).`
        );
      }

      const cashUsed = Math.min(cashBalance, fee);
      const bonusUsed = fee - cashUsed;
      const nextCash = cashBalance - cashUsed;
      const nextBonus = bonusBalance - bonusUsed;

      if (walletSnap.exists) {
        tx.update(walletRef, {
          cashBalance: nextCash,
          bonusBalance: nextBonus,
          updatedAt: now,
        });
      } else {
        tx.set(walletRef, {
          id: providerUid,
          ownerType: 'user',
          ownerUserId: providerUid,
          ownerOrgId: null,
          cashBalance: nextCash,
          bonusBalance: nextBonus,
          currency: pricing.currency,
          updatedAt: now,
        });
      }

      if (cashUsed > 0) {
        const txRef = db.collection('wallet_transactions').doc();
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
          description: `28 günlük koçluk aktivasyonu (${tierCode})`,
          createdAt: now,
        });
      }

      if (bonusUsed > 0) {
        const bonusTxRef = db.collection('wallet_transactions').doc();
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
          description: `28 günlük koçluk aktivasyonu bonus kullanımı (${tierCode})`,
          createdAt: now,
        });
      }
    }

    const periodEnd = addDaysToTimestamp(now, 28);
    const graceEnd = addDaysToTimestamp(periodEnd, pricing.gracePeriodDays);

    tx.update(linkRef, {
      accessStatus: 'active',
      prepaidTierCode: requiresWalletDeduction ? tierCode : null,
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
      gracePeriodEnd: graceEnd,
      lockedAt: null,
      lockedFeatures: [],
      lastPrepaidDeductionTxId: lastTxId,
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

    if (providerProfileSnap.exists) {
      tx.update(providerProfileRef, {
        activeStudentCount: FieldValue.increment(1),
        updatedAt: now,
      });
    }

    if (convSnap.exists) {
      tx.update(convRef, {
        conversationType: 'direct',
        contactMaskingEnabled: false,
        updatedAt: now,
      });
    }

    const notifRef = db.collection('notifications').doc();
    tx.set(notifRef, {
      id: notifRef.id,
      userId: studentId,
      orgId,
      notifType: 'coaching',
      title: 'Koçluk Bağlantınız Aktifleştirildi',
      message:
        'Talebiniz onaylandı ve 28 günlük koçluk döneminiz başladı. Haftalık programınızı görüntüleyebilirsiniz.',
      actionLink: '/ogrenci/kocluk',
      isRead: false,
      expiresAt: buildTtlTimestamp(90),
      createdAt: now,
    });

    const auditRef = db.collection('audit_logs').doc();
    tx.set(auditRef, {
      id: auditRef.id,
      orgId,
      performedBy: providerUid,
      actionType: 'link_status_change',
      targetCollection: 'student_provider_links',
      targetDocId: linkId,
      changesDiff: {
        accessStatus: { from: 'pending_approval', to: 'active' },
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
    };
  });
});

export const renewCoachingPeriod = onCall(FUNCTION_OPTIONS, async (request) => {
  const providerUid = requireAuthUid(request.auth);
  const raw = (request.data ?? {}) as { linkId?: unknown; tierCode?: unknown };
  const linkId = assertValidSegment(raw.linkId, 'linkId', true);
  const requestedTier: PrepaidTierCode | null =
    typeof raw.tierCode === 'string' && VALID_TIERS.has(raw.tierCode as PrepaidTierCode)
      ? (raw.tierCode as PrepaidTierCode)
      : null;

  const linkRef = db.collection('student_provider_links').doc(linkId);
  const walletRef = db.collection('wallets').doc(providerUid);

  return db.runTransaction(async (tx) => {
    const [linkSnap, walletSnap, pricing] = await Promise.all([
      tx.get(linkRef),
      tx.get(walletRef),
      getCoachCyclePricing(db, tx),
    ]);

    if (!linkSnap.exists) {
      throw new HttpsError('not-found', 'Koçluk bağlantısı bulunamadı.');
    }
    const linkData = linkSnap.data() ?? {};

    if (linkData.providerId !== providerUid) {
      throw new HttpsError(
        'permission-denied',
        'Yalnızca bağlantının sahibi koç dönem yenileyebilir.'
      );
    }
    if (linkData.isDeleted === true) {
      throw new HttpsError('failed-precondition', 'Silinmiş bağlantı yenilenemez.');
    }
    const status = String(linkData.accessStatus ?? '');
    if (
      status !== 'active' &&
      status !== 'grace_period' &&
      status !== 'frozen_locked'
    ) {
      throw new HttpsError(
        'failed-precondition',
        'Yalnızca aktif, ek sürede veya dondurulmuş bağlantılar yenilenebilir.'
      );
    }

    if (linkData.billingModel !== 'prepaid_28d_per_student') {
      throw new HttpsError(
        'failed-precondition',
        'Bu bağlantı ön ödemeli 28 günlük modelde değil.'
      );
    }

    const tierCode: PrepaidTierCode =
      requestedTier ??
      (VALID_TIERS.has(linkData.prepaidTierCode as PrepaidTierCode)
        ? (linkData.prepaidTierCode as PrepaidTierCode)
        : 'bronze');

    const fee = pricing.prepaidTiers[tierCode] ?? pricing.coachPrepaid28dPerStudent;
    const walletData = walletSnap.exists ? walletSnap.data() ?? {} : {};
    const cashBalance =
      typeof walletData.cashBalance === 'number' ? walletData.cashBalance : 0;
    const bonusBalance =
      typeof walletData.bonusBalance === 'number' ? walletData.bonusBalance : 0;

    if (cashBalance + bonusBalance < fee) {
      throw new HttpsError(
        'failed-precondition',
        `INSUFFICIENT_WALLET_BALANCE: Dönem yenileme için ${fee} ${pricing.currency} bakiye gerekiyor.`
      );
    }

    const now = Timestamp.now();
    const cashUsed = Math.min(cashBalance, fee);
    const bonusUsed = fee - cashUsed;
    const nextCash = cashBalance - cashUsed;
    const nextBonus = bonusBalance - bonusUsed;

    if (walletSnap.exists) {
      tx.update(walletRef, {
        cashBalance: nextCash,
        bonusBalance: nextBonus,
        updatedAt: now,
      });
    }

    let lastTxId: string | null = null;
    if (cashUsed > 0) {
      const txRef = db.collection('wallet_transactions').doc();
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
      const bonusTxRef = db.collection('wallet_transactions').doc();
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
    const nextGraceEnd = addDaysToTimestamp(nextPeriodEnd, pricing.gracePeriodDays);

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

    const notifRef = db.collection('notifications').doc();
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

    const auditRef = db.collection('audit_logs').doc();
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
});

export const endProviderLink = onCall(FUNCTION_OPTIONS, async (request) => {
  const actorUid = requireAuthUid(request.auth);
  const raw = (request.data ?? {}) as { linkId?: unknown };
  const linkId = assertValidSegment(raw.linkId, 'linkId', true);

  const linkRef = db.collection('student_provider_links').doc(linkId);

  return db.runTransaction(async (tx) => {
    const linkSnap = await tx.get(linkRef);
    if (!linkSnap.exists) {
      throw new HttpsError('not-found', 'Bağlantı kaydı bulunamadı.');
    }
    const linkData = linkSnap.data() ?? {};

    const studentId = String(linkData.studentId ?? '');
    const providerId = String(linkData.providerId ?? '');
    const providerRole = String(linkData.providerRole ?? 'coach');
    const orgId = typeof linkData.orgId === 'string' ? linkData.orgId : null;

    if (actorUid !== studentId && actorUid !== providerId) {
      throw new HttpsError(
        'permission-denied',
        'Bu bağlantıyı sonlandırma yetkiniz yok.'
      );
    }

    const prevStatus = String(linkData.accessStatus ?? '');
    if (
      prevStatus !== 'pending_approval' &&
      prevStatus !== 'active' &&
      prevStatus !== 'grace_period' &&
      prevStatus !== 'frozen_locked'
    ) {
      throw new HttpsError(
        'failed-precondition',
        'Bu bağlantı zaten sonlandırılmış durumda.'
      );
    }

    const studentRef = db.collection('users').doc(studentId);
    const providerProfileRef = db.collection('provider_profiles').doc(providerId);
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

    if (wasCountedActive && providerRole === 'coach' && studentSnap.exists) {
      const sData = studentSnap.data() ?? {};
      if (sData.activeCoachLinkId === linkId || sData.activeCoachId === providerId) {
        tx.update(studentRef, {
          activeCoachId: null,
          activeCoachOrgId: null,
          activeCoachLinkId: null,
          updatedAt: now,
        });
      }
    }

    if (wasCountedActive && providerProfileSnap.exists) {
      const pCount =
        typeof providerProfileSnap.data()?.activeStudentCount === 'number'
          ? (providerProfileSnap.data()?.activeStudentCount as number)
          : 0;
      if (pCount > 0) {
        tx.update(providerProfileRef, {
          activeStudentCount: FieldValue.increment(-1),
          updatedAt: now,
        });
      }
    }

    const recipientUid = actorUid === studentId ? providerId : studentId;
    const notifRef = db.collection('notifications').doc();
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

    const auditRef = db.collection('audit_logs').doc();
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
});
