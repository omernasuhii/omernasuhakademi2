"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_COMMS_POLICY = exports.DEFAULT_COMMS_TEMPLATES = void 0;
exports.loadCommsPolicy = loadCommsPolicy;
exports.dispatchMultiChannelNotification = dispatchMultiChannelNotification;
// FILE: functions/src/comms/dispatch.service.ts
const node_crypto_1 = require("node:crypto");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const channel_adapters_js_1 = require("./channel-adapters.js");
const comms_utils_js_1 = require("./comms-utils.js");
exports.DEFAULT_COMMS_TEMPLATES = {
    wallet_expiring_soon: {
        title: '28 Günlük Koçluk Dönemi Sona Eriyor',
        body: 'Sayın {{recipientName}}, {{studentName}} için 28 günlük koçluk döneminin bitmesine {{daysLeft}} gün kaldı (Bitiş: {{periodEndDate}}). Kesintisiz devam için cüzdan bakiyenizi kontrol edebilirsiniz.',
    },
    appointment_reminder_1h: {
        title: 'Yaklaşan Seans Hatırlatması',
        body: 'Merhaba {{recipientName}}, {{appointmentDate}} saat {{startTime}} için {{counterpartName}} ile planlanan görüşmenize yaklaşık 1 saat kaldı.',
    },
    weekly_report_shared: {
        title: 'Yeni Dönemsel Gelişim Raporu Paylaşıldı',
        body: 'Sayın {{recipientName}}, {{studentName}} için {{periodLabel}} dönemine ait gelişim raporu panelinizde paylaşıldı. Detayları uygulama üzerinden inceleyebilirsiniz.',
    },
    turnstile_entry_exit: {
        title: 'Kurum Turnike Geçiş Bildirimi',
        body: 'Bilgilendirme: {{studentName}}, {{orgName}} kapısından saat {{occurredTime}} itibarıyla {{directionLabel}} işlemi gerçekleştirdi.',
    },
    payment_succeeded: {
        title: 'Ödemeniz Başarıyla Alındı',
        body: 'Sayın {{recipientName}}, {{amountText}} tutarındaki ödemeniz onaylandı (Referans: {{referenceId}}).',
    },
    system_announcement: {
        title: 'Ömer Nasuh Akademi Bilgilendirme',
        body: 'Merhaba {{recipientName}}, {{message}}',
    },
};
exports.DEFAULT_COMMS_POLICY = {
    whatsappProvider: 'twilio',
    channels: {
        inApp: true,
        whatsapp: true,
        email: true,
        push: true,
    },
    quietHoursStartHour: 22,
    quietHoursEndHour: 8,
    automations: {
        walletExpiryEnabled: true,
        appointmentReminderEnabled: true,
        periodicReportNotifyEnabled: true,
        turnstileNotifyEnabled: true,
    },
    templates: exports.DEFAULT_COMMS_TEMPLATES,
};
const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;
const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;
function parseHourFromSetting(value, fallback) {
    if (typeof value === 'number' && Number.isFinite(value)) {
        return Math.min(23, Math.max(0, Math.floor(value)));
    }
    if (typeof value === 'string') {
        const match = value.trim().match(/^(\d{1,2})/);
        if (match) {
            const parsed = Number.parseInt(match[1], 10);
            if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 23) {
                return parsed;
            }
        }
    }
    return fallback;
}
/**
 * `system_settings/notifications` belgesinden dinamik iletişim politikasını okur;
 * eksik alanları Türkçe varsayılanlarla tamamlar.
 */
async function loadCommsPolicy(db) {
    const snap = await db.collection('system_settings').doc('notifications').get();
    const rawConfig = snap.exists
        ? (snap.data()?.config ?? {})
        : {};
    const rawChannels = rawConfig.channels ?? {};
    const rawAutomations = rawConfig.automations ?? {};
    const rawTemplates = rawConfig.templates ?? {};
    const mergedTemplates = {
        ...exports.DEFAULT_COMMS_TEMPLATES,
    };
    for (const key of Object.keys(exports.DEFAULT_COMMS_TEMPLATES)) {
        const candidate = rawTemplates[key];
        if (candidate && typeof candidate === 'object') {
            mergedTemplates[key] = {
                title: typeof candidate.title === 'string' && candidate.title.trim().length > 0
                    ? candidate.title.trim()
                    : exports.DEFAULT_COMMS_TEMPLATES[key].title,
                body: typeof candidate.body === 'string' && candidate.body.trim().length > 0
                    ? candidate.body.trim()
                    : exports.DEFAULT_COMMS_TEMPLATES[key].body,
            };
        }
    }
    return {
        whatsappProvider: rawConfig.whatsappProvider === 'meta_cloud' ? 'meta_cloud' : 'twilio',
        channels: {
            inApp: rawChannels.inApp !== false,
            whatsapp: rawChannels.whatsapp !== false,
            email: rawChannels.email !== false,
            push: rawChannels.push !== false,
        },
        quietHoursStartHour: parseHourFromSetting(rawConfig.quietHoursStartHour ?? rawConfig.quietHoursStart, 22),
        quietHoursEndHour: parseHourFromSetting(rawConfig.quietHoursEndHour ?? rawConfig.quietHoursEnd, 8),
        automations: {
            walletExpiryEnabled: rawAutomations.walletExpiryEnabled !== false,
            appointmentReminderEnabled: rawAutomations.appointmentReminderEnabled !== false,
            periodicReportNotifyEnabled: rawAutomations.periodicReportNotifyEnabled !== false,
            turnstileNotifyEnabled: rawAutomations.turnstileNotifyEnabled !== false,
        },
        templates: mergedTemplates,
    };
}
function readUserChannelOptIn(completedTours, channel) {
    if (channel === 'in_app') {
        return true;
    }
    const map = completedTours ?? {};
    if (channel === 'whatsapp') {
        // KVKK gereği WhatsApp harici kanalı varsayılan kapalıdır; açık opt-in zorunludur
        return map.comms_optin_whatsapp === true;
    }
    if (channel === 'email') {
        return map.comms_optin_email !== false;
    }
    if (channel === 'push') {
        return map.comms_optin_push !== false;
    }
    return false;
}
async function writeCommsErrorLog(db, userId, channel, eventType, errorCode, errorMessage) {
    const nowMs = Date.now();
    await db.collection('error_logs').add({
        source: 'cloud_function',
        severity: 'warning',
        errorCode,
        message: `[comms:${channel}:${eventType}] ${errorMessage.slice(0, 400)}`,
        stackTrace: null,
        routePath: `comms/${eventType}`,
        userId,
        orgId: null,
        metadata: { channel, eventType },
        status: 'open',
        resolvedBy: null,
        resolvedAt: null,
        createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        expiresAt: firebase_admin_js_1.Timestamp.fromMillis(nowMs + NINETY_DAYS_MS),
    });
}
async function writeCommunicationLog(db, docId, params) {
    const nowMs = Date.now();
    await db
        .collection('communication_logs')
        .doc(docId)
        .set({
        id: docId,
        orgId: params.orgId,
        userId: params.userId,
        channel: params.channel,
        direction: 'outbound',
        recipient: params.maskedRecipient,
        templateName: params.eventType,
        providerMessageId: params.providerMessageId,
        deliveryStatus: params.deliveryStatus,
        payloadSummary: {
            eventType: params.eventType,
            dedupKey: params.dedupKey,
            deliveryMode: params.deliveryMode,
            referenceId: params.referenceId,
            renderedPreview: params.renderedPreview.slice(0, 240),
            isAdminTest: params.isAdminTest === true,
            ...(params.errorCode ? { errorCode: params.errorCode } : {}),
            ...(params.errorMessage ? { errorMessage: params.errorMessage.slice(0, 240) } : {}),
        },
        createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        expiresAt: firebase_admin_js_1.Timestamp.fromMillis(nowMs + SIXTY_DAYS_MS),
    });
}
/**
 * Merkezi Çok Kanallı İletişim Dağıtım Motoru:
 * - `system_settings/notifications` dinamik politikasını okur
 * - KVKK veli rızasını (`family_links/{parentUid}_{studentId}`) doğrular
 * - Kullanıcı kanal onayını (opt-in) ve Europe/Istanbul sessiz saatlerini denetler
 * - Deterministik `dedupKey` ile mükerrer gönderimi engeller
 * - Tüm teslimatları 60 gün TTL ile `communication_logs` koleksiyonuna maskeli yazar
 */
async function dispatchMultiChannelNotification(db, input) {
    const policy = await loadCommsPolicy(db);
    const template = policy.templates[input.eventType] ?? exports.DEFAULT_COMMS_TEMPLATES[input.eventType];
    const userSnap = await db.collection('users').doc(input.recipientUid).get();
    const userData = userSnap.exists ? userSnap.data() : null;
    const userIsActive = Boolean(userData && userData.isDeleted !== true);
    const recipientDisplayName = userData?.displayName?.trim() ||
        `${String(userData?.firstName ?? '')} ${String(userData?.lastName ?? '')}`.trim() ||
        'Kullanıcımız';
    const mergedVariables = {
        recipientName: recipientDisplayName,
        ...input.variables,
    };
    const renderedTitle = (0, comms_utils_js_1.renderCommsTemplate)(input.customTitle?.trim() || template.title, mergedVariables);
    const renderedBody = (0, comms_utils_js_1.renderCommsTemplate)(input.customBody?.trim() || template.body, mergedVariables);
    // Veli KVKK açık rıza kontrolü
    let kvkkVerified = true;
    if (input.requireParentKvkkForStudentId && !input.isAdminTest) {
        const familyLinkId = `${input.recipientUid}_${input.requireParentKvkkForStudentId}`;
        const linkSnap = await db.collection('family_links').doc(familyLinkId).get();
        const linkData = linkSnap.exists ? linkSnap.data() : null;
        const kvkkConsent = linkData?.kvkkConsent;
        kvkkVerified = Boolean(linkData &&
            linkData.isDeleted !== true &&
            linkData.status === 'active' &&
            kvkkConsent?.accepted === true);
    }
    const nowMs = Date.now();
    const inQuietHours = !input.bypassQuietHours &&
        !input.isAdminTest &&
        (0, comms_utils_js_1.isWithinQuietHoursIstanbul)(nowMs, policy.quietHoursStartHour, policy.quietHoursEndHour);
    const uniqueChannels = Array.from(new Set(input.channels));
    const outcomes = [];
    for (const channel of uniqueChannels) {
        const baseDedup = (0, comms_utils_js_1.buildCommsDedupKey)(input.eventType, input.recipientUid, channel, input.referenceId);
        const dedupKey = input.isAdminTest
            ? `${baseDedup}_test_${(0, node_crypto_1.randomUUID)().slice(0, 6)}`
            : baseDedup;
        const logDocId = `comm_${dedupKey}`;
        const rawContact = input.overrideRecipientContact?.trim() ||
            (channel === 'whatsapp'
                ? String(userData?.phone ?? '')
                : channel === 'email'
                    ? String(userData?.email ?? '')
                    : input.recipientUid);
        const maskedRecipient = (0, comms_utils_js_1.maskRecipientForLog)(channel, rawContact);
        if (!userIsActive && !input.isAdminTest) {
            await writeCommunicationLog(db, logDocId, {
                orgId: input.orgId ?? null,
                userId: input.recipientUid,
                channel,
                maskedRecipient,
                eventType: input.eventType,
                deliveryStatus: 'failed',
                deliveryMode: process.env.FUNCTIONS_EMULATOR === 'true' ? 'emulator_mock' : 'live',
                providerMessageId: null,
                dedupKey,
                referenceId: input.referenceId,
                renderedPreview: renderedBody,
                errorCode: 'RECIPIENT_NOT_FOUND',
                errorMessage: 'Alıcı kullanıcı aktif değil veya silinmiş.',
            });
            outcomes.push({
                channel,
                status: 'failed',
                deliveryMode: process.env.FUNCTIONS_EMULATOR === 'true' ? 'emulator_mock' : 'live',
                providerMessageId: null,
                dedupKey,
                logId: logDocId,
                errorMessage: 'Alıcı kullanıcı aktif değil.',
            });
            continue;
        }
        // 1. KVKK kontrolü
        if (!kvkkVerified) {
            await writeCommunicationLog(db, logDocId, {
                orgId: input.orgId ?? null,
                userId: input.recipientUid,
                channel,
                maskedRecipient,
                eventType: input.eventType,
                deliveryStatus: 'skipped_kvkk_unverified',
                deliveryMode: process.env.FUNCTIONS_EMULATOR === 'true' ? 'emulator_mock' : 'live',
                providerMessageId: null,
                dedupKey,
                referenceId: input.referenceId,
                renderedPreview: renderedBody,
            });
            outcomes.push({
                channel,
                status: 'skipped_kvkk_unverified',
                deliveryMode: process.env.FUNCTIONS_EMULATOR === 'true' ? 'emulator_mock' : 'live',
                providerMessageId: null,
                dedupKey,
                logId: logDocId,
            });
            continue;
        }
        // 2. İdempotans (dedupKey) kontrolü
        if (!input.isAdminTest) {
            const existingLogSnap = await db.collection('communication_logs').doc(logDocId).get();
            if (existingLogSnap.exists) {
                const existingStatus = String(existingLogSnap.data()?.deliveryStatus ?? '');
                if (existingStatus === 'sent' ||
                    existingStatus === 'mock_sent' ||
                    existingStatus === 'queued_firebase_mail' ||
                    existingStatus === 'delivered' ||
                    existingStatus === 'read') {
                    outcomes.push({
                        channel,
                        status: 'skipped_duplicate',
                        deliveryMode: process.env.FUNCTIONS_EMULATOR === 'true' ? 'emulator_mock' : 'live',
                        providerMessageId: existingLogSnap.data()?.providerMessageId ?? null,
                        dedupKey,
                        logId: logDocId,
                    });
                    continue;
                }
            }
        }
        // 3. Kanal bazlı yürütme
        if (channel === 'in_app') {
            if (!policy.channels.inApp && !input.isAdminTest) {
                await writeCommunicationLog(db, logDocId, {
                    orgId: input.orgId ?? null,
                    userId: input.recipientUid,
                    channel,
                    maskedRecipient,
                    eventType: input.eventType,
                    deliveryStatus: 'skipped_opt_out',
                    deliveryMode: 'live',
                    providerMessageId: null,
                    dedupKey,
                    referenceId: input.referenceId,
                    renderedPreview: renderedBody,
                });
                outcomes.push({
                    channel,
                    status: 'skipped_opt_out',
                    deliveryMode: 'live',
                    providerMessageId: null,
                    dedupKey,
                    logId: logDocId,
                });
                continue;
            }
            const notifRef = db.collection('notifications').doc();
            await notifRef.set({
                id: notifRef.id,
                userId: input.recipientUid,
                orgId: input.orgId ?? null,
                notifType: input.eventType,
                title: renderedTitle,
                message: renderedBody,
                actionLink: input.actionLink ?? null,
                isRead: false,
                readAt: null,
                createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                expiresAt: firebase_admin_js_1.Timestamp.fromMillis(nowMs + NINETY_DAYS_MS),
            });
            await writeCommunicationLog(db, logDocId, {
                orgId: input.orgId ?? null,
                userId: input.recipientUid,
                channel: 'in_app',
                maskedRecipient,
                eventType: input.eventType,
                deliveryStatus: 'sent',
                deliveryMode: 'live',
                providerMessageId: notifRef.id,
                dedupKey,
                referenceId: input.referenceId,
                renderedPreview: renderedBody,
                isAdminTest: input.isAdminTest,
            });
            outcomes.push({
                channel: 'in_app',
                status: 'sent',
                deliveryMode: 'live',
                providerMessageId: notifRef.id,
                dedupKey,
                logId: logDocId,
            });
            continue;
        }
        // Harici kanallar: sistem politikası + kullanıcı opt-in + sessiz saatler
        const policyAllowsChannel = channel === 'whatsapp'
            ? policy.channels.whatsapp
            : channel === 'email'
                ? policy.channels.email
                : policy.channels.push;
        const userOptedIn = input.isAdminTest ||
            readUserChannelOptIn(userData?.completedTours, channel);
        if ((!policyAllowsChannel && !input.isAdminTest) || !userOptedIn) {
            await writeCommunicationLog(db, logDocId, {
                orgId: input.orgId ?? null,
                userId: input.recipientUid,
                channel,
                maskedRecipient,
                eventType: input.eventType,
                deliveryStatus: 'skipped_opt_out',
                deliveryMode: process.env.FUNCTIONS_EMULATOR === 'true' ? 'emulator_mock' : 'live',
                providerMessageId: null,
                dedupKey,
                referenceId: input.referenceId,
                renderedPreview: renderedBody,
            });
            outcomes.push({
                channel,
                status: 'skipped_opt_out',
                deliveryMode: process.env.FUNCTIONS_EMULATOR === 'true' ? 'emulator_mock' : 'live',
                providerMessageId: null,
                dedupKey,
                logId: logDocId,
            });
            continue;
        }
        if (inQuietHours) {
            await writeCommunicationLog(db, logDocId, {
                orgId: input.orgId ?? null,
                userId: input.recipientUid,
                channel,
                maskedRecipient,
                eventType: input.eventType,
                deliveryStatus: 'skipped_quiet_hours',
                deliveryMode: process.env.FUNCTIONS_EMULATOR === 'true' ? 'emulator_mock' : 'live',
                providerMessageId: null,
                dedupKey,
                referenceId: input.referenceId,
                renderedPreview: renderedBody,
            });
            outcomes.push({
                channel,
                status: 'skipped_quiet_hours',
                deliveryMode: process.env.FUNCTIONS_EMULATOR === 'true' ? 'emulator_mock' : 'live',
                providerMessageId: null,
                dedupKey,
                logId: logDocId,
            });
            continue;
        }
        if (channel === 'whatsapp') {
            const normalized = (0, comms_utils_js_1.normalizeTurkishPhoneE164)(rawContact);
            if (!normalized.valid || !normalized.e164) {
                await writeCommunicationLog(db, logDocId, {
                    orgId: input.orgId ?? null,
                    userId: input.recipientUid,
                    channel: 'whatsapp',
                    maskedRecipient,
                    eventType: input.eventType,
                    deliveryStatus: 'skipped_invalid_phone',
                    deliveryMode: process.env.FUNCTIONS_EMULATOR === 'true' ? 'emulator_mock' : 'live',
                    providerMessageId: null,
                    dedupKey,
                    referenceId: input.referenceId,
                    renderedPreview: renderedBody,
                    errorCode: normalized.reason ?? 'invalid_phone',
                    isAdminTest: input.isAdminTest,
                });
                outcomes.push({
                    channel: 'whatsapp',
                    status: 'skipped_invalid_phone',
                    deliveryMode: process.env.FUNCTIONS_EMULATOR === 'true' ? 'emulator_mock' : 'live',
                    providerMessageId: null,
                    dedupKey,
                    logId: logDocId,
                    errorMessage: 'Geçerli +905XXXXXXXXX numarası bulunamadı.',
                });
                continue;
            }
            const waRes = await (0, channel_adapters_js_1.sendWhatsAppMessage)({
                provider: policy.whatsappProvider,
                toPhoneRaw: normalized.e164,
                bodyText: `${renderedTitle}\n\n${renderedBody}`,
                templateName: input.eventType,
            });
            await writeCommunicationLog(db, logDocId, {
                orgId: input.orgId ?? null,
                userId: input.recipientUid,
                channel: 'whatsapp',
                maskedRecipient: (0, comms_utils_js_1.maskRecipientForLog)('whatsapp', normalized.e164),
                eventType: input.eventType,
                deliveryStatus: waRes.status,
                deliveryMode: waRes.deliveryMode,
                providerMessageId: waRes.providerMessageId,
                dedupKey,
                referenceId: input.referenceId,
                renderedPreview: renderedBody,
                errorCode: waRes.errorCode,
                errorMessage: waRes.errorMessage,
                isAdminTest: input.isAdminTest,
            });
            if (!waRes.ok) {
                await writeCommsErrorLog(db, input.recipientUid, 'whatsapp', input.eventType, waRes.errorCode ?? 'WHATSAPP_SEND_FAILED', waRes.errorMessage ?? 'WhatsApp teslimatı başarısız oldu.');
            }
            outcomes.push({
                channel: 'whatsapp',
                status: waRes.status,
                deliveryMode: waRes.deliveryMode,
                providerMessageId: waRes.providerMessageId,
                dedupKey,
                logId: logDocId,
                errorMessage: waRes.errorMessage,
            });
            continue;
        }
        if (channel === 'email') {
            const emailRes = await (0, channel_adapters_js_1.sendTransactionalEmail)({
                db,
                toEmail: rawContact,
                subject: renderedTitle,
                textBody: renderedBody,
                eventType: input.eventType,
                dedupKey,
            });
            await writeCommunicationLog(db, logDocId, {
                orgId: input.orgId ?? null,
                userId: input.recipientUid,
                channel: 'email',
                maskedRecipient: (0, comms_utils_js_1.maskRecipientForLog)('email', rawContact),
                eventType: input.eventType,
                deliveryStatus: emailRes.status,
                deliveryMode: emailRes.deliveryMode,
                providerMessageId: emailRes.providerMessageId,
                dedupKey,
                referenceId: input.referenceId,
                renderedPreview: renderedBody,
                errorCode: emailRes.errorCode,
                errorMessage: emailRes.errorMessage,
                isAdminTest: input.isAdminTest,
            });
            if (!emailRes.ok) {
                await writeCommsErrorLog(db, input.recipientUid, 'email', input.eventType, emailRes.errorCode ?? 'EMAIL_SEND_FAILED', emailRes.errorMessage ?? 'E-posta teslimatı başarısız oldu.');
            }
            outcomes.push({
                channel: 'email',
                status: emailRes.status,
                deliveryMode: emailRes.deliveryMode,
                providerMessageId: emailRes.providerMessageId,
                dedupKey,
                logId: logDocId,
                errorMessage: emailRes.errorMessage,
            });
            continue;
        }
        if (channel === 'push') {
            const pushRes = await (0, channel_adapters_js_1.sendFcmPushToUser)({
                db,
                recipientUid: input.recipientUid,
                title: renderedTitle,
                body: renderedBody,
                actionLink: input.actionLink,
            });
            await writeCommunicationLog(db, logDocId, {
                orgId: input.orgId ?? null,
                userId: input.recipientUid,
                channel: 'push',
                maskedRecipient,
                eventType: input.eventType,
                deliveryStatus: pushRes.status,
                deliveryMode: pushRes.deliveryMode,
                providerMessageId: pushRes.providerMessageId,
                dedupKey,
                referenceId: input.referenceId,
                renderedPreview: renderedBody,
                errorCode: pushRes.errorCode,
                errorMessage: pushRes.errorMessage,
                isAdminTest: input.isAdminTest,
            });
            if (!pushRes.ok && pushRes.errorCode !== 'NO_ACTIVE_DEVICE') {
                await writeCommsErrorLog(db, input.recipientUid, 'push', input.eventType, pushRes.errorCode ?? 'PUSH_SEND_FAILED', pushRes.errorMessage ?? 'Push bildirimi başarısız oldu.');
            }
            outcomes.push({
                channel: 'push',
                status: pushRes.status,
                deliveryMode: pushRes.deliveryMode,
                providerMessageId: pushRes.providerMessageId,
                dedupKey,
                logId: logDocId,
                errorMessage: pushRes.errorMessage,
            });
        }
    }
    return {
        recipientUid: input.recipientUid,
        eventType: input.eventType,
        renderedTitle,
        renderedBody,
        outcomes,
    };
}
//# sourceMappingURL=dispatch.service.js.map