"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.disconnectIndependentCoach = exports.resolveAndConnectByCode = exports.completeStudentStep3Onboarding = exports.completeStudentStep2Parent = exports.linkGoogleStudentPassword = exports.registerStudentAccount = void 0;
// FILE: functions/src/auth/student-registration.functions.ts
const node_crypto_1 = require("node:crypto");
const app_1 = require("firebase-admin/app");
const auth_1 = require("firebase-admin/auth");
const https_1 = require("firebase-functions/v2/https");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const comms_utils_js_1 = require("../comms/comms-utils.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const whatsapp_otp_functions_js_1 = require("./whatsapp-otp.functions.js");
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function generateCodeCandidate(prefix, len = 6) {
    const bytes = (0, node_crypto_1.randomBytes)(len);
    let suffix = '';
    for (let i = 0; i < len; i += 1) {
        suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    return `${prefix}-${suffix}`;
}
async function generateUniqueUserReferralCode() {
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
function cleanName(value, label) {
    const str = cleanString(value, 60)?.replace(/\s+/g, ' ');
    if (!str || str.length < 2) {
        throw new https_1.HttpsError('invalid-argument', `${label} en az 2 karakter olmalıdır.`);
    }
    return str;
}
async function verifyParentPasswordViaIdentityToolkit(email, password) {
    const apiKey = process.env.FIREBASE_WEB_API_KEY?.trim() ||
        process.env.IDENTITY_TOOLKIT_API_KEY?.trim() ||
        process.env.GOOGLE_API_KEY?.trim() ||
        '';
    const isEmulator = Boolean(process.env.FIREBASE_AUTH_EMULATOR_HOST?.trim());
    const endpoint = isEmulator
        ? `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey || 'fake-api-key')}`
        : `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`;
    if (!isEmulator && !apiKey) {
        return false;
    }
    const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: false }),
        signal: AbortSignal.timeout(8_000),
    });
    return res.ok;
}
exports.registerStudentAccount = (0, https_1.onCall)({ region: 'europe-west1', cors: true }, async (request) => {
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
        return {
            uid,
            onboardingCompleted: existing.onboardingCompleted !== false,
            onboardingStep: Number(existing.onboardingStep ?? 2),
            referralCode: String(existing.referralCode ?? ''),
        };
    }
    const firstName = cleanName(data.firstName, 'Ad');
    const lastName = cleanName(data.lastName, 'Soyad');
    const rawPhone = cleanString(data.phone, 24);
    let normalizedPhone = null;
    if (rawPhone) {
        const norm = (0, comms_utils_js_1.normalizeTurkishPhoneE164)(rawPhone);
        if (norm.valid && norm.e164) {
            normalizedPhone = norm.e164;
        }
    }
    const otpProofToken = cleanString(data.otpProofToken, 512);
    const phoneVerified = Boolean(normalizedPhone && (0, whatsapp_otp_functions_js_1.verifyOtpProofToken)(otpProofToken, normalizedPhone));
    const phoneVerificationDeferred = !phoneVerified && data.phoneVerificationDeferred === true;
    const isGoogleFlow = data.isGoogleFlow === true;
    const onboardingStep = isGoogleFlow ? 1 : 2;
    const referralCode = await generateUniqueUserReferralCode();
    const referredByCode = cleanString(data.referredByCode, 32)?.toUpperCase() ?? null;
    const email = typeof token.email === 'string' && token.email.trim()
        ? token.email.trim().toLowerCase()
        : `${uid}@focuson.local`;
    const rulesSnap = await firebase_admin_js_1.db.collection('system_settings').doc('curriculum_rules').get();
    const aiQuota = Number(rulesSnap.data()?.config?.freeStudentDefaultAiQuota ?? 20) || 20;
    const now = firebase_admin_js_1.Timestamp.now();
    const batch = firebase_admin_js_1.db.batch();
    batch.set(userRef, {
        uid,
        email,
        emailVerified: token.email_verified === true,
        phone: normalizedPhone,
        phoneVerified,
        phoneVerificationDeferred,
        onboardingCompleted: false,
        onboardingStep,
        approvalStatus: 'approved',
        username: null,
        firstName,
        lastName,
        avatarUrl: typeof token.picture === 'string' ? token.picture : null,
        city: 'Aksaray',
        district: null,
        locale: 'tr',
        status: 'active',
        isDemo: false,
        demoExpiresAt: null,
        defaultOrgId: null,
        activeRoleContext: {
            roleId: 'student',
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
        referredByCode,
        isOnline: true,
        lastSeenAt: now,
        createdAt: now,
        updatedAt: now,
        isDeleted: false,
        deletedAt: null,
        deletedBy: null,
    });
    batch.set(firebase_admin_js_1.db.collection('subscriptions').doc(`sub_student_${uid}`), {
        id: `sub_student_${uid}`,
        subscriberType: 'student_entitlement',
        billingType: 'sponsored_free',
        userId: uid,
        orgId: null,
        planCode: 'student_free',
        status: 'active',
        activeStudentQuota: 0,
        productQuota: 0,
        seatQuota: 0,
        aiQuestionQuota: aiQuota,
        aiQuestionUsed: 0,
        autoRenew: true,
        startsAt: now,
        endsAt: firebase_admin_js_1.Timestamp.fromMillis(now.toMillis() + 3650 * 86_400_000),
        createdAt: now,
        updatedAt: now,
    });
    batch.set(firebase_admin_js_1.db.collection('wallets').doc(uid), {
        id: uid,
        ownerType: 'user',
        ownerUserId: uid,
        ownerOrgId: null,
        cashBalance: 0,
        bonusBalance: 0,
        currency: 'TRY',
        updatedAt: now,
    });
    await batch.commit();
    return {
        uid,
        onboardingCompleted: false,
        onboardingStep,
        referralCode,
    };
});
exports.linkGoogleStudentPassword = (0, https_1.onCall)({ region: 'europe-west1', cors: true }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    const data = (request.data ?? {});
    const password = typeof data.password === 'string' ? data.password : '';
    if (password.length < 6 || password.length > 128) {
        throw new https_1.HttpsError('invalid-argument', 'Şifre en az 6 karakter uzunluğunda olmalıdır.');
    }
    const adminAuth = (0, auth_1.getAuth)((0, app_1.getApps)().length ? (0, app_1.getApp)() : undefined);
    await adminAuth.updateUser(request.auth.uid, { password });
    return { linked: true };
});
exports.completeStudentStep2Parent = (0, https_1.onCall)({ region: 'europe-west1', cors: true }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    const studentUid = request.auth.uid;
    const data = (request.data ?? {});
    const relationRaw = cleanString(data.relationType, 24) ?? 'guardian';
    const relationType = relationRaw === 'mother' || relationRaw === 'father' || relationRaw === 'guardian'
        ? relationRaw
        : 'guardian';
    const parentFirstName = cleanName(data.firstName, 'Veli Adı');
    const parentLastName = cleanName(data.lastName, 'Veli Soyadı');
    const parentEmail = cleanString(data.email, 254)?.toLowerCase() ?? '';
    const parentPassword = typeof data.password === 'string' ? data.password : '';
    if (!parentEmail || !parentEmail.includes('@')) {
        throw new https_1.HttpsError('invalid-argument', 'Geçerli bir veli e-posta adresi giriniz.');
    }
    if (parentEmail === (request.auth.token.email ?? '').toLowerCase()) {
        throw new https_1.HttpsError('invalid-argument', 'Veli e-posta adresi öğrencinin e-posta adresiyle aynı olamaz.');
    }
    if (parentPassword.length < 6) {
        throw new https_1.HttpsError('invalid-argument', 'Veli şifresi en az 6 karakter olmalıdır.');
    }
    let parentPhone = null;
    const rawParentPhone = cleanString(data.phone, 24);
    if (rawParentPhone) {
        const norm = (0, comms_utils_js_1.normalizeTurkishPhoneE164)(rawParentPhone);
        if (norm.valid && norm.e164)
            parentPhone = norm.e164;
    }
    const adminAuth = (0, auth_1.getAuth)((0, app_1.getApps)().length ? (0, app_1.getApp)() : undefined);
    const now = firebase_admin_js_1.Timestamp.now();
    let parentUid = '';
    let isExistingParent = false;
    try {
        const existingAuthParent = await adminAuth.getUserByEmail(parentEmail);
        isExistingParent = true;
        parentUid = existingAuthParent.uid;
        const passwordValid = await verifyParentPasswordViaIdentityToolkit(parentEmail, parentPassword);
        if (!passwordValid) {
            throw new https_1.HttpsError('permission-denied', 'INVALID_PARENT_PASSWORD: Bu e-postaya sahip veli hesabı zaten kayıtlı; bağlamak için mevcut veli şifresini doğru giriniz.');
        }
    }
    catch (err) {
        if (err instanceof https_1.HttpsError)
            throw err;
        const createdParent = await adminAuth.createUser({
            email: parentEmail,
            password: parentPassword,
            displayName: `${parentFirstName} ${parentLastName}`.trim(),
            emailVerified: false,
        });
        parentUid = createdParent.uid;
    }
    const studentSnap = await firebase_admin_js_1.db.collection('users').doc(studentUid).get();
    const studentData = studentSnap.data() ?? {};
    const parentRef = firebase_admin_js_1.db.collection('users').doc(parentUid);
    const parentSnap = await parentRef.get();
    const batch = firebase_admin_js_1.db.batch();
    if (!parentSnap.exists) {
        const parentReferral = await generateUniqueUserReferralCode();
        batch.set(parentRef, {
            uid: parentUid,
            email: parentEmail,
            emailVerified: false,
            phone: parentPhone,
            phoneVerified: false,
            onboardingCompleted: true,
            onboardingStep: 3,
            approvalStatus: 'approved',
            username: null,
            firstName: parentFirstName,
            lastName: parentLastName,
            avatarUrl: null,
            city: String(studentData.city ?? 'Aksaray'),
            district: studentData.district ?? null,
            locale: 'tr',
            status: 'active',
            isDemo: false,
            demoExpiresAt: null,
            defaultOrgId: null,
            activeRoleContext: {
                roleId: 'parent',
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
            referralCode: parentReferral,
            referredByCode: null,
            isOnline: false,
            lastSeenAt: null,
            createdAt: now,
            updatedAt: now,
            isDeleted: false,
            deletedAt: null,
            deletedBy: null,
        });
    }
    const linkId = `${parentUid}_${studentUid}`;
    batch.set(firebase_admin_js_1.db.collection('family_links').doc(linkId), {
        id: linkId,
        parentUserId: parentUid,
        studentUserId: studentUid,
        orgId: null,
        relationType,
        status: 'active',
        kvkkConsent: {
            accepted: true,
            acceptedAt: new Date().toISOString().slice(0, 10),
            policyVersion: 'v1',
        },
        permissions: {
            canViewExams: true,
            canViewPrograms: true,
            canViewPsychologyReports: false,
            canViewTurnstileLogs: true,
            canManagePayments: true,
        },
        studentSnapshot: {
            uid: studentUid,
            firstName: String(studentData.firstName ?? ''),
            lastName: String(studentData.lastName ?? ''),
            fullName: `${studentData.firstName ?? ''} ${studentData.lastName ?? ''}`.trim(),
            email: String(studentData.email ?? request.auth.token.email ?? ''),
            phone: studentData.phone ?? null,
            avatarUrl: studentData.avatarUrl ?? null,
            city: String(studentData.city ?? 'Aksaray'),
            gradeId: studentData.studentProfile?.gradeId ?? null,
        },
        createdAt: now,
        updatedAt: now,
        isDeleted: false,
        deletedAt: null,
        deletedBy: null,
    }, { merge: true });
    if (studentSnap.exists) {
        batch.update(firebase_admin_js_1.db.collection('users').doc(studentUid), {
            onboardingStep: 3,
            updatedAt: now,
        });
    }
    await batch.commit();
    return {
        parentUid,
        linkId,
        isExistingParent,
    };
});
async function resolveConnectionCodeForStudent(studentUid, rawCode) {
    const normalized = rawCode
        .trim()
        .toUpperCase()
        .replace(/\s+/g, '')
        .replace(/[^A-Z0-9_-]/g, '');
    if (!normalized || normalized === 'FOCUS' || normalized === 'FOCUSON') {
        return {
            connected: Boolean(normalized),
            targetType: normalized ? 'focus' : 'none',
            targetId: null,
            targetName: normalized ? 'FocusON Akademi Bağımsız' : null,
        };
    }
    const studentRef = firebase_admin_js_1.db.collection('users').doc(studentUid);
    const studentSnap = await studentRef.get();
    if (!studentSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Öğrenci profili bulunamadı.');
    }
    const student = studentSnap.data() ?? {};
    const now = firebase_admin_js_1.Timestamp.now();
    // 1) Koç / Özel Ders Hocası Kodu (KOC-... / DERS-... / özel kod)
    const providerSnap = await firebase_admin_js_1.db
        .collection('provider_profiles')
        .where('coachCode', '==', normalized)
        .where('isDeleted', '==', false)
        .limit(1)
        .get();
    if (!providerSnap.empty) {
        const ppDoc = providerSnap.docs[0];
        const pp = ppDoc.data() ?? {};
        const providerId = ppDoc.id;
        if (providerId === studentUid) {
            throw new https_1.HttpsError('invalid-argument', 'Kendi kodunuzla kendinize bağlanamazsınız.');
        }
        const isTutorCode = normalized.startsWith('DERS-') ||
            (Array.isArray(pp.providerRoles) &&
                pp.providerRoles.includes('private_tutor') &&
                !pp.providerRoles.includes('coach'));
        const providerRole = isTutorCode ? 'private_tutor' : 'coach';
        if (providerRole === 'coach' && student.activeCoachId && student.activeCoachId !== providerId) {
            throw new https_1.HttpsError('failed-precondition', 'MAX_ACTIVE_COACH_EXCEEDED: Önce mevcut koçluk bağınızı sonlandırmalısınız.');
        }
        const providerUserSnap = await firebase_admin_js_1.db.collection('users').doc(providerId).get();
        const providerUser = providerUserSnap.data() ?? {};
        const linkId = `${studentUid}_${providerId}_${providerRole}_independent`;
        const batch = firebase_admin_js_1.db.batch();
        batch.set(firebase_admin_js_1.db.collection('student_provider_links').doc(linkId), {
            id: linkId,
            studentId: studentUid,
            providerId,
            providerRole,
            contextType: 'independent',
            orgId: null,
            subjectIds: [],
            requestSource: 'provider_invite',
            requestMessage: `Kod ile eşleşme (${normalized})`,
            billingModel: providerRole === 'coach' ? 'prepaid_28d_per_student' : 'provider_quota_slot',
            prepaidTierCode: null,
            accessStatus: 'active',
            currentPeriodStart: now,
            currentPeriodEnd: firebase_admin_js_1.Timestamp.fromMillis(now.toMillis() + 28 * 86_400_000),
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
                uid: studentUid,
                firstName: String(student.firstName ?? ''),
                lastName: String(student.lastName ?? ''),
                fullName: `${student.firstName ?? ''} ${student.lastName ?? ''}`.trim(),
                email: String(student.email ?? ''),
                phone: student.phone ?? null,
                avatarUrl: student.avatarUrl ?? null,
                city: String(student.city ?? 'Aksaray'),
                gradeId: student.studentProfile?.gradeId ?? null,
            },
            providerSnapshot: {
                uid: providerId,
                firstName: String(providerUser.firstName ?? ''),
                lastName: String(providerUser.lastName ?? ''),
                fullName: `${providerUser.firstName ?? ''} ${providerUser.lastName ?? ''}`.trim(),
                avatarUrl: providerUser.avatarUrl ?? null,
                headline: pp.headline ?? null,
                city: String(pp.city ?? providerUser.city ?? 'Aksaray'),
                providerRole,
                orgId: null,
                orgName: null,
            },
            startedAt: now,
            endedAt: null,
            createdAt: now,
            updatedAt: now,
            isDeleted: false,
            deletedAt: null,
            deletedBy: null,
        }, { merge: true });
        if (providerRole === 'coach') {
            batch.update(studentRef, {
                activeCoachId: providerId,
                activeCoachOrgId: null,
                activeCoachLinkId: linkId,
                updatedAt: now,
            });
        }
        await batch.commit();
        return {
            connected: true,
            targetType: providerRole === 'coach' ? 'coach' : 'tutor',
            targetId: providerId,
            targetName: `${providerUser.firstName ?? ''} ${providerUser.lastName ?? ''}`.trim() || normalized,
        };
    }
    // 2) Kurum / Sınıf Kodu (KRM-... veya SNF-... veya slug)
    const slugCandidate = normalized.replace(/^(KRM|KURUM|ORG|SNF|CLS)-/, '').toLowerCase();
    const orgBySlugSnap = await firebase_admin_js_1.db
        .collection('organizations')
        .where('slug', '==', slugCandidate)
        .where('isDeleted', '==', false)
        .limit(1)
        .get();
    let matchedOrgDoc = !orgBySlugSnap.empty
        ? orgBySlugSnap.docs[0]
        : null;
    if (!matchedOrgDoc) {
        const directOrgSnap = await firebase_admin_js_1.db.collection('organizations').doc(normalized).get();
        if (directOrgSnap.exists && directOrgSnap.data()?.isDeleted !== true) {
            matchedOrgDoc = directOrgSnap;
        }
    }
    if (matchedOrgDoc) {
        const org = matchedOrgDoc.data() ?? {};
        const orgId = matchedOrgDoc.id;
        const memId = `${orgId}_${studentUid}`;
        const batch = firebase_admin_js_1.db.batch();
        batch.set(firebase_admin_js_1.db.collection('memberships').doc(memId), {
            id: memId,
            orgId,
            orgType: String(org.orgType ?? 'institution'),
            userId: studentUid,
            roleId: 'student',
            secondaryRoleIds: [],
            branchId: null,
            classId: normalized.startsWith('SNF-') ? normalized : null,
            permissionOverrides: { grant: [], revoke: [] },
            status: 'active',
            isDemo: false,
            expiresAt: null,
            userSnapshot: {
                uid: studentUid,
                firstName: String(student.firstName ?? ''),
                lastName: String(student.lastName ?? ''),
                fullName: `${student.firstName ?? ''} ${student.lastName ?? ''}`.trim(),
                email: String(student.email ?? ''),
                phone: student.phone ?? null,
                avatarUrl: student.avatarUrl ?? null,
                city: String(student.city ?? 'Aksaray'),
                gradeId: student.studentProfile?.gradeId ?? null,
            },
            orgSnapshot: {
                id: orgId,
                name: String(org.name ?? orgId),
                slug: String(org.slug ?? ''),
                orgType: String(org.orgType ?? 'institution'),
                logoUrl: org.branding?.logoUrl ?? null,
                city: String(org.city ?? 'Aksaray'),
            },
            joinedAt: now,
            updatedAt: now,
            isDeleted: false,
            deletedAt: null,
            deletedBy: null,
        }, { merge: true });
        batch.update(studentRef, {
            activeCourseOrgId: orgId,
            defaultOrgId: orgId,
            uiPolicy: {
                hideBillingAndPricing: true,
                sourceOrgId: orgId,
                hiddenRoutes: ['/ogrenci/abonelikler'],
            },
            updatedAt: now,
        });
        await batch.commit();
        return {
            connected: true,
            targetType: normalized.startsWith('SNF-') ? 'class' : 'organization',
            targetId: orgId,
            targetName: String(org.name ?? orgId),
        };
    }
    throw new https_1.HttpsError('not-found', 'CONNECTION_CODE_NOT_FOUND: Girilen bağlantı kodu ile eşleşen aktif koç, özel ders hocası veya kurum bulunamadı.');
}
exports.completeStudentStep3Onboarding = (0, https_1.onCall)({ region: 'europe-west1', cors: true }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    const uid = request.auth.uid;
    const data = (request.data ?? {});
    const gradeId = cleanString(data.gradeId, 64);
    if (!gradeId) {
        throw new https_1.HttpsError('invalid-argument', 'Sınıf seviyesi seçimi zorunludur.');
    }
    const trackId = cleanString(data.trackId, 64);
    const branchCode = cleanString(data.branchCode, 32);
    const curriculumVersion = cleanString(data.curriculumVersion, 64);
    const targetUniversity = cleanString(data.targetUniversity, 120);
    const city = cleanString(data.city, 60) ?? 'Aksaray';
    const district = cleanString(data.district, 60);
    const targetExamLevelIds = Array.isArray(data.targetExamLevelIds)
        ? data.targetExamLevelIds
            .filter((v) => typeof v === 'string')
            .map((v) => v.trim().slice(0, 64))
            .filter(Boolean)
            .slice(0, 10)
        : [];
    const now = firebase_admin_js_1.Timestamp.now();
    await firebase_admin_js_1.db
        .collection('users')
        .doc(uid)
        .update({
        city,
        district,
        onboardingCompleted: true,
        onboardingStep: 3,
        studentProfile: {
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
        },
        updatedAt: now,
    });
    const rawCode = cleanString(data.connectionCode, 32);
    let connectionResult = {
        connected: false,
        targetType: 'none',
        targetId: null,
        targetName: null,
    };
    if (rawCode) {
        connectionResult = await resolveConnectionCodeForStudent(uid, rawCode);
    }
    const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
    await auditRef.set({
        id: auditRef.id,
        orgId: null,
        performedBy: uid,
        actionType: 'update',
        targetCollection: 'users',
        targetDocId: uid,
        changesDiff: {
            after: {
                onboardingCompleted: true,
                gradeId,
                trackId,
                connectionTargetType: connectionResult.targetType,
            },
        },
        createdAt: now,
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
    });
    return {
        completed: true,
        defaultRoute: '/ogrenci/ozet',
        connection: connectionResult,
    };
});
exports.resolveAndConnectByCode = (0, https_1.onCall)({ region: 'europe-west1', cors: true }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    const data = (request.data ?? {});
    const rawCode = cleanString(data.code, 32);
    if (!rawCode) {
        throw new https_1.HttpsError('invalid-argument', 'Bağlantı kodu boş olamaz.');
    }
    return resolveConnectionCodeForStudent(request.auth.uid, rawCode);
});
exports.disconnectIndependentCoach = (0, https_1.onCall)({ region: 'europe-west1', cors: true }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    const uid = request.auth.uid;
    const userRef = firebase_admin_js_1.db.collection('users').doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Kullanıcı bulunamadı.');
    }
    const activeLinkId = userSnap.data()?.activeCoachLinkId;
    const now = firebase_admin_js_1.Timestamp.now();
    const batch = firebase_admin_js_1.db.batch();
    if (typeof activeLinkId === 'string' && activeLinkId.trim()) {
        batch.update(firebase_admin_js_1.db.collection('student_provider_links').doc(activeLinkId), {
            accessStatus: 'ended_by_student',
            endedAt: now,
            updatedAt: now,
        });
    }
    batch.update(userRef, {
        activeCoachId: null,
        activeCoachOrgId: null,
        activeCoachLinkId: null,
        updatedAt: now,
    });
    await batch.commit();
    return { disconnected: true };
});
//# sourceMappingURL=student-registration.functions.js.map