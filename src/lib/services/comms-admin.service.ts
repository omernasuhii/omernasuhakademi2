// FILE: src/lib/services/comms-admin.service.ts
import {
  collection,
  getCountFromServer,
  query,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import { SYSTEM_SETTING_IDS } from '@/lib/types/constants';
import type { CommunicationLogDoc } from '@/lib/types/domains/system';
import type { PaginatedResult } from '@/lib/types/primitives';
import { computeChangesDiff } from '@/lib/utils/service-guards';
import { auditService } from './audit.service';
import { AppError, errorService } from './error.service';
import {
  firestoreService,
  getActiveActorContext,
  type WhereClause,
} from './firestore.service';
import type { CommsChannelKey, CommsEventKey } from './functions-client.service';
import { assertNoSecretKeysInConfig } from './system-settings.service';

export type WhatsAppProviderOption = 'twilio' | 'meta_cloud';

export interface CommsTemplateEntry {
  title: string;
  body: string;
}

export interface CommsPolicyConfig {
  whatsappProvider: WhatsAppProviderOption;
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
  templates: Record<CommsEventKey, CommsTemplateEntry>;
}

export interface CommsOverviewMetrics {
  totalLogs: number;
  deliveredOrSentCount: number;
  whatsappCount: number;
  failedCount: number;
  skippedCount: number;
}

export interface CommsDeliveryLogFilters {
  channel?: CommsChannelKey | 'all';
  deliveryStatus?: string | 'all';
  eventType?: CommsEventKey | 'all';
  limit?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}

export interface UserChannelPreferences {
  push: boolean;
  email: boolean;
  whatsapp: boolean;
}

export const COMMS_EVENT_VARIABLES: Record<CommsEventKey, ReadonlyArray<string>> = {
  wallet_expiring_soon: ['recipientName', 'studentName', 'daysLeft', 'periodEndDate'],
  appointment_reminder_1h: ['recipientName', 'appointmentDate', 'startTime', 'counterpartName'],
  weekly_report_shared: ['recipientName', 'studentName', 'periodLabel'],
  turnstile_entry_exit: ['studentName', 'orgName', 'occurredTime', 'directionLabel'],
  payment_succeeded: ['recipientName', 'amountText', 'referenceId'],
  system_announcement: ['recipientName', 'message'],
};

export const DEFAULT_COMMS_TEMPLATES: Record<CommsEventKey, CommsTemplateEntry> = {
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

export function isValidTurkishMobileClient(rawPhone?: string | null): boolean {
  if (!rawPhone || typeof rawPhone !== 'string') return false;
  const trimmed = rawPhone.trim();
  if (!trimmed || trimmed.includes('*') || /[^0-9+\-\s().]/.test(trimmed)) {
    return false;
  }
  let digits = trimmed.replace(/[^0-9]/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 10 && digits.startsWith('5')) return /^5[0-9]{9}$/.test(digits);
  if (digits.length === 11 && digits.startsWith('05')) return /^5[0-9]{9}$/.test(digits.slice(1));
  if (digits.length === 12 && digits.startsWith('905')) return /^5[0-9]{9}$/.test(digits.slice(2));
  return false;
}

export function renderTemplatePreviewClient(
  templateText: string,
  sampleVars: Record<string, string>
): string {
  return templateText.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_m, key: string) => {
    const val = sampleVars[key];
    return val && val.trim().length > 0 ? val : '—';
  });
}

export function readChannelPrefsFromCompletedTours(
  completedTours?: Record<string, boolean> | null
): UserChannelPreferences {
  const map = completedTours ?? {};
  return {
    push: map.comms_optin_push !== false,
    email: map.comms_optin_email !== false,
    whatsapp: map.comms_optin_whatsapp === true,
  };
}

function parseHourSafe(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.min(23, Math.max(0, Math.floor(value)));
  }
  if (typeof value === 'string') {
    const m = value.trim().match(/^(\d{1,2})/);
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (Number.isFinite(n) && n >= 0 && n <= 23) return n;
    }
  }
  return fallback;
}

function padHour(h: number): string {
  return `${String(Math.min(23, Math.max(0, Math.floor(h)))).padStart(2, '0')}:00`;
}

export const commsAdminService = {
  /**
   * `communication_logs` koleksiyonunu tam indirmeden `getCountFromServer` ile özet KPI metrikleri çeker.
   */
  async getCommsOverviewMetrics(): Promise<CommsOverviewMetrics> {
    try {
      const colRef = collection(db, 'communication_logs');
      const [
        totalSnap,
        sentSnap,
        mockSentSnap,
        queuedMailSnap,
        deliveredSnap,
        readSnap,
        whatsappSnap,
        failedSnap,
        optOutSnap,
        quietSnap,
        kvkkSnap,
      ] = await Promise.all([
        getCountFromServer(query(colRef)),
        getCountFromServer(query(colRef, where('deliveryStatus', '==', 'sent'))),
        getCountFromServer(query(colRef, where('deliveryStatus', '==', 'mock_sent'))),
        getCountFromServer(query(colRef, where('deliveryStatus', '==', 'queued_firebase_mail'))),
        getCountFromServer(query(colRef, where('deliveryStatus', '==', 'delivered'))),
        getCountFromServer(query(colRef, where('deliveryStatus', '==', 'read'))),
        getCountFromServer(query(colRef, where('channel', '==', 'whatsapp'))),
        getCountFromServer(query(colRef, where('deliveryStatus', '==', 'failed'))),
        getCountFromServer(query(colRef, where('deliveryStatus', '==', 'skipped_opt_out'))),
        getCountFromServer(query(colRef, where('deliveryStatus', '==', 'skipped_quiet_hours'))),
        getCountFromServer(query(colRef, where('deliveryStatus', '==', 'skipped_kvkk_unverified'))),
      ]);

      return {
        totalLogs: totalSnap.data().count,
        deliveredOrSentCount:
          sentSnap.data().count +
          mockSentSnap.data().count +
          queuedMailSnap.data().count +
          deliveredSnap.data().count +
          readSnap.data().count,
        whatsappCount: whatsappSnap.data().count,
        failedCount: failedSnap.data().count,
        skippedCount:
          optOutSnap.data().count + quietSnap.data().count + kvkkSnap.data().count,
      };
    } catch (err) {
      throw await errorService.capture(err, {
        routePath: '/yonetici/sistem-ayarlari',
        operation: 'commsAdmin.getCommsOverviewMetrics',
        collection: 'communication_logs',
      });
    }
  },

  async getCommsPolicyConfig(): Promise<CommsPolicyConfig> {
    try {
      const docSnap = await firestoreService.getById(
        'system_settings',
        SYSTEM_SETTING_IDS.NOTIFICATIONS
      );
      const raw = (docSnap?.config ?? {}) as Record<string, unknown>;
      const rawChannels = (raw.channels as Record<string, unknown> | undefined) ?? {};
      const rawAuto = (raw.automations as Record<string, unknown> | undefined) ?? {};
      const rawTpl = (raw.templates as Record<string, unknown> | undefined) ?? {};

      const mergedTemplates: Record<CommsEventKey, CommsTemplateEntry> = {
        ...DEFAULT_COMMS_TEMPLATES,
      };
      for (const key of Object.keys(DEFAULT_COMMS_TEMPLATES) as CommsEventKey[]) {
        const entry = rawTpl[key] as { title?: unknown; body?: unknown } | undefined;
        if (entry && typeof entry === 'object') {
          mergedTemplates[key] = {
            title:
              typeof entry.title === 'string' && entry.title.trim().length > 0
                ? entry.title
                : DEFAULT_COMMS_TEMPLATES[key].title,
            body:
              typeof entry.body === 'string' && entry.body.trim().length > 0
                ? entry.body
                : DEFAULT_COMMS_TEMPLATES[key].body,
          };
        }
      }

      return {
        whatsappProvider:
          raw.whatsappProvider === 'meta_cloud' ? 'meta_cloud' : 'twilio',
        channels: {
          inApp: rawChannels.inApp !== false,
          whatsapp: rawChannels.whatsapp !== false,
          email: rawChannels.email !== false,
          push: rawChannels.push !== false,
        },
        quietHoursStartHour: parseHourSafe(
          raw.quietHoursStartHour ?? raw.quietHoursStart,
          22
        ),
        quietHoursEndHour: parseHourSafe(
          raw.quietHoursEndHour ?? raw.quietHoursEnd,
          8
        ),
        automations: {
          walletExpiryEnabled: rawAuto.walletExpiryEnabled !== false,
          appointmentReminderEnabled: rawAuto.appointmentReminderEnabled !== false,
          periodicReportNotifyEnabled: rawAuto.periodicReportNotifyEnabled !== false,
          turnstileNotifyEnabled: rawAuto.turnstileNotifyEnabled !== false,
        },
        templates: mergedTemplates,
      };
    } catch (err) {
      throw await errorService.capture(err, {
        routePath: '/yonetici/sistem-ayarlari',
        operation: 'commsAdmin.getCommsPolicyConfig',
        collection: 'system_settings',
      });
    }
  },

  async saveCommsPolicyConfig(policy: CommsPolicyConfig): Promise<void> {
    try {
      const existing = await firestoreService.getById(
        'system_settings',
        SYSTEM_SETTING_IDS.NOTIFICATIONS
      );
      const existingConfig = (existing?.config ?? {}) as Record<string, unknown>;

      const nextConfig: Record<string, unknown> = {
        ...existingConfig,
        whatsappProvider: policy.whatsappProvider,
        channels: {
          inApp: policy.channels.inApp,
          whatsapp: policy.channels.whatsapp,
          email: policy.channels.email,
          push: policy.channels.push,
        },
        quietHoursStartHour: policy.quietHoursStartHour,
        quietHoursEndHour: policy.quietHoursEndHour,
        quietHoursStart: padHour(policy.quietHoursStartHour),
        quietHoursEnd: padHour(policy.quietHoursEndHour),
        automations: { ...policy.automations },
        templates: { ...policy.templates },
      };

      // Secret Manager kalkanı: Firestore'a herhangi bir gizli anahtar / token yazılmasını reddet
      assertNoSecretKeysInConfig(nextConfig, 'system_settings.notifications.config');

      const actor = getActiveActorContext();
      await firestoreService.setWithId(
        'system_settings',
        SYSTEM_SETTING_IDS.NOTIFICATIONS,
        {
          config: nextConfig,
          updatedBy: actor?.uid ?? null,
        },
        { audit: false }
      );

      const diff = computeChangesDiff(existingConfig, nextConfig);
      await auditService.record({
        orgId: null,
        performedBy: actor?.uid ?? null,
        actionType: 'settings_update',
        targetCollection: 'system_settings',
        targetDocId: SYSTEM_SETTING_IDS.NOTIFICATIONS,
        changesDiff: diff ?? {
          config: {
            from: existingConfig,
            to: nextConfig,
            before: existingConfig,
            after: nextConfig,
          },
        },
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw await errorService.capture(err, {
        routePath: '/yonetici/sistem-ayarlari',
        operation: 'commsAdmin.saveCommsPolicyConfig',
        collection: 'system_settings',
      });
    }
  },

  async listCommsDeliveryLogsPaginated(
    filters: CommsDeliveryLogFilters = {}
  ): Promise<
    PaginatedResult<CommunicationLogDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    try {
      const whereClauses: WhereClause[] = [];
      if (filters.channel && filters.channel !== 'all') {
        whereClauses.push({ field: 'channel', op: '==', value: filters.channel });
      }
      if (filters.deliveryStatus && filters.deliveryStatus !== 'all') {
        whereClauses.push({
          field: 'deliveryStatus',
          op: '==',
          value: filters.deliveryStatus,
        });
      }
      if (filters.eventType && filters.eventType !== 'all') {
        whereClauses.push({
          field: 'templateName',
          op: '==',
          value: filters.eventType,
        });
      }

      return await firestoreService.getPaginated('communication_logs', {
        where: whereClauses,
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: filters.limit ?? 20,
        cursor: filters.cursor ?? null,
        includeDeleted: true,
      });
    } catch (err) {
      throw await errorService.capture(err, {
        routePath: '/yonetici/sistem-ayarlari',
        operation: 'commsAdmin.listCommsDeliveryLogsPaginated',
        collection: 'communication_logs',
      });
    }
  },

  /**
   * Kullanıcının çok kanallı iletişim onay tercihlerini `users/{uid}.completedTours`
   * haritası içinde şemaya %100 sadık kalarak günceller ve denetim izi kaydeder.
   */
  async updateMyChannelPreferences(
    uid: string,
    existingCompletedTours: Record<string, boolean> | undefined,
    prefs: UserChannelPreferences
  ): Promise<Record<string, boolean>> {
    try {
      const prevMap = { ...(existingCompletedTours ?? {}) };
      const nextCompletedTours: Record<string, boolean> = {
        ...prevMap,
        comms_optin_push: prefs.push,
        comms_optin_email: prefs.email,
        comms_optin_whatsapp: prefs.whatsapp,
      };

      await firestoreService.update(
        'users',
        uid,
        {
          completedTours: nextCompletedTours,
        },
        { audit: false }
      );

      await auditService.record({
        orgId: null,
        performedBy: uid,
        actionType: 'update',
        targetCollection: 'users',
        targetDocId: uid,
        changesDiff: {
          commsChannelPreferences: {
            from: readChannelPrefsFromCompletedTours(prevMap),
            to: prefs,
            before: readChannelPrefsFromCompletedTours(prevMap),
            after: prefs,
          },
        },
      });

      return nextCompletedTours;
    } catch (err) {
      throw await errorService.capture(err, {
        routePath: 'settings/channel-preferences',
        operation: 'commsAdmin.updateMyChannelPreferences',
        collection: 'users',
      });
    }
  },
};

