"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.completeUserOnboarding = void 0;
exports.resolveDefaultRouteForRole = resolveDefaultRouteForRole;
exports.assertOnboardingRoleAllowed = assertOnboardingRoleAllowed;
// FILE: functions/src/auth/onboarding.functions.ts
const node_crypto_1 = require("node:crypto");
const https_1 = require("firebase-functions/v2/https");
const staff_permissions_js_1 = require("../auth/staff-permissions.js");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const whatsapp_otp_functions_js_1 = require("./whatsapp-otp.functions.js");
const PUBLIC_ALLOWED_ROLES = new Set([
    'student',
    'coach',
    'private_tutor',
    'parent',
    'institution_admin',
    'library_admin',
    'store_admin',
    'publisher',
    'demo_user',
]);
const APPROVAL_GATED_ROLES = new Set([
    'coach',
    'private_tutor',
    'institution_admin',
    'library_admin',
    'store_admin',
    'publisher',
]);
const ROLE_DEFAULT_ROUTES = {
    student: '/ogrenci/ozet',
    coach: '/koc/ozet',
    private_tutor: '/ogretmen/ozet',
    parent: '/veli/genel-bakis',
    demo_user: '/demo/baslat',
    super_admin: '/yonetici/ozet',
    hq_admin: '/genel-merkez/ozet',
    institution_admin: '/kurum/ozet',
    library_admin: '/kutuphane/katalog-envanter',
    store_admin: '/magaza/urunler-envanter',
    publisher: '/yayinci/ozet',
    turnstile_desk: '/danisma/canli-gecis',
};
const REFERRAL_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEFAULT_CITY = 'Aksaray';
const DEFAULT_DEMO_HOURS = 48;
const DEFAULT_FREE_STUDENT_AI_QUOTA = 20;
function resolveDefaultRouteForRole(roleId) {
    return ROLE_DEFAULT_ROUTES[roleId] ?? '/ogrenci/ozet';
}
function assertOnboardingRoleAllowed(rawRole, isSuperAdminClaim) {
    if (typeof rawRole !== 'string') {
        throw new https_1.HttpsError('invalid-argument', 'INVALID_ONBOARDING_INPUT: Geçerli bir rol seçilmelidir.');
    }
    const normalized = rawRole.trim();
    if (PUBLIC_ALLOWED_ROLES.has(normalized)) {
        return normalized;
    }
    if (normalized === 'super_admin' && isSuperAdminClaim) {
        return 'super_admin';
    }
    throw new https_1.HttpsError('permission-denied', 'ROLE_NOT_ALLOWED: Seçilen rol bireysel kurulum ile atanamaz.');
}
function assertNameField(value, label) {
    if (typeof value !== 'string') {
        throw new https_1.HttpsError('invalid-argument', `INVALID_ONBOARDING_INPUT: ${label} zorunludur.`);
    }
    const trimmed = value.trim().replace(/\s+/g, ' ');
    if (trimmed.length < 2 || trimmed.length > 60) {
        throw new https_1.HttpsError('invalid-argument', `INVALID_ONBOARDING_INPUT: ${label} 2 ile 60 karakter arasında olmalıdır.`);
    }
    return trimmed;
}
function sanitizeOptionalString(value, maxLength) {
    if (typeof value !== 'string') {
        return null;
    }
    const trimmed = value.trim();
    if (!trimmed) {
        return null;
    }
    return trimmed.slice(0, maxLength);
}
function normalizeOptionalPhone(value) {
    if (typeof value !== 'string') {
        return null;
    }
    const stripped = value.trim().replace(/[\s\-()]/g, '');
    if (!stripped) {
        return null;
    }
    if (!/^\+?[0-9]{7,18}$/.test(stripped)) {
        throw new https_1.HttpsError('invalid-argument', 'INVALID_ONBOARDING_INPUT: Telefon numarası geçerli formatta değil.');
    }
    return stripped;
}
function sanitizeDeliveryModes(value) {
    if (!Array.isArray(value)) {
        return ['online'];
    }
    const valid = value.filter((item) => item === 'online' || item === 'in_person');
    const unique = Array.from(new Set(valid));
    return unique.length > 0 ? unique : ['online'];
}
function generateReferralCandidate() {
    const bytes = (0, node_crypto_1.randomBytes)(6);
    let suffix = '';
    for (let i = 0; i < 6; i += 1) {
        suffix += REFERRAL_ALPHABET[bytes[i] % REFERRAL_ALPHABET.length];
    }
    return `FOC-${suffix}`;
}
async function generateUniqueReferralCode() {
    for (let attempt = 0; attempt < 5; attempt += 1) {
        const candidate = generateReferralCandidate();
        const existing = await firebase_admin_js_1.db
            .collection('users')
            .where('referralCode', '==', candidate)
            .where('isDeleted', '==', false)
            .limit(1)
            .get();
        if (existing.empty) {
            return candidate;
        }
    }
    return `FOC-${(0, node_crypto_1.randomBytes)(4).toString('hex').toUpperCase().slice(0, 6)}`;
}
async function loadDynamicOnboardingDefaults() {
    const [systemSnap, rulesSnap] = await Promise.all([
        firebase_admin_js_1.db.collection('system_settings').doc('system').get(),
        firebase_admin_js_1.db.collection('system_settings').doc('curriculum_rules').get(),
    ]);
    const systemConfig = (systemSnap.data()?.config ?? {});
    const rulesConfig = (rulesSnap.data()?.config ?? {});
    const demoHoursRaw = systemConfig.demoDurationHours;
    const demoDurationHours = typeof demoHoursRaw === 'number' &&
        Number.isFinite(demoHoursRaw) &&
        demoHoursRaw >= 1 &&
        demoHoursRaw <= 720
        ? Math.round(demoHoursRaw)
        : DEFAULT_DEMO_HOURS;
    const aiQuotaRaw = rulesConfig.freeStudentDefaultAiQuota;
    const freeStudentDefaultAiQuota = typeof aiQuotaRaw === 'number' &&
        Number.isFinite(aiQuotaRaw) &&
        aiQuotaRaw >= 0 &&
        aiQuotaRaw <= 10_000
        ? Math.round(aiQuotaRaw)
        : DEFAULT_FREE_STUDENT_AI_QUOTA;
    return { demoDurationHours, freeStudentDefaultAiQuota };
}
exports.completeUserOnboarding = (0, https_1.onCall)({
    region: 'europe-west1',
    cors: true,
}, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'UNAUTHENTICATED: Oturum doğrulaması gereklidir.');
    }
    const uid = request.auth.uid;
    const token = (request.auth.token ?? {});
    const isSuperAdminClaim = await (0, staff_permissions_js_1.isSuperAdminActor)(firebase_admin_js_1.db, uid, token);
    const userRef = firebase_admin_js_1.db.collection('users').doc(uid);
    const preCheckSnap = await userRef.get();
    if (preCheckSnap.exists) {
        const existingData = preCheckSnap.data() ?? {};
        if (existingData.isDeleted !== true) {
            const activeCtx = (existingData.activeRoleContext ?? {});
            const existingRole = typeof activeCtx.roleId === 'string' && activeCtx.roleId.trim()
                ? activeCtx.roleId.trim()
                : 'student';
            return {
                alreadyOnboarded: true,
                defaultRoute: resolveDefaultRouteForRole(existingRole),
                roleId: existingRole,
                referralCode: typeof existingData.referralCode === 'string'
                    ? existingData.referralCode
                    : null,
            };
        }
    }
    const payload = (request.data ?? {});
    const selectedRole = assertOnboardingRoleAllowed(payload.selectedRole, isSuperAdminClaim);
    const firstName = assertNameField(payload.firstName, 'Ad');
    const lastName = assertNameField(payload.lastName, 'Soyad');
    const city = sanitizeOptionalString(payload.city, 60) ?? DEFAULT_CITY;
    const district = sanitizeOptionalString(payload.district, 60);
    const phone = normalizeOptionalPhone(payload.phone);
    const otpProofToken = sanitizeOptionalString(payload.otpProofToken, 512);
    const phoneVerified = Boolean(phone && (0, whatsapp_otp_functions_js_1.verifyOtpProofToken)(otpProofToken, phone));
    const phoneVerificationDeferred = !phoneVerified && payload.phoneVerificationDeferred === true;
    const rawReferral = sanitizeOptionalString(payload.referredByCode, 32);
    const normalizedReferralInput = rawReferral
        ? rawReferral.toUpperCase()
        : null;
    const gradeId = sanitizeOptionalString(payload.gradeId, 64);
    const trackId = sanitizeOptionalString(payload.trackId, 64);
    const branchCode = sanitizeOptionalString(payload.branchCode, 32);
    const curriculumVersion = sanitizeOptionalString(payload.curriculumVersion, 64);
    const targetExamLevelIds = Array.isArray(payload.targetExamLevelIds)
        ? Array.from(new Set(payload.targetExamLevelIds
            .filter((v) => typeof v === 'string')
            .map((v) => v.trim().slice(0, 64))
            .filter(Boolean))).slice(0, 10)
        : [];
    const targetUniversity = sanitizeOptionalString(payload.targetUniversity, 120);
    const headline = sanitizeOptionalString(payload.headline, 160);
    const deliveryModes = sanitizeDeliveryModes(payload.deliveryModes);
    const isDiscoverable = typeof payload.isDiscoverable === 'boolean' ? payload.isDiscoverable : true;
    const [defaults, generatedReferralCode, referrerSnap] = await Promise.all([
        loadDynamicOnboardingDefaults(),
        generateUniqueReferralCode(),
        normalizedReferralInput
            ? firebase_admin_js_1.db
                .collection('users')
                .where('referralCode', '==', normalizedReferralInput)
                .where('isDeleted', '==', false)
                .limit(1)
                .get()
            : Promise.resolve(null),
    ]);
    const matchedReferrerDoc = referrerSnap && !referrerSnap.empty ? referrerSnap.docs[0] : null;
    const referrerUserId = matchedReferrerDoc && matchedReferrerDoc.id !== uid
        ? matchedReferrerDoc.id
        : null;
    const validReferredByCode = referrerUserId ? normalizedReferralInput : null;
    const email = typeof token.email === 'string' && token.email.trim()
        ? token.email.trim().toLowerCase()
        : `${uid}@focuson.local`;
    const emailVerified = token.email_verified === true;
    const avatarUrl = typeof token.picture === 'string' && token.picture.trim()
        ? token.picture.trim()
        : null;
    const isDemo = selectedRole === 'demo_user';
    const isProvider = selectedRole === 'coach' || selectedRole === 'private_tutor';
    const requiresApproval = APPROVAL_GATED_ROLES.has(selectedRole);
    const result = await firebase_admin_js_1.db.runTransaction(async (tx) => {
        const latestSnap = await tx.get(userRef);
        if (latestSnap.exists && latestSnap.data()?.isDeleted !== true) {
            const existingData = latestSnap.data() ?? {};
            const activeCtx = (existingData.activeRoleContext ?? {});
            const existingRole = typeof activeCtx.roleId === 'string' && activeCtx.roleId.trim()
                ? activeCtx.roleId.trim()
                : 'student';
            return {
                alreadyOnboarded: true,
                defaultRoute: resolveDefaultRouteForRole(existingRole),
                roleId: existingRole,
                referralCode: typeof existingData.referralCode === 'string'
                    ? existingData.referralCode
                    : null,
            };
        }
        const now = firebase_admin_js_1.Timestamp.now();
        const demoExpiresAt = isDemo
            ? firebase_admin_js_1.Timestamp.fromMillis(now.toMillis() + defaults.demoDurationHours * 3_600_000)
            : null;
        const studentProfile = selectedRole === 'student'
            ? {
                gradeId,
                trackId,
                branchCode,
                curriculumVersion,
                targetExamLevelIds,
                targetUniversity,
                targetDepartment: null,
                targetScore: null,
                schoolName: null,
                examType: null,
                birthYear: null,
            }
            : null;
        tx.set(userRef, {
            uid,
            email,
            emailVerified,
            phone,
            phoneVerified,
            phoneVerificationDeferred,
            onboardingCompleted: true,
            onboardingStep: 3,
            approvalStatus: requiresApproval ? 'pending' : 'approved',
            username: null,
            firstName,
            lastName,
            avatarUrl,
            city,
            district,
            locale: 'tr',
            status: requiresApproval ? 'pending_approval' : 'active',
            isDemo,
            demoExpiresAt,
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
            studentProfile,
            xp: 0,
            streakInfo: {
                currentStreak: 0,
                longestStreak: 0,
                lastActiveDate: null,
            },
            completedTours: {},
            referralCode: generatedReferralCode,
            referredByCode: validReferredByCode,
            isOnline: true,
            lastSeenAt: now,
            createdAt: now,
            updatedAt: now,
            isDeleted: false,
            deletedAt: null,
            deletedBy: null,
        });
        if (selectedRole === 'student') {
            const subId = `sub_student_${uid}`;
            const subRef = firebase_admin_js_1.db.collection('subscriptions').doc(subId);
            const walletRef = firebase_admin_js_1.db.collection('wallets').doc(uid);
            tx.set(subRef, {
                id: subId,
                subscriberType: 'student_entitlement',
                billingType: 'sponsored_free',
                userId: uid,
                orgId: null,
                planCode: 'student_free',
                status: 'active',
                activeStudentQuota: 0,
                productQuota: 0,
                seatQuota: 0,
                aiQuestionQuota: defaults.freeStudentDefaultAiQuota,
                aiQuestionUsed: 0,
                autoRenew: true,
                startsAt: now,
                endsAt: firebase_admin_js_1.Timestamp.fromMillis(now.toMillis() + 3650 * 86_400_000),
                createdAt: now,
                updatedAt: now,
            });
            tx.set(walletRef, {
                id: uid,
                ownerType: 'user',
                ownerUserId: uid,
                ownerOrgId: null,
                cashBalance: 0,
                bonusBalance: 0,
                currency: 'TRY',
                updatedAt: now,
            });
        }
        else if (isProvider) {
            const walletRef = firebase_admin_js_1.db.collection('wallets').doc(uid);
            const providerRef = firebase_admin_js_1.db.collection('provider_profiles').doc(uid);
            tx.set(walletRef, {
                id: uid,
                ownerType: 'user',
                ownerUserId: uid,
                ownerOrgId: null,
                cashBalance: 0,
                bonusBalance: 0,
                currency: 'TRY',
                updatedAt: now,
            });
            tx.set(providerRef, {
                id: uid,
                userId: uid,
                providerRoles: [selectedRole],
                city,
                district,
                deliveryModes,
                subjectIds: [],
                levelIds: [],
                headline,
                bio: null,
                experienceYears: 0,
                displayHourlyRate: null,
                displayMonthlyCoachingFee: null,
                affiliatedOrgIds: [],
                isVerified: false,
                isDiscoverable,
                acceptingNewStudents: true,
                maxStudentCapacity: 20,
                activeStudentCount: 0,
                avgRating: 0,
                reviewCount: 0,
                createdAt: now,
                updatedAt: now,
                isDeleted: false,
            });
        }
        if (referrerUserId && validReferredByCode) {
            const referralId = `${referrerUserId}_${uid}`;
            const referralRef = firebase_admin_js_1.db.collection('referrals').doc(referralId);
            tx.set(referralRef, {
                id: referralId,
                referrerUserId,
                refereeUserId: uid,
                referralCode: validReferredByCode,
                rewardType: 'bonus_credit',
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
            targetCollection: 'users',
            targetDocId: uid,
            changesDiff: {
                after: {
                    roleId: selectedRole,
                    city,
                    isDemo,
                    hasReferrer: Boolean(referrerUserId),
                    isVerified: false,
                },
            },
            createdAt: now,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        });
        return {
            alreadyOnboarded: false,
            defaultRoute: resolveDefaultRouteForRole(selectedRole),
            roleId: selectedRole,
            referralCode: generatedReferralCode,
        };
    });
    return result;
});
//# sourceMappingURL=onboarding.functions.js.map