"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runSubscriptionRemindersNow = exports.executeSubscriptionReminders = void 0;
exports.runSubscriptionRemindersCore = runSubscriptionRemindersCore;
const https_1 = require("firebase-functions/v2/https");
const scheduler_1 = require("firebase-functions/v2/scheduler");
const channel_adapters_js_1 = require("../comms/channel-adapters.js");
const comms_utils_js_1 = require("../comms/comms-utils.js");
const server_secrets_js_1 = require("../config/server-secrets.js");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const pricing_engine_js_1 = require("./pricing-engine.js");
const subscriptions_lifecycle_functions_js_1 = require("./subscriptions-lifecycle.functions.js");
const REGION = 'europe-west1';
const DAY_MS = 24 * 60 * 60 * 1000;
function getTodayIstanbulIso(nowMs = Date.now()) {
    const istanbulDate = new Date(nowMs + 3 * 60 * 60 * 1000);
    return istanbulDate.toISOString().slice(0, 10);
}
async function runSubscriptionRemindersCore(database) {
    const nowMs = Date.now();
    const dateKey = getTodayIstanbulIso(nowMs);
    const notifSettingsSnap = await database
        .collection('system_settings')
        .doc('notifications')
        .get();
    const notifCfg = (notifSettingsSnap.data()?.config ?? notifSettingsSnap.data() ?? {});
    if (notifCfg.subscriptionReminderEnabled === false) {
        return {
            dateKey,
            scannedStudents: 0,
            coachAlertsSent: 0,
            parentWhatsAppSent: 0,
            studentInAppSent: 0,
            skippedDisabled: true,
        };
    }
    const [globalPolicy, featureCatalog] = await Promise.all([
        (0, subscriptions_lifecycle_functions_js_1.loadGlobalFinancialPolicy)(database),
        (0, subscriptions_lifecycle_functions_js_1.loadFeatureCatalog)(database),
    ]);
    const daysBefore = typeof notifCfg.subscriptionDaysBefore === 'number' &&
        notifCfg.subscriptionDaysBefore > 0
        ? Math.floor(notifCfg.subscriptionDaysBefore)
        : globalPolicy.subscriptionDaysBeforeReminder;
    const activeStudentsSnap = await database
        .collection('users')
        .where('subscriptionStatus', 'in', ['active', 'trial'])
        .where('isDeleted', '==', false)
        .limit(500)
        .get();
    const coachAggregates = new Map();
    const coachCache = new Map();
    const getCoachContext = async (coachId) => {
        const cached = coachCache.get(coachId);
        if (cached)
            return cached;
        const [uSnap, wSnap, pSnap] = await Promise.all([
            database.collection('users').doc(coachId).get(),
            database.collection('wallets').doc(coachId).get(),
            database.collection('provider_profiles').doc(coachId).get(),
        ]);
        const entry = {
            userData: (uSnap.data() ?? {}),
            walletData: wSnap.exists ? wSnap.data() : undefined,
            providerData: pSnap.exists ? pSnap.data() : undefined,
        };
        coachCache.set(coachId, entry);
        return entry;
    };
    let coachAlertsSent = 0;
    let parentWhatsAppSent = 0;
    let studentInAppSent = 0;
    let scannedStudents = 0;
    for (const sDoc of activeStudentsSnap.docs) {
        const sData = sDoc.data() ?? {};
        if (typeof sData.activeCoachOrgId === 'string' && sData.activeCoachOrgId.trim()) {
            continue;
        }
        const coachId = typeof sData.activeCoachId === 'string' && sData.activeCoachId.trim()
            ? sData.activeCoachId.trim()
            : null;
        if (!coachId)
            continue;
        const endMs = sData.subscriptionEndDate &&
            typeof sData.subscriptionEndDate.toMillis === 'function'
            ? sData.subscriptionEndDate.toMillis()
            : null;
        if (endMs === null || endMs <= nowMs)
            continue;
        scannedStudents += 1;
        const daysRemaining = Math.ceil((endMs - nowMs) / DAY_MS);
        if (daysRemaining > daysBefore)
            continue;
        const coachCtx = await getCoachContext(coachId);
        const coachPackages = (0, subscriptions_lifecycle_functions_js_1.resolveCoachPackagesFromDocs)({
            providerData: coachCtx.providerData,
            globalPolicy,
            featureCatalog,
        });
        const targetPkgId = String(sData.subscriptionPackageId ?? sData.subscriptionPlan ?? 'bronze');
        const pkg = coachPackages.find((p) => p.id === targetPkgId) ??
            coachPackages.find((p) => p.templateKey === targetPkgId) ??
            coachPackages[0];
        const overrides = (0, subscriptions_lifecycle_functions_js_1.extractCoachOverrides)(coachCtx.userData);
        const { rate, minSystemDeduction } = (0, pricing_engine_js_1.resolveEffectiveDeductionParams)({
            templateKey: pkg.templateKey,
            customMinDeduction: pkg.minSystemDeduction,
            globalPolicy,
            coachOverrides: overrides,
        });
        const specialDiscounts = (sData.specialDiscounts ?? {});
        const rawDiscount = typeof specialDiscounts[pkg.id] === 'number'
            ? specialDiscounts[pkg.id]
            : typeof specialDiscounts[pkg.templateKey] === 'number'
                ? specialDiscounts[pkg.templateKey]
                : 0;
        const pricing = (0, pricing_engine_js_1.calculateStudentPackagePricing)({
            coachOriginalPrice: pkg.listPrice,
            studentSpecialDiscountPercent: rawDiscount,
            systemDeductionRate: rate,
            minSystemDeduction,
            discountPayer: globalPolicy.discountPayer,
        });
        // Katman 1: Koçun önümüzdeki 5 gün içindeki otomatik yenileme toplam kesintisi
        if (sData.isTrial !== true && sData.autoRenew !== false) {
            const prev = coachAggregates.get(coachId) ?? {
                upcomingDeductionTotal: 0,
                studentCount: 0,
            };
            coachAggregates.set(coachId, {
                upcomingDeductionTotal: prev.upcomingDeductionTotal + pricing.totalCoachDeduction,
                studentCount: prev.studentCount + 1,
            });
        }
        // Katman 2: Öğrenci bakiyesi yetersizse öğrenciye + KVKK onaylı veliye hatırlatma
        const studentBalance = Math.max(0, Number(sData.walletBalance ?? 0) || 0);
        if (studentBalance < pricing.finalStudentPrice) {
            const studentName = `${String(sData.firstName ?? '')} ${String(sData.lastName ?? '')}`.trim() ||
                'Öğrencimiz';
            // Son 3 gün içinde öğrenciye uygulama içi bildirim
            if (daysRemaining <= 3) {
                const studentLogId = `student_renewal_${sDoc.id}_${dateKey}`;
                const studentLogRef = database.collection('daily_notification_logs').doc(studentLogId);
                const existingLog = await studentLogRef.get();
                if (!existingLog.exists) {
                    const nowTs = firebase_admin_js_1.Timestamp.now();
                    const batch = database.batch();
                    batch.set(studentLogRef, {
                        id: studentLogId,
                        category: 'student_renewal_in_app',
                        targetUserId: sDoc.id,
                        dateKey,
                        createdAt: nowTs,
                        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(30),
                    });
                    const nRef = database.collection('notifications').doc();
                    batch.set(nRef, {
                        id: nRef.id,
                        userId: sDoc.id,
                        orgId: null,
                        notifType: 'subscription_renewal_reminder',
                        title: 'Abonelik Yenileme Hatırlatması',
                        body: `${pkg.name} paketinizin yenilenmesine ${daysRemaining} gün kaldı. Yenileme için ${pricing.finalStudentPrice} TL gerekiyor (mevcut cüzdan: ${studentBalance} TL).`,
                        actionUrl: '/ogrenci/abonelikler',
                        isRead: false,
                        createdAt: nowTs,
                        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(90),
                    });
                    await batch.commit();
                    studentInAppSent += 1;
                }
            }
            // 5. gün ve son gün (<= 1) KVKK açık rızalı veliye WhatsApp uyarısı
            if (daysRemaining === daysBefore || daysRemaining <= 1) {
                const parentLogId = `parent_renewal_${sDoc.id}_${dateKey}`;
                const parentLogRef = database.collection('daily_notification_logs').doc(parentLogId);
                const existingParentLog = await parentLogRef.get();
                if (!existingParentLog.exists) {
                    const familySnap = await database
                        .collection('family_links')
                        .where('studentUserId', '==', sDoc.id)
                        .where('status', '==', 'active')
                        .where('isDeleted', '==', false)
                        .limit(3)
                        .get();
                    const consentedParentLink = familySnap.docs.find((fDoc) => {
                        const fData = fDoc.data();
                        return fData?.kvkkConsent?.accepted === true;
                    });
                    if (consentedParentLink) {
                        const parentUid = String(consentedParentLink.data().parentUserId ?? '');
                        const parentUserSnap = parentUid
                            ? await database.collection('users').doc(parentUid).get()
                            : null;
                        const parentPhone = typeof parentUserSnap?.data()?.phone === 'string'
                            ? parentUserSnap.data()?.phone
                            : '';
                        if (parentPhone) {
                            const waResult = await (0, channel_adapters_js_1.sendWhatsAppMessage)({
                                provider: 'twilio',
                                toPhoneRaw: parentPhone,
                                bodyText: `FocusON Akademi Bilgilendirme: ${studentName} için ${pkg.name} abonelik yenilemesine ${daysRemaining} gün kaldı. Yenileme tutarı ${pricing.finalStudentPrice} TL, mevcut cüzdan bakiyesi ${studentBalance} TL'dir. Kesintisiz devam için koçunuzla iletişime geçebilirsiniz.`,
                            });
                            const commLogId = `wa_sub_parent_${parentLogId}`;
                            await database.collection('communication_logs').doc(commLogId).set({
                                id: commLogId,
                                orgId: null,
                                userId: parentUid,
                                channel: 'whatsapp',
                                direction: 'outbound',
                                recipient: (0, comms_utils_js_1.maskRecipientForLog)('whatsapp', parentPhone),
                                templateName: 'parent_renewal_whatsapp',
                                providerMessageId: waResult.providerMessageId ?? null,
                                deliveryStatus: waResult.status,
                                payloadSummary: {
                                    eventType: 'parent_renewal_whatsapp',
                                    studentId: sDoc.id,
                                    deliveryMode: waResult.deliveryMode,
                                },
                                createdAt: firebase_admin_js_1.Timestamp.now(),
                                expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(60),
                            });
                            if (waResult.ok) {
                                await parentLogRef.set({
                                    id: parentLogId,
                                    category: 'parent_renewal_whatsapp',
                                    targetUserId: parentUid,
                                    studentId: sDoc.id,
                                    dateKey,
                                    deliveryMode: waResult.deliveryMode,
                                    providerMessageId: waResult.providerMessageId,
                                    createdAt: firebase_admin_js_1.Timestamp.now(),
                                    expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(30),
                                });
                                parentWhatsAppSent += 1;
                            }
                        }
                    }
                }
            }
        }
    }
    // Katman 1 Koç Toplu Sistem Bakiyesi Uyarısı
    for (const [coachId, agg] of coachAggregates.entries()) {
        const coachCtx = await getCoachContext(coachId);
        const balances = (0, subscriptions_lifecycle_functions_js_1.readCoachBalances)(coachCtx.walletData, coachCtx.userData);
        if (balances.totalSystemBalance >= agg.upcomingDeductionTotal) {
            continue;
        }
        const coachLogId = `coach_upcoming_${coachId}_${dateKey}`;
        const coachLogRef = database.collection('daily_notification_logs').doc(coachLogId);
        const existingCoachLog = await coachLogRef.get();
        if (existingCoachLog.exists) {
            continue;
        }
        const deficit = Math.ceil(agg.upcomingDeductionTotal - balances.totalSystemBalance);
        const nowTs = firebase_admin_js_1.Timestamp.now();
        const coachPhone = typeof coachCtx.userData.phone === 'string' ? coachCtx.userData.phone : '';
        let waStatus = 'skipped_no_phone';
        if (coachPhone) {
            const waRes = await (0, channel_adapters_js_1.sendWhatsAppMessage)({
                provider: 'twilio',
                toPhoneRaw: coachPhone,
                bodyText: `FocusON Akademi Koç Uyarısı: Önümüzdeki ${daysBefore} günde ${agg.studentCount} öğrencinizin otomatik yenilemesi için toplam ${agg.upcomingDeductionTotal} TL sistem bakiyesi gerekiyor. Mevcut bakiyeniz: ${balances.totalSystemBalance} TL (Eksik: ${deficit} TL).`,
            });
            waStatus = waRes.status;
            const coachCommLogId = `wa_sub_coach_${coachLogId}`;
            await database.collection('communication_logs').doc(coachCommLogId).set({
                id: coachCommLogId,
                orgId: null,
                userId: coachId,
                channel: 'whatsapp',
                direction: 'outbound',
                recipient: (0, comms_utils_js_1.maskRecipientForLog)('whatsapp', coachPhone),
                templateName: 'coach_upcoming_balance',
                providerMessageId: waRes.providerMessageId ?? null,
                deliveryStatus: waRes.status,
                payloadSummary: {
                    eventType: 'coach_upcoming_balance',
                    deliveryMode: waRes.deliveryMode,
                },
                createdAt: nowTs,
                expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(60),
            });
        }
        const batch = database.batch();
        batch.set(coachLogRef, {
            id: coachLogId,
            category: 'coach_upcoming_balance',
            targetUserId: coachId,
            dateKey,
            requiredAmount: agg.upcomingDeductionTotal,
            currentBalance: balances.totalSystemBalance,
            whatsappStatus: waStatus,
            createdAt: nowTs,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(30),
        });
        const nRef = database.collection('notifications').doc();
        batch.set(nRef, {
            id: nRef.id,
            userId: coachId,
            orgId: null,
            notifType: 'coach_upcoming_renewal_deficit',
            title: 'Yaklaşan Yenilemeler İçin Sistem Bakiyesi Uyarısı',
            body: `Önümüzdeki ${daysBefore} günde ${agg.studentCount} öğrencinizin yenilemesi için ${agg.upcomingDeductionTotal} TL gerekiyor (mevcut: ${balances.totalSystemBalance} TL, eksik: ${deficit} TL).`,
            actionUrl: '/koc/cuzdan-kazanc',
            isRead: false,
            createdAt: nowTs,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(90),
        });
        await batch.commit();
        coachAlertsSent += 1;
    }
    return {
        dateKey,
        scannedStudents,
        coachAlertsSent,
        parentWhatsAppSent,
        studentInAppSent,
        skippedDisabled: false,
    };
}
exports.executeSubscriptionReminders = (0, scheduler_1.onSchedule)({
    schedule: '0 19 * * *',
    timeZone: 'Europe/Istanbul',
    region: REGION,
    secrets: server_secrets_js_1.TWILIO_SECRETS,
}, async () => {
    await runSubscriptionRemindersCore(firebase_admin_js_1.db);
});
exports.runSubscriptionRemindersNow = (0, https_1.onCall)({ region: REGION, cors: true, secrets: server_secrets_js_1.TWILIO_SECRETS }, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    if (!(0, subscriptions_lifecycle_functions_js_1.isAdminAuthToken)(request.auth.token)) {
        throw new https_1.HttpsError('permission-denied', 'Hatırlatma işini manuel tetiklemek için yönetici yetkisi gereklidir.');
    }
    return runSubscriptionRemindersCore(firebase_admin_js_1.db);
});
//# sourceMappingURL=subscription-reminders.cron.js.map