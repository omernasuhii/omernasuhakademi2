// FILE: src/lib/services/system-settings.service.ts
import type {
  DocumentData,
  QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  BUSINESS_DEFAULTS,
  SYSTEM_SETTING_IDS,
  type SystemSettingId,
} from '@/lib/types/constants';
import type {
  CommunicationLogDoc,
  NotificationDoc,
  SystemSettingDoc,
} from '@/lib/types/domains/system';
import type { PaginatedResult } from '@/lib/types/primitives';
import { computeChangesDiff } from '@/lib/utils/service-guards';
import { auditService } from './audit.service';
import { AppError } from './error.service';
import {
  firestoreService,
  getActiveActorContext,
  type WhereClause,
} from './firestore.service';

export interface SystemConfigPayload {
  platformName: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  defaultLocale: string;
  defaultCity: string;
  demoDurationHours: number;
  maxUploadSizeMb: number;
  maxAvatarSizeMb: number;
}

export interface FinancialPrepaidTiersConfig {
  bronze: number;
  silver: number;
  gold: number;
}

export interface FinancialQuotaPackagesConfig {
  tutor_10: number;
  tutor_25: number;
  store_standard: number;
  library_pro: number;
  institution_100: number;
}

export interface FinancialConfigPayload {
  currency: string;
  defaultVatRate: number;
  coachPrepaid28dPerStudent: number;
  gracePeriodDays: number;
  prepaidTiers: FinancialPrepaidTiersConfig;
  quotaPackages: FinancialQuotaPackagesConfig;
}

export interface ReferralConfigPayload {
  isEnabled: boolean;
  inviterBonusAmount: number;
  inviteeBonusAmount: number;
  chocolateBankEnabled: boolean;
  chocolateRewardThreshold: number;
  monthlyMaxRewardCount: number;
}

export interface NotificationsConfigPayload {
  channels: {
    inApp: boolean;
    email: boolean;
    whatsapp: boolean;
    push: boolean;
  };
  templateNames: {
    welcome: string;
    coachReminder: string;
    paymentAlert: string;
    examPublished: string;
  };
  quietHoursStart: string;
  quietHoursEnd: string;
}

export interface SecurityConfigPayload {
  rateLimits: {
    loginMaxAttemptsPerMin: number;
    otpMaxAttemptsPerHour: number;
    apiRequestsPerMin: number;
  };
  discoveryContactMaskingEnabled: boolean;
  antiPoachingDefaultEnabled: boolean;
  bypassPhoneVerification: boolean;
  sessionTimeoutMinutes: number;
}

export interface CurriculumRulesConfigPayload {
  activeExamTypes: string[];
  maxActiveCourseOrgs: number;
  maxActiveCoaches: number;
  freeStudentDefaultAiQuota: number;
  weeklyProgramAutoPublishDay: string;
  requireCoachApprovalForPublish: boolean;
}

export interface SettingsConfigMap {
  system: SystemConfigPayload;
  financial: FinancialConfigPayload;
  referral: ReferralConfigPayload;
  notifications: NotificationsConfigPayload;
  security: SecurityConfigPayload;
  curriculum_rules: CurriculumRulesConfigPayload;
}

export interface LoadedSettingEntry<K extends SystemSettingId = SystemSettingId> {
  id: K;
  config: SettingsConfigMap[K];
  updatedAt: SystemSettingDoc['updatedAt'] | null;
  updatedBy: string | null;
  isPersisted: boolean;
}

export type LoadedSettingsRecord = {
  [K in SystemSettingId]: LoadedSettingEntry<K>;
};

export interface ListCommunicationLogsFilters {
  channel?: string | 'all';
  deliveryStatus?: string | 'all';
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface DeliveryHealthMetrics {
  totalLogs24h: number;
  dailyNotificationDeliveryRate: number;
  whatsappTotal24h: number;
  whatsappDeliveryFailureRate: number;
}

export interface ListNotificationsFilters {
  notifType?: string | 'all';
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export const ALL_SYSTEM_SETTING_IDS: ReadonlyArray<SystemSettingId> = [
  SYSTEM_SETTING_IDS.SYSTEM,
  SYSTEM_SETTING_IDS.FINANCIAL,
  SYSTEM_SETTING_IDS.REFERRAL,
  SYSTEM_SETTING_IDS.NOTIFICATIONS,
  SYSTEM_SETTING_IDS.SECURITY,
  SYSTEM_SETTING_IDS.CURRICULUM_RULES,
];

export const DEFAULT_SETTINGS_CONFIG: SettingsConfigMap = {
  system: {
    platformName: 'Ömer Nasuh Akademi',
    maintenanceMode: false,
    maintenanceMessage:
      'Sistem bakımı yapılmaktadır. Kısa süre içinde yeniden aktif olacaktır.',
    defaultLocale: 'tr',
    defaultCity: 'Aksaray',
    demoDurationHours: 48,
    maxUploadSizeMb: 15,
    maxAvatarSizeMb: 4,
  },
  financial: {
    currency: 'TRY',
    defaultVatRate: 20,
    coachPrepaid28dPerStudent: 250,
    gracePeriodDays: BUSINESS_DEFAULTS.GRACE_PERIOD_DAYS,
    prepaidTiers: {
      bronze: 250,
      silver: 450,
      gold: 750,
    },
    quotaPackages: {
      tutor_10: 490,
      tutor_25: 990,
      store_standard: 1290,
      library_pro: 1890,
      institution_100: 4990,
    },
  },
  referral: {
    isEnabled: true,
    inviterBonusAmount: 100,
    inviteeBonusAmount: 75,
    chocolateBankEnabled: true,
    chocolateRewardThreshold: 5,
    monthlyMaxRewardCount: 20,
  },
  notifications: {
    channels: {
      inApp: true,
      email: true,
      whatsapp: true,
      push: true,
    },
    templateNames: {
      welcome: 'tpl_welcome_tr_v1',
      coachReminder: 'tpl_coach_cycle_reminder_tr',
      paymentAlert: 'tpl_prepaid_grace_alert_tr',
      examPublished: 'tpl_exam_result_ready_tr',
    },
    quietHoursStart: '22:30',
    quietHoursEnd: '08:00',
  },
  security: {
    rateLimits: {
      loginMaxAttemptsPerMin: 10,
      otpMaxAttemptsPerHour: 5,
      apiRequestsPerMin: 120,
    },
    discoveryContactMaskingEnabled: true,
    antiPoachingDefaultEnabled: true,
    bypassPhoneVerification: false,
    sessionTimeoutMinutes: 480,
  },
  curriculum_rules: {
    activeExamTypes: ['LGS', 'TYT', 'AYT', 'YDT', 'KPSS'],
    maxActiveCourseOrgs: BUSINESS_DEFAULTS.MAX_ACTIVE_COURSE_ORGS,
    maxActiveCoaches: BUSINESS_DEFAULTS.MAX_ACTIVE_COACHES,
    freeStudentDefaultAiQuota: BUSINESS_DEFAULTS.FREE_STUDENT_DEFAULT_AI_QUOTA,
    weeklyProgramAutoPublishDay: 'sunday',
    requireCoachApprovalForPublish: false,
  },
};

const FORBIDDEN_SECRET_KEY_REGEX =
  /(secret|api_?key|auth_?token|access_?token|refresh_?token|merchant_?key|merchant_?salt|private_?key|password|passwd|client_?secret|signing_?secret)/i;

const FORBIDDEN_SECRET_VALUE_PATTERNS: ReadonlyArray<RegExp> = [
  /AIza[0-9A-Za-z_-]{20,}/,
  /sk-[0-9A-Za-z_-]{16,}/,
  /sk_(live|test)_[0-9A-Za-z]{12,}/i,
  /pk_(live|test)_[0-9A-Za-z]{12,}/i,
  /ghp_[0-9A-Za-z]{20,}/,
  /xox[baprs]-[0-9A-Za-z-]{10,}/i,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i,
  /^eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\./,
];

/**
 * Gizli Anahtar Reddetme Kalkanı:
 * `system_settings.config` içine PayTR/iyzico secret/salt, Twilio authToken,
 * Gemini API key veya herhangi bir özel token yazılmasını hem anahtar adında
 * hem de değer kalıbında özyinelemeli olarak engeller.
 */
export function assertNoSecretKeysInConfig(
  value: unknown,
  path = 'config',
  depth = 0
): void {
  if (depth > 12 || value === null || value === undefined) {
    return;
  }

  if (typeof value === 'string') {
    for (const pattern of FORBIDDEN_SECRET_VALUE_PATTERNS) {
      if (pattern.test(value)) {
        throw new AppError(
          'SECRET_KEY_IN_SETTINGS_FORBIDDEN',
          `Güvenlik ihlali: "${path}" alanında gizli anahtar veya token kalıbı tespit edildi. API anahtarları yalnızca Google Cloud Secret Manager üzerinde saklanmalıdır.`,
          'critical',
          { fieldPath: path }
        );
      }
    }
    return;
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      assertNoSecretKeysInConfig(value[i], `${path}[${i}]`, depth + 1);
    }
    return;
  }

  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    for (const [key, nestedVal] of entries) {
      const nextPath = `${path}.${key}`;
      if (FORBIDDEN_SECRET_KEY_REGEX.test(key)) {
        throw new AppError(
          'SECRET_KEY_IN_SETTINGS_FORBIDDEN',
          `Güvenlik ihlali: "${nextPath}" anahtar adı sistem ayarlarında yasaktır. Gizli anahtarlar Google Cloud Secret Manager üzerinden yönetilmelidir.`,
          'critical',
          { fieldPath: nextPath, forbiddenKey: key }
        );
      }
      assertNoSecretKeysInConfig(nestedVal, nextPath, depth + 1);
    }
  }
}

function isMissingIndexError(err: unknown): boolean {
  if (err instanceof AppError) {
    return (
      err.code === 'FAILED_PRECONDITION' ||
      err.message.toLowerCase().includes('index')
    );
  }
  if (err instanceof Error) {
    return err.message.toLowerCase().includes('index');
  }
  return false;
}

function toTimestampMillis(value: unknown): number {
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  return 0;
}

function mergeSettingConfig<K extends SystemSettingId>(
  settingId: K,
  rawConfig: Record<string, unknown> | undefined
): SettingsConfigMap[K] {
  const defaults = DEFAULT_SETTINGS_CONFIG[settingId];
  if (!rawConfig) {
    return structuredClone(defaults);
  }
  const merged: Record<string, unknown> = { ...defaults, ...rawConfig };
  for (const [k, defVal] of Object.entries(defaults)) {
    const incomingVal = rawConfig[k];
    if (
      defVal &&
      typeof defVal === 'object' &&
      !Array.isArray(defVal) &&
      incomingVal &&
      typeof incomingVal === 'object' &&
      !Array.isArray(incomingVal)
    ) {
      merged[k] = {
        ...(defVal as Record<string, unknown>),
        ...(incomingVal as Record<string, unknown>),
      };
    }
  }
  return merged as unknown as SettingsConfigMap[K];
}

/**
 * İletişim loglarından teslimat ve WhatsApp hata oranını hesaplayan saf fonksiyon.
 */
export function computeDeliveryHealthFromLogs(
  logs: readonly CommunicationLogDoc[],
  hours = 24
): DeliveryHealthMetrics {
  const cutoffMs = Date.now() - Math.max(1, hours) * 3_600_000;
  const recentLogs = logs.filter(
    (log) => toTimestampMillis(log.createdAt) >= cutoffMs
  );

  const totalLogs24h = recentLogs.length;
  const deliveredCount = recentLogs.filter(
    (log) =>
      log.deliveryStatus === 'delivered' || log.deliveryStatus === 'sent'
  ).length;

  const dailyNotificationDeliveryRate =
    totalLogs24h > 0
      ? Number(((deliveredCount / totalLogs24h) * 100).toFixed(1))
      : 100;

  const whatsappLogs = recentLogs.filter((log) => log.channel === 'whatsapp');
  const whatsappTotal24h = whatsappLogs.length;
  const whatsappFailedCount = whatsappLogs.filter(
    (log) => log.deliveryStatus === 'failed'
  ).length;

  const whatsappDeliveryFailureRate =
    whatsappTotal24h > 0
      ? Number(((whatsappFailedCount / whatsappTotal24h) * 100).toFixed(1))
      : 0;

  return {
    totalLogs24h,
    dailyNotificationDeliveryRate,
    whatsappTotal24h,
    whatsappDeliveryFailureRate,
  };
}

class SystemSettingsService {
  /**
   * 6 kilitli `system_settings` dokümanını okur; henüz Firestore'a yazılmamış
   * kategoriler için tip güvenli varsayılan şemayı birleştirir.
   */
  async getAllSettings(): Promise<LoadedSettingsRecord> {
    const docs = await Promise.all(
      ALL_SYSTEM_SETTING_IDS.map((settingId) =>
        firestoreService.getById('system_settings', settingId)
      )
    );

    const byId = new Map<SystemSettingId, SystemSettingDoc>();
    for (const docItem of docs) {
      if (docItem) {
        byId.set(docItem.id, docItem);
      }
    }

    const buildEntry = <K extends SystemSettingId>(
      id: K
    ): LoadedSettingEntry<K> => {
      const found = byId.get(id);
      return {
        id,
        config: mergeSettingConfig(id, found?.config),
        updatedAt: found?.updatedAt ?? null,
        updatedBy: found?.updatedBy ?? null,
        isPersisted: Boolean(found),
      };
    };

    return {
      system: buildEntry(SYSTEM_SETTING_IDS.SYSTEM),
      financial: buildEntry(SYSTEM_SETTING_IDS.FINANCIAL),
      referral: buildEntry(SYSTEM_SETTING_IDS.REFERRAL),
      notifications: buildEntry(SYSTEM_SETTING_IDS.NOTIFICATIONS),
      security: buildEntry(SYSTEM_SETTING_IDS.SECURITY),
      curriculum_rules: buildEntry(SYSTEM_SETTING_IDS.CURRICULUM_RULES),
    };
  }

  /**
   * Seçili `system_settings/{settingId}` dokümanını gizli anahtar kalkanından geçirir,
   * `updatedBy` damgasıyla kaydeder ve `audit_logs` (`settings_update`) kaydı yazar.
   */
  async saveSettingDoc<K extends SystemSettingId>(
    settingId: K,
    config: SettingsConfigMap[K]
  ): Promise<LoadedSettingEntry<K>> {
    assertNoSecretKeysInConfig(config);

    const actor = getActiveActorContext();
    const existing = await firestoreService.getById(
      'system_settings',
      settingId
    );
    const plainConfig = config as unknown as Record<string, unknown>;

    await firestoreService.setWithId(
      'system_settings',
      settingId,
      {
        config: plainConfig,
        updatedBy: actor?.uid ?? null,
      },
      { audit: false }
    );

    const diff = computeChangesDiff(
      (existing?.config ?? {}) as Record<string, unknown>,
      plainConfig
    );

    await auditService.record({
      orgId: null,
      performedBy: actor?.uid ?? null,
      actionType: 'settings_update',
      targetCollection: 'system_settings',
      targetDocId: settingId,
      changesDiff: diff ?? {
        config: {
          from: existing?.config ?? null,
          to: plainConfig,
          before: existing?.config ?? null,
          after: plainConfig,
        },
      },
    });

    const refreshed = await firestoreService.getById(
      'system_settings',
      settingId
    );

    return {
      id: settingId,
      config: mergeSettingConfig(settingId, refreshed?.config ?? plainConfig),
      updatedAt: refreshed?.updatedAt ?? null,
      updatedBy: refreshed?.updatedBy ?? actor?.uid ?? null,
      isPersisted: true,
    };
  }

  /**
   * `communication_logs` koleksiyonunu kanal & durum filtresi + imleçli sayfalamayla listeler.
   */
  async listCommunicationLogs(
    filters: ListCommunicationLogsFilters = {}
  ): Promise<
    PaginatedResult<CommunicationLogDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const safeLimit = filters.limit ?? 20;
    const whereClauses: WhereClause[] = [];

    if (filters.channel && filters.channel !== 'all') {
      whereClauses.push({
        field: 'channel',
        op: '==',
        value: filters.channel,
      });
    }
    if (filters.deliveryStatus && filters.deliveryStatus !== 'all') {
      whereClauses.push({
        field: 'deliveryStatus',
        op: '==',
        value: filters.deliveryStatus,
      });
    }

    try {
      return await firestoreService.getPaginated('communication_logs', {
        where: whereClauses,
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated(
          'communication_logs',
          {
            orderBy: [{ field: 'createdAt', direction: 'desc' }],
            limit: Math.min(safeLimit * 3, 60),
            cursor: filters.cursor ?? null,
          }
        );
        const filtered = fallback.items.filter((item) => {
          if (
            filters.channel &&
            filters.channel !== 'all' &&
            item.channel !== filters.channel
          ) {
            return false;
          }
          if (
            filters.deliveryStatus &&
            filters.deliveryStatus !== 'all' &&
            item.deliveryStatus !== filters.deliveryStatus
          ) {
            return false;
          }
          return true;
        });
        return {
          items: filtered.slice(0, safeLimit),
          nextCursor: fallback.nextCursor,
          lastCursor: fallback.lastCursor,
          hasMore: fallback.hasMore,
        };
      }
      throw error;
    }
  }

  /**
   * Son `hours` saatteki sınırlı iletişim loglarından teslimat sağlığı yüzdelerini hesaplar.
   */
  async getDeliveryHealthMetrics(hours = 24): Promise<DeliveryHealthMetrics> {
    const recent = await firestoreService.getPaginated('communication_logs', {
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      limit: 100,
    });
    return computeDeliveryHealthFromLogs(recent.items, hours);
  }

  /**
   * `notifications` koleksiyonunu `createdAt DESC` ile imleçli sayfalamayla listeler.
   */
  async listRecentNotifications(
    filters: ListNotificationsFilters = {}
  ): Promise<
    PaginatedResult<NotificationDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const safeLimit = filters.limit ?? 20;
    const whereClauses: WhereClause[] = [];

    if (filters.notifType && filters.notifType !== 'all') {
      whereClauses.push({
        field: 'notifType',
        op: '==',
        value: filters.notifType,
      });
    }

    try {
      return await firestoreService.getPaginated('notifications', {
        where: whereClauses,
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated('notifications', {
          orderBy: [{ field: 'createdAt', direction: 'desc' }],
          limit: Math.min(safeLimit * 3, 60),
          cursor: filters.cursor ?? null,
        });
        const filtered =
          filters.notifType && filters.notifType !== 'all'
            ? fallback.items.filter(
                (item) => item.notifType === filters.notifType
              )
            : fallback.items;
        return {
          items: filtered.slice(0, safeLimit),
          nextCursor: fallback.nextCursor,
          lastCursor: fallback.lastCursor,
          hasMore: fallback.hasMore,
        };
      }
      throw error;
    }
  }

  /**
   * Süper Admin'in kendi hesabına veya seçili test kullanıcısına
   * otomatik `expiresAt` (TTL 90 gün) damgalı test bildirimi gönderir ve `audit_logs` yazar.
   */
  async sendTestNotification(
    targetUserId: string,
    title: string,
    message: string
  ): Promise<NotificationDoc> {
    const actor = getActiveActorContext();
    const cleanUserId = targetUserId.trim();
    const cleanTitle = title.trim();
    const cleanMessage = message.trim();

    if (!cleanUserId || !cleanTitle || !cleanMessage) {
      throw new AppError(
        'VALIDATION_FAILED',
        'Hedef kullanıcı ID, başlık ve bildirim mesajı zorunludur.'
      );
    }

    const notifId = await firestoreService.create(
      'notifications',
      {
        userId: cleanUserId,
        orgId: null,
        notifType: 'system_test',
        title: cleanTitle,
        message: cleanMessage,
        actionLink: '/yonetici/sistem-ayarlari',
        isRead: false,
      },
      { audit: false }
    );

    await auditService.record({
      orgId: null,
      performedBy: actor?.uid ?? null,
      actionType: 'create',
      targetCollection: 'notifications',
      targetDocId: notifId,
      changesDiff: {
        userId: { from: null, to: cleanUserId, before: null, after: cleanUserId },
        notifType: {
          from: null,
          to: 'system_test',
          before: null,
          after: 'system_test',
        },
        title: { from: null, to: cleanTitle, before: null, after: cleanTitle },
      },
    });

    const created = await firestoreService.getById('notifications', notifId);
    if (!created) {
      throw new AppError(
        'NOTIFICATION_CREATE_FAILED',
        'Gönderilen test bildirimi doğrulanamadı.'
      );
    }
    return created;
  }
}

export const systemSettingsService = new SystemSettingsService();
