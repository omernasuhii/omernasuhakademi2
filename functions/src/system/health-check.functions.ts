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
    twilioWhatsApp: GoLiveSecretServiceStatus;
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
      twilioWhatsApp: summarizeSecretGroup([
        hasServerSecret('TWILIO_ACCOUNT_SID'),
        hasServerSecret('TWILIO_AUTH_TOKEN'),
        hasServerSecret('TWILIO_WHATSAPP_FROM'),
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
    if (!secrets.paytr.configured) {
      warningCodes.push('NO_PAYMENT_GATEWAY_CONFIGURED');
    }
    if (!secrets.twilioWhatsApp.configured) {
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
            twilioWhatsApp: secrets.twilioWhatsApp.configured,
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

/**
 * HQ / Süper Admin yetkisiyle sunucu tarafındaki gizli anahtarların yapılandırma durumunu
 * (hiçbir gizli değer sızdırmadan yalnızca boolean/sayaç olarak) döndürür.
 */
export const getServerSecretsStatus = onCall(
  {
    region: REGION,
    cors: true,
    timeoutSeconds: 15,
    memory: '128MiB',
  },
  async (request): Promise<{ secrets: GoLiveReadinessReport['secrets'] }> => {
    if (!request.auth?.uid) {
      throw new HttpsError(
        'unauthenticated',
        'Gizli anahtar durumunu görüntülemek için oturum açmalısınız.'
      );
    }

    const token = (request.auth.token ?? {}) as Record<string, unknown>;
    const email = typeof token.email === 'string' ? token.email.toLowerCase() : '';
    const bootstrapAdminEmail = (
      process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL?.trim().toLowerCase() ?? ''
    );
    const tokenRole =
      typeof token.role === 'string'
        ? token.role
        : typeof token.roleId === 'string'
          ? token.roleId
          : '';

    let isAllowed =
      token.isSuperAdmin === true ||
      token.isHqAdmin === true ||
      tokenRole === 'super_admin' ||
      tokenRole === 'hq_admin' ||
      (Boolean(bootstrapAdminEmail) && email === bootstrapAdminEmail);

    if (!isAllowed) {
      const userSnap = await db.collection('users').doc(request.auth.uid).get();
      const userData = userSnap.data();
      const dbRole =
        typeof userData?.primaryRoleId === 'string'
          ? userData.primaryRoleId
          : typeof userData?.roleId === 'string'
            ? userData.roleId
            : '';
      isAllowed = dbRole === 'super_admin' || dbRole === 'hq_admin';
    }

    if (!isAllowed) {
      throw new HttpsError(
        'permission-denied',
        'Bu işlem için Genel Merkez yöneticisi yetkisi gereklidir.'
      );
    }

    return {
      secrets: {
        gemini: summarizeSecretGroup([hasServerSecret('GEMINI_API_KEY')]),
        paytr: summarizeSecretGroup([
          hasServerSecret('PAYTR_MERCHANT_ID'),
          hasServerSecret('PAYTR_MERCHANT_KEY'),
          hasServerSecret('PAYTR_MERCHANT_SALT'),
        ]),
        twilioWhatsApp: summarizeSecretGroup([
          hasServerSecret('TWILIO_ACCOUNT_SID'),
          hasServerSecret('TWILIO_AUTH_TOKEN'),
          hasServerSecret('TWILIO_WHATSAPP_FROM'),
        ]),
        firebaseNativeMail: {
          configured: true,
          mode: 'firebase_auth_and_trigger_email',
        },
      },
    };
  }
);

