"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.handleWhatsAppStatusWebhook = exports.runCommsAutomationNow = exports.sendTestChannelNotification = exports.onTurnstileLogCreatedNotify = exports.onPeriodicReportWrittenNotify = exports.runUpcomingAppointmentReminders = exports.runDailyCoachingWalletExpiryReminders = void 0;
// FILE: functions/src/comms/automation-triggers.functions.ts
const firestore_1 = require("firebase-functions/v2/firestore");
const https_1 = require("firebase-functions/v2/https");
const scheduler_1 = require("firebase-functions/v2/scheduler");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const channel_adapters_js_1 = require("./channel-adapters.js");
const comms_utils_js_1 = require("./comms-utils.js");
const dispatch_service_js_1 = require("./dispatch.service.js");
const REGION = 'europe-west1';
const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;
const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;
async function assertHqOrSuperAdmin(uid) {
    const membershipSnap = await firebase_admin_js_1.db
        .collection('memberships')
        .where('userId', '==', uid)
        .where('status', '==', 'active')
        .where('isDeleted', '==', false)
        .limit(15)
        .get();
    const isAllowed = membershipSnap.docs.some((docSnap) => {
        const roleId = String(docSnap.data().roleId ?? '');
        return roleId === 'super_admin' || roleId === 'hq_admin';
    });
    if (!isAllowed) {
        throw new https_1.HttpsError('permission-denied', 'Bu iletişim yönetimi işlemi yalnızca Merkez Yönetici (HQ Admin) veya Süper Yönetici yetkisiyle çalıştırılabilir.');
    }
}
async function listVerifiedParentsForStudent(studentId) {
    const snap = await firebase_admin_js_1.db
        .collection('family_links')
        .where('studentUserId', '==', studentId)
        .where('status', '==', 'active')
        .where('isDeleted', '==', false)
        .limit(10)
        .get();
    return snap.docs
        .map((docSnap) => docSnap.data())
        .filter((data) => {
        const consent = data.kvkkConsent;
        return consent?.accepted === true && typeof data.parentUserId === 'string';
    })
        .map((data) => {
        const snapshot = data.studentSnapshot;
        return {
            parentUserId: String(data.parentUserId),
            studentName: snapshot?.fullName?.trim() || 'Öğrenciniz',
        };
    });
}
async function executeWalletExpiryScanner() {
    const policy = await (0, dispatch_service_js_1.loadCommsPolicy)(firebase_admin_js_1.db);
    if (!policy.automations.walletExpiryEnabled) {
        return { scanned: 0, dispatched: 0, skipped: 0 };
    }
    const nowMs = Date.now();
    const thresholdTs = firebase_admin_js_1.Timestamp.fromMillis(nowMs + THREE_DAYS_MS);
    const todayKey = (0, comms_utils_js_1.formatIstanbulDateIso)(nowMs);
    let scanned = 0;
    let dispatched = 0;
    let skipped = 0;
    // 1) Aktif olup bitişine <= 3 gün kalan bağımsız koçluk bağları
    const activeExpiringSnap = await firebase_admin_js_1.db
        .collection('student_provider_links')
        .where('providerRole', '==', 'coach')
        .where('contextType', '==', 'independent')
        .where('isDeleted', '==', false)
        .where('accessStatus', '==', 'active')
        .where('currentPeriodEnd', '<=', thresholdTs)
        .limit(100)
        .get();
    // 2) Ek süre (grace_period) aşamasındaki bağımsız koçluk bağları
    const graceSnap = await firebase_admin_js_1.db
        .collection('student_provider_links')
        .where('providerRole', '==', 'coach')
        .where('contextType', '==', 'independent')
        .where('isDeleted', '==', false)
        .where('accessStatus', '==', 'grace_period')
        .limit(100)
        .get();
    const seenIds = new Set();
    const candidates = [...activeExpiringSnap.docs, ...graceSnap.docs].filter((d) => {
        if (seenIds.has(d.id))
            return false;
        seenIds.add(d.id);
        return true;
    });
    for (const docSnap of candidates) {
        scanned += 1;
        const data = docSnap.data();
        const providerId = String(data.providerId ?? '').trim();
        if (!providerId) {
            skipped += 1;
            continue;
        }
        const periodEndTs = data.currentPeriodEnd;
        const periodEndMs = periodEndTs && typeof periodEndTs.toMillis === 'function'
            ? periodEndTs.toMillis()
            : nowMs;
        const daysLeft = Math.max(0, Math.ceil((periodEndMs - nowMs) / (24 * 60 * 60 * 1000)));
        const studentSnapshot = data.studentSnapshot;
        const result = await (0, dispatch_service_js_1.dispatchMultiChannelNotification)(firebase_admin_js_1.db, {
            recipientUid: providerId,
            eventType: 'wallet_expiring_soon',
            referenceId: `${docSnap.id}_${todayKey}`,
            orgId: data.orgId ?? null,
            channels: ['in_app', 'email', 'whatsapp', 'push'],
            actionLink: '/koc/cuzdan-finans',
            variables: {
                studentName: studentSnapshot?.fullName?.trim() || 'Öğrenciniz',
                daysLeft,
                periodEndDate: (0, comms_utils_js_1.formatIstanbulDateIso)(periodEndMs),
            },
        });
        const sentAny = result.outcomes.some((o) => o.status === 'sent' ||
            o.status === 'mock_sent' ||
            o.status === 'queued_firebase_mail');
        if (sentAny) {
            dispatched += 1;
        }
        else {
            skipped += 1;
        }
    }
    return { scanned, dispatched, skipped };
}
async function executeUpcomingAppointmentsScanner() {
    const policy = await (0, dispatch_service_js_1.loadCommsPolicy)(firebase_admin_js_1.db);
    if (!policy.automations.appointmentReminderEnabled) {
        return { scanned: 0, dispatched: 0, skipped: 0 };
    }
    const nowMs = Date.now();
    const windowStartMs = nowMs + 45 * 60 * 1000;
    const windowEndMs = nowMs + 95 * 60 * 1000;
    const todayIso = (0, comms_utils_js_1.formatIstanbulDateIso)(nowMs);
    const tomorrowIso = (0, comms_utils_js_1.formatIstanbulDateIso)(nowMs + 24 * 60 * 60 * 1000);
    const dateTargets = todayIso === tomorrowIso ? [todayIso] : [todayIso, tomorrowIso];
    let scanned = 0;
    let dispatched = 0;
    let skipped = 0;
    for (const dateIso of dateTargets) {
        const snap = await firebase_admin_js_1.db
            .collection('appointments')
            .where('status', '==', 'confirmed')
            .where('appointmentDate', '==', dateIso)
            .limit(100)
            .get();
        for (const docSnap of snap.docs) {
            const data = docSnap.data();
            const appointmentDate = String(data.appointmentDate ?? '');
            const startTime = String(data.startTime ?? '');
            const startsAtMs = (0, comms_utils_js_1.parseIstanbulDateTimeMs)(appointmentDate, startTime);
            if (startsAtMs === null || startsAtMs < windowStartMs || startsAtMs > windowEndMs) {
                continue;
            }
            scanned += 1;
            const studentId = String(data.studentId ?? '').trim();
            const providerId = String(data.providerId ?? '').trim();
            const orgId = data.orgId ?? null;
            let sentAnyForAppointment = false;
            if (studentId) {
                const res = await (0, dispatch_service_js_1.dispatchMultiChannelNotification)(firebase_admin_js_1.db, {
                    recipientUid: studentId,
                    eventType: 'appointment_reminder_1h',
                    referenceId: `${docSnap.id}_student`,
                    orgId,
                    channels: ['in_app', 'push', 'whatsapp'],
                    actionLink: '/ogrenci/randevularim',
                    variables: {
                        appointmentDate,
                        startTime,
                        counterpartName: 'Eğitmeniniz',
                    },
                });
                if (res.outcomes.some((o) => o.status === 'sent' ||
                    o.status === 'mock_sent' ||
                    o.status === 'queued_firebase_mail')) {
                    sentAnyForAppointment = true;
                }
            }
            if (providerId) {
                const res = await (0, dispatch_service_js_1.dispatchMultiChannelNotification)(firebase_admin_js_1.db, {
                    recipientUid: providerId,
                    eventType: 'appointment_reminder_1h',
                    referenceId: `${docSnap.id}_provider`,
                    orgId,
                    channels: ['in_app', 'push', 'whatsapp'],
                    actionLink: '/koc/randevular',
                    variables: {
                        appointmentDate,
                        startTime,
                        counterpartName: 'Öğrenciniz',
                    },
                });
                if (res.outcomes.some((o) => o.status === 'sent' ||
                    o.status === 'mock_sent' ||
                    o.status === 'queued_firebase_mail')) {
                    sentAnyForAppointment = true;
                }
            }
            if (studentId) {
                const verifiedParents = await listVerifiedParentsForStudent(studentId);
                for (const parent of verifiedParents) {
                    const res = await (0, dispatch_service_js_1.dispatchMultiChannelNotification)(firebase_admin_js_1.db, {
                        recipientUid: parent.parentUserId,
                        eventType: 'appointment_reminder_1h',
                        referenceId: `${docSnap.id}_parent_${parent.parentUserId}`,
                        orgId,
                        channels: ['in_app', 'push', 'whatsapp'],
                        requireParentKvkkForStudentId: studentId,
                        actionLink: '/veli/ozet',
                        variables: {
                            appointmentDate,
                            startTime,
                            counterpartName: `${parent.studentName} seansı`,
                        },
                    });
                    if (res.outcomes.some((o) => o.status === 'sent' ||
                        o.status === 'mock_sent' ||
                        o.status === 'queued_firebase_mail')) {
                        sentAnyForAppointment = true;
                    }
                }
            }
            if (sentAnyForAppointment) {
                dispatched += 1;
            }
            else {
                skipped += 1;
            }
        }
    }
    return { scanned, dispatched, skipped };
}
/**
 * 1. Her gün TSİ 09:00'da 28 günlük bağımsız koçluk cüzdan dönemi yaklaşanları tarar.
 */
exports.runDailyCoachingWalletExpiryReminders = (0, scheduler_1.onSchedule)({
    schedule: '0 9 * * *',
    timeZone: 'Europe/Istanbul',
    region: REGION,
}, async () => {
    await executeWalletExpiryScanner();
});
/**
 * 2. Her 30 dakikada bir onaylı randevuları tarar ve 1 saat kala hatırlatma gönderir.
 */
exports.runUpcomingAppointmentReminders = (0, scheduler_1.onSchedule)({
    schedule: 'every 30 minutes',
    region: REGION,
}, async () => {
    await executeUpcomingAppointmentsScanner();
});
/**
 * 3. `periodic_reports/{reportId}` veliyle paylaşıldığında (`sentToParentAt` null -> Timestamp)
 * KVKK onaylı velilere ve öğrenciye özet bildirim gönderir (ham PII / PDF dökümü içermez).
 */
exports.onPeriodicReportWrittenNotify = (0, firestore_1.onDocumentWritten)({
    document: 'periodic_reports/{reportId}',
    database: firebase_admin_js_1.FIRESTORE_DATABASE_ID,
    region: REGION,
}, async (event) => {
    const afterData = event.data?.after.data();
    if (!afterData)
        return;
    const beforeData = event.data?.before.data();
    const policy = await (0, dispatch_service_js_1.loadCommsPolicy)(firebase_admin_js_1.db);
    if (!policy.automations.periodicReportNotifyEnabled)
        return;
    const reportId = event.params.reportId;
    const studentId = String(afterData.studentId ?? '').trim();
    if (!studentId)
        return;
    const hadParentShare = Boolean(beforeData?.sentToParentAt);
    const hasParentShare = Boolean(afterData.sentToParentAt);
    const periodLabel = `${String(afterData.periodStart ?? '')} – ${String(afterData.periodEnd ?? '')}`.trim();
    const orgId = afterData.orgId ?? null;
    if (!hadParentShare && hasParentShare) {
        const verifiedParents = await listVerifiedParentsForStudent(studentId);
        for (const parent of verifiedParents) {
            await (0, dispatch_service_js_1.dispatchMultiChannelNotification)(firebase_admin_js_1.db, {
                recipientUid: parent.parentUserId,
                eventType: 'weekly_report_shared',
                referenceId: `${reportId}_parent_${parent.parentUserId}`,
                orgId,
                channels: ['in_app', 'email', 'whatsapp', 'push'],
                requireParentKvkkForStudentId: studentId,
                actionLink: '/veli/raporlar-envanterler',
                variables: {
                    studentName: parent.studentName,
                    periodLabel,
                },
            });
        }
        // Öğrenciye de raporun yayınlandığı bilgisini ilet
        await (0, dispatch_service_js_1.dispatchMultiChannelNotification)(firebase_admin_js_1.db, {
            recipientUid: studentId,
            eventType: 'weekly_report_shared',
            referenceId: `${reportId}_student`,
            orgId,
            channels: ['in_app', 'push'],
            actionLink: '/ogrenci/ozet',
            variables: {
                studentName: 'Sizin',
                periodLabel,
            },
        });
    }
});
/**
 * 4. `turnstile_logs/{logId}` oluştuğunda KVKK onaylı velilere sessiz saatleri atlayarak
 * (`bypassQuietHours: true`) anlık giriş/çıkış bildirimi gönderir.
 */
exports.onTurnstileLogCreatedNotify = (0, firestore_1.onDocumentCreated)({
    document: 'turnstile_logs/{logId}',
    database: firebase_admin_js_1.FIRESTORE_DATABASE_ID,
    region: REGION,
}, async (event) => {
    const snap = event.data;
    if (!snap)
        return;
    const data = snap.data();
    const policy = await (0, dispatch_service_js_1.loadCommsPolicy)(firebase_admin_js_1.db);
    if (!policy.automations.turnstileNotifyEnabled)
        return;
    const userId = typeof data.userId === 'string' ? data.userId.trim() : '';
    if (!userId)
        return;
    const verifiedParents = await listVerifiedParentsForStudent(userId);
    if (verifiedParents.length === 0)
        return;
    const orgId = typeof data.orgId === 'string' ? data.orgId : null;
    let orgName = 'Kurum';
    if (orgId) {
        const orgSnap = await firebase_admin_js_1.db.collection('organizations').doc(orgId).get();
        if (orgSnap.exists) {
            orgName = String(orgSnap.data()?.name ?? 'Kurum');
        }
    }
    const directionLabel = data.direction === 'out' ? 'çıkış' : 'giriş';
    const occurredAt = data.occurredAt;
    const occurredMs = occurredAt && typeof occurredAt.toMillis === 'function'
        ? occurredAt.toMillis()
        : Date.now();
    const occurredTime = (0, comms_utils_js_1.formatIstanbulTimeHHMM)(occurredMs);
    let notifiedAny = false;
    for (const parent of verifiedParents) {
        const res = await (0, dispatch_service_js_1.dispatchMultiChannelNotification)(firebase_admin_js_1.db, {
            recipientUid: parent.parentUserId,
            eventType: 'turnstile_entry_exit',
            referenceId: `${event.params.logId}_${parent.parentUserId}`,
            orgId,
            channels: ['in_app', 'push', 'whatsapp'],
            bypassQuietHours: true,
            requireParentKvkkForStudentId: userId,
            actionLink: '/veli/devam-etkinlikler',
            variables: {
                studentName: parent.studentName,
                orgName,
                occurredTime,
                directionLabel,
            },
        });
        if (res.outcomes.some((o) => o.status === 'sent' ||
            o.status === 'mock_sent' ||
            o.status === 'queued_firebase_mail')) {
            notifiedAny = true;
        }
    }
    if (notifiedAny && data.parentNotified !== true) {
        await snap.ref.update({ parentNotified: true });
    }
});
/**
 * 5. Yönetici Canlı Kanal Testi (`isSuperAdmin || isHqAdmin` korumalı).
 */
exports.sendTestChannelNotification = (0, https_1.onCall)({
    region: REGION,
}, async (request) => {
    if (!request.auth?.uid) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum açmanız gerekiyor.');
    }
    await assertHqOrSuperAdmin(request.auth.uid);
    const payload = (request.data ?? {});
    const allowedChannels = ['in_app', 'whatsapp', 'email', 'push'];
    const channel = allowedChannels.includes(payload.channel)
        ? payload.channel
        : 'whatsapp';
    const allowedEvents = [
        'wallet_expiring_soon',
        'appointment_reminder_1h',
        'weekly_report_shared',
        'turnstile_entry_exit',
        'payment_succeeded',
        'system_announcement',
    ];
    const eventType = allowedEvents.includes(payload.eventType)
        ? payload.eventType
        : 'system_announcement';
    const targetUid = (payload.recipientUid?.trim() || request.auth.uid).slice(0, 128);
    const result = await (0, dispatch_service_js_1.dispatchMultiChannelNotification)(firebase_admin_js_1.db, {
        recipientUid: targetUid,
        eventType,
        referenceId: `admin_test_${Date.now()}`,
        channels: [channel],
        isAdminTest: true,
        overrideRecipientContact: payload.overrideContact ?? null,
        customBody: payload.customMessage?.trim() || undefined,
        variables: {
            studentName: 'Örnek Öğrenci',
            daysLeft: 2,
            periodEndDate: (0, comms_utils_js_1.formatIstanbulDateIso)(Date.now() + 2 * 86_400_000),
            appointmentDate: (0, comms_utils_js_1.formatIstanbulDateIso)(Date.now()),
            startTime: '17:00',
            counterpartName: 'Örnek Koç',
            periodLabel: 'Haftalık Test Dönemi',
            orgName: 'Ömer Nasuh Akademi Merkez',
            occurredTime: (0, comms_utils_js_1.formatIstanbulTimeHHMM)(Date.now()),
            directionLabel: 'giriş',
            amountText: '1.250 TL',
            referenceId: 'TEST-REF-001',
            message: payload.customMessage?.trim() || 'Çok kanallı iletişim motoru bağlantı testi.',
        },
    });
    const outcome = result.outcomes[0];
    await firebase_admin_js_1.db.collection('audit_logs').add({
        orgId: null,
        performedBy: request.auth.uid,
        actionType: 'comms.test_channel_sent',
        targetCollection: 'communication_logs',
        targetDocId: outcome?.logId ?? 'test',
        changes: {
            channel,
            eventType,
            status: outcome?.status ?? 'failed',
            deliveryMode: outcome?.deliveryMode ?? 'emulator_mock',
        },
        ipAddress: null,
        userAgent: null,
        createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        expiresAt: firebase_admin_js_1.Timestamp.fromMillis(Date.now() + NINETY_DAYS_MS),
    });
    return {
        deliveryMode: outcome?.deliveryMode ?? 'emulator_mock',
        status: outcome?.status ?? 'failed',
        renderedText: `${result.renderedTitle}\n\n${result.renderedBody}`,
        providerMessageId: outcome?.providerMessageId ?? null,
        errorMessage: outcome?.errorMessage ?? null,
    };
});
/**
 * 6. Yönetici Manuel Otomasyon Tarayıcısı (`wallet_expiry | upcoming_appointments`).
 */
exports.runCommsAutomationNow = (0, https_1.onCall)({
    region: REGION,
}, async (request) => {
    if (!request.auth?.uid) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum açmanız gerekiyor.');
    }
    await assertHqOrSuperAdmin(request.auth.uid);
    const payload = (request.data ?? {});
    const job = payload.job === 'upcoming_appointments' ? 'upcoming_appointments' : 'wallet_expiry';
    const summary = job === 'wallet_expiry'
        ? await executeWalletExpiryScanner()
        : await executeUpcomingAppointmentsScanner();
    await firebase_admin_js_1.db.collection('audit_logs').add({
        orgId: null,
        performedBy: request.auth.uid,
        actionType: 'comms.automation_manual_run',
        targetCollection: 'communication_logs',
        targetDocId: job,
        changes: summary,
        ipAddress: null,
        userAgent: null,
        createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        expiresAt: firebase_admin_js_1.Timestamp.fromMillis(Date.now() + NINETY_DAYS_MS),
    });
    return { job, ...summary };
});
/**
 * 7. WhatsApp (Twilio / Meta Cloud) Teslimat Durumu (Delivery Receipt) Webhook'u.
 * İmza doğrulaması başarısız olursa `403 Forbidden` döner ve `error_logs` yazar.
 */
exports.handleWhatsAppStatusWebhook = (0, https_1.onRequest)({
    region: REGION,
}, async (req, res) => {
    // Meta Cloud API webhook verification challenge (GET)
    if (req.method === 'GET') {
        const mode = String(req.query['hub.mode'] ?? '');
        const token = String(req.query['hub.verify_token'] ?? '');
        const challenge = String(req.query['hub.challenge'] ?? '');
        const expectedToken = (0, channel_adapters_js_1.getWhatsAppWebhookSecret)('meta_cloud');
        if (mode === 'subscribe' && expectedToken && token === expectedToken && challenge) {
            res.status(200).send(challenge);
            return;
        }
        res.status(403).json({ ok: false, error: 'forbidden' });
        return;
    }
    if (req.method !== 'POST') {
        res.status(405).json({ ok: false, error: 'method_not_allowed' });
        return;
    }
    const twilioSig = req.get('X-Twilio-Signature') ?? '';
    const metaSig = req.get('X-Hub-Signature-256') ?? '';
    const provider = twilioSig ? 'twilio' : 'meta_cloud';
    const signatureHeader = provider === 'twilio' ? twilioSig : metaSig;
    const secret = (0, channel_adapters_js_1.getWhatsAppWebhookSecret)(provider);
    const requestUrl = `${req.protocol}://${req.get('host') ?? ''}${req.originalUrl}`;
    const bodyObj = req.body && typeof req.body === 'object' ? req.body : {};
    const twilioFormParams = {};
    if (provider === 'twilio') {
        for (const [k, v] of Object.entries(bodyObj)) {
            twilioFormParams[k] = String(v ?? '');
        }
    }
    const isValidSignature = (0, comms_utils_js_1.verifyWhatsAppWebhookSignature)(provider, {
        secret,
        signatureHeader,
        requestUrl,
        twilioFormParams,
        rawBody: req.rawBody ?? JSON.stringify(bodyObj),
    });
    if (!isValidSignature) {
        await firebase_admin_js_1.db.collection('error_logs').add({
            source: 'cloud_function',
            severity: 'critical',
            errorCode: 'WHATSAPP_WEBHOOK_INVALID_SIGNATURE',
            message: `Geçersiz WhatsApp (${provider}) webhook imzası reddedildi.`,
            stackTrace: null,
            routePath: '/handleWhatsAppStatusWebhook',
            userId: null,
            orgId: null,
            metadata: { provider },
            status: 'open',
            resolvedBy: null,
            resolvedAt: null,
            createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
            expiresAt: firebase_admin_js_1.Timestamp.fromMillis(Date.now() + NINETY_DAYS_MS),
        });
        res.status(403).json({ ok: false, error: 'invalid_signature' });
        return;
    }
    const statusUpdates = [];
    if (provider === 'twilio') {
        const sid = String(bodyObj.MessageSid ?? bodyObj.SmsSid ?? '').trim();
        const rawStatus = String(bodyObj.MessageStatus ?? bodyObj.SmsStatus ?? '').toLowerCase();
        if (sid) {
            if (rawStatus === 'delivered') {
                statusUpdates.push({ providerMessageId: sid, nextStatus: 'delivered' });
            }
            else if (rawStatus === 'read') {
                statusUpdates.push({ providerMessageId: sid, nextStatus: 'read' });
            }
            else if (rawStatus === 'failed' || rawStatus === 'undelivered') {
                statusUpdates.push({
                    providerMessageId: sid,
                    nextStatus: 'failed',
                    errorMessage: String(bodyObj.ErrorCode ?? rawStatus),
                });
            }
        }
    }
    else {
        // Meta Cloud API nested status updates
        const entries = Array.isArray(bodyObj.entry) ? bodyObj.entry : [];
        for (const entry of entries) {
            const changes = Array.isArray(entry.changes)
                ? (entry.changes)
                : [];
            for (const change of changes) {
                const val = change.value;
                const statuses = Array.isArray(val?.statuses) ? val.statuses : [];
                for (const st of statuses) {
                    const stObj = st;
                    const id = String(stObj.id ?? '').trim();
                    const rawStatus = String(stObj.status ?? '').toLowerCase();
                    if (!id)
                        continue;
                    if (rawStatus === 'delivered') {
                        statusUpdates.push({ providerMessageId: id, nextStatus: 'delivered' });
                    }
                    else if (rawStatus === 'read') {
                        statusUpdates.push({ providerMessageId: id, nextStatus: 'read' });
                    }
                    else if (rawStatus === 'failed') {
                        statusUpdates.push({
                            providerMessageId: id,
                            nextStatus: 'failed',
                            errorMessage: stObj.errors?.[0]?.title ?? 'meta_delivery_failed',
                        });
                    }
                }
            }
        }
    }
    for (const upd of statusUpdates) {
        const matchSnap = await firebase_admin_js_1.db
            .collection('communication_logs')
            .where('providerMessageId', '==', upd.providerMessageId)
            .limit(1)
            .get();
        if (matchSnap.empty)
            continue;
        const docRef = matchSnap.docs[0].ref;
        const currentStatus = String(matchSnap.docs[0].data().deliveryStatus ?? '');
        // İdempotent geçiş: zaten 'read' ise geri 'delivered' yapma
        if (currentStatus === 'read' && upd.nextStatus === 'delivered')
            continue;
        if (currentStatus === upd.nextStatus)
            continue;
        await docRef.update({
            deliveryStatus: upd.nextStatus,
            ...(upd.errorMessage
                ? { 'payloadSummary.webhookError': upd.errorMessage.slice(0, 200) }
                : {}),
        });
    }
    res.status(200).json({ ok: true, processed: statusUpdates.length });
});
//# sourceMappingURL=automation-triggers.functions.js.map