"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateCoachCustomCode = exports.reviewCoachApprovalAdmin = exports.registerEducatorApplication = void 0;
// FILE: functions/src/auth/coach-registration.functions.ts
const node_crypto_1 = require("node:crypto");
const https_1 = require("firebase-functions/v2/https");
const server_secrets_js_1 = require("../config/server-secrets.js");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const comms_utils_js_1 = require("../comms/comms-utils.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const whatsapp_otp_functions_js_1 = require("./whatsapp-otp.functions.js");
const staff_permissions_js_1 = require("./staff-permissions.js");
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const WELCOME_BONUS_AMOUNT = 1500;
function generateCodeCandidate(prefix, len = 6) {
    const bytes = (0, node_crypto_1.randomBytes)(len);
    let suffix = '';
    for (let i = 0; i < len; i += 1) {
        suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    return `${prefix}-${suffix}`;
}
async function generateUniqueCoachCode(prefix) {
    for (let i = 0; i < 6; i += 1) {
        const candidate = generateCodeCandidate(prefix, 6);
        const snap = await firebase_admin_js_1.db
            .collection('provider_profiles')
            .where('coachCode', '==', candidate)
            .where('isDeleted', '==', false)
            .limit(1)
            .get();
        if (snap.empty)
            return candidate;
    }
    return generateCodeCandidate(prefix, 8);
}
async function generateUniqueReferralCode() {
    for (let i = 0; i < 5; i += 1) {
        const candidate = generateCodeCandidate('FOC', 6);
        const snap = await firebase_admin_js_1.db
            .collection('users')
            .where('referralCode', '==', candidate)
            .where('isDeleted', '==', false)
            .limit(1)
            .get();
        if (snap.empty)
            return candidate;
    }
    return generateCodeCandidate('FOC', 8);
}
function cleanString(value, maxLen) {
    if (typeof value !== 'string')
        return null;
    const trimmed = value.trim();
    return trimmed ? trimmed.slice(0, maxLen) : null;
}
exports.registerEducatorApplication = (0, https_1.onCall)({ region: 'europe-west1', cors: true, secrets: server_secrets_js_1.TWILIO_HMAC_SECRETS }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    const uid = request.auth.uid;
    const token = request.auth.token;
    const data = (request.data ?? {});
    const userRef = firebase_admin_js_1.db.collection('users').doc(uid);
    const existingSnap = await userRef.get();
    if (existingSnap.exists && existingSnap.data()?.isDeleted !== true) {
        const existing = existingSnap.data() ?? {};
        const existingProvider = await firebase_admin_js_1.db.collection('provider_profiles').doc(uid).get();
        return {
            uid,
            approvalStatus: String(existing.approvalStatus ?? 'pending'),
            coachCode: String(existingProvider.data()?.coachCode ?? ''),
            referralCode: String(existing.referralCode ?? ''),
            welcomeBonusGranted: true,
        };
    }
    const selectedRole = data.selectedRole === 'private_tutor' ? 'private_tutor' : 'coach';
    const firstName = cleanString(data.firstName, 60);
    const lastName = cleanString(data.lastName, 60);
    if (!firstName || firstName.length < 2 || !lastName || lastName.length < 2) {
        throw new https_1.HttpsError('invalid-argument', 'Ad ve soyad en az 2 karakter olmalıdır.');
    }
    const city = cleanString(data.city, 60) ?? 'Aksaray';
    const district = cleanString(data.district, 60);
    const headline = cleanString(data.headline, 160);
    const rawPhone = cleanString(data.phone, 24);
    let normalizedPhone = null;
    if (rawPhone) {
        const norm = (0, comms_utils_js_1.normalizeTurkishPhoneE164)(rawPhone);
        if (norm.valid && norm.e164)
            normalizedPhone = norm.e164;
    }
    const otpProofToken = cleanString(data.otpProofToken, 512);
    const phoneVerified = Boolean(normalizedPhone && (0, whatsapp_otp_functions_js_1.verifyOtpProofToken)(otpProofToken, normalizedPhone));
    const phoneVerificationDeferred = !phoneVerified && data.phoneVerificationDeferred === true;
    const deliveryModes = Array.isArray(data.deliveryModes)
        ? data.deliveryModes.filter((m) => m === 'online' || m === 'in_person')
        : ['online'];
    const referredByCoachCode = cleanString(data.referredByCoachCode, 32)?.toUpperCase() ?? null;
    const codePrefix = selectedRole === 'private_tutor' ? 'DERS' : 'KOC';
    const [referralCode, coachCode] = await Promise.all([
        generateUniqueReferralCode(),
        generateUniqueCoachCode(codePrefix),
    ]);
    let referrerUid = null;
    if (referredByCoachCode) {
        const byRefSnap = await firebase_admin_js_1.db
            .collection('users')
            .where('referralCode', '==', referredByCoachCode)
            .where('isDeleted', '==', false)
            .limit(1)
            .get();
        if (!byRefSnap.empty && byRefSnap.docs[0].id !== uid) {
            referrerUid = byRefSnap.docs[0].id;
        }
        else {
            const byCoachSnap = await firebase_admin_js_1.db
                .collection('provider_profiles')
                .where('coachCode', '==', referredByCoachCode)
                .where('isDeleted', '==', false)
                .limit(1)
                .get();
            if (!byCoachSnap.empty && byCoachSnap.docs[0].id !== uid) {
                referrerUid = byCoachSnap.docs[0].id;
            }
        }
    }
    const email = typeof token.email === 'string' && token.email.trim()
        ? token.email.trim().toLowerCase()
        : `${uid}@focuson.local`;
    await firebase_admin_js_1.db.runTransaction(async (tx) => {
        const latestUser = await tx.get(userRef);
        if (latestUser.exists && latestUser.data()?.isDeleted !== true) {
            return;
        }
        const now = firebase_admin_js_1.Timestamp.now();
        tx.set(userRef, {
            uid,
            email,
            emailVerified: token.email_verified === true,
            phone: normalizedPhone,
            phoneVerified,
            phoneVerificationDeferred,
            onboardingCompleted: true,
            onboardingStep: 3,
            approvalStatus: 'pending',
            username: null,
            firstName,
            lastName,
            avatarUrl: typeof token.picture === 'string' ? token.picture : null,
            city,
            district,
            locale: 'tr',
            status: 'pending_approval',
            isDemo: false,
            demoExpiresAt: null,
            defaultOrgId: null,
            activeRoleContext: {
                roleId: selectedRole,
                orgId: null,
                contextType: 'independent',
            },
            activeCourseOrgId: null,
            activeCoachId: null,
            activeCoachOrgId: null,
            activeCoachLinkId: null,
            studentProfile: null,
            xp: 0,
            streakInfo: { currentStreak: 0, longestStreak: 0, lastActiveDate: null },
            completedTours: {},
            referralCode,
            referredByCode: referrerUid ? referredByCoachCode : null,
            systemBalance: WELCOME_BONUS_AMOUNT,
            isOnline: true,
            lastSeenAt: now,
            createdAt: now,
            updatedAt: now,
            isDeleted: false,
            deletedAt: null,
            deletedBy: null,
        });
        tx.set(firebase_admin_js_1.db.collection('provider_profiles').doc(uid), {
            id: uid,
            userId: uid,
            coachCode,
            schedulingMode: 'flexible',
            welcomeGiftGranted: true,
            providerRoles: [selectedRole],
            city,
            district,
            deliveryModes: deliveryModes.length > 0 ? deliveryModes : ['online'],
            subjectIds: [],
            levelIds: [],
            headline,
            bio: null,
            experienceYears: 0,
            displayHourlyRate: null,
            displayMonthlyCoachingFee: null,
            affiliatedOrgIds: [],
            isVerified: false,
            isDiscoverable: false,
            acceptingNewStudents: true,
            maxStudentCapacity: 20,
            activeStudentCount: 0,
            avgRating: 0,
            reviewCount: 0,
            createdAt: now,
            updatedAt: now,
            isDeleted: false,
        });
        const walletRef = firebase_admin_js_1.db.collection('wallets').doc(uid);
        const walletSnap = await tx.get(walletRef);
        const txId = `welcome_bonus_1500_${uid}`;
        const txRef = firebase_admin_js_1.db.collection('wallet_transactions').doc(txId);
        const existingTx = await tx.get(txRef);
        if (!existingTx.exists) {
            const currentBonus = Number(walletSnap.data()?.bonusBalance ?? 0);
            const currentCash = Number(walletSnap.data()?.cashBalance ?? 0);
            const nextBonus = currentBonus + WELCOME_BONUS_AMOUNT;
            tx.set(walletRef, {
                id: uid,
                ownerType: 'user',
                ownerUserId: uid,
                ownerOrgId: null,
                cashBalance: currentCash,
                bonusBalance: nextBonus,
                currency: 'TRY',
                updatedAt: now,
            }, { merge: true });
            tx.set(txRef, {
                id: txId,
                walletId: uid,
                studentId: uid,
                coachId: 'SYSTEM',
                type: 'DEPOSIT',
                transactionType: 'welcome_bonus_1500',
                balanceBucket: 'bonus',
                amount: WELCOME_BONUS_AMOUNT,
                balanceAfter: nextBonus,
                referenceType: 'referral',
                referenceId: uid,
                description: 'Eğitimci / Koç Hoş Geldin Hediyesi (+1.500 TL Bonus)',
                createdAt: now,
            });
        }
        if (referrerUid && referredByCoachCode) {
            const refId = `${referrerUid}_${uid}`;
            tx.set(firebase_admin_js_1.db.collection('referrals').doc(refId), {
                id: refId,
                referrerUserId: referrerUid,
                refereeUserId: uid,
                referralCode: referredByCoachCode,
                rewardType: 'first_topup_bonus_match',
                rewardAmount: 0,
                status: 'registered',
                createdAt: now,
            });
        }
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        tx.set(auditRef, {
            id: auditRef.id,
            orgId: null,
            performedBy: uid,
            actionType: 'create',
            targetCollection: 'provider_profiles',
            targetDocId: uid,
            changesDiff: {
                after: {
                    selectedRole,
                    approvalStatus: 'pending',
                    coachCode,
                    welcomeBonusGranted: WELCOME_BONUS_AMOUNT,
                },
            },
            createdAt: now,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        });
    });
    return {
        uid,
        approvalStatus: 'pending',
        coachCode,
        referralCode,
        welcomeBonusGranted: true,
    };
});
exports.reviewCoachApprovalAdmin = (0, https_1.onCall)({ region: 'europe-west1', cors: true }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    await (0, staff_permissions_js_1.assertStaffPermission)(firebase_admin_js_1.db, request.auth.uid, request.auth.token, 'coaches.approve');
    const data = (request.data ?? {});
    const targetUid = cleanString(data.targetUid, 128);
    const decision = data.decision === 'approved' || data.decision === 'rejected'
        ? data.decision
        : null;
    if (!targetUid || !decision) {
        throw new https_1.HttpsError('invalid-argument', 'Hedef kullanıcı ve onay kararı zorunludur.');
    }
    const now = firebase_admin_js_1.Timestamp.now();
    const isApproved = decision === 'approved';
    const batch = firebase_admin_js_1.db.batch();
    batch.update(firebase_admin_js_1.db.collection('users').doc(targetUid), {
        approvalStatus: decision,
        status: isApproved ? 'active' : 'suspended',
        updatedAt: now,
    });
    batch.set(firebase_admin_js_1.db.collection('provider_profiles').doc(targetUid), {
        isVerified: isApproved,
        isDiscoverable: isApproved,
        updatedAt: now,
    }, { merge: true });
    const notifRef = firebase_admin_js_1.db.collection('notifications').doc();
    batch.set(notifRef, {
        id: notifRef.id,
        userId: targetUid,
        orgId: null,
        notifType: 'educator_approval_review',
        title: isApproved
            ? 'Eğitimci Başvurunuz Onaylandı'
            : 'Eğitimci Başvurunuz Güncellendi',
        body: isApproved
            ? 'Hesabınız onaylandı. Koç / Eğitimci panelinize geçiş yapabilirsiniz.'
            : cleanString(data.reason, 240) ?? 'Başvurunuz yönetici tarafından reddedildi.',
        actionUrl: isApproved ? '/koc/ozet' : '/onay-bekleniyor',
        isRead: false,
        createdAt: now,
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(90),
    });
    const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
    batch.set(auditRef, {
        id: auditRef.id,
        orgId: null,
        performedBy: request.auth.uid,
        actionType: 'update',
        targetCollection: 'users',
        targetDocId: targetUid,
        changesDiff: { after: { approvalStatus: decision, isVerified: isApproved } },
        createdAt: now,
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
    });
    await batch.commit();
    return { targetUid, decision };
});
exports.updateCoachCustomCode = (0, https_1.onCall)({ region: 'europe-west1', cors: true }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    const uid = request.auth.uid;
    const data = (request.data ?? {});
    const rawCode = cleanString(data.coachCode, 32);
    const schedulingMode = data.schedulingMode === 'slots' || data.schedulingMode === 'flexible'
        ? data.schedulingMode
        : undefined;
    const patch = { updatedAt: firebase_admin_js_1.Timestamp.now() };
    let finalCode;
    if (rawCode) {
        const normalized = rawCode.toUpperCase().replace(/\s+/g, '');
        if (!/^[A-Z0-9_-]{4,24}$/.test(normalized)) {
            throw new https_1.HttpsError('invalid-argument', 'Kod 4-24 karakter uzunluğunda yalnızca büyük harf, rakam, "-" veya "_" içerebilir.');
        }
        const existing = await firebase_admin_js_1.db
            .collection('provider_profiles')
            .where('coachCode', '==', normalized)
            .where('isDeleted', '==', false)
            .limit(1)
            .get();
        if (!existing.empty && existing.docs[0].id !== uid) {
            throw new https_1.HttpsError('already-exists', 'COACH_CODE_TAKEN: Bu davet/koç kodu başka bir eğitimci tarafından kullanılıyor.');
        }
        patch.coachCode = normalized;
        finalCode = normalized;
    }
    if (schedulingMode) {
        patch.schedulingMode = schedulingMode;
    }
    await firebase_admin_js_1.db.collection('provider_profiles').doc(uid).set(patch, { merge: true });
    return { coachCode: finalCode ?? null, schedulingMode: schedulingMode ?? null };
});
//# sourceMappingURL=coach-registration.functions.js.map