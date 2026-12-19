// FILE: scripts/seed/system-settings.seed.ts
import type { Firestore } from 'firebase-admin/firestore';
import { FieldValue } from 'firebase-admin/firestore';
import {
  BUSINESS_DEFAULTS,
  SYSTEM_SETTING_IDS,
  TTL_DAYS,
  type SystemSettingId,
} from '../../src/lib/types/constants';

export interface SystemSettingSeedRecord {
  id: SystemSettingId;
  config: Record<string, unknown>;
}

/**
 * 6 Çekirdek `system_settings` dokümanı.
 * SIFIR GİZLİ ANAHTAR: Hiçbir API anahtarı, PayTR/iyzico secret/salt veya Twilio authToken içermez.
 */
export function buildSystemSettingsSeedData(): SystemSettingSeedRecord[] {
  return [
    {
      id: SYSTEM_SETTING_IDS.SYSTEM,
      config: {
        appName: 'Eğitim Ekosistemi',
        defaultLocale: 'tr',
        supportedLocales: ['tr', 'en'],
        defaultTimezone: 'Europe/Istanbul',
        demoDurationHours: 72,
        maintenanceMode: false,
        maxActiveCourseOrgsPerStudent: BUSINESS_DEFAULTS.MAX_ACTIVE_COURSE_ORGS,
        maxActiveCoachesPerStudent: BUSINESS_DEFAULTS.MAX_ACTIVE_COACHES,
        freeStudentDefaultAiMonthlyQuota:
          BUSINESS_DEFAULTS.FREE_STUDENT_DEFAULT_AI_QUOTA,
        ttlDays: { ...TTL_DAYS },
      },
    },
    {
      id: SYSTEM_SETTING_IDS.FINANCIAL,
      config: {
        defaultCurrency: 'TRY',
        coachPrepaidCycleDays: BUSINESS_DEFAULTS.COACH_PREPAID_CYCLE_DAYS,
        coachPrepaidGracePeriodDays: BUSINESS_DEFAULTS.GRACE_PERIOD_DAYS,
        prepaidTiers: {
          bronze: { code: 'bronze', label: 'Bronz Koçluk Kademesi', cycleDays: 28, recommendedFeeTry: 1200 },
          silver: { code: 'silver', label: 'Gümüş Koçluk Kademesi', cycleDays: 28, recommendedFeeTry: 2000 },
          gold: { code: 'gold', label: 'Altın Koçluk Kademesi', cycleDays: 28, recommendedFeeTry: 3200 },
        },
        platformCommissionPercent: {
          coachingPrepaid: 12,
          storeOrder: 8,
          publisherDigital: 15,
        },
        activePaymentProviderMode: 'server_env_only',
        lockableCoachingFeatureKeys: [
          'coach_weekly_program',
          'coach_assigned_books',
          'coach_exam_prescription',
          'coach_direct_messaging',
        ],
      },
    },
    {
      id: SYSTEM_SETTING_IDS.REFERRAL,
      config: {
        enabled: true,
        referrerBonusTry: 150,
        refereeBonusTry: 100,
        chocolateRewardThresholdXp: 2500,
        maxMonthlyReferralsPerUser: 20,
      },
    },
    {
      id: SYSTEM_SETTING_IDS.NOTIFICATIONS,
      config: {
        inAppEnabled: true,
        pushFcmEnabled: true,
        emailDigestEnabled: true,
        whatsappWebhookMode: 'server_env_only',
        quietHoursStart: '22:30',
        quietHoursEnd: '07:30',
        prepaidRenewalReminderDaysBefore: [7, 3, 1],
      },
    },
    {
      id: SYSTEM_SETTING_IDS.SECURITY,
      config: {
        requireKvkkConsentForParentPsychometrics: true,
        requireKvkkConsentForCoachPsychometrics: true,
        antiPoachingDefaultEnabled: true,
        maxAvatarUploadBytes: 2 * 1024 * 1024,
        maxQuestionVaultUploadBytes: 5 * 1024 * 1024,
        rateLimitsPerMinute: {
          loginAttempt: 10,
          aiAssistantQuery: 15,
          crmFormSubmission: 10,
        },
      },
    },
    {
      id: SYSTEM_SETTING_IDS.CURRICULUM_RULES,
      config: {
        supportedExamTypes: ['tyt_genel', 'ayt_genel', 'tyt_brans', 'lgs', 'ydt'],
        gradeLevels: [
          { id: 'grade_8', label: '8. Sınıf (LGS)', examTrack: 'LGS' },
          { id: 'grade_9', label: '9. Sınıf', examTrack: 'YKS_TEMEL' },
          { id: 'grade_10', label: '10. Sınıf', examTrack: 'YKS_TEMEL' },
          { id: 'grade_11', label: '11. Sınıf', examTrack: 'YKS' },
          { id: 'grade_12', label: '12. Sınıf (YKS)', examTrack: 'YKS' },
          { id: 'mezun', label: 'Mezun (YKS)', examTrack: 'YKS' },
        ],
        branches: [
          { code: 'SAY', label: 'Sayısal' },
          { code: 'EA', label: 'Eşit Ağırlık' },
          { code: 'SOZ', label: 'Sözel' },
          { code: 'DIL', label: 'Yabancı Dil (YDT)' },
          { code: 'GENEL', label: 'Genel / LGS' },
        ],
        netCalculationDivisor: 4,
      },
    },
  ];
}

export async function seedSystemSettings(
  db: Firestore,
  options: { dryRun?: boolean; actorUid?: string } = {}
): Promise<{ count: number; settingIds: SystemSettingId[] }> {
  const settings = buildSystemSettingsSeedData();
  if (options.dryRun) {
    return {
      count: settings.length,
      settingIds: settings.map((s) => s.id),
    };
  }

  const batch = db.batch();
  for (const item of settings) {
    const ref = db.collection('system_settings').doc(item.id);
    batch.set(
      ref,
      {
        id: item.id,
        config: item.config,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: options.actorUid ?? 'system_phase0_seed',
      },
      { merge: true }
    );
  }
  await batch.commit();

  return {
    count: settings.length,
    settingIds: settings.map((s) => s.id),
  };
}
