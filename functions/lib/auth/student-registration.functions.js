"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.disconnectIndependentCoach = exports.disconnectStudentCoachingOrOrg = exports.resolveAndConnectByCode = exports.completeStudentStep3Onboarding = exports.completeStudentStep2Parent = exports.linkGoogleStudentPassword = exports.registerStudentAccount = void 0;
exports.applyStudentConnectionCodeAtomic = applyStudentConnectionCodeAtomic;
// FILE: functions/src/auth/student-registration.functions.ts
const node_crypto_1 = require("node:crypto");
const app_1 = require("firebase-admin/app");
const auth_1 = require("firebase-admin/auth");
const https_1 = require("firebase-functions/v2/https");
const server_secrets_js_1 = require("../config/server-secrets.js");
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
exports.registerStudentAccount = (0, https_1.onCall)({ region: 'europe-west1', cors: true, secrets: server_secrets_js_1.TWILIO_HMAC_SECRETS }, async (request) => {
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
async function assertCourseOrgAllowsExternalCoaching(activeCourseOrgId, targetOrgId) {
    if (!activeCourseOrgId || activeCourseOrgId === targetOrgId) {
        return;
    }
    const courseOrgSnap = await firebase_admin_js_1.db
        .collection('organizations')
        .doc(activeCourseOrgId)
        .get();
    if (!courseOrgSnap.exists)
        return;
    const courseOrgData = courseOrgSnap.data() ?? {};
    const uiPolicy = (courseOrgData.uiPolicy ?? {});
    if (courseOrgData.isDeleted !== true &&
        uiPolicy.blockExternalCoachingCodes === true) {
        throw new https_1.HttpsError('permission-denied', 'EXTERNAL_COACHING_BLOCKED_BY_ORG: Kayıtlı olduğunuz eğitim kurumu dışarıdan koçluk kodu kullanımını kapatmıştır.');
    }
}
async function assertOrgStudentQuotaAvailable(orgId, studentUid, orgData) {
    const existingMemSnap = await firebase_admin_js_1.db
        .collection('memberships')
        .doc(`${orgId}_${studentUid}`)
        .get();
    const existingMem = existingMemSnap.exists ? (existingMemSnap.data() ?? {}) : null;
    if (existingMem &&
        existingMem.isDeleted !== true &&
        existingMem.status === 'active') {
        return;
    }
    const licenseObj = (orgData.license ?? {});
    const maxStudents = typeof licenseObj.maxStudents === 'number' &&
        Number.isFinite(licenseObj.maxStudents)
        ? licenseObj.maxStudents
        : 100;
    const activeMembersSnap = await firebase_admin_js_1.db
        .collection('memberships')
        .where('orgId', '==', orgId)
        .where('roleId', '==', 'student')
        .where('status', '==', 'active')
        .get();
    const currentCount = activeMembersSnap.docs.filter((d) => d.data()?.isDeleted !== true && d.id !== `${orgId}_${studentUid}`).length;
    if (currentCount >= maxStudents) {
        throw new https_1.HttpsError('resource-exhausted', `ORG_QUOTA_EXCEEDED: Kurumun öğrenci kontenjanı (${currentCount}/${maxStudents}) dolmuştur.`);
    }
}
async function closePreviousCoachRelationInBatch(batch, studentUid, student, nextLinkId, nextCoachOrgId, now) {
    const prevLinkId = typeof student.activeCoachLinkId === 'string' && student.activeCoachLinkId.trim()
        ? student.activeCoachLinkId.trim()
        : null;
    if (prevLinkId && prevLinkId !== nextLinkId) {
        const prevLinkRef = firebase_admin_js_1.db.collection('student_provider_links').doc(prevLinkId);
        const prevLinkSnap = await prevLinkRef.get();
        if (prevLinkSnap.exists) {
            batch.update(prevLinkRef, {
                accessStatus: 'ended_by_student',
                endedAt: now,
                updatedAt: now,
            });
        }
    }
    const prevCoachOrgId = typeof student.activeCoachOrgId === 'string' && student.activeCoachOrgId.trim()
        ? student.activeCoachOrgId.trim()
        : null;
    const activeCourseOrgId = typeof student.activeCourseOrgId === 'string' && student.activeCourseOrgId.trim()
        ? student.activeCourseOrgId.trim()
        : null;
    if (prevCoachOrgId &&
        prevCoachOrgId !== nextCoachOrgId &&
        prevCoachOrgId !== activeCourseOrgId) {
        const prevMemRef = firebase_admin_js_1.db
            .collection('memberships')
            .doc(`${prevCoachOrgId}_${studentUid}`);
        const prevMemSnap = await prevMemRef.get();
        if (prevMemSnap.exists &&
            prevMemSnap.data()?.membershipScope === 'coaching_only') {
            batch.update(prevMemRef, {
                status: 'inactive',
                updatedAt: now,
            });
        }
    }
}
async function applyStudentConnectionCodeAtomic(studentUid, rawCode) {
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
    const activeCourseOrgId = typeof student.activeCourseOrgId === 'string' && student.activeCourseOrgId.trim()
        ? student.activeCourseOrgId.trim()
        : null;
    const now = firebase_admin_js_1.Timestamp.now();
    // 1) Kurumsal Dış Koçluk Kodu (KKOC-... / EXTCOACH-...)
    if (normalized.startsWith('KKOC-') || normalized.startsWith('EXTCOACH-')) {
        const extOrgSnap = await firebase_admin_js_1.db
            .collection('organizations')
            .where('externalCoachingCode', '==', normalized)
            .where('isDeleted', '==', false)
            .limit(1)
            .get();
        if (extOrgSnap.empty) {
            throw new https_1.HttpsError('not-found', 'CONNECTION_CODE_NOT_FOUND: Girilen kurumsal dış koçluk kodu ile eşleşen aktif bir kurum bulunamadı.');
        }
        const orgDoc = extOrgSnap.docs[0];
        const orgId = orgDoc.id;
        const org = orgDoc.data() ?? {};
        const orgStatus = String(org.status ?? 'active');
        if ((orgStatus !== 'active' && orgStatus !== 'trial') ||
            org.allowExternalCoachingSales === false) {
            throw new https_1.HttpsError('failed-precondition', 'ORG_EXTERNAL_COACHING_DISABLED: Bu kurum şu anda dış koçluk kaydı kabul etmiyor.');
        }
        // Senaryo 5: Kurum A kapalı bahçe (blockExternalCoachingCodes) kontrolü
        await assertCourseOrgAllowsExternalCoaching(activeCourseOrgId, orgId);
        // Hedef kurum kontenjan kontrolü
        await assertOrgStudentQuotaAvailable(orgId, studentUid, org);
        const memId = `${orgId}_${studentUid}`;
        const existingMemSnap = await firebase_admin_js_1.db.collection('memberships').doc(memId).get();
        const existingScope = existingMemSnap.exists
            ? String(existingMemSnap.data()?.membershipScope ?? '')
            : '';
        const nextMembershipScope = existingScope === 'full_course' || activeCourseOrgId === orgId
            ? 'full_course'
            : 'coaching_only';
        const defaultCoachId = typeof org.externalCoachingDefaultCoachId === 'string' &&
            org.externalCoachingDefaultCoachId.trim()
            ? org.externalCoachingDefaultCoachId.trim()
            : null;
        let defaultCoachUser = {};
        let defaultCoachProfile = {};
        if (defaultCoachId) {
            const [cUserSnap, cProfileSnap] = await Promise.all([
                firebase_admin_js_1.db.collection('users').doc(defaultCoachId).get(),
                firebase_admin_js_1.db.collection('provider_profiles').doc(defaultCoachId).get(),
            ]);
            defaultCoachUser = cUserSnap.exists ? (cUserSnap.data() ?? {}) : {};
            defaultCoachProfile = cProfileSnap.exists ? (cProfileSnap.data() ?? {}) : {};
        }
        const nextLinkId = defaultCoachId
            ? `${studentUid}_${defaultCoachId}_coach_${orgId}`
            : null;
        const batch = firebase_admin_js_1.db.batch();
        await closePreviousCoachRelationInBatch(batch, studentUid, student, nextLinkId, orgId, now);
        batch.set(firebase_admin_js_1.db.collection('memberships').doc(memId), {
            id: memId,
            orgId,
            orgType: String(org.orgType ?? 'institution'),
            userId: studentUid,
            roleId: 'student',
            membershipScope: nextMembershipScope,
            secondaryRoleIds: [],
            branchId: null,
            classId: null,
            permissionOverrides: existingMemSnap.exists
                ? (existingMemSnap.data()?.permissionOverrides ?? { grant: [], revoke: [] })
                : { grant: [], revoke: [] },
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
            joinedAt: existingMemSnap.exists
                ? (existingMemSnap.data()?.joinedAt ?? now)
                : now,
            updatedAt: now,
            isDeleted: false,
            deletedAt: null,
            deletedBy: null,
        }, { merge: true });
        if (defaultCoachId && nextLinkId) {
            batch.set(firebase_admin_js_1.db.collection('student_provider_links').doc(nextLinkId), {
                id: nextLinkId,
                studentId: studentUid,
                providerId: defaultCoachId,
                providerRole: 'coach',
                contextType: 'organization',
                orgId,
                subjectIds: [],
                requestSource: 'provider_invite',
                requestMessage: `Kurumsal dış koçluk kodu (${normalized})`,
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
                    uid: defaultCoachId,
                    firstName: String(defaultCoachUser.firstName ?? ''),
                    lastName: String(defaultCoachUser.lastName ?? ''),
                    fullName: `${defaultCoachUser.firstName ?? ''} ${defaultCoachUser.lastName ?? ''}`.trim() ||
                        String(defaultCoachProfile.displayName ?? 'Kurum Koçu'),
                    avatarUrl: defaultCoachUser.avatarUrl ?? defaultCoachProfile.avatarUrl ?? null,
                    headline: defaultCoachProfile.headline ?? null,
                    city: String(defaultCoachProfile.city ?? org.city ?? 'Aksaray'),
                    providerRole: 'coach',
                    orgId,
                    orgName: String(org.name ?? orgId),
                },
                startedAt: now,
                endedAt: null,
                createdAt: now,
                updatedAt: now,
                isDeleted: false,
                deletedAt: null,
                deletedBy: null,
            }, { merge: true });
        }
        // KRİTİK: activeCourseOrgId alanına KESİNLİKLE DOKUNMA!
        batch.update(studentRef, {
            activeCoachId: defaultCoachId,
            activeCoachOrgId: orgId,
            activeCoachLinkId: nextLinkId,
            updatedAt: now,
        });
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        batch.set(auditRef, {
            id: auditRef.id,
            orgId,
            performedBy: studentUid,
            actionType: 'student_connect_external_org_coaching',
            targetCollection: 'users',
            targetDocId: studentUid,
            changesDiff: {
                activeCoachOrgId: { before: student.activeCoachOrgId ?? null, after: orgId },
                activeCoachId: { before: student.activeCoachId ?? null, after: defaultCoachId },
                membershipScope: nextMembershipScope,
                code: normalized,
            },
            createdAt: now,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        });
        await batch.commit();
        return {
            connected: true,
            targetType: 'external_org_coaching',
            targetId: orgId,
            targetName: String(org.name ?? orgId),
            awaitingCoachAssignment: !defaultCoachId,
        };
    }
    // 2) Koç / Özel Ders Hocası Kodu (KOC-... / DERS-... / özel kod)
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
        if (providerRole === 'coach') {
            // Senaryo 3: Dershane kapalı bahçe kalkanı + Çift Yönlü Anti-Poaching
            await assertCourseOrgAllowsExternalCoaching(activeCourseOrgId, null);
            await (0, link_guards_js_1.assertNoAntiPoachingViolation)(firebase_admin_js_1.db, student, providerId, 'independent');
        }
        const providerUserSnap = await firebase_admin_js_1.db.collection('users').doc(providerId).get();
        const providerUser = providerUserSnap.data() ?? {};
        const linkId = `${studentUid}_${providerId}_${providerRole}_independent`;
        const batch = firebase_admin_js_1.db.batch();
        if (providerRole === 'coach') {
            await closePreviousCoachRelationInBatch(batch, studentUid, student, linkId, null, now);
        }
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
                fullName: `${providerUser.firstName ?? ''} ${providerUser.lastName ?? ''}`.trim() ||
                    String(pp.displayName ?? 'Eğitimci'),
                avatarUrl: providerUser.avatarUrl ?? pp.avatarUrl ?? null,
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
            // KRİTİK: activeCourseOrgId alanına KESİNLİKLE DOKUNMA!
            batch.update(studentRef, {
                activeCoachId: providerId,
                activeCoachOrgId: null,
                activeCoachLinkId: linkId,
                updatedAt: now,
            });
        }
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        batch.set(auditRef, {
            id: auditRef.id,
            orgId: null,
            performedBy: studentUid,
            actionType: providerRole === 'coach'
                ? 'student_connect_independent_coach'
                : 'student_connect_private_tutor',
            targetCollection: 'student_provider_links',
            targetDocId: linkId,
            changesDiff: {
                providerId,
                providerRole,
                activeCoachOrgId: null,
                code: normalized,
            },
            createdAt: now,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        });
        await batch.commit();
        return {
            connected: true,
            targetType: providerRole === 'coach' ? 'coach' : 'tutor',
            targetId: providerId,
            targetName: `${providerUser.firstName ?? ''} ${providerUser.lastName ?? ''}`.trim() ||
                String(pp.displayName ?? normalized),
        };
    }
    // 3) Kurum / Sınıf Kodu (KRM-... veya SNF-... veya slug)
    const slugCandidate = normalized.replace(/^(KRM|KURUM|ORG|SNF|CLS)-/, '').toLowerCase();
    let matchedOrgDoc = null;
    let matchedClassId = normalized.startsWith('SNF-') ? normalized : null;
    let classDefaultCoachId = null;
    if (normalized.startsWith('SNF-') || normalized.startsWith('CLS-')) {
        const classByCodeSnap = await firebase_admin_js_1.db
            .collection('organization_classes')
            .where('joinCode', '==', normalized)
            .where('isDeleted', '==', false)
            .limit(1)
            .get()
            .catch(() => null);
        if (classByCodeSnap && !classByCodeSnap.empty) {
            const clsDoc = classByCodeSnap.docs[0];
            const clsData = clsDoc.data() ?? {};
            matchedClassId = clsDoc.id;
            if (typeof clsData.advisorCoachId === 'string' && clsData.advisorCoachId.trim()) {
                classDefaultCoachId = clsData.advisorCoachId.trim();
            }
            else if (typeof clsData.defaultCoachId === 'string' && clsData.defaultCoachId.trim()) {
                classDefaultCoachId = clsData.defaultCoachId.trim();
            }
            if (typeof clsData.orgId === 'string' && clsData.orgId.trim()) {
                const clsOrgSnap = await firebase_admin_js_1.db.collection('organizations').doc(clsData.orgId.trim()).get();
                if (clsOrgSnap.exists && clsOrgSnap.data()?.isDeleted !== true) {
                    matchedOrgDoc = clsOrgSnap;
                }
            }
        }
    }
    if (!matchedOrgDoc) {
        const orgBySlugSnap = await firebase_admin_js_1.db
            .collection('organizations')
            .where('slug', '==', slugCandidate)
            .where('isDeleted', '==', false)
            .limit(1)
            .get();
        if (!orgBySlugSnap.empty) {
            matchedOrgDoc = orgBySlugSnap.docs[0];
        }
    }
    if (!matchedOrgDoc) {
        const directOrgSnap = await firebase_admin_js_1.db.collection('organizations').doc(normalized).get();
        if (directOrgSnap.exists && directOrgSnap.data()?.isDeleted !== true) {
            matchedOrgDoc = directOrgSnap;
        }
    }
    if (matchedOrgDoc) {
        const org = matchedOrgDoc.data() ?? {};
        const orgId = matchedOrgDoc.id;
        await assertOrgStudentQuotaAvailable(orgId, studentUid, org);
        const memId = `${orgId}_${studentUid}`;
        const batch = firebase_admin_js_1.db.batch();
        batch.set(firebase_admin_js_1.db.collection('memberships').doc(memId), {
            id: memId,
            orgId,
            orgType: String(org.orgType ?? 'institution'),
            userId: studentUid,
            roleId: 'student',
            membershipScope: 'full_course',
            secondaryRoleIds: [],
            branchId: null,
            classId: matchedClassId,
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
        const userUpdate = {
            activeCourseOrgId: orgId,
            defaultOrgId: student.defaultOrgId || orgId,
            updatedAt: now,
        };
        if (classDefaultCoachId) {
            const coachLinkId = `${studentUid}_${classDefaultCoachId}_coach_${orgId}`;
            await closePreviousCoachRelationInBatch(batch, studentUid, student, coachLinkId, orgId, now);
            const cUserSnap = await firebase_admin_js_1.db.collection('users').doc(classDefaultCoachId).get();
            const cUser = cUserSnap.exists ? (cUserSnap.data() ?? {}) : {};
            batch.set(firebase_admin_js_1.db.collection('student_provider_links').doc(coachLinkId), {
                id: coachLinkId,
                studentId: studentUid,
                providerId: classDefaultCoachId,
                providerRole: 'coach',
                contextType: 'organization',
                orgId,
                subjectIds: [],
                requestSource: 'provider_invite',
                requestMessage: `Sınıf kodu ile kurum içi koç eşleşmesi (${normalized})`,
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
                    uid: classDefaultCoachId,
                    firstName: String(cUser.firstName ?? ''),
                    lastName: String(cUser.lastName ?? ''),
                    fullName: `${cUser.firstName ?? ''} ${cUser.lastName ?? ''}`.trim() || 'Kurum Koçu',
                    avatarUrl: cUser.avatarUrl ?? null,
                    headline: null,
                    city: String(org.city ?? 'Aksaray'),
                    providerRole: 'coach',
                    orgId,
                    orgName: String(org.name ?? orgId),
                },
                startedAt: now,
                endedAt: null,
                createdAt: now,
                updatedAt: now,
                isDeleted: false,
                deletedAt: null,
                deletedBy: null,
            }, { merge: true });
            userUpdate.activeCoachId = classDefaultCoachId;
            userUpdate.activeCoachOrgId = orgId;
            userUpdate.activeCoachLinkId = coachLinkId;
        }
        batch.update(studentRef, userUpdate);
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        batch.set(auditRef, {
            id: auditRef.id,
            orgId,
            performedBy: studentUid,
            actionType: 'student_connect_course_org',
            targetCollection: 'memberships',
            targetDocId: memId,
            changesDiff: {
                activeCourseOrgId: { before: activeCourseOrgId, after: orgId },
                membershipScope: 'full_course',
                classId: matchedClassId,
            },
            createdAt: now,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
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
        connectionResult = await applyStudentConnectionCodeAtomic(uid, rawCode);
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
    return applyStudentConnectionCodeAtomic(request.auth.uid, rawCode);
});
async function executeDisconnectStudentRelation(uid, target, reason) {
    const userRef = firebase_admin_js_1.db.collection('users').doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Kullanıcı bulunamadı.');
    }
    const userData = userSnap.data() ?? {};
    const activeCourseOrgId = typeof userData.activeCourseOrgId === 'string' && userData.activeCourseOrgId.trim()
        ? userData.activeCourseOrgId.trim()
        : null;
    const activeCoachOrgId = typeof userData.activeCoachOrgId === 'string' && userData.activeCoachOrgId.trim()
        ? userData.activeCoachOrgId.trim()
        : null;
    const activeCoachId = typeof userData.activeCoachId === 'string' && userData.activeCoachId.trim()
        ? userData.activeCoachId.trim()
        : null;
    const activeCoachLinkId = typeof userData.activeCoachLinkId === 'string' && userData.activeCoachLinkId.trim()
        ? userData.activeCoachLinkId.trim()
        : null;
    const now = firebase_admin_js_1.Timestamp.now();
    const batch = firebase_admin_js_1.db.batch();
    if (target === 'coaching') {
        if (activeCoachOrgId && activeCoachOrgId === activeCourseOrgId) {
            throw new https_1.HttpsError('failed-precondition', 'ORG_MANAGED_COACH_CANNOT_SELF_DISCONNECT: Kurum içi koçluk atamanızı yalnızca kurum yöneticiniz değiştirebilir.');
        }
        if (activeCoachLinkId) {
            const linkRef = firebase_admin_js_1.db.collection('student_provider_links').doc(activeCoachLinkId);
            const linkSnap = await linkRef.get();
            if (linkSnap.exists) {
                batch.update(linkRef, {
                    accessStatus: 'ended_by_student',
                    endedAt: now,
                    endReason: reason,
                    updatedAt: now,
                });
            }
        }
        if (activeCoachOrgId && activeCoachOrgId !== activeCourseOrgId) {
            const memRef = firebase_admin_js_1.db.collection('memberships').doc(`${activeCoachOrgId}_${uid}`);
            const memSnap = await memRef.get();
            if (memSnap.exists && memSnap.data()?.membershipScope === 'coaching_only') {
                batch.update(memRef, {
                    status: 'inactive',
                    updatedAt: now,
                });
            }
        }
        batch.update(userRef, {
            activeCoachId: null,
            activeCoachOrgId: null,
            activeCoachLinkId: null,
            updatedAt: now,
        });
        if (activeCoachId) {
            const notifRef = firebase_admin_js_1.db.collection('notifications').doc();
            batch.set(notifRef, {
                id: notifRef.id,
                userId: activeCoachId,
                orgId: activeCoachOrgId,
                notifType: 'coaching',
                title: 'Öğrenci Koçluk Bağlantısını Sonlandırdı',
                message: `${String(userData.firstName ?? '')} ${String(userData.lastName ?? '')}`.trim() +
                    ' koçluk bağlantısını sonlandırdı.',
                actionLink: '/koc/ogrenciler',
                isRead: false,
                createdAt: now,
                expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(90),
            });
        }
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        batch.set(auditRef, {
            id: auditRef.id,
            orgId: activeCoachOrgId,
            performedBy: uid,
            actionType: 'student_disconnect_coaching',
            targetCollection: 'users',
            targetDocId: uid,
            changesDiff: {
                activeCoachId: { before: activeCoachId, after: null },
                activeCoachOrgId: { before: activeCoachOrgId, after: null },
                reason,
            },
            createdAt: now,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        });
        await batch.commit();
        return { disconnected: true, target: 'coaching' };
    }
    // target === 'course_org'
    if (!activeCourseOrgId) {
        return { disconnected: false, target: 'course_org' };
    }
    const courseMemRef = firebase_admin_js_1.db.collection('memberships').doc(`${activeCourseOrgId}_${uid}`);
    const courseMemSnap = await courseMemRef.get();
    if (courseMemSnap.exists) {
        batch.update(courseMemRef, {
            status: 'inactive',
            updatedAt: now,
        });
    }
    const userPatch = {
        activeCourseOrgId: null,
        updatedAt: now,
    };
    if (activeCoachOrgId && activeCoachOrgId === activeCourseOrgId) {
        if (activeCoachLinkId) {
            const linkRef = firebase_admin_js_1.db.collection('student_provider_links').doc(activeCoachLinkId);
            const linkSnap = await linkRef.get();
            if (linkSnap.exists) {
                batch.update(linkRef, {
                    accessStatus: 'ended_by_student',
                    endedAt: now,
                    endReason: reason ?? 'Kurum üyeliğinden ayrıldı',
                    updatedAt: now,
                });
            }
        }
        userPatch.activeCoachId = null;
        userPatch.activeCoachOrgId = null;
        userPatch.activeCoachLinkId = null;
    }
    batch.update(userRef, userPatch);
    const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
    batch.set(auditRef, {
        id: auditRef.id,
        orgId: activeCourseOrgId,
        performedBy: uid,
        actionType: 'student_disconnect_course_org',
        targetCollection: 'users',
        targetDocId: uid,
        changesDiff: {
            activeCourseOrgId: { before: activeCourseOrgId, after: null },
            activeCoachOrgId: activeCoachOrgId === activeCourseOrgId
                ? { before: activeCoachOrgId, after: null }
                : { before: activeCoachOrgId, after: activeCoachOrgId },
            reason,
        },
        createdAt: now,
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
    });
    await batch.commit();
    return { disconnected: true, target: 'course_org' };
}
exports.disconnectStudentCoachingOrOrg = (0, https_1.onCall)({ region: 'europe-west1', cors: true }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    const data = (request.data ?? {});
    const target = data.target === 'course_org'
        ? 'course_org'
        : data.target === 'coaching'
            ? 'coaching'
            : null;
    if (!target) {
        throw new https_1.HttpsError('invalid-argument', 'Hedef alan "coaching" veya "course_org" olmalıdır.');
    }
    const reason = cleanString(data.reason, 300);
    return executeDisconnectStudentRelation(request.auth.uid, target, reason);
});
exports.disconnectIndependentCoach = (0, https_1.onCall)({ region: 'europe-west1', cors: true }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    const res = await executeDisconnectStudentRelation(request.auth.uid, 'coaching', null);
    return { disconnected: res.disconnected };
});
//# sourceMappingURL=student-registration.functions.js.map