"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getServerSecretsStatus = exports.getSystemGoLiveReadiness = exports.systemHealthPing = void 0;
// FILE: functions/src/system/health-check.functions.ts
const https_1 = require("firebase-functions/v2/https");
const server_secrets_js_1 = require("../config/server-secrets.js");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const REGION = 'europe-west1';
function summarizeSecretGroup(flags) {
    const configuredCount = flags.filter(Boolean).length;
    return {
        configured: configuredCount === flags.length && flags.length > 0,
        configuredCount,
        requiredCount: flags.length,
    };
}
/**
 * Harici uptime monitörleri için sıfır veritabanı maliyetli hafif HTTP GET sağlık ucu.
 */
exports.systemHealthPing = (0, https_1.onRequest)({
    region: REGION,
    cors: true,
    timeoutSeconds: 10,
    memory: '128MiB',
}, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.status(405).json({ ok: false, error: 'method_not_allowed' });
        return;
    }
    if (req.method === 'HEAD') {
        res.status(200).end();
        return;
    }
    res.status(200).json({
        ok: true,
        service: 'focuson-api',
        region: REGION,
        timestampIso: new Date().toISOString(),
    });
});
/**
 * Süper Admin tarafından tek tıkla çalıştırılan Canlıya Geçiş (Go-Live) Hazırlık Denetimi.
 * Yalnızca boolean Secret envanteri ve çekirdek veri count() agregasyonlarını döndürür.
 */
exports.getSystemGoLiveReadiness = (0, https_1.onCall)({
    region: REGION,
    cors: true,
    timeoutSeconds: 30,
}, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Bu denetimi çalıştırmak için oturum açmalısınız.');
    }
    const token = request.auth.token;
    if (token.isSuperAdmin !== true) {
        throw new https_1.HttpsError('permission-denied', 'Canlıya geçiş hazırlık denetimi yalnızca Süper Admin yetkisiyle çalıştırılabilir.');
    }
    const isEmulator = process.env.FUNCTIONS_EMULATOR === 'true';
    const secrets = {
        gemini: summarizeSecretGroup([(0, server_secrets_js_1.hasServerSecret)('GEMINI_API_KEY')]),
        paytr: summarizeSecretGroup([
            (0, server_secrets_js_1.hasServerSecret)('PAYTR_MERCHANT_ID'),
            (0, server_secrets_js_1.hasServerSecret)('PAYTR_MERCHANT_KEY'),
            (0, server_secrets_js_1.hasServerSecret)('PAYTR_MERCHANT_SALT'),
        ]),
        twilioWhatsApp: summarizeSecretGroup([
            (0, server_secrets_js_1.hasServerSecret)('TWILIO_ACCOUNT_SID'),
            (0, server_secrets_js_1.hasServerSecret)('TWILIO_AUTH_TOKEN'),
            (0, server_secrets_js_1.hasServerSecret)('TWILIO_WHATSAPP_FROM'),
        ]),
        firebaseNativeMail: {
            configured: true,
            mode: 'firebase_auth_and_trigger_email',
        },
    };
    const [settingsAgg, levelsAgg, subjectsAgg, topicsAgg, rolesAgg, catalogAgg,] = await Promise.all([
        firebase_admin_js_1.db.collection('system_settings').count().get(),
        firebase_admin_js_1.db
            .collection('curriculum_levels')
            .where('isDeleted', '==', false)
            .where('isActive', '==', true)
            .count()
            .get(),
        firebase_admin_js_1.db
            .collection('curriculum_subjects')
            .where('isDeleted', '==', false)
            .where('isActive', '==', true)
            .count()
            .get(),
        firebase_admin_js_1.db
            .collection('curriculum_topics')
            .where('isDeleted', '==', false)
            .where('isActive', '==', true)
            .count()
            .get(),
        firebase_admin_js_1.db
            .collection('rbac_roles')
            .where('isDeleted', '==', false)
            .where('isActive', '==', true)
            .count()
            .get(),
        firebase_admin_js_1.db
            .collection('resources_catalog')
            .where('isDeleted', '==', false)
            .where('approvalStatus', '==', 'approved')
            .count()
            .get(),
    ]);
    const coreData = {
        systemSettingsCount: settingsAgg.data().count,
        curriculumLevelsCount: levelsAgg.data().count,
        curriculumSubjectsCount: subjectsAgg.data().count,
        curriculumTopicsCount: topicsAgg.data().count,
        activeRolesCount: rolesAgg.data().count,
        approvedCatalogCount: catalogAgg.data().count,
    };
    const blockingCodes = [];
    const warningCodes = [];
    if (coreData.systemSettingsCount === 0) {
        blockingCodes.push('MISSING_SYSTEM_SETTINGS');
    }
    if (coreData.activeRolesCount === 0) {
        blockingCodes.push('MISSING_ACTIVE_ROLES');
    }
    if (coreData.curriculumLevelsCount === 0 ||
        coreData.curriculumSubjectsCount === 0 ||
        coreData.curriculumTopicsCount === 0) {
        blockingCodes.push('EMPTY_CURRICULUM');
    }
    if (isEmulator) {
        warningCodes.push('RUNNING_IN_EMULATOR');
    }
    if (!secrets.gemini.configured) {
        warningCodes.push('MISSING_GEMINI_SECRET');
    }
    if (!secrets.paytr.configured) {
        warningCodes.push('NO_PAYMENT_GATEWAY_CONFIGURED');
    }
    if (!secrets.twilioWhatsApp.configured) {
        warningCodes.push('NO_WHATSAPP_PROVIDER_CONFIGURED');
    }
    if (coreData.approvedCatalogCount === 0) {
        warningCodes.push('EMPTY_APPROVED_CATALOG');
    }
    const overallStatus = blockingCodes.length > 0
        ? 'blocked'
        : warningCodes.length > 0
            ? 'warnings'
            : 'ready';
    const actionCodes = [...blockingCodes, ...warningCodes];
    const checkedAtIso = new Date().toISOString();
    await firebase_admin_js_1.db.collection('audit_logs').add({
        orgId: null,
        performedBy: request.auth.uid,
        actionType: 'system_readiness_check',
        targetCollection: 'system_settings',
        targetDocId: 'go_live_readiness',
        changesDiff: {
            overallStatus: { from: null, to: overallStatus },
            isEmulator: { from: null, to: isEmulator },
            actionCodes: { from: null, to: actionCodes },
            coreData: { from: null, to: coreData },
            secretsConfigured: {
                from: null,
                to: {
                    gemini: secrets.gemini.configured,
                    paytr: secrets.paytr.configured,
                    twilioWhatsApp: secrets.twilioWhatsApp.configured,
                    firebaseNativeMail: secrets.firebaseNativeMail.configured,
                },
            },
        },
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
    });
    return {
        checkedAtIso,
        region: REGION,
        isEmulator,
        overallStatus,
        secrets,
        coreData,
        actionCodes,
    };
});
/**
 * HQ / Süper Admin yetkisiyle sunucu tarafındaki gizli anahtarların yapılandırma durumunu
 * (hiçbir gizli değer sızdırmadan yalnızca boolean/sayaç olarak) döndürür.
 */
exports.getServerSecretsStatus = (0, https_1.onCall)({
    region: REGION,
    cors: true,
    timeoutSeconds: 15,
    memory: '128MiB',
}, async (request) => {
    if (!request.auth?.uid) {
        throw new https_1.HttpsError('unauthenticated', 'Gizli anahtar durumunu görüntülemek için oturum açmalısınız.');
    }
    const token = (request.auth.token ?? {});
    const email = typeof token.email === 'string' ? token.email.toLowerCase() : '';
    const bootstrapAdminEmail = (process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL?.trim().toLowerCase() ?? '');
    const tokenRole = typeof token.role === 'string'
        ? token.role
        : typeof token.roleId === 'string'
            ? token.roleId
            : '';
    let isAllowed = token.isSuperAdmin === true ||
        token.isHqAdmin === true ||
        tokenRole === 'super_admin' ||
        tokenRole === 'hq_admin' ||
        (Boolean(bootstrapAdminEmail) && email === bootstrapAdminEmail);
    if (!isAllowed) {
        const userSnap = await firebase_admin_js_1.db.collection('users').doc(request.auth.uid).get();
        const userData = userSnap.data();
        const dbRole = typeof userData?.primaryRoleId === 'string'
            ? userData.primaryRoleId
            : typeof userData?.roleId === 'string'
                ? userData.roleId
                : '';
        isAllowed = dbRole === 'super_admin' || dbRole === 'hq_admin';
    }
    if (!isAllowed) {
        throw new https_1.HttpsError('permission-denied', 'Bu işlem için Genel Merkez yöneticisi yetkisi gereklidir.');
    }
    return {
        secrets: {
            gemini: summarizeSecretGroup([(0, server_secrets_js_1.hasServerSecret)('GEMINI_API_KEY')]),
            paytr: summarizeSecretGroup([
                (0, server_secrets_js_1.hasServerSecret)('PAYTR_MERCHANT_ID'),
                (0, server_secrets_js_1.hasServerSecret)('PAYTR_MERCHANT_KEY'),
                (0, server_secrets_js_1.hasServerSecret)('PAYTR_MERCHANT_SALT'),
            ]),
            twilioWhatsApp: summarizeSecretGroup([
                (0, server_secrets_js_1.hasServerSecret)('TWILIO_ACCOUNT_SID'),
                (0, server_secrets_js_1.hasServerSecret)('TWILIO_AUTH_TOKEN'),
                (0, server_secrets_js_1.hasServerSecret)('TWILIO_WHATSAPP_FROM'),
            ]),
            firebaseNativeMail: {
                configured: true,
                mode: 'firebase_auth_and_trigger_email',
            },
        },
    };
});
//# sourceMappingURL=health-check.functions.js.map