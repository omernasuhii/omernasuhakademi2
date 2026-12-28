"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateCareerApplicationStatus = exports.convertLeadToOrganization = exports.submitPublicCareerApplication = exports.requestPublicCvUploadUrl = exports.submitPublicLeadApplication = void 0;
// FILE: functions/src/crm-hr/crm-hr.functions.ts
const node_crypto_1 = require("node:crypto");
const auth_1 = require("firebase-admin/auth");
const storage_1 = require("firebase-admin/storage");
const https_1 = require("firebase-functions/v2/https");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const staff_permissions_js_1 = require("../auth/staff-permissions.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const public_intake_guard_js_1 = require("./public-intake-guard.js");
const FUNCTION_OPTIONS = {
    region: 'europe-west1',
    cors: true,
};
const MAX_CV_PDF_BYTES = 5 * 1024 * 1024;
const CV_SIGNED_URL_TTL_MS = 5 * 60 * 1000;
const ALLOWED_B2B_ORG_TYPES = new Set([
    'institution',
    'library',
    'store',
    'bookstore',
    'publisher',
]);
const ALLOWED_HR_ROLE_TYPES = new Set([
    'coach',
    'private_tutor',
    'hq_admin',
    'turnstile_desk',
    'content_editor',
]);
const HR_ALLOWED_TRANSITIONS = {
    new: new Set(['reviewing', 'interview', 'approved', 'rejected', 'archived']),
    submitted: new Set(['reviewing', 'interview', 'approved', 'rejected', 'archived']),
    reviewing: new Set(['interview', 'approved', 'rejected', 'archived']),
    interview: new Set(['approved', 'rejected', 'archived']),
    approved: new Set(['archived']),
    rejected: new Set(['reviewing', 'archived']),
    archived: new Set(['reviewing']),
};
function resolveStorageBucketName() {
    const fromApp = firebase_admin_js_1.adminApp.options.storageBucket?.trim();
    if (fromApp)
        return fromApp;
    const fromEnv = process.env.FIREBASE_STORAGE_BUCKET?.trim();
    if (fromEnv)
        return fromEnv;
    const projectId = process.env.GCLOUD_PROJECT?.trim() ||
        process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
        firebase_admin_js_1.adminApp.options.projectId?.trim();
    if (projectId) {
        return `${projectId}.firebasestorage.app`;
    }
    return undefined;
}
function normalizeOrgTypeForCreation(rawType) {
    if (rawType === 'library')
        return 'library';
    if (rawType === 'store' || rawType === 'bookstore')
        return 'bookstore';
    if (rawType === 'publisher')
        return 'publisher';
    return 'institution';
}
function mapOrgTypeToOwnerRole(orgType) {
    switch (orgType) {
        case 'library':
            return 'library_admin';
        case 'bookstore':
            return 'store_admin';
        case 'publisher':
            return 'publisher';
        case 'institution':
        default:
            return 'institution_admin';
    }
}
function slugifyTurkishText(input) {
    const map = {
        ç: 'c',
        Ç: 'c',
        ğ: 'g',
        Ğ: 'g',
        ı: 'i',
        İ: 'i',
        ö: 'o',
        Ö: 'o',
        ş: 's',
        Ş: 's',
        ü: 'u',
        Ü: 'u',
    };
    const cleaned = input
        .trim()
        .split('')
        .map((ch) => map[ch] ?? ch)
        .join('')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
    return cleaned || 'kurum';
}
function buildReferenceCode(prefix, docId) {
    const shortCode = docId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase();
    return `${prefix}-${shortCode || (0, node_crypto_1.randomBytes)(3).toString('hex').toUpperCase()}`;
}
function sanitizeText(value, label, minLen, maxLen) {
    if (typeof value !== 'string') {
        throw new https_1.HttpsError('invalid-argument', `${label} alanı zorunludur.`);
    }
    const trimmed = value.trim();
    if (trimmed.length < minLen || trimmed.length > maxLen) {
        throw new https_1.HttpsError('invalid-argument', `${label} ${minLen} ile ${maxLen} karakter arasında olmalıdır.`);
    }
    return trimmed;
}
function sanitizeOptionalText(value, maxLen) {
    if (typeof value !== 'string')
        return null;
    const trimmed = value.trim();
    if (!trimmed)
        return null;
    return trimmed.slice(0, maxLen);
}
exports.submitPublicLeadApplication = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    const raw = (request.data ?? {});
    if (raw.kvkkAccepted !== true) {
        throw new https_1.HttpsError('invalid-argument', 'KVKK aydınlatma metnini onaylamanız gerekir.');
    }
    const orgTypeRaw = typeof raw.orgType === 'string' ? raw.orgType.trim() : '';
    if (!ALLOWED_B2B_ORG_TYPES.has(orgTypeRaw)) {
        throw new https_1.HttpsError('invalid-argument', 'Geçerli bir kurum türü (institution | library | store | publisher) seçiniz.');
    }
    const organizationName = sanitizeText(raw.organizationName, 'Kurum Adı', 2, 160);
    const contactFullName = sanitizeText(raw.contactFullName, 'Yetkili Ad Soyad', 2, 120);
    const city = sanitizeText(raw.city, 'Şehir', 2, 80);
    const district = sanitizeOptionalText(raw.district, 80);
    const notes = sanitizeOptionalText(raw.notes, 2000);
    const email = (0, public_intake_guard_js_1.validateStrictEmail)(raw.email, 'E-posta');
    const phone = (0, public_intake_guard_js_1.normalizeTurkishPhone)(raw.phone);
    const capacityNum = typeof raw.estimatedStudentOrCapacity === 'number' &&
        Number.isFinite(raw.estimatedStudentOrCapacity) &&
        raw.estimatedStudentOrCapacity >= 0
        ? Math.min(50000, Math.round(raw.estimatedStudentOrCapacity))
        : null;
    await (0, public_intake_guard_js_1.assertPublicSubmissionSafe)({
        db: firebase_admin_js_1.db,
        collectionName: 'crm_leads',
        email,
        ipAddress: (0, public_intake_guard_js_1.extractClientIp)(request.rawRequest),
        websiteTrap: raw.websiteTrap,
    });
    const { firstName, lastName } = (0, public_intake_guard_js_1.splitFullName)(contactFullName);
    const leadRef = firebase_admin_js_1.db.collection('crm_leads').doc();
    const referenceCode = buildReferenceCode('B2B', leadRef.id);
    const nowTs = firebase_admin_js_1.Timestamp.now();
    const capacityBonus = capacityNum && capacityNum >= 200
        ? 30
        : capacityNum && capacityNum >= 50
            ? 20
            : 10;
    const initialLeadScore = Math.min(95, 45 + capacityBonus);
    const gradeOrOrgInfo = capacityNum
        ? `${organizationName} (${capacityNum} kapasite)`
        : organizationName;
    const batch = firebase_admin_js_1.db.batch();
    batch.set(leadRef, {
        id: leadRef.id,
        orgId: null,
        pipelineId: 'default_b2b_pipeline',
        stageId: 'new',
        sourceFormId: 'public_b2b_intake',
        convertedUserId: null,
        assignedToUserId: null,
        leadType: 'organization',
        firstName,
        lastName,
        email,
        phone,
        city,
        gradeOrOrgInfo,
        sourceChannel: 'web_form',
        estimatedValue: 0,
        leadScore: initialLeadScore,
        tags: [orgTypeRaw, 'b2b_public'],
        customFields: {
            orgType: orgTypeRaw,
            organizationName,
            district,
            estimatedStudentOrCapacity: capacityNum,
            notes,
            kvkkAccepted: true,
            referenceCode,
            convertedOrgId: null,
        },
        nextFollowUpAt: null,
        lastContactedAt: null,
        meetings: [],
        status: 'open',
        lostReason: null,
        createdAt: nowTs,
        updatedAt: nowTs,
        isDeleted: false,
        deletedAt: null,
        deletedBy: null,
    });
    const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
    batch.set(auditRef, {
        id: auditRef.id,
        orgId: null,
        performedBy: request.auth?.uid ?? null,
        actionType: 'create',
        targetCollection: 'crm_leads',
        targetDocId: leadRef.id,
        changesDiff: {
            sourceChannel: 'web_form',
            orgType: orgTypeRaw,
            referenceCode,
        },
        createdAt: nowTs,
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
    });
    await batch.commit();
    return {
        leadId: leadRef.id,
        referenceCode,
        createdAtIso: nowTs.toDate().toISOString(),
    };
});
exports.requestPublicCvUploadUrl = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    const raw = (request.data ?? {});
    const email = (0, public_intake_guard_js_1.validateStrictEmail)(raw.applicantEmail, 'Başvuru E-postası');
    await (0, public_intake_guard_js_1.assertPublicSubmissionSafe)({
        db: firebase_admin_js_1.db,
        collectionName: 'hr_applications',
        email,
        ipAddress: (0, public_intake_guard_js_1.extractClientIp)(request.rawRequest),
        websiteTrap: raw.websiteTrap,
        checkPersistedEmailWindow: false,
    });
    const contentType = typeof raw.contentType === 'string' ? raw.contentType.trim().toLowerCase() : '';
    if (contentType !== 'application/pdf') {
        throw new https_1.HttpsError('invalid-argument', 'CV dosyası yalnızca PDF (application/pdf) formatında olabilir.');
    }
    const sizeBytes = typeof raw.sizeBytes === 'number' && Number.isFinite(raw.sizeBytes)
        ? Math.round(raw.sizeBytes)
        : 0;
    if (sizeBytes <= 0 || sizeBytes > MAX_CV_PDF_BYTES) {
        throw new https_1.HttpsError('invalid-argument', 'CV dosyası 1 bayt ile 5 MB arasında olmalıdır.');
    }
    const rawFileName = sanitizeText(raw.fileName, 'Dosya Adı', 3, 180);
    if (!rawFileName.toLowerCase().endsWith('.pdf')) {
        throw new https_1.HttpsError('invalid-argument', 'Dosya uzantısı .pdf olmalıdır.');
    }
    const randomHex = (0, node_crypto_1.randomBytes)(6).toString('hex');
    const storagePath = `careers/incoming/${Date.now()}_${randomHex}.pdf`;
    const expiresMs = Date.now() + CV_SIGNED_URL_TTL_MS;
    const expiresAtIso = new Date(expiresMs).toISOString();
    const isEmulator = process.env.FUNCTIONS_EMULATOR === 'true' ||
        Boolean(process.env.FIREBASE_STORAGE_EMULATOR_HOST?.trim());
    const bucketName = resolveStorageBucketName();
    if (isEmulator) {
        return {
            uploadUrl: null,
            storagePath,
            expiresAtIso,
            isEmulatorStub: true,
        };
    }
    if (!bucketName) {
        throw new https_1.HttpsError('failed-precondition', 'STORAGE_BUCKET_MISSING: Depolama alanı yapılandırılmamış.');
    }
    try {
        const bucket = (0, storage_1.getStorage)(firebase_admin_js_1.adminApp).bucket(bucketName);
        const [signedUrl] = await bucket.file(storagePath).getSignedUrl({
            version: 'v4',
            action: 'write',
            expires: expiresMs,
            contentType: 'application/pdf',
        });
        return {
            uploadUrl: signedUrl,
            storagePath,
            expiresAtIso,
            isEmulatorStub: false,
        };
    }
    catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new https_1.HttpsError('internal', `CV yükleme bağlantısı oluşturulamadı: ${msg}`);
    }
});
exports.submitPublicCareerApplication = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    const raw = (request.data ?? {});
    if (raw.kvkkAccepted !== true) {
        throw new https_1.HttpsError('invalid-argument', 'KVKK aydınlatma metnini onaylamanız gerekir.');
    }
    const roleType = typeof raw.roleType === 'string' ? raw.roleType.trim() : '';
    if (!ALLOWED_HR_ROLE_TYPES.has(roleType)) {
        throw new https_1.HttpsError('invalid-argument', 'Geçerli bir başvuru rolü seçiniz.');
    }
    const fullName = sanitizeText(raw.fullName, 'Ad Soyad', 2, 120);
    const city = sanitizeText(raw.city, 'Şehir', 2, 80);
    const branchOrSpecialty = sanitizeText(raw.branchOrSpecialty, 'Branş / Uzmanlık', 2, 240);
    const email = (0, public_intake_guard_js_1.validateStrictEmail)(raw.email, 'E-posta');
    const phone = (0, public_intake_guard_js_1.normalizeTurkishPhone)(raw.phone);
    const experienceYears = typeof raw.experienceYears === 'number' &&
        Number.isFinite(raw.experienceYears) &&
        raw.experienceYears >= 0 &&
        raw.experienceYears <= 60
        ? Math.round(raw.experienceYears)
        : 0;
    const university = sanitizeOptionalText(raw.university, 140);
    const department = sanitizeOptionalText(raw.department, 140);
    const coverLetter = sanitizeOptionalText(raw.coverLetter, 2500);
    const portfolioOrLinkedinUrl = (0, public_intake_guard_js_1.validateOptionalHttpsUrl)(raw.portfolioOrLinkedinUrl, 'LinkedIn / Portföy bağlantısı');
    let cleanCvPath = null;
    if (typeof raw.cvStoragePath === 'string' && raw.cvStoragePath.trim()) {
        const candidate = raw.cvStoragePath.trim();
        if (!candidate.startsWith('careers/incoming/') ||
            !candidate.toLowerCase().endsWith('.pdf') ||
            candidate.includes('..') ||
            candidate.length > 220) {
            throw new https_1.HttpsError('invalid-argument', 'INVALID_CV_PATH: Geçersiz CV dosya yolu.');
        }
        cleanCvPath = candidate;
    }
    await (0, public_intake_guard_js_1.assertPublicSubmissionSafe)({
        db: firebase_admin_js_1.db,
        collectionName: 'hr_applications',
        email,
        ipAddress: (0, public_intake_guard_js_1.extractClientIp)(request.rawRequest),
        websiteTrap: raw.websiteTrap,
    });
    const { firstName, lastName } = (0, public_intake_guard_js_1.splitFullName)(fullName);
    const subjects = branchOrSpecialty
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 10);
    const appRef = firebase_admin_js_1.db.collection('hr_applications').doc();
    const referenceCode = buildReferenceCode('HR', appRef.id);
    const nowTs = firebase_admin_js_1.Timestamp.now();
    const batch = firebase_admin_js_1.db.batch();
    batch.set(appRef, {
        id: appRef.id,
        orgId: null,
        applicantUserId: request.auth?.uid ?? null,
        applicationType: roleType,
        firstName,
        lastName,
        email,
        phone,
        city,
        university,
        department,
        graduationYear: null,
        experienceYears,
        subjects,
        cvStorageUrl: cleanCvPath,
        certificateUrls: portfolioOrLinkedinUrl ? [portfolioOrLinkedinUrl] : [],
        introVideoUrl: null,
        coverLetter,
        interviewScore: null,
        reviewerNotes: null,
        reviewedBy: null,
        reviewedAt: null,
        status: 'submitted',
        createdAt: nowTs,
        updatedAt: nowTs,
        isDeleted: false,
    });
    const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
    batch.set(auditRef, {
        id: auditRef.id,
        orgId: null,
        performedBy: request.auth?.uid ?? null,
        actionType: 'create',
        targetCollection: 'hr_applications',
        targetDocId: appRef.id,
        changesDiff: {
            applicationType: roleType,
            referenceCode,
            hasCv: Boolean(cleanCvPath),
        },
        createdAt: nowTs,
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
    });
    await batch.commit();
    return {
        applicationId: appRef.id,
        referenceCode,
        createdAtIso: nowTs.toDate().toISOString(),
    };
});
exports.convertLeadToOrganization = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    const { actorUid } = await (0, staff_permissions_js_1.assertStaffPermission)(firebase_admin_js_1.db, request.auth.uid, request.auth.token, 'crm.convert_to_org');
    const raw = (request.data ?? {});
    const leadId = (0, link_guards_js_1.assertValidSegment)(raw.leadId, 'leadId', true);
    const ownerEmail = (0, public_intake_guard_js_1.validateStrictEmail)(raw.ownerEmail, 'Kurum Sahibi E-postası');
    const trialDays = typeof raw.trialDays === 'number' &&
        Number.isFinite(raw.trialDays) &&
        raw.trialDays >= 3 &&
        raw.trialDays <= 90
        ? Math.round(raw.trialDays)
        : 14;
    const maxStudents = typeof raw.maxStudents === 'number' &&
        Number.isFinite(raw.maxStudents) &&
        raw.maxStudents >= 5 &&
        raw.maxStudents <= 10000
        ? Math.round(raw.maxStudents)
        : 100;
    // Kurum sahibi hesabı sistemde kayıtlıysa pre-transaction çöz
    let resolvedOwnerUid = null;
    let ownerUserDoc = null;
    const userQuerySnap = await firebase_admin_js_1.db
        .collection('users')
        .where('email', '==', ownerEmail)
        .limit(1)
        .get();
    if (!userQuerySnap.empty) {
        const userSnap = userQuerySnap.docs[0];
        ownerUserDoc = (userSnap.data() ?? {});
        resolvedOwnerUid =
            typeof ownerUserDoc.uid === 'string' && ownerUserDoc.uid.trim()
                ? ownerUserDoc.uid.trim()
                : userSnap.id;
    }
    else {
        try {
            const authUser = await (0, auth_1.getAuth)(firebase_admin_js_1.adminApp).getUserByEmail(ownerEmail);
            if (authUser?.uid) {
                resolvedOwnerUid = authUser.uid;
            }
        }
        catch {
            // Kullanıcı henüz kayıtlı değilse üyelik kaydı olmadan trial kurum açılır
        }
    }
    const leadRef = firebase_admin_js_1.db.collection('crm_leads').doc(leadId);
    return firebase_admin_js_1.db.runTransaction(async (tx) => {
        const leadSnap = await tx.get(leadRef);
        if (!leadSnap.exists) {
            throw new https_1.HttpsError('not-found', 'CRM aday kaydı bulunamadı.');
        }
        const leadData = (leadSnap.data() ?? {});
        if (leadData.isDeleted === true) {
            throw new https_1.HttpsError('failed-precondition', 'Silinmiş CRM aday kaydı kuruma dönüştürülemez.');
        }
        const existingCustom = leadData.customFields && typeof leadData.customFields === 'object'
            ? leadData.customFields
            : {};
        const alreadyConvertedOrgId = (typeof leadData.orgId === 'string' && leadData.orgId.trim()) ||
            (typeof existingCustom.convertedOrgId === 'string' &&
                existingCustom.convertedOrgId.trim());
        if (alreadyConvertedOrgId ||
            leadData.stageId === 'won' ||
            leadData.status === 'won') {
            throw new https_1.HttpsError('already-exists', 'LEAD_ALREADY_CONVERTED: Bu aday zaten bir kuruma dönüştürülmüş.');
        }
        const resolvedOrgName = sanitizeOptionalText(raw.orgName, 160) ??
            sanitizeOptionalText(existingCustom.organizationName, 160) ??
            sanitizeOptionalText(leadData.gradeOrOrgInfo, 160) ??
            `${String(leadData.firstName ?? 'Yeni')} Kurumu`;
        const resolvedOrgType = normalizeOrgTypeForCreation(raw.orgType ?? existingCustom.orgType ?? 'institution');
        const resolvedCity = sanitizeOptionalText(raw.city, 80) ??
            sanitizeOptionalText(leadData.city, 80) ??
            'İstanbul';
        const resolvedDistrict = sanitizeOptionalText(raw.district, 80) ??
            sanitizeOptionalText(existingCustom.district, 80);
        const nowTs = firebase_admin_js_1.Timestamp.now();
        const trialEndsTs = (0, link_guards_js_1.addDaysToTimestamp)(nowTs, trialDays);
        const orgRef = firebase_admin_js_1.db.collection('organizations').doc();
        const subRef = firebase_admin_js_1.db.collection('subscriptions').doc();
        const slug = `${slugifyTurkishText(resolvedOrgName)}-${orgRef.id.slice(0, 5).toLowerCase()}`;
        const defaultModules = {
            coaching: resolvedOrgType === 'institution',
            courses: resolvedOrgType === 'institution',
            library: resolvedOrgType === 'library',
            store: resolvedOrgType === 'bookstore' || resolvedOrgType === 'publisher',
            turnstile: resolvedOrgType === 'institution' || resolvedOrgType === 'library',
            aiAssistant: resolvedOrgType === 'institution',
        };
        const enabledModules = {
            coaching: raw.enabledModules?.coaching ?? defaultModules.coaching,
            courses: raw.enabledModules?.courses ?? defaultModules.courses,
            library: raw.enabledModules?.library ?? defaultModules.library,
            store: raw.enabledModules?.store ?? defaultModules.store,
            turnstile: raw.enabledModules?.turnstile ?? defaultModules.turnstile,
            aiAssistant: raw.enabledModules?.aiAssistant ?? defaultModules.aiAssistant,
        };
        const orgPayload = {
            id: orgRef.id,
            slug,
            name: resolvedOrgName,
            orgType: resolvedOrgType,
            status: 'trial',
            ownerUserId: resolvedOwnerUid ?? '',
            parentOrgId: null,
            city: resolvedCity,
            district: resolvedDistrict,
            geoLat: null,
            geoLng: null,
            isDiscoverable: false,
            shipsNationwide: resolvedOrgType === 'bookstore' || resolvedOrgType === 'publisher',
            antiPoachingEnabled: resolvedOrgType === 'institution',
            branding: {
                logoUrl: null,
                primaryColor: null,
                accentColor: null,
            },
            contact: {
                email: ownerEmail,
                phone: typeof leadData.phone === 'string' ? leadData.phone : null,
                website: null,
                address: resolvedDistrict ? `${resolvedDistrict}, ${resolvedCity}` : resolvedCity,
            },
            enabledModules,
            license: {
                planId: 'b2b_trial',
                maxStudents,
                activeStudentCount: 0,
                maxProducts: resolvedOrgType === 'bookstore' || resolvedOrgType === 'publisher' ? 250 : 50,
                maxSeats: resolvedOrgType === 'library' ? 120 : 0,
                aiMonthlyQuota: enabledModules.aiAssistant ? 500 : 0,
                expiresAt: trialEndsTs,
            },
            financialConfig: {
                commissionRatePercent: 10,
                payoutHoldDays: 7,
                iban: null,
                taxOffice: null,
                taxNumber: null,
            },
            createdAt: nowTs,
            updatedAt: nowTs,
            isDeleted: false,
            deletedAt: null,
            deletedBy: null,
        };
        tx.set(orgRef, orgPayload);
        tx.set(subRef, {
            id: subRef.id,
            subscriberType: 'organization',
            billingType: 'monthly_quota',
            userId: null,
            orgId: orgRef.id,
            planCode: 'b2b_trial',
            status: 'active',
            activeStudentQuota: maxStudents,
            productQuota: orgPayload.license.maxProducts,
            seatQuota: orgPayload.license.maxSeats,
            aiQuestionQuota: orgPayload.license.aiMonthlyQuota,
            aiQuestionUsed: 0,
            autoRenew: false,
            startsAt: nowTs,
            endsAt: trialEndsTs,
            createdAt: nowTs,
            updatedAt: nowTs,
        });
        let membershipCreated = false;
        if (resolvedOwnerUid) {
            const ownerRole = mapOrgTypeToOwnerRole(resolvedOrgType);
            const membershipId = `${orgRef.id}_${resolvedOwnerUid}`;
            const memRef = firebase_admin_js_1.db.collection('memberships').doc(membershipId);
            const ownerFirst = (typeof ownerUserDoc?.firstName === 'string' && ownerUserDoc.firstName) ||
                sanitizeOptionalText(raw.ownerFullName, 80) ||
                String(leadData.firstName ?? 'Yetkili');
            const ownerLast = (typeof ownerUserDoc?.lastName === 'string' && ownerUserDoc.lastName) ||
                String(leadData.lastName ?? '-');
            tx.set(memRef, {
                id: membershipId,
                orgId: orgRef.id,
                orgType: resolvedOrgType,
                userId: resolvedOwnerUid,
                roleId: ownerRole,
                secondaryRoleIds: [],
                branchId: null,
                classId: null,
                permissionOverrides: { grant: [], revoke: [] },
                status: 'active',
                isDemo: Boolean(ownerUserDoc?.isDemo),
                expiresAt: null,
                userSnapshot: {
                    uid: resolvedOwnerUid,
                    firstName: ownerFirst,
                    lastName: ownerLast,
                    fullName: `${ownerFirst} ${ownerLast}`.trim(),
                    email: ownerEmail,
                    phone: typeof ownerUserDoc?.phone === 'string'
                        ? ownerUserDoc.phone
                        : typeof leadData.phone === 'string'
                            ? leadData.phone
                            : null,
                    avatarUrl: typeof ownerUserDoc?.avatarUrl === 'string'
                        ? ownerUserDoc.avatarUrl
                        : null,
                    city: typeof ownerUserDoc?.city === 'string'
                        ? ownerUserDoc.city
                        : resolvedCity,
                },
                orgSnapshot: {
                    id: orgRef.id,
                    name: resolvedOrgName,
                    slug,
                    orgType: resolvedOrgType,
                    logoUrl: null,
                    city: resolvedCity,
                },
                joinedAt: nowTs,
                updatedAt: nowTs,
                isDeleted: false,
                deletedAt: null,
                deletedBy: null,
            });
            membershipCreated = true;
        }
        tx.update(leadRef, {
            orgId: orgRef.id,
            stageId: 'won',
            status: 'won',
            lastContactedAt: nowTs,
            updatedAt: nowTs,
            customFields: {
                ...existingCustom,
                convertedOrgId: orgRef.id,
                convertedSlug: slug,
                convertedAtIso: nowTs.toDate().toISOString(),
                convertedBy: actorUid,
                ownerEmail,
            },
        });
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        tx.set(auditRef, {
            id: auditRef.id,
            orgId: orgRef.id,
            performedBy: actorUid,
            actionType: 'create',
            targetCollection: 'organizations',
            targetDocId: orgRef.id,
            changesDiff: {
                convertedFromLeadId: leadId,
                orgType: resolvedOrgType,
                ownerEmail,
                membershipCreated,
            },
            createdAt: nowTs,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        });
        return {
            orgId: orgRef.id,
            slug,
            orgType: resolvedOrgType,
            membershipCreated,
            ownerUid: resolvedOwnerUid,
            subscriptionId: subRef.id,
        };
    });
});
exports.updateCareerApplicationStatus = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    const { actorUid } = await (0, staff_permissions_js_1.assertStaffPermission)(firebase_admin_js_1.db, request.auth.uid, request.auth.token, 'hr.manage_applications');
    const raw = (request.data ?? {});
    const applicationId = (0, link_guards_js_1.assertValidSegment)(raw.applicationId, 'applicationId', true);
    const nextStatus = raw.nextStatus === 'reviewing' ||
        raw.nextStatus === 'interview' ||
        raw.nextStatus === 'approved' ||
        raw.nextStatus === 'rejected' ||
        raw.nextStatus === 'archived'
        ? raw.nextStatus
        : null;
    if (!nextStatus) {
        throw new https_1.HttpsError('invalid-argument', 'Geçerli bir hedef başvuru durumu seçiniz.');
    }
    const reviewerNotes = sanitizeOptionalText(raw.reviewerNotes, 2000);
    let interviewScore = undefined;
    if (raw.interviewScore !== undefined) {
        if (raw.interviewScore === null) {
            interviewScore = null;
        }
        else if (typeof raw.interviewScore === 'number' &&
            Number.isFinite(raw.interviewScore) &&
            raw.interviewScore >= 0 &&
            raw.interviewScore <= 100) {
            interviewScore = Math.round(raw.interviewScore);
        }
        else {
            throw new https_1.HttpsError('invalid-argument', 'Mülakat puanı 0 ile 100 arasında olmalıdır.');
        }
    }
    const appRef = firebase_admin_js_1.db.collection('hr_applications').doc(applicationId);
    return firebase_admin_js_1.db.runTransaction(async (tx) => {
        const snap = await tx.get(appRef);
        if (!snap.exists) {
            throw new https_1.HttpsError('not-found', 'İK başvuru kaydı bulunamadı.');
        }
        const data = (snap.data() ?? {});
        if (data.isDeleted === true) {
            throw new https_1.HttpsError('failed-precondition', 'Silinmiş başvuru kaydı güncellenemez.');
        }
        const previousStatus = String(data.status ?? 'submitted');
        const allowedNext = HR_ALLOWED_TRANSITIONS[previousStatus];
        if (!allowedNext || !allowedNext.has(nextStatus)) {
            throw new https_1.HttpsError('failed-precondition', `INVALID_STATUS_TRANSITION: "${previousStatus}" durumundan "${nextStatus}" durumuna geçiş yapılamaz.`);
        }
        const nowTs = firebase_admin_js_1.Timestamp.now();
        const updatePayload = {
            status: nextStatus,
            reviewedBy: actorUid,
            reviewedAt: nowTs,
            updatedAt: nowTs,
        };
        if (reviewerNotes !== null) {
            updatePayload.reviewerNotes = reviewerNotes;
        }
        if (interviewScore !== undefined) {
            updatePayload.interviewScore = interviewScore;
        }
        tx.update(appRef, updatePayload);
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        tx.set(auditRef, {
            id: auditRef.id,
            orgId: null,
            performedBy: actorUid,
            actionType: 'status_change',
            targetCollection: 'hr_applications',
            targetDocId: applicationId,
            changesDiff: {
                previousStatus,
                status: nextStatus,
                interviewScore: interviewScore ?? data.interviewScore ?? null,
            },
            createdAt: nowTs,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        });
        const applicantUid = typeof data.applicantUserId === 'string' && data.applicantUserId.trim()
            ? data.applicantUserId.trim()
            : null;
        if (applicantUid) {
            const notifRef = firebase_admin_js_1.db.collection('notifications').doc();
            tx.set(notifRef, {
                id: notifRef.id,
                userId: applicantUid,
                orgId: null,
                notifType: 'hr_application_status',
                title: 'Kariyer Başvuru Durumunuz Güncellendi',
                message: `Başvurunuz "${nextStatus}" aşamasına alındı.`,
                actionLink: null,
                isRead: false,
                createdAt: nowTs,
                expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(90),
            });
        }
        return {
            applicationId,
            previousStatus,
            status: nextStatus,
            reviewedAtIso: nowTs.toDate().toISOString(),
        };
    });
});
//# sourceMappingURL=crm-hr.functions.js.map