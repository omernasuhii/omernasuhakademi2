"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.endProviderLink = exports.renewCoachingPeriod = exports.respondToProviderLink = exports.sendDiscoveryMessage = exports.requestProviderLink = exports.getPublicProviderDisplayBatch = void 0;
// FILE: functions/src/coaching/link-lifecycle.functions.ts
const https_1 = require("firebase-functions/v2/https");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const contact_masker_js_1 = require("../utils/contact-masker.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const FUNCTION_OPTIONS = {
    region: 'europe-west1',
    cors: true,
};
const VALID_PROVIDER_ROLES = new Set([
    'coach',
    'private_tutor',
    'counselor',
]);
const VALID_TIERS = new Set(['bronze', 'silver', 'gold']);
function requireAuthUid(auth) {
    const uid = auth?.uid?.trim();
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Bu işlem için oturum açmanız gerekir.');
    }
    return uid;
}
function resolveFullName(userData, fallback = 'Kullanıcı') {
    const first = typeof userData?.firstName === 'string' ? userData.firstName.trim() : '';
    const last = typeof userData?.lastName === 'string' ? userData.lastName.trim() : '';
    const combined = `${first} ${last}`.trim();
    return combined || fallback;
}
exports.getPublicProviderDisplayBatch = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    requireAuthUid(request.auth);
    const payload = (request.data ?? {});
    if (!Array.isArray(payload.providerIds)) {
        throw new https_1.HttpsError('invalid-argument', 'providerIds dizi olmalıdır.');
    }
    const cleanIds = Array.from(new Set(payload.providerIds
        .filter((id) => typeof id === 'string' && id.trim().length > 0)
        .map((id) => id.trim()))).slice(0, 30);
    if (cleanIds.length === 0) {
        return { providers: {} };
    }
    const userRefs = cleanIds.map((id) => firebase_admin_js_1.db.collection('users').doc(id));
    const profileRefs = cleanIds.map((id) => firebase_admin_js_1.db.collection('provider_profiles').doc(id));
    const [userSnaps, profileSnaps] = await Promise.all([
        firebase_admin_js_1.db.getAll(...userRefs),
        firebase_admin_js_1.db.getAll(...profileRefs),
    ]);
    const providers = {};
    for (let i = 0; i < cleanIds.length; i += 1) {
        const pSnap = profileSnaps[i];
        const uSnap = userSnaps[i];
        if (!pSnap?.exists)
            continue;
        const pData = pSnap.data() ?? {};
        if (pData.isDeleted === true || pData.isDiscoverable !== true)
            continue;
        const uData = uSnap?.exists ? uSnap.data() ?? {} : {};
        providers[cleanIds[i]] = {
            fullName: resolveFullName(uData, 'Onaylı Eğitimci'),
            avatarUrl: typeof uData.avatarUrl === 'string' ? uData.avatarUrl : null,
        };
    }
    return { providers };
});
exports.requestProviderLink = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    const studentId = requireAuthUid(request.auth);
    const raw = (request.data ?? {});
    const providerId = (0, link_guards_js_1.assertValidSegment)(raw.providerId, 'providerId');
    if (providerId === studentId) {
        throw new https_1.HttpsError('invalid-argument', 'Kendi hesabınıza koçluk veya özel ders talebi gönderemezsiniz.');
    }
    const rawRole = typeof raw.providerRole === 'string' ? raw.providerRole.trim() : '';
    if (!VALID_PROVIDER_ROLES.has(rawRole)) {
        throw new https_1.HttpsError('invalid-argument', 'Geçersiz eğitimci rolü.');
    }
    const providerRole = rawRole;
    const contextType = raw.contextType === 'organization' ? 'organization' : 'independent';
    const orgId = contextType === 'organization'
        ? (0, link_guards_js_1.assertValidSegment)(raw.orgId, 'orgId')
        : null;
    const contextKey = orgId ?? 'independent';
    const subjectIds = Array.isArray(raw.subjectIds)
        ? raw.subjectIds
            .filter((s) => typeof s === 'string' && s.trim().length > 0)
            .map((s) => s.trim())
            .slice(0, 20)
        : [];
    const rawMessage = typeof raw.requestMessage === 'string' ? raw.requestMessage.trim().slice(0, 1500) : '';
    const linkId = (0, link_guards_js_1.buildDeterministicLinkId)(studentId, providerId, providerRole, contextKey);
    const conversationId = `discovery_${linkId}`;
    const [studentSnap, providerUserSnap, providerProfileSnap, existingLinkSnap, maskingEnabled, orgSnap,] = await Promise.all([
        firebase_admin_js_1.db.collection('users').doc(studentId).get(),
        firebase_admin_js_1.db.collection('users').doc(providerId).get(),
        firebase_admin_js_1.db.collection('provider_profiles').doc(providerId).get(),
        firebase_admin_js_1.db.collection('student_provider_links').doc(linkId).get(),
        (0, link_guards_js_1.getDiscoveryMaskingEnabled)(firebase_admin_js_1.db),
        orgId ? firebase_admin_js_1.db.collection('organizations').doc(orgId).get() : Promise.resolve(null),
    ]);
    if (!studentSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Öğrenci profili bulunamadı.');
    }
    const studentData = studentSnap.data() ?? {};
    if (studentData.isDeleted === true || studentData.status !== 'active') {
        throw new https_1.HttpsError('failed-precondition', 'Öğrenci hesabı aktif değil.');
    }
    if (!providerProfileSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Eğitimci keşif profili bulunamadı.');
    }
    const providerProfileData = providerProfileSnap.data() ?? {};
    if (providerProfileData.isDeleted === true ||
        providerProfileData.isDiscoverable !== true) {
        throw new https_1.HttpsError('failed-precondition', 'Eğitimci şu anda yerel keşifte görünür değil.');
    }
    if (providerProfileData.acceptingNewStudents !== true) {
        throw new https_1.HttpsError('failed-precondition', 'Eğitimci şu anda yeni öğrenci talebi kabul etmiyor.');
    }
    const profileRoles = Array.isArray(providerProfileData.providerRoles)
        ? providerProfileData.providerRoles
        : [];
    if (!profileRoles.includes(providerRole)) {
        throw new https_1.HttpsError('failed-precondition', 'Seçilen eğitimci bu rol için keşif profili tanımlamamış.');
    }
    const maxCap = typeof providerProfileData.maxStudentCapacity === 'number'
        ? providerProfileData.maxStudentCapacity
        : 0;
    const activeCount = typeof providerProfileData.activeStudentCount === 'number'
        ? providerProfileData.activeStudentCount
        : 0;
    if (maxCap > 0 && activeCount >= maxCap) {
        throw new https_1.HttpsError('resource-exhausted', 'Eğitimcinin öğrenci kontenjanı dolmuştur.');
    }
    if (providerRole === 'coach') {
        if (typeof studentData.activeCoachId === 'string' &&
            studentData.activeCoachId.trim().length > 0) {
            throw new https_1.HttpsError('failed-precondition', 'MAX_ACTIVE_COACH_EXCEEDED: Aynı anda yalnızca 1 aktif koç ile çalışabilirsiniz.');
        }
        const activeCoachQuery = await firebase_admin_js_1.db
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
            throw new https_1.HttpsError('failed-precondition', 'MAX_ACTIVE_COACH_EXCEEDED: Zaten aktif bir koçluk bağınız bulunuyor.');
        }
    }
    await (0, link_guards_js_1.assertNoAntiPoachingViolation)(firebase_admin_js_1.db, studentData, providerId, contextType);
    if (existingLinkSnap.exists) {
        const existingData = existingLinkSnap.data() ?? {};
        const status = existingData.accessStatus;
        if (existingData.isDeleted !== true &&
            (status === 'pending_approval' ||
                status === 'active' ||
                status === 'grace_period')) {
            throw new https_1.HttpsError('already-exists', 'Bu eğitimci ile zaten bekleyen veya aktif bir bağlantınız bulunuyor.');
        }
    }
    const maskedResult = maskingEnabled
        ? (0, contact_masker_js_1.maskContactInfo)(rawMessage)
        : { sanitizedText: rawMessage, wasMasked: false };
    const providerUserData = providerUserSnap.exists ? providerUserSnap.data() ?? {} : {};
    const studentFullName = resolveFullName(studentData, 'Öğrenci');
    const providerFullName = resolveFullName(providerUserData, 'Eğitimci');
    const orgName = orgSnap?.exists
        ? typeof orgSnap.data()?.name === 'string'
            ? orgSnap.data()?.name
            : null
        : null;
    const billingModel = contextType === 'organization'
        ? 'org_seat_license'
        : providerRole === 'coach'
            ? 'prepaid_28d_per_student'
            : 'provider_quota_slot';
    const now = firebase_admin_js_1.Timestamp.now();
    const batch = firebase_admin_js_1.db.batch();
    const linkRef = firebase_admin_js_1.db.collection('student_provider_links').doc(linkId);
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
            gradeId: studentData.studentProfile &&
                typeof studentData.studentProfile.gradeId === 'string'
                ? studentData.studentProfile.gradeId
                : null,
        },
        providerSnapshot: {
            uid: providerId,
            firstName: typeof providerUserData.firstName === 'string' ? providerUserData.firstName : '',
            lastName: typeof providerUserData.lastName === 'string' ? providerUserData.lastName : '',
            fullName: providerFullName,
            avatarUrl: typeof providerUserData.avatarUrl === 'string' ? providerUserData.avatarUrl : null,
            headline: typeof providerProfileData.headline === 'string'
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
    const convRef = firebase_admin_js_1.db.collection('conversations').doc(conversationId);
    const previewText = maskedResult.sanitizedText.slice(0, 140) || `${studentFullName} yeni koçluk talebi gönderdi.`;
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
                avatarUrl: typeof studentData.avatarUrl === 'string' ? studentData.avatarUrl : null,
            },
            [providerId]: {
                uid: providerId,
                fullName: providerFullName,
                roleId: providerRole,
                avatarUrl: typeof providerUserData.avatarUrl === 'string'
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
    }, { merge: true });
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
    const notifRef = firebase_admin_js_1.db.collection('notifications').doc();
    batch.set(notifRef, {
        id: notifRef.id,
        userId: providerId,
        orgId,
        notifType: 'coaching',
        title: 'Yeni Öğrenci Talebi',
        message: `${studentFullName} size ${providerRole === 'coach' ? 'koçluk' : 'özel ders'} talebi gönderdi.`,
        actionLink: '/koc/talepler',
        isRead: false,
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(90),
        createdAt: now,
    });
    const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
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
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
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
exports.sendDiscoveryMessage = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    const uid = requireAuthUid(request.auth);
    const raw = (request.data ?? {});
    const conversationId = (0, link_guards_js_1.assertValidSegment)(raw.conversationId, 'conversationId', true);
    if (typeof raw.messageText !== 'string' || !raw.messageText.trim()) {
        throw new https_1.HttpsError('invalid-argument', 'Mesaj metni boş olamaz.');
    }
    const cleanRawText = raw.messageText.trim().slice(0, 2000);
    const convRef = firebase_admin_js_1.db.collection('conversations').doc(conversationId);
    const [convSnap, globalMasking] = await Promise.all([
        convRef.get(),
        (0, link_guards_js_1.getDiscoveryMaskingEnabled)(firebase_admin_js_1.db),
    ]);
    if (!convSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Sohbet kaydı bulunamadı.');
    }
    const convData = convSnap.data() ?? {};
    const participantIds = Array.isArray(convData.participantIds)
        ? convData.participantIds.filter((id) => typeof id === 'string')
        : [];
    if (!participantIds.includes(uid)) {
        throw new https_1.HttpsError('permission-denied', 'Bu sohbete mesaj gönderme yetkiniz yok.');
    }
    const shouldMask = convData.conversationType === 'discovery_pre_link' &&
        (convData.contactMaskingEnabled !== false || globalMasking);
    const masked = shouldMask
        ? (0, contact_masker_js_1.maskContactInfo)(cleanRawText)
        : { sanitizedText: cleanRawText, wasMasked: false };
    const now = firebase_admin_js_1.Timestamp.now();
    const msgRef = convRef.collection('messages').doc();
    const unreadPatch = {};
    for (const participantId of participantIds) {
        if (participantId !== uid) {
            unreadPatch[`unreadCounts.${participantId}`] = firebase_admin_js_1.FieldValue.increment(1);
        }
        else {
            unreadPatch[`unreadCounts.${participantId}`] = 0;
        }
    }
    const batch = firebase_admin_js_1.db.batch();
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
exports.respondToProviderLink = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    const providerUid = requireAuthUid(request.auth);
    const raw = (request.data ?? {});
    const linkId = (0, link_guards_js_1.assertValidSegment)(raw.linkId, 'linkId', true);
    if (raw.decision !== 'approve' && raw.decision !== 'reject') {
        throw new https_1.HttpsError('invalid-argument', 'Karar "approve" veya "reject" olmalıdır.');
    }
    const decision = raw.decision;
    const tierCode = typeof raw.tierCode === 'string' && VALID_TIERS.has(raw.tierCode)
        ? raw.tierCode
        : 'bronze';
    const rejectionReason = typeof raw.rejectionReason === 'string'
        ? raw.rejectionReason.trim().slice(0, 500)
        : '';
    const linkRef = firebase_admin_js_1.db.collection('student_provider_links').doc(linkId);
    const convRef = firebase_admin_js_1.db.collection('conversations').doc(`discovery_${linkId}`);
    const providerProfileRef = firebase_admin_js_1.db.collection('provider_profiles').doc(providerUid);
    const walletRef = firebase_admin_js_1.db.collection('wallets').doc(providerUid);
    return firebase_admin_js_1.db.runTransaction(async (tx) => {
        const linkSnap = await tx.get(linkRef);
        if (!linkSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Bağlantı talebi bulunamadı.');
        }
        const linkData = linkSnap.data() ?? {};
        if (linkData.providerId !== providerUid) {
            throw new https_1.HttpsError('permission-denied', 'Yalnızca talebin yöneltildiği eğitimci işlem yapabilir.');
        }
        if (linkData.isDeleted === true) {
            throw new https_1.HttpsError('failed-precondition', 'Bu talep silinmiş.');
        }
        if (linkData.accessStatus !== 'pending_approval') {
            throw new https_1.HttpsError('failed-precondition', 'Yalnızca onay bekleyen talepler yanıtlanabilir.');
        }
        const studentId = String(linkData.studentId ?? '');
        const providerRole = String(linkData.providerRole ?? 'coach');
        const contextType = (linkData.contextType === 'organization'
            ? 'organization'
            : 'independent');
        const billingModel = String(linkData.billingModel ?? 'prepaid_28d_per_student');
        const orgId = typeof linkData.orgId === 'string' ? linkData.orgId : null;
        const now = firebase_admin_js_1.Timestamp.now();
        if (decision === 'reject') {
            tx.update(linkRef, {
                accessStatus: 'rejected',
                endedAt: now,
                updatedAt: now,
            });
            const notifRef = firebase_admin_js_1.db.collection('notifications').doc();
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
                expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(90),
                createdAt: now,
            });
            const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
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
                expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
                createdAt: now,
            });
            return {
                linkId,
                accessStatus: 'rejected',
                deductionAmount: 0,
                transactionId: null,
            };
        }
        // Karar == 'approve': önce tüm okumalar
        const studentRef = firebase_admin_js_1.db.collection('users').doc(studentId);
        const [pricing, studentSnap, providerProfileSnap, walletSnap, convSnap] = await Promise.all([
            (0, link_guards_js_1.getCoachCyclePricing)(firebase_admin_js_1.db, tx),
            tx.get(studentRef),
            tx.get(providerProfileRef),
            tx.get(walletRef),
            tx.get(convRef),
        ]);
        if (!studentSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Öğrenci dokümanı bulunamadı.');
        }
        const studentData = studentSnap.data() ?? {};
        if (providerRole === 'coach' &&
            typeof studentData.activeCoachId === 'string' &&
            studentData.activeCoachId.trim().length > 0 &&
            studentData.activeCoachId !== providerUid) {
            throw new https_1.HttpsError('failed-precondition', 'STUDENT_ALREADY_HAS_ACTIVE_COACH: Öğrencinin başka bir aktif koçu bulunuyor.');
        }
        await (0, link_guards_js_1.assertNoAntiPoachingViolation)(firebase_admin_js_1.db, studentData, providerUid, contextType, tx);
        const requiresWalletDeduction = billingModel === 'prepaid_28d_per_student';
        const fee = requiresWalletDeduction
            ? pricing.prepaidTiers[tierCode] ?? pricing.coachPrepaid28dPerStudent
            : 0;
        let lastTxId = null;
        if (requiresWalletDeduction && fee > 0) {
            const walletData = walletSnap.exists ? walletSnap.data() ?? {} : {};
            const cashBalance = typeof walletData.cashBalance === 'number' ? walletData.cashBalance : 0;
            const bonusBalance = typeof walletData.bonusBalance === 'number' ? walletData.bonusBalance : 0;
            if (cashBalance + bonusBalance < fee) {
                throw new https_1.HttpsError('failed-precondition', `INSUFFICIENT_WALLET_BALANCE: 28 günlük aktivasyon için ${fee} ${pricing.currency} bakiye gerekiyor (Mevcut: ${cashBalance + bonusBalance} ${pricing.currency}).`);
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
            }
            else {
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
                const txRef = firebase_admin_js_1.db.collection('wallet_transactions').doc();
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
                const bonusTxRef = firebase_admin_js_1.db.collection('wallet_transactions').doc();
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
        const periodEnd = (0, link_guards_js_1.addDaysToTimestamp)(now, 28);
        const graceEnd = (0, link_guards_js_1.addDaysToTimestamp)(periodEnd, pricing.gracePeriodDays);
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
                activeStudentCount: firebase_admin_js_1.FieldValue.increment(1),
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
        const notifRef = firebase_admin_js_1.db.collection('notifications').doc();
        tx.set(notifRef, {
            id: notifRef.id,
            userId: studentId,
            orgId,
            notifType: 'coaching',
            title: 'Koçluk Bağlantınız Aktifleştirildi',
            message: 'Talebiniz onaylandı ve 28 günlük koçluk döneminiz başladı. Haftalık programınızı görüntüleyebilirsiniz.',
            actionLink: '/ogrenci/kocluk',
            isRead: false,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(90),
            createdAt: now,
        });
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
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
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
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
exports.renewCoachingPeriod = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    const providerUid = requireAuthUid(request.auth);
    const raw = (request.data ?? {});
    const linkId = (0, link_guards_js_1.assertValidSegment)(raw.linkId, 'linkId', true);
    const requestedTier = typeof raw.tierCode === 'string' && VALID_TIERS.has(raw.tierCode)
        ? raw.tierCode
        : null;
    const linkRef = firebase_admin_js_1.db.collection('student_provider_links').doc(linkId);
    const walletRef = firebase_admin_js_1.db.collection('wallets').doc(providerUid);
    return firebase_admin_js_1.db.runTransaction(async (tx) => {
        const [linkSnap, walletSnap, pricing] = await Promise.all([
            tx.get(linkRef),
            tx.get(walletRef),
            (0, link_guards_js_1.getCoachCyclePricing)(firebase_admin_js_1.db, tx),
        ]);
        if (!linkSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Koçluk bağlantısı bulunamadı.');
        }
        const linkData = linkSnap.data() ?? {};
        if (linkData.providerId !== providerUid) {
            throw new https_1.HttpsError('permission-denied', 'Yalnızca bağlantının sahibi koç dönem yenileyebilir.');
        }
        if (linkData.isDeleted === true) {
            throw new https_1.HttpsError('failed-precondition', 'Silinmiş bağlantı yenilenemez.');
        }
        const status = String(linkData.accessStatus ?? '');
        if (status !== 'active' &&
            status !== 'grace_period' &&
            status !== 'frozen_locked') {
            throw new https_1.HttpsError('failed-precondition', 'Yalnızca aktif, ek sürede veya dondurulmuş bağlantılar yenilenebilir.');
        }
        if (linkData.billingModel !== 'prepaid_28d_per_student') {
            throw new https_1.HttpsError('failed-precondition', 'Bu bağlantı ön ödemeli 28 günlük modelde değil.');
        }
        const tierCode = requestedTier ??
            (VALID_TIERS.has(linkData.prepaidTierCode)
                ? linkData.prepaidTierCode
                : 'bronze');
        const fee = pricing.prepaidTiers[tierCode] ?? pricing.coachPrepaid28dPerStudent;
        const walletData = walletSnap.exists ? walletSnap.data() ?? {} : {};
        const cashBalance = typeof walletData.cashBalance === 'number' ? walletData.cashBalance : 0;
        const bonusBalance = typeof walletData.bonusBalance === 'number' ? walletData.bonusBalance : 0;
        if (cashBalance + bonusBalance < fee) {
            throw new https_1.HttpsError('failed-precondition', `INSUFFICIENT_WALLET_BALANCE: Dönem yenileme için ${fee} ${pricing.currency} bakiye gerekiyor.`);
        }
        const now = firebase_admin_js_1.Timestamp.now();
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
        let lastTxId = null;
        if (cashUsed > 0) {
            const txRef = firebase_admin_js_1.db.collection('wallet_transactions').doc();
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
            const bonusTxRef = firebase_admin_js_1.db.collection('wallet_transactions').doc();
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
        const existingEnd = linkData.currentPeriodEnd;
        const anchorBase = existingEnd &&
            typeof existingEnd.toMillis === 'function' &&
            existingEnd.toMillis() > now.toMillis()
            ? existingEnd
            : now;
        const nextPeriodEnd = (0, link_guards_js_1.addDaysToTimestamp)(anchorBase, 28);
        const nextGraceEnd = (0, link_guards_js_1.addDaysToTimestamp)(nextPeriodEnd, pricing.gracePeriodDays);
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
        const notifRef = firebase_admin_js_1.db.collection('notifications').doc();
        tx.set(notifRef, {
            id: notifRef.id,
            userId: studentId,
            orgId,
            notifType: 'coaching',
            title: 'Koçluk Döneminiz Yenilendi',
            message: '28 günlük koçluk döneminiz koçunuz tarafından uzatıldı.',
            actionLink: '/ogrenci/abonelikler',
            isRead: false,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(90),
            createdAt: now,
        });
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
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
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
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
exports.endProviderLink = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    const actorUid = requireAuthUid(request.auth);
    const raw = (request.data ?? {});
    const linkId = (0, link_guards_js_1.assertValidSegment)(raw.linkId, 'linkId', true);
    const linkRef = firebase_admin_js_1.db.collection('student_provider_links').doc(linkId);
    return firebase_admin_js_1.db.runTransaction(async (tx) => {
        const linkSnap = await tx.get(linkRef);
        if (!linkSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Bağlantı kaydı bulunamadı.');
        }
        const linkData = linkSnap.data() ?? {};
        const studentId = String(linkData.studentId ?? '');
        const providerId = String(linkData.providerId ?? '');
        const providerRole = String(linkData.providerRole ?? 'coach');
        const orgId = typeof linkData.orgId === 'string' ? linkData.orgId : null;
        if (actorUid !== studentId && actorUid !== providerId) {
            throw new https_1.HttpsError('permission-denied', 'Bu bağlantıyı sonlandırma yetkiniz yok.');
        }
        const prevStatus = String(linkData.accessStatus ?? '');
        if (prevStatus !== 'pending_approval' &&
            prevStatus !== 'active' &&
            prevStatus !== 'grace_period' &&
            prevStatus !== 'frozen_locked') {
            throw new https_1.HttpsError('failed-precondition', 'Bu bağlantı zaten sonlandırılmış durumda.');
        }
        const studentRef = firebase_admin_js_1.db.collection('users').doc(studentId);
        const providerProfileRef = firebase_admin_js_1.db.collection('provider_profiles').doc(providerId);
        const [studentSnap, providerProfileSnap] = await Promise.all([
            tx.get(studentRef),
            tx.get(providerProfileRef),
        ]);
        const now = firebase_admin_js_1.Timestamp.now();
        const nextStatus = actorUid === studentId ? 'ended_by_student' : 'ended_by_provider';
        tx.update(linkRef, {
            accessStatus: nextStatus,
            endedAt: now,
            updatedAt: now,
        });
        const wasCountedActive = prevStatus === 'active' ||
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
            const pCount = typeof providerProfileSnap.data()?.activeStudentCount === 'number'
                ? providerProfileSnap.data()?.activeStudentCount
                : 0;
            if (pCount > 0) {
                tx.update(providerProfileRef, {
                    activeStudentCount: firebase_admin_js_1.FieldValue.increment(-1),
                    updatedAt: now,
                });
            }
        }
        const recipientUid = actorUid === studentId ? providerId : studentId;
        const notifRef = firebase_admin_js_1.db.collection('notifications').doc();
        tx.set(notifRef, {
            id: notifRef.id,
            userId: recipientUid,
            orgId,
            notifType: 'coaching',
            title: 'Eğitimci Bağlantısı Sonlandırıldı',
            message: 'Mevcut öğrenci-eğitimci bağlantısı sonlandırıldı.',
            actionLink: actorUid === studentId ? '/koc/talepler' : '/ogrenci/kesif',
            isRead: false,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(90),
            createdAt: now,
        });
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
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
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
            createdAt: now,
        });
        return {
            linkId,
            accessStatus: nextStatus,
        };
    });
});
//# sourceMappingURL=link-lifecycle.functions.js.map