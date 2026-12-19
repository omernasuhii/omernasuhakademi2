// FILE: functions/src/system/health-check.functions.ts
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import { hasServerSecret } from '../config/server-secrets.js';
import { db, FieldValue } from '../infra/firebase-admin.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';

const REGION = 'europe-west1' as const;

export type GoLiveOverallStatus = 'ready' | 'warnings' | 'blocked';

export type GoLiveActionCode =
  | 'MISSING_SYSTEM_SETTINGS'
  | 'MISSING_ACTIVE_ROLES'
  | 'EMPTY_CURRICULUM'
  | 'RUNNING_IN_EMULATOR'
  | 'MISSING_GEMINI_SECRET'
  | 'NO_PAYMENT_GATEWAY_CONFIGURED'
  | 'NO_WHATSAPP_PROVIDER_CONFIGURED'
  | 'EMPTY_APPROVED_CATALOG';

export interface GoLiveSecretServiceStatus {
  configured: boolean;
  configuredCount: number;
  requiredCount: number;
}

export interface GoLiveNativeMailStatus {
  configured: boolean;
  mode: 'firebase_auth_and_trigger_email';
}

export interface GoLiveReadinessReport {
  checkedAtIso: string;
  region: typeof REGION;
  isEmulator: boolean;
  overallStatus: GoLiveOverallStatus;
  secrets: {
    gemini: GoLiveSecretServiceStatus;
    paytr: GoLiveSecretServiceStatus;
    iyzico: GoLiveSecretServiceStatus;
    twilioWhatsApp: GoLiveSecretServiceStatus;
    metaWhatsApp: GoLiveSecretServiceStatus;
    firebaseNativeMail: GoLiveNativeMailStatus;
  };
  coreData: {
    systemSettingsCount: number;
    curriculumLevelsCount: number;
    curriculumSubjectsCount: number;
    curriculumTopicsCount: number;
    activeRolesCount: number;
    approvedCatalogCount: number;
  };
  actionCodes: GoLiveActionCode[];
}

function summarizeSecretGroup(flags: readonly boolean[]): GoLiveSecretServiceStatus {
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
export const systemHealthPing = onRequest(
  {
    region: REGION,
    cors: true,
    timeoutSeconds: 10,
    memory: '128MiB',
  },
  (req, res) => {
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
  }
);

/**
 * Süper Admin tarafından tek tıkla çalıştırılan Canlıya Geçiş (Go-Live) Hazırlık Denetimi.
 * Yalnızca boolean Secret envanteri ve çekirdek veri count() agregasyonlarını döndürür.
 */
export const getSystemGoLiveReadiness = onCall(
  {
    region: REGION,
    cors: true,
    timeoutSeconds: 30,
  },
  async (request): Promise<GoLiveReadinessReport> => {
    if (!request.auth) {
      throw new HttpsError(
        'unauthenticated',
        'Bu denetimi çalıştırmak için oturum açmalısınız.'
      );
    }

    const token = request.auth.token as Record<string, unknown>;
    if (token.isSuperAdmin !== true) {
      throw new HttpsError(
        'permission-denied',
        'Canlıya geçiş hazırlık denetimi yalnızca Süper Admin yetkisiyle çalıştırılabilir.'
      );
    }

    const isEmulator = process.env.FUNCTIONS_EMULATOR === 'true';

    const secrets: GoLiveReadinessReport['secrets'] = {
      gemini: summarizeSecretGroup([hasServerSecret('GEMINI_API_KEY')]),
      paytr: summarizeSecretGroup([
        hasServerSecret('PAYTR_MERCHANT_ID'),
        hasServerSecret('PAYTR_MERCHANT_KEY'),
        hasServerSecret('PAYTR_MERCHANT_SALT'),
      ]),
      iyzico: summarizeSecretGroup([
        hasServerSecret('IYZICO_API_KEY'),
        hasServerSecret('IYZICO_SECRET_KEY'),
      ]),
      twilioWhatsApp: summarizeSecretGroup([
        hasServerSecret('TWILIO_ACCOUNT_SID'),
        hasServerSecret('TWILIO_AUTH_TOKEN'),
        hasServerSecret('TWILIO_WHATSAPP_FROM'),
      ]),
      metaWhatsApp: summarizeSecretGroup([
        hasServerSecret('META_WHATSAPP_TOKEN'),
        hasServerSecret('META_WHATSAPP_PHONE_ID'),
      ]),
      firebaseNativeMail: {
        configured: true,
        mode: 'firebase_auth_and_trigger_email',
      },
    };

    const [
      settingsAgg,
      levelsAgg,
      subjectsAgg,
      topicsAgg,
      rolesAgg,
      catalogAgg,
    ] = await Promise.all([
      db.collection('system_settings').count().get(),
      db
        .collection('curriculum_levels')
        .where('isDeleted', '==', false)
        .where('isActive', '==', true)
        .count()
        .get(),
      db
        .collection('curriculum_subjects')
        .where('isDeleted', '==', false)
        .where('isActive', '==', true)
        .count()
        .get(),
      db
        .collection('curriculum_topics')
        .where('isDeleted', '==', false)
        .where('isActive', '==', true)
        .count()
        .get(),
      db
        .collection('rbac_roles')
        .where('isDeleted', '==', false)
        .where('isActive', '==', true)
        .count()
        .get(),
      db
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

    const blockingCodes: GoLiveActionCode[] = [];
    const warningCodes: GoLiveActionCode[] = [];

    if (coreData.systemSettingsCount === 0) {
      blockingCodes.push('MISSING_SYSTEM_SETTINGS');
    }
    if (coreData.activeRolesCount === 0) {
      blockingCodes.push('MISSING_ACTIVE_ROLES');
    }
    if (
      coreData.curriculumLevelsCount === 0 ||
      coreData.curriculumSubjectsCount === 0 ||
      coreData.curriculumTopicsCount === 0
    ) {
      blockingCodes.push('EMPTY_CURRICULUM');
    }

    if (isEmulator) {
      warningCodes.push('RUNNING_IN_EMULATOR');
    }
    if (!secrets.gemini.configured) {
      warningCodes.push('MISSING_GEMINI_SECRET');
    }
    if (!secrets.paytr.configured && !secrets.iyzico.configured) {
      warningCodes.push('NO_PAYMENT_GATEWAY_CONFIGURED');
    }
    if (
      !secrets.twilioWhatsApp.configured &&
      !secrets.metaWhatsApp.configured
    ) {
      warningCodes.push('NO_WHATSAPP_PROVIDER_CONFIGURED');
    }
    if (coreData.approvedCatalogCount === 0) {
      warningCodes.push('EMPTY_APPROVED_CATALOG');
    }

    const overallStatus: GoLiveOverallStatus =
      blockingCodes.length > 0
        ? 'blocked'
        : warningCodes.length > 0
          ? 'warnings'
          : 'ready';

    const actionCodes: GoLiveActionCode[] = [...blockingCodes, ...warningCodes];
    const checkedAtIso = new Date().toISOString();

    await db.collection('audit_logs').add({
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
            iyzico: secrets.iyzico.configured,
            twilioWhatsApp: secrets.twilioWhatsApp.configured,
            metaWhatsApp: secrets.metaWhatsApp.configured,
            firebaseNativeMail: secrets.firebaseNativeMail.configured,
          },
        },
      },
      expiresAt: buildTtlTimestamp(365),
      createdAt: FieldValue.serverTimestamp(),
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
  }
);
