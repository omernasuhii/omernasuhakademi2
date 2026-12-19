// FILE: functions/src/comms/dispatch.service.ts
import { randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { FieldValue, Timestamp } from '../infra/firebase-admin.js';
import {
  sendFcmPushToUser,
  sendTransactionalEmail,
  sendWhatsAppMessage,
  type CommsDeliveryMode,
} from './channel-adapters.js';
import {
  buildCommsDedupKey,
  isWithinQuietHoursIstanbul,
  maskRecipientForLog,
  normalizeTurkishPhoneE164,
  renderCommsTemplate,
} from './comms-utils.js';

export type CommsChannel = 'in_app' | 'whatsapp' | 'email' | 'push';

export type CommsEventType =
  | 'wallet_expiring_soon'
  | 'appointment_reminder_1h'
  | 'weekly_report_shared'
  | 'turnstile_entry_exit'
  | 'payment_succeeded'
  | 'system_announcement';

export type CommsDeliveryStatus =
  | 'sent'
  | 'mock_sent'
  | 'queued_firebase_mail'
  | 'delivered'
  | 'read'
  | 'skipped_opt_out'
  | 'skipped_quiet_hours'
  | 'skipped_invalid_phone'
  | 'skipped_kvkk_unverified'
  | 'skipped_duplicate'
  | 'failed';

export interface CommsPolicyConfig {
  whatsappProvider: 'twilio' | 'meta_cloud';
  channels: {
    inApp: boolean;
    whatsapp: boolean;
    email: boolean;
    push: boolean;
  };
  quietHoursStartHour: number;
  quietHoursEndHour: number;
  automations: {
    walletExpiryEnabled: boolean;
    appointmentReminderEnabled: boolean;
    periodicReportNotifyEnabled: boolean;
    turnstileNotifyEnabled: boolean;
  };
  templates: Record<CommsEventType, { title: string; body: string }>;
}

export const DEFAULT_COMMS_TEMPLATES: Record<
  CommsEventType,
  { title: string; body: string }
> = {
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

export const DEFAULT_COMMS_POLICY: CommsPolicyConfig = {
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
  templates: DEFAULT_COMMS_TEMPLATES,
};

const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;
const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;

function parseHourFromSetting(value: unknown, fallback: number): number {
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
export async function loadCommsPolicy(db: Firestore): Promise<CommsPolicyConfig> {
  const snap = await db.collection('system_settings').doc('notifications').get();
  const rawConfig = snap.exists
    ? ((snap.data()?.config as Record<string, unknown> | undefined) ?? {})
    : {};

  const rawChannels = (rawConfig.channels as Record<string, unknown> | undefined) ?? {};
  const rawAutomations = (rawConfig.automations as Record<string, unknown> | undefined) ?? {};
  const rawTemplates = (rawConfig.templates as Record<string, unknown> | undefined) ?? {};

  const mergedTemplates: Record<CommsEventType, { title: string; body: string }> = {
    ...DEFAULT_COMMS_TEMPLATES,
  };
  for (const key of Object.keys(DEFAULT_COMMS_TEMPLATES) as CommsEventType[]) {
    const candidate = rawTemplates[key] as { title?: unknown; body?: unknown } | undefined;
    if (candidate && typeof candidate === 'object') {
      mergedTemplates[key] = {
        title:
          typeof candidate.title === 'string' && candidate.title.trim().length > 0
            ? candidate.title.trim()
            : DEFAULT_COMMS_TEMPLATES[key].title,
        body:
          typeof candidate.body === 'string' && candidate.body.trim().length > 0
            ? candidate.body.trim()
            : DEFAULT_COMMS_TEMPLATES[key].body,
      };
    }
  }

  return {
    whatsappProvider:
      rawConfig.whatsappProvider === 'meta_cloud' ? 'meta_cloud' : 'twilio',
    channels: {
      inApp: rawChannels.inApp !== false,
      whatsapp: rawChannels.whatsapp !== false,
      email: rawChannels.email !== false,
      push: rawChannels.push !== false,
    },
    quietHoursStartHour: parseHourFromSetting(
      rawConfig.quietHoursStartHour ?? rawConfig.quietHoursStart,
      22
    ),
    quietHoursEndHour: parseHourFromSetting(
      rawConfig.quietHoursEndHour ?? rawConfig.quietHoursEnd,
      8
    ),
    automations: {
      walletExpiryEnabled: rawAutomations.walletExpiryEnabled !== false,
      appointmentReminderEnabled: rawAutomations.appointmentReminderEnabled !== false,
      periodicReportNotifyEnabled: rawAutomations.periodicReportNotifyEnabled !== false,
      turnstileNotifyEnabled: rawAutomations.turnstileNotifyEnabled !== false,
    },
    templates: mergedTemplates,
  };
}

export interface DispatchMultiChannelInput {
  recipientUid: string;
  eventType: CommsEventType;
  referenceId: string;
  orgId?: string | null;
  channels: CommsChannel[];
  variables: Record<string, string | number | null | undefined>;
  actionLink?: string | null;
  /** Acil güvenlik / turnike olaylarında sessiz saatleri atlar */
  bypassQuietHours?: boolean;
  /** Veliye giden öğrenci bildirimlerinde KVKK açık rıza kontrolünü zorunlu kılar */
  requireParentKvkkForStudentId?: string | null;
  /** Yönetici test gönderimi ise dedup kilidini aşar ve açıkça işaretlenir */
  isAdminTest?: boolean;
  /** İsteğe bağlı özel metin override (sadece admin testi için) */
  customTitle?: string;
  customBody?: string;
  /** Admin testi için harici telefon/e-posta override */
  overrideRecipientContact?: string | null;
}

export interface DispatchChannelOutcome {
  channel: CommsChannel;
  status: CommsDeliveryStatus;
  deliveryMode: CommsDeliveryMode;
  providerMessageId: string | null;
  dedupKey: string;
  logId: string;
  errorMessage?: string;
}

export interface DispatchMultiChannelResult {
  recipientUid: string;
  eventType: CommsEventType;
  renderedTitle: string;
  renderedBody: string;
  outcomes: DispatchChannelOutcome[];
}

function readUserChannelOptIn(
  completedTours: Record<string, unknown> | undefined,
  channel: CommsChannel
): boolean {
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

async function writeCommsErrorLog(
  db: Firestore,
  userId: string,
  channel: CommsChannel,
  eventType: CommsEventType,
  errorCode: string,
  errorMessage: string
): Promise<void> {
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
    createdAt: FieldValue.serverTimestamp(),
    expiresAt: Timestamp.fromMillis(nowMs + NINETY_DAYS_MS),
  });
}

async function writeCommunicationLog(
  db: Firestore,
  docId: string,
  params: {
    orgId: string | null;
    userId: string;
    channel: CommsChannel;
    maskedRecipient: string;
    eventType: CommsEventType;
    deliveryStatus: CommsDeliveryStatus;
    deliveryMode: CommsDeliveryMode;
    providerMessageId: string | null;
    dedupKey: string;
    referenceId: string;
    renderedPreview: string;
    errorCode?: string;
    errorMessage?: string;
    isAdminTest?: boolean;
  }
): Promise<void> {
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
      createdAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(nowMs + SIXTY_DAYS_MS),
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
export async function dispatchMultiChannelNotification(
  db: Firestore,
  input: DispatchMultiChannelInput
): Promise<DispatchMultiChannelResult> {
  const policy = await loadCommsPolicy(db);
  const template = policy.templates[input.eventType] ?? DEFAULT_COMMS_TEMPLATES[input.eventType];

  const userSnap = await db.collection('users').doc(input.recipientUid).get();
  const userData = userSnap.exists ? (userSnap.data() as Record<string, unknown>) : null;
  const userIsActive = Boolean(userData && userData.isDeleted !== true);

  const recipientDisplayName =
    (userData?.displayName as string | undefined)?.trim() ||
    `${String(userData?.firstName ?? '')} ${String(userData?.lastName ?? '')}`.trim() ||
    'Kullanıcımız';

  const mergedVariables: Record<string, string | number | null | undefined> = {
    recipientName: recipientDisplayName,
    ...input.variables,
  };

  const renderedTitle = renderCommsTemplate(
    input.customTitle?.trim() || template.title,
    mergedVariables
  );
  const renderedBody = renderCommsTemplate(
    input.customBody?.trim() || template.body,
    mergedVariables
  );

  // Veli KVKK açık rıza kontrolü
  let kvkkVerified = true;
  if (input.requireParentKvkkForStudentId && !input.isAdminTest) {
    const familyLinkId = `${input.recipientUid}_${input.requireParentKvkkForStudentId}`;
    const linkSnap = await db.collection('family_links').doc(familyLinkId).get();
    const linkData = linkSnap.exists ? (linkSnap.data() as Record<string, unknown>) : null;
    const kvkkConsent = linkData?.kvkkConsent as { accepted?: unknown } | undefined;
    kvkkVerified = Boolean(
      linkData &&
        linkData.isDeleted !== true &&
        linkData.status === 'active' &&
        kvkkConsent?.accepted === true
    );
  }

  const nowMs = Date.now();
  const inQuietHours =
    !input.bypassQuietHours &&
    !input.isAdminTest &&
    isWithinQuietHoursIstanbul(
      nowMs,
      policy.quietHoursStartHour,
      policy.quietHoursEndHour
    );

  const uniqueChannels = Array.from(new Set(input.channels));
  const outcomes: DispatchChannelOutcome[] = [];

  for (const channel of uniqueChannels) {
    const baseDedup = buildCommsDedupKey(
      input.eventType,
      input.recipientUid,
      channel,
      input.referenceId
    );
    const dedupKey = input.isAdminTest
      ? `${baseDedup}_test_${randomUUID().slice(0, 6)}`
      : baseDedup;
    const logDocId = `comm_${dedupKey}`;

    const rawContact =
      input.overrideRecipientContact?.trim() ||
      (channel === 'whatsapp'
        ? String(userData?.phone ?? '')
        : channel === 'email'
          ? String(userData?.email ?? '')
          : input.recipientUid);
    const maskedRecipient = maskRecipientForLog(channel, rawContact);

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
        if (
          existingStatus === 'sent' ||
          existingStatus === 'mock_sent' ||
          existingStatus === 'queued_firebase_mail' ||
          existingStatus === 'delivered' ||
          existingStatus === 'read'
        ) {
          outcomes.push({
            channel,
            status: 'skipped_duplicate',
            deliveryMode: process.env.FUNCTIONS_EMULATOR === 'true' ? 'emulator_mock' : 'live',
            providerMessageId: (existingLogSnap.data()?.providerMessageId as string | null) ?? null,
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
        createdAt: FieldValue.serverTimestamp(),
        expiresAt: Timestamp.fromMillis(nowMs + NINETY_DAYS_MS),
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
    const policyAllowsChannel =
      channel === 'whatsapp'
        ? policy.channels.whatsapp
        : channel === 'email'
          ? policy.channels.email
          : policy.channels.push;

    const userOptedIn =
      input.isAdminTest ||
      readUserChannelOptIn(
        userData?.completedTours as Record<string, unknown> | undefined,
        channel
      );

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
      const normalized = normalizeTurkishPhoneE164(rawContact);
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

      const waRes = await sendWhatsAppMessage({
        provider: policy.whatsappProvider,
        toPhoneRaw: normalized.e164,
        bodyText: `${renderedTitle}\n\n${renderedBody}`,
        templateName: input.eventType,
      });

      await writeCommunicationLog(db, logDocId, {
        orgId: input.orgId ?? null,
        userId: input.recipientUid,
        channel: 'whatsapp',
        maskedRecipient: maskRecipientForLog('whatsapp', normalized.e164),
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
        await writeCommsErrorLog(
          db,
          input.recipientUid,
          'whatsapp',
          input.eventType,
          waRes.errorCode ?? 'WHATSAPP_SEND_FAILED',
          waRes.errorMessage ?? 'WhatsApp teslimatı başarısız oldu.'
        );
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
      const emailRes = await sendTransactionalEmail({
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
        maskedRecipient: maskRecipientForLog('email', rawContact),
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
        await writeCommsErrorLog(
          db,
          input.recipientUid,
          'email',
          input.eventType,
          emailRes.errorCode ?? 'EMAIL_SEND_FAILED',
          emailRes.errorMessage ?? 'E-posta teslimatı başarısız oldu.'
        );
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
      const pushRes = await sendFcmPushToUser({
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
        await writeCommsErrorLog(
          db,
          input.recipientUid,
          'push',
          input.eventType,
          pushRes.errorCode ?? 'PUSH_SEND_FAILED',
          pushRes.errorMessage ?? 'Push bildirimi başarısız oldu.'
        );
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
