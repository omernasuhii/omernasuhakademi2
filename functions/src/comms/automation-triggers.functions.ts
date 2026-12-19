// FILE: functions/src/comms/automation-triggers.functions.ts
import { onDocumentCreated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import {
  db,
  FIRESTORE_DATABASE_ID,
  FieldValue,
  Timestamp,
} from '../infra/firebase-admin.js';
import { getWhatsAppWebhookSecret } from './channel-adapters.js';
import {
  formatIstanbulDateIso,
  formatIstanbulTimeHHMM,
  parseIstanbulDateTimeMs,
  verifyWhatsAppWebhookSignature,
} from './comms-utils.js';
import {
  dispatchMultiChannelNotification,
  loadCommsPolicy,
  type CommsChannel,
  type CommsEventType,
} from './dispatch.service.js';

const REGION = 'europe-west1';
const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;
const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

interface AutomationScanSummary {
  scanned: number;
  dispatched: number;
  skipped: number;
}

async function assertHqOrSuperAdmin(uid: string): Promise<void> {
  const membershipSnap = await db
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
    throw new HttpsError(
      'permission-denied',
      'Bu iletişim yönetimi işlemi yalnızca Merkez Yönetici (HQ Admin) veya Süper Yönetici yetkisiyle çalıştırılabilir.'
    );
  }
}

async function listVerifiedParentsForStudent(
  studentId: string
): Promise<Array<{ parentUserId: string; studentName: string }>> {
  const snap = await db
    .collection('family_links')
    .where('studentUserId', '==', studentId)
    .where('status', '==', 'active')
    .where('isDeleted', '==', false)
    .limit(10)
    .get();

  return snap.docs
    .map((docSnap) => docSnap.data() as Record<string, unknown>)
    .filter((data) => {
      const consent = data.kvkkConsent as { accepted?: unknown } | undefined;
      return consent?.accepted === true && typeof data.parentUserId === 'string';
    })
    .map((data) => {
      const snapshot = data.studentSnapshot as { fullName?: string } | undefined;
      return {
        parentUserId: String(data.parentUserId),
        studentName: snapshot?.fullName?.trim() || 'Öğrenciniz',
      };
    });
}

async function executeWalletExpiryScanner(): Promise<AutomationScanSummary> {
  const policy = await loadCommsPolicy(db);
  if (!policy.automations.walletExpiryEnabled) {
    return { scanned: 0, dispatched: 0, skipped: 0 };
  }

  const nowMs = Date.now();
  const thresholdTs = Timestamp.fromMillis(nowMs + THREE_DAYS_MS);
  const todayKey = formatIstanbulDateIso(nowMs);

  let scanned = 0;
  let dispatched = 0;
  let skipped = 0;

  // 1) Aktif olup bitişine <= 3 gün kalan bağımsız koçluk bağları
  const activeExpiringSnap = await db
    .collection('student_provider_links')
    .where('providerRole', '==', 'coach')
    .where('contextType', '==', 'independent')
    .where('isDeleted', '==', false)
    .where('accessStatus', '==', 'active')
    .where('currentPeriodEnd', '<=', thresholdTs)
    .limit(100)
    .get();

  // 2) Ek süre (grace_period) aşamasındaki bağımsız koçluk bağları
  const graceSnap = await db
    .collection('student_provider_links')
    .where('providerRole', '==', 'coach')
    .where('contextType', '==', 'independent')
    .where('isDeleted', '==', false)
    .where('accessStatus', '==', 'grace_period')
    .limit(100)
    .get();

  const seenIds = new Set<string>();
  const candidates = [...activeExpiringSnap.docs, ...graceSnap.docs].filter((d) => {
    if (seenIds.has(d.id)) return false;
    seenIds.add(d.id);
    return true;
  });

  for (const docSnap of candidates) {
    scanned += 1;
    const data = docSnap.data() as Record<string, unknown>;
    const providerId = String(data.providerId ?? '').trim();
    if (!providerId) {
      skipped += 1;
      continue;
    }

    const periodEndTs = data.currentPeriodEnd as Timestamp | null | undefined;
    const periodEndMs =
      periodEndTs && typeof periodEndTs.toMillis === 'function'
        ? periodEndTs.toMillis()
        : nowMs;
    const daysLeft = Math.max(0, Math.ceil((periodEndMs - nowMs) / (24 * 60 * 60 * 1000)));
    const studentSnapshot = data.studentSnapshot as { fullName?: string } | undefined;

    const result = await dispatchMultiChannelNotification(db, {
      recipientUid: providerId,
      eventType: 'wallet_expiring_soon',
      referenceId: `${docSnap.id}_${todayKey}`,
      orgId: (data.orgId as string | null) ?? null,
      channels: ['in_app', 'email', 'whatsapp', 'push'],
      actionLink: '/koc/cuzdan-finans',
      variables: {
        studentName: studentSnapshot?.fullName?.trim() || 'Öğrenciniz',
        daysLeft,
        periodEndDate: formatIstanbulDateIso(periodEndMs),
      },
    });

    const sentAny = result.outcomes.some(
      (o) =>
        o.status === 'sent' ||
        o.status === 'mock_sent' ||
        o.status === 'queued_firebase_mail'
    );
    if (sentAny) {
      dispatched += 1;
    } else {
      skipped += 1;
    }
  }

  return { scanned, dispatched, skipped };
}

async function executeUpcomingAppointmentsScanner(): Promise<AutomationScanSummary> {
  const policy = await loadCommsPolicy(db);
  if (!policy.automations.appointmentReminderEnabled) {
    return { scanned: 0, dispatched: 0, skipped: 0 };
  }

  const nowMs = Date.now();
  const windowStartMs = nowMs + 45 * 60 * 1000;
  const windowEndMs = nowMs + 95 * 60 * 1000;

  const todayIso = formatIstanbulDateIso(nowMs);
  const tomorrowIso = formatIstanbulDateIso(nowMs + 24 * 60 * 60 * 1000);
  const dateTargets = todayIso === tomorrowIso ? [todayIso] : [todayIso, tomorrowIso];

  let scanned = 0;
  let dispatched = 0;
  let skipped = 0;

  for (const dateIso of dateTargets) {
    const snap = await db
      .collection('appointments')
      .where('status', '==', 'confirmed')
      .where('appointmentDate', '==', dateIso)
      .limit(100)
      .get();

    for (const docSnap of snap.docs) {
      const data = docSnap.data() as Record<string, unknown>;
      const appointmentDate = String(data.appointmentDate ?? '');
      const startTime = String(data.startTime ?? '');
      const startsAtMs = parseIstanbulDateTimeMs(appointmentDate, startTime);

      if (startsAtMs === null || startsAtMs < windowStartMs || startsAtMs > windowEndMs) {
        continue;
      }

      scanned += 1;
      const studentId = String(data.studentId ?? '').trim();
      const providerId = String(data.providerId ?? '').trim();
      const orgId = (data.orgId as string | null) ?? null;

      let sentAnyForAppointment = false;

      if (studentId) {
        const res = await dispatchMultiChannelNotification(db, {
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
        if (
          res.outcomes.some(
            (o) =>
              o.status === 'sent' ||
              o.status === 'mock_sent' ||
              o.status === 'queued_firebase_mail'
          )
        ) {
          sentAnyForAppointment = true;
        }
      }

      if (providerId) {
        const res = await dispatchMultiChannelNotification(db, {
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
        if (
          res.outcomes.some(
            (o) =>
              o.status === 'sent' ||
              o.status === 'mock_sent' ||
              o.status === 'queued_firebase_mail'
          )
        ) {
          sentAnyForAppointment = true;
        }
      }

      if (studentId) {
        const verifiedParents = await listVerifiedParentsForStudent(studentId);
        for (const parent of verifiedParents) {
          const res = await dispatchMultiChannelNotification(db, {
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
          if (
            res.outcomes.some(
              (o) =>
                o.status === 'sent' ||
                o.status === 'mock_sent' ||
                o.status === 'queued_firebase_mail'
            )
          ) {
            sentAnyForAppointment = true;
          }
        }
      }

      if (sentAnyForAppointment) {
        dispatched += 1;
      } else {
        skipped += 1;
      }
    }
  }

  return { scanned, dispatched, skipped };
}

/**
 * 1. Her gün TSİ 09:00'da 28 günlük bağımsız koçluk cüzdan dönemi yaklaşanları tarar.
 */
export const runDailyCoachingWalletExpiryReminders = onSchedule(
  {
    schedule: '0 9 * * *',
    timeZone: 'Europe/Istanbul',
    region: REGION,
  },
  async () => {
    await executeWalletExpiryScanner();
  }
);

/**
 * 2. Her 30 dakikada bir onaylı randevuları tarar ve 1 saat kala hatırlatma gönderir.
 */
export const runUpcomingAppointmentReminders = onSchedule(
  {
    schedule: 'every 30 minutes',
    region: REGION,
  },
  async () => {
    await executeUpcomingAppointmentsScanner();
  }
);

/**
 * 3. `periodic_reports/{reportId}` veliyle paylaşıldığında (`sentToParentAt` null -> Timestamp)
 * KVKK onaylı velilere ve öğrenciye özet bildirim gönderir (ham PII / PDF dökümü içermez).
 */
export const onPeriodicReportWrittenNotify = onDocumentWritten(
  {
    document: 'periodic_reports/{reportId}',
    database: FIRESTORE_DATABASE_ID,
    region: REGION,
  },
  async (event) => {
    const afterData = event.data?.after.data() as Record<string, unknown> | undefined;
    if (!afterData) return;

    const beforeData = event.data?.before.data() as Record<string, unknown> | undefined;
    const policy = await loadCommsPolicy(db);
    if (!policy.automations.periodicReportNotifyEnabled) return;

    const reportId = event.params.reportId;
    const studentId = String(afterData.studentId ?? '').trim();
    if (!studentId) return;

    const hadParentShare = Boolean(beforeData?.sentToParentAt);
    const hasParentShare = Boolean(afterData.sentToParentAt);
    const periodLabel = `${String(afterData.periodStart ?? '')} – ${String(afterData.periodEnd ?? '')}`.trim();
    const orgId = (afterData.orgId as string | null) ?? null;

    if (!hadParentShare && hasParentShare) {
      const verifiedParents = await listVerifiedParentsForStudent(studentId);
      for (const parent of verifiedParents) {
        await dispatchMultiChannelNotification(db, {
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
      await dispatchMultiChannelNotification(db, {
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
  }
);

/**
 * 4. `turnstile_logs/{logId}` oluştuğunda KVKK onaylı velilere sessiz saatleri atlayarak
 * (`bypassQuietHours: true`) anlık giriş/çıkış bildirimi gönderir.
 */
export const onTurnstileLogCreatedNotify = onDocumentCreated(
  {
    document: 'turnstile_logs/{logId}',
    database: FIRESTORE_DATABASE_ID,
    region: REGION,
  },
  async (event) => {
    const snap = event.data;
    if (!snap) return;

    const data = snap.data() as Record<string, unknown>;
    const policy = await loadCommsPolicy(db);
    if (!policy.automations.turnstileNotifyEnabled) return;

    const userId = typeof data.userId === 'string' ? data.userId.trim() : '';
    if (!userId) return;

    const verifiedParents = await listVerifiedParentsForStudent(userId);
    if (verifiedParents.length === 0) return;

    const orgId = typeof data.orgId === 'string' ? data.orgId : null;
    let orgName = 'Kurum';
    if (orgId) {
      const orgSnap = await db.collection('organizations').doc(orgId).get();
      if (orgSnap.exists) {
        orgName = String(orgSnap.data()?.name ?? 'Kurum');
      }
    }

    const directionLabel = data.direction === 'out' ? 'çıkış' : 'giriş';
    const occurredAt = data.occurredAt as Timestamp | undefined;
    const occurredMs =
      occurredAt && typeof occurredAt.toMillis === 'function'
        ? occurredAt.toMillis()
        : Date.now();
    const occurredTime = formatIstanbulTimeHHMM(occurredMs);

    let notifiedAny = false;
    for (const parent of verifiedParents) {
      const res = await dispatchMultiChannelNotification(db, {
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
      if (
        res.outcomes.some(
          (o) =>
            o.status === 'sent' ||
            o.status === 'mock_sent' ||
            o.status === 'queued_firebase_mail'
        )
      ) {
        notifiedAny = true;
      }
    }

    if (notifiedAny && data.parentNotified !== true) {
      await snap.ref.update({ parentNotified: true });
    }
  }
);

/**
 * 5. Yönetici Canlı Kanal Testi (`isSuperAdmin || isHqAdmin` korumalı).
 */
export const sendTestChannelNotification = onCall(
  {
    region: REGION,
  },
  async (request) => {
    if (!request.auth?.uid) {
      throw new HttpsError('unauthenticated', 'Oturum açmanız gerekiyor.');
    }
    await assertHqOrSuperAdmin(request.auth.uid);

    const payload = (request.data ?? {}) as {
      channel?: CommsChannel;
      eventType?: CommsEventType;
      recipientUid?: string;
      overrideContact?: string | null;
      customMessage?: string | null;
    };

    const allowedChannels: CommsChannel[] = ['in_app', 'whatsapp', 'email', 'push'];
    const channel: CommsChannel = allowedChannels.includes(payload.channel as CommsChannel)
      ? (payload.channel as CommsChannel)
      : 'whatsapp';

    const allowedEvents: CommsEventType[] = [
      'wallet_expiring_soon',
      'appointment_reminder_1h',
      'weekly_report_shared',
      'turnstile_entry_exit',
      'payment_succeeded',
      'system_announcement',
    ];
    const eventType: CommsEventType = allowedEvents.includes(payload.eventType as CommsEventType)
      ? (payload.eventType as CommsEventType)
      : 'system_announcement';

    const targetUid = (payload.recipientUid?.trim() || request.auth.uid).slice(0, 128);

    const result = await dispatchMultiChannelNotification(db, {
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
        periodEndDate: formatIstanbulDateIso(Date.now() + 2 * 86_400_000),
        appointmentDate: formatIstanbulDateIso(Date.now()),
        startTime: '17:00',
        counterpartName: 'Örnek Koç',
        periodLabel: 'Haftalık Test Dönemi',
        orgName: 'Ömer Nasuh Akademi Merkez',
        occurredTime: formatIstanbulTimeHHMM(Date.now()),
        directionLabel: 'giriş',
        amountText: '1.250 TL',
        referenceId: 'TEST-REF-001',
        message: payload.customMessage?.trim() || 'Çok kanallı iletişim motoru bağlantı testi.',
      },
    });

    const outcome = result.outcomes[0];

    await db.collection('audit_logs').add({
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
      createdAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + NINETY_DAYS_MS),
    });

    return {
      deliveryMode: outcome?.deliveryMode ?? 'emulator_mock',
      status: outcome?.status ?? 'failed',
      renderedText: `${result.renderedTitle}\n\n${result.renderedBody}`,
      providerMessageId: outcome?.providerMessageId ?? null,
      errorMessage: outcome?.errorMessage ?? null,
    };
  }
);

/**
 * 6. Yönetici Manuel Otomasyon Tarayıcısı (`wallet_expiry | upcoming_appointments`).
 */
export const runCommsAutomationNow = onCall(
  {
    region: REGION,
  },
  async (request) => {
    if (!request.auth?.uid) {
      throw new HttpsError('unauthenticated', 'Oturum açmanız gerekiyor.');
    }
    await assertHqOrSuperAdmin(request.auth.uid);

    const payload = (request.data ?? {}) as { job?: 'wallet_expiry' | 'upcoming_appointments' };
    const job =
      payload.job === 'upcoming_appointments' ? 'upcoming_appointments' : 'wallet_expiry';

    const summary =
      job === 'wallet_expiry'
        ? await executeWalletExpiryScanner()
        : await executeUpcomingAppointmentsScanner();

    await db.collection('audit_logs').add({
      orgId: null,
      performedBy: request.auth.uid,
      actionType: 'comms.automation_manual_run',
      targetCollection: 'communication_logs',
      targetDocId: job,
      changes: summary,
      ipAddress: null,
      userAgent: null,
      createdAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + NINETY_DAYS_MS),
    });

    return { job, ...summary };
  }
);

/**
 * 7. WhatsApp (Twilio / Meta Cloud) Teslimat Durumu (Delivery Receipt) Webhook'u.
 * İmza doğrulaması başarısız olursa `403 Forbidden` döner ve `error_logs` yazar.
 */
export const handleWhatsAppStatusWebhook = onRequest(
  {
    region: REGION,
  },
  async (req, res) => {
    // Meta Cloud API webhook verification challenge (GET)
    if (req.method === 'GET') {
      const mode = String(req.query['hub.mode'] ?? '');
      const token = String(req.query['hub.verify_token'] ?? '');
      const challenge = String(req.query['hub.challenge'] ?? '');
      const expectedToken = getWhatsAppWebhookSecret('meta_cloud');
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
    const provider: 'twilio' | 'meta_cloud' = twilioSig ? 'twilio' : 'meta_cloud';
    const signatureHeader = provider === 'twilio' ? twilioSig : metaSig;
    const secret = getWhatsAppWebhookSecret(provider);

    const requestUrl = `${req.protocol}://${req.get('host') ?? ''}${req.originalUrl}`;
    const bodyObj =
      req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};

    const twilioFormParams: Record<string, string> = {};
    if (provider === 'twilio') {
      for (const [k, v] of Object.entries(bodyObj)) {
        twilioFormParams[k] = String(v ?? '');
      }
    }

    const isValidSignature = verifyWhatsAppWebhookSignature(provider, {
      secret,
      signatureHeader,
      requestUrl,
      twilioFormParams,
      rawBody: req.rawBody ?? JSON.stringify(bodyObj),
    });

    if (!isValidSignature) {
      await db.collection('error_logs').add({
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
        createdAt: FieldValue.serverTimestamp(),
        expiresAt: Timestamp.fromMillis(Date.now() + NINETY_DAYS_MS),
      });
      res.status(403).json({ ok: false, error: 'invalid_signature' });
      return;
    }

    const statusUpdates: Array<{ providerMessageId: string; nextStatus: 'delivered' | 'read' | 'failed'; errorMessage?: string }> = [];

    if (provider === 'twilio') {
      const sid = String(bodyObj.MessageSid ?? bodyObj.SmsSid ?? '').trim();
      const rawStatus = String(bodyObj.MessageStatus ?? bodyObj.SmsStatus ?? '').toLowerCase();
      if (sid) {
        if (rawStatus === 'delivered') {
          statusUpdates.push({ providerMessageId: sid, nextStatus: 'delivered' });
        } else if (rawStatus === 'read') {
          statusUpdates.push({ providerMessageId: sid, nextStatus: 'read' });
        } else if (rawStatus === 'failed' || rawStatus === 'undelivered') {
          statusUpdates.push({
            providerMessageId: sid,
            nextStatus: 'failed',
            errorMessage: String(bodyObj.ErrorCode ?? rawStatus),
          });
        }
      }
    } else {
      // Meta Cloud API nested status updates
      const entries = Array.isArray(bodyObj.entry) ? bodyObj.entry : [];
      for (const entry of entries) {
        const changes = Array.isArray((entry as { changes?: unknown[] }).changes)
          ? ((entry as { changes: unknown[] }).changes)
          : [];
        for (const change of changes) {
          const val = (change as { value?: { statuses?: unknown[] } }).value;
          const statuses = Array.isArray(val?.statuses) ? val.statuses : [];
          for (const st of statuses) {
            const stObj = st as { id?: string; status?: string; errors?: Array<{ title?: string }> };
            const id = String(stObj.id ?? '').trim();
            const rawStatus = String(stObj.status ?? '').toLowerCase();
            if (!id) continue;
            if (rawStatus === 'delivered') {
              statusUpdates.push({ providerMessageId: id, nextStatus: 'delivered' });
            } else if (rawStatus === 'read') {
              statusUpdates.push({ providerMessageId: id, nextStatus: 'read' });
            } else if (rawStatus === 'failed') {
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
      const matchSnap = await db
        .collection('communication_logs')
        .where('providerMessageId', '==', upd.providerMessageId)
        .limit(1)
        .get();

      if (matchSnap.empty) continue;
      const docRef = matchSnap.docs[0].ref;
      const currentStatus = String(matchSnap.docs[0].data().deliveryStatus ?? '');
      // İdempotent geçiş: zaten 'read' ise geri 'delivered' yapma
      if (currentStatus === 'read' && upd.nextStatus === 'delivered') continue;
      if (currentStatus === upd.nextStatus) continue;

      await docRef.update({
        deliveryStatus: upd.nextStatus,
        ...(upd.errorMessage
          ? { 'payloadSummary.webhookError': upd.errorMessage.slice(0, 200) }
          : {}),
      });
    }

    res.status(200).json({ ok: true, processed: statusUpdates.length });
  }
);
