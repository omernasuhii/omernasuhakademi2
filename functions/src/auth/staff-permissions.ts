// FILE: functions/src/auth/staff-permissions.ts
import type { Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { db, FieldValue, Timestamp } from '../infra/firebase-admin.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';

const REGION = 'europe-west1';
const BOOTSTRAP_SUPER_ADMIN_EMAIL =
  process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL?.trim().toLowerCase() ?? '';

const END_USER_EXCLUDED_ROLES = new Set<string>([
  'student',
  'parent',
  'coach',
  'private_tutor',
  'publisher',
  'store_admin',
  'library_admin',
  'demo_user',
]);

const EDITABLE_STAFF_ROLE_DEFAULTS: Readonly<
  Record<
    string,
    {
      label: string;
      description: string;
      scope: 'global' | 'organization';
      hierarchyLevel: number;
      allowedPanels: readonly string[];
      allowedRoutes: readonly string[];
      defaultPermissions: readonly string[];
    }
  >
> = {
  hq_admin: {
    label: 'Genel Merkez Operasyon',
    description: 'Ekosistem operasyonları, kurum dönüşümü, onaylar ve finansal izleme yönetimi.',
    scope: 'organization',
    hierarchyLevel: 90,
    allowedPanels: ['admin', 'hq'],
    allowedRoutes: ['/yonetici/*', '/genel-merkez/*'],
    defaultPermissions: [
      'curriculum.manage',
      'catalog.approve',
      'assessments.manage',
      'coaches.approve',
      'crm.manage_leads',
      'crm.convert_to_org',
      'hr.manage_applications',
      'finance.view_ledger',
      'finance.deposit_coach_balance',
      'finance.manage_coupons',
      'reports.export_csv',
      'comms.manage_templates',
      'support.manage_tickets',
      'content.manage_media_i18n',
      'system.manage_settings',
    ],
  },
  curriculum_editor: {
    label: 'Müfredat & Katalog Onay',
    description: 'Müfredat ağacı, sınav soru matrisi, dinamik test motoru ve master kitap onayı.',
    scope: 'global',
    hierarchyLevel: 75,
    allowedPanels: ['admin'],
    allowedRoutes: [
      '/yonetici/ozet',
      '/yonetici/mufredat-katalog',
      '/yonetici/kaynak-takibi',
      '/yonetici/dinamik-test-motoru',
    ],
    defaultPermissions: [
      'curriculum.manage',
      'catalog.approve',
      'assessments.manage',
    ],
  },
  crm_operations: {
    label: 'CRM, İK & Koç Onay',
    description: 'B2B aday hunisi, kuruma dönüştürme, İK başvuruları ve yeni koç/eğitmen doğrulama.',
    scope: 'global',
    hierarchyLevel: 75,
    allowedPanels: ['admin', 'hq'],
    allowedRoutes: [
      '/yonetici/ozet',
      '/yonetici/crm',
      '/yonetici/ik-basvurular',
      '/yonetici/kullanicilar',
      '/genel-merkez/ozet',
      '/genel-merkez/kurumlar',
      '/genel-merkez/risk-buyume',
    ],
    defaultPermissions: [
      'coaches.approve',
      'crm.manage_leads',
      'crm.convert_to_org',
      'hr.manage_applications',
      'reports.export_csv',
    ],
  },
  finance_specialist: {
    label: 'Finans & Cüzdan Uzmanı',
    description: 'Cüzdan hareketleri, koç sistem bakiyesi yükleme, kupon yönetimi ve CSV dışa aktarım.',
    scope: 'global',
    hierarchyLevel: 75,
    allowedPanels: ['admin', 'hq'],
    allowedRoutes: [
      '/yonetici/ozet',
      '/yonetici/ticaret-finans',
      '/genel-merkez/ozet',
      '/genel-merkez/finans-merkezi',
    ],
    defaultPermissions: [
      'finance.view_ledger',
      'finance.deposit_coach_balance',
      'finance.manage_coupons',
      'reports.export_csv',
    ],
  },
  support_moderator: {
    label: 'İletişim & Destek Moderatörü',
    description: 'Bildirim şablonları, gelen kutusu, çoklu dil çevirileri ve kullanıcı destek takibi.',
    scope: 'global',
    hierarchyLevel: 70,
    allowedPanels: ['admin'],
    allowedRoutes: [
      '/yonetici/ozet',
      '/yonetici/gelen-kutusu',
      '/yonetici/medya-i18n-pazarlama',
    ],
    defaultPermissions: [
      'comms.manage_templates',
      'support.manage_tickets',
      'content.manage_media_i18n',
    ],
  },
  institution_admin: {
    label: 'Kurum Yöneticisi',
    description: 'Kurum içi öğrenci havuzu, personel yönetimi, toplu CSV deneme ve turnike kontrolü.',
    scope: 'organization',
    hierarchyLevel: 80,
    allowedPanels: ['institution', 'turnstile'],
    allowedRoutes: ['/kurum/*', '/danisma/*'],
    defaultPermissions: [
      'org.manage_students',
      'org.manage_staff',
      'org.bulk_exams_csv',
      'org.manage_turnstile',
      'reports.export_csv',
    ],
  },
  exam_coordinator: {
    label: 'Ölçme-Değerlendirme Koordinatörü',
    description: 'Kurum geneli toplu CSV deneme yükleme, karne üretimi ve rapor dışa aktarımı.',
    scope: 'organization',
    hierarchyLevel: 60,
    allowedPanels: ['institution'],
    allowedRoutes: [
      '/kurum/ozet',
      '/kurum/kampus-karnesi',
      '/kurum/toplu-deneme-karneleri',
      '/kurum/risk-havuzu',
    ],
    defaultPermissions: ['org.bulk_exams_csv', 'reports.export_csv'],
  },
  turnstile_desk: {
    label: 'Danışma & Turnike Görevlisi',
    description: 'Canlı QR/NFC geçiş, gecikme yoklaması, etkinlik bileti ve ziyaretçi defteri yönetimi.',
    scope: 'organization',
    hierarchyLevel: 50,
    allowedPanels: ['turnstile'],
    allowedRoutes: ['/danisma/*'],
    defaultPermissions: ['org.manage_turnstile'],
  },
};

const ALLOWED_STAFF_PERMISSION_KEYS = new Set<string>([
  'curriculum.manage',
  'catalog.approve',
  'assessments.manage',
  'coaches.approve',
  'crm.manage_leads',
  'crm.convert_to_org',
  'hr.manage_applications',
  'finance.view_ledger',
  'finance.deposit_coach_balance',
  'finance.manage_coupons',
  'reports.export_csv',
  'comms.manage_templates',
  'support.manage_tickets',
  'content.manage_media_i18n',
  'org.manage_students',
  'org.manage_staff',
  'org.bulk_exams_csv',
  'org.manage_turnstile',
  'system.manage_roles',
  'system.manage_module_flags',
  'system.manage_settings',
]);

const ALLOWED_GLOBAL_MODULE_KEYS = new Set<string>([
  'store_marketplace',
  'library_booking',
  'online_courses',
  'academy_events',
  'ai_assistant',
  'ai_question_vault',
  'local_discovery',
  'appointment_system',
  'coaching_workspace',
  'exams_analysis',
  'time_management',
  'personality_assessments',
  'student_community',
  'community_hub',
  'student_entitlements',
  'student_profile',
  'student_settings',
]);

function sanitizePlainText(value: unknown, maxLen: number): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[<>]/g, '').trim();
  if (!cleaned) return null;
  return cleaned.slice(0, maxLen);
}

export function isSuperAdminClaims(
  claims: Record<string, unknown> | undefined | null
): boolean {
  if (!claims) return false;
  if (
    claims.isSuperAdmin === true ||
    claims.role === 'super_admin' ||
    claims.roleId === 'super_admin' ||
    claims.super_admin === true
  ) {
    return true;
  }
  const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
  return (
    BOOTSTRAP_SUPER_ADMIN_EMAIL.length > 0 &&
    email === BOOTSTRAP_SUPER_ADMIN_EMAIL &&
    claims.email_verified === true
  );
}

export function isHqAdminClaims(
  claims: Record<string, unknown> | undefined | null
): boolean {
  if (!claims) return false;
  if (isSuperAdminClaims(claims)) return true;
  return (
    claims.isHqAdmin === true ||
    claims.role === 'hq_admin' ||
    claims.roleId === 'hq_admin' ||
    claims.hq_admin === true
  );
}

function hasRoleInUserDoc(
  userData: Record<string, unknown> | undefined | null,
  targetRoleId: string
): boolean {
  if (!userData || userData.isDeleted === true) return false;
  const activeCtx =
    userData.activeRoleContext && typeof userData.activeRoleContext === 'object'
      ? (userData.activeRoleContext as Record<string, unknown>)
      : null;
  if (targetRoleId === 'super_admin' && userData.isSuperAdmin === true) return true;
  if (targetRoleId === 'super_admin' && userData.super_admin === true) return true;
  if (targetRoleId === 'hq_admin' && userData.isHqAdmin === true) return true;
  if (targetRoleId === 'hq_admin' && userData.hq_admin === true) return true;
  return (
    userData.role === targetRoleId ||
    userData.roleId === targetRoleId ||
    userData.primaryRole === targetRoleId ||
    userData.primaryRoleId === targetRoleId ||
    userData.hqStaffRoleId === targetRoleId ||
    activeCtx?.roleId === targetRoleId
  );
}

function extractMembershipRoles(memData: Record<string, unknown>): string[] {
  if (memData.isDeleted === true || memData.status !== 'active') return [];
  const roles: string[] = [];
  if (typeof memData.roleId === 'string' && memData.roleId.trim()) {
    roles.push(memData.roleId.trim());
  }
  if (Array.isArray(memData.secondaryRoleIds)) {
    for (const r of memData.secondaryRoleIds) {
      if (typeof r === 'string' && r.trim()) roles.push(r.trim());
    }
  }
  return roles;
}

export async function isSuperAdminActor(
  database: Firestore,
  actorUid: string,
  actorClaims?: Record<string, unknown> | null
): Promise<boolean> {
  if (isSuperAdminClaims(actorClaims)) {
    return true;
  }
  const cleanUid = actorUid.trim();
  if (!cleanUid) return false;

  const [userSnap, memSnap] = await Promise.all([
    database.collection('users').doc(cleanUid).get(),
    database
      .collection('memberships')
      .where('userId', '==', cleanUid)
      .where('status', '==', 'active')
      .where('isDeleted', '==', false)
      .limit(15)
      .get(),
  ]);

  if (userSnap.exists && hasRoleInUserDoc(userSnap.data(), 'super_admin')) {
    return true;
  }

  return memSnap.docs.some((docSnap) =>
    extractMembershipRoles(docSnap.data()).includes('super_admin')
  );
}

export async function isHqOrSuperAdminActor(
  database: Firestore,
  actorUid: string,
  actorClaims?: Record<string, unknown> | null
): Promise<{ isSuperAdmin: boolean; isHqAdmin: boolean; roleId: string | null }> {
  if (isSuperAdminClaims(actorClaims)) {
    return { isSuperAdmin: true, isHqAdmin: true, roleId: 'super_admin' };
  }

  const cleanUid = actorUid.trim();
  if (!cleanUid) {
    return { isSuperAdmin: false, isHqAdmin: false, roleId: null };
  }

  const [userSnap, memSnap] = await Promise.all([
    database.collection('users').doc(cleanUid).get(),
    database
      .collection('memberships')
      .where('userId', '==', cleanUid)
      .where('status', '==', 'active')
      .where('isDeleted', '==', false)
      .limit(15)
      .get(),
  ]);

  const userData = userSnap.exists ? userSnap.data() : undefined;
  const memberRoles = memSnap.docs.flatMap((d) => extractMembershipRoles(d.data()));

  if (hasRoleInUserDoc(userData, 'super_admin') || memberRoles.includes('super_admin')) {
    return { isSuperAdmin: true, isHqAdmin: true, roleId: 'super_admin' };
  }

  if (
    isHqAdminClaims(actorClaims) ||
    hasRoleInUserDoc(userData, 'hq_admin') ||
    memberRoles.includes('hq_admin')
  ) {
    return { isSuperAdmin: false, isHqAdmin: true, roleId: 'hq_admin' };
  }

  return { isSuperAdmin: false, isHqAdmin: false, roleId: null };
}

export async function assertHqOrSuperAdminActor(
  database: Firestore,
  actorUid: string,
  actorClaims?: Record<string, unknown> | null,
  deniedMessage = 'Bu işlem yalnızca Merkez Yönetici (HQ Admin) veya Süper Yönetici yetkisiyle çalıştırılabilir.'
): Promise<{ isSuperAdmin: boolean; isHqAdmin: boolean; roleId: string }> {
  const res = await isHqOrSuperAdminActor(database, actorUid, actorClaims);
  if (!res.isSuperAdmin && !res.isHqAdmin) {
    throw new HttpsError('permission-denied', deniedMessage);
  }
  return {
    isSuperAdmin: res.isSuperAdmin,
    isHqAdmin: res.isHqAdmin,
    roleId: res.roleId ?? (res.isSuperAdmin ? 'super_admin' : 'hq_admin'),
  };
}

function extractPermissionSetFromRoleDoc(
  roleData: Record<string, unknown> | undefined
): Set<string> {
  const result = new Set<string>();
  if (!roleData) return result;

  if (Array.isArray(roleData.actionPermissions)) {
    for (const item of roleData.actionPermissions) {
      if (typeof item === 'string' && item.trim()) {
        result.add(item.trim());
      }
    }
  }

  const rawPerms = roleData.permissions;
  if (Array.isArray(rawPerms)) {
    for (const item of rawPerms) {
      if (typeof item === 'string' && item.trim()) {
        result.add(item.trim());
      }
    }
  } else if (rawPerms && typeof rawPerms === 'object') {
    const permObj = rawPerms as Record<string, unknown>;
    for (const [key, val] of Object.entries(permObj)) {
      if (val === true && key.trim()) {
        result.add(key.trim());
      }
    }
  }

  return result;
}

export interface StaffPermissionCheckResult {
  actorUid: string;
  roleId: string;
  isSuperAdmin: boolean;
}

/**
 * Sunucu Tarafı Ortak Personel Yetki Kalkanı (Zero-Trust):
 * - isSuperAdmin === true (Auth Claims veya korumalı users/memberships) -> anında koşulsuz geçer.
 * - Aksi halde users/{actorUid} üzerinden aktif personel rolünü (hqStaffRoleId / activeRoleContext.roleId / roleId)
 *   çözer, rbac_roles/{roleId} (doküman yoksa varsayılan personel haritası) içinde requiredPermission arar.
 * - Yetki yoksa HttpsError('permission-denied', 'MISSING_STAFF_PERMISSION') fırlatır.
 */
export async function assertStaffPermission(
  database: Firestore,
  actorUid: string,
  actorClaims: Record<string, unknown> | undefined | null,
  requiredPermission: string
): Promise<StaffPermissionCheckResult> {
  if (!actorUid || !actorClaims) {
    throw new HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
  }

  if (await isSuperAdminActor(database, actorUid, actorClaims)) {
    return {
      actorUid,
      roleId: 'super_admin',
      isSuperAdmin: true,
    };
  }

  const userSnap = await database.collection('users').doc(actorUid).get();
  const userData = userSnap.exists
    ? (userSnap.data() as Record<string, unknown>)
    : {};

  const activeRoleCtx =
    userData.activeRoleContext && typeof userData.activeRoleContext === 'object'
      ? (userData.activeRoleContext as Record<string, unknown>)
      : null;

  const candidateRoleId =
    (typeof userData.hqStaffRoleId === 'string' && userData.hqStaffRoleId.trim()) ||
    (typeof userData.roleId === 'string' && userData.roleId.trim()) ||
    (typeof activeRoleCtx?.roleId === 'string' && activeRoleCtx.roleId.trim()) ||
    (typeof actorClaims.role === 'string' && actorClaims.role.trim()) ||
    (actorClaims.isHqAdmin === true ? 'hq_admin' : '');

  if (!candidateRoleId || END_USER_EXCLUDED_ROLES.has(candidateRoleId)) {
    throw new HttpsError(
      'permission-denied',
      `MISSING_STAFF_PERMISSION: Bu işlem için gerekli yetki bulunmamaktadır (${requiredPermission}).`
    );
  }

  const roleSnap = await database.collection('rbac_roles').doc(candidateRoleId).get();

  let grantedPermissions: Set<string>;
  if (roleSnap.exists) {
    const roleData = roleSnap.data() as Record<string, unknown>;
    if (roleData.isActive === false) {
      throw new HttpsError(
        'permission-denied',
        `MISSING_STAFF_PERMISSION: Atanan personel rolü (${candidateRoleId}) pasif durumdadır.`
      );
    }
    grantedPermissions = extractPermissionSetFromRoleDoc(roleData);
  } else {
    const fallbackDef = EDITABLE_STAFF_ROLE_DEFAULTS[candidateRoleId];
    grantedPermissions = new Set<string>(fallbackDef?.defaultPermissions ?? []);
  }

  if (
    grantedPermissions.has('*') ||
    grantedPermissions.has(requiredPermission)
  ) {
    return {
      actorUid,
      roleId: candidateRoleId,
      isSuperAdmin: false,
    };
  }

  throw new HttpsError(
    'permission-denied',
    `MISSING_STAFF_PERMISSION: Bu işlem için '${requiredPermission}' yetkisi gereklidir.`
  );
}

/**
 * 1) updateStaffRolePermissions — Yalnızca isSuperAdmin === true
 * - super_admin rolü kilitlidir (SUPER_ADMIN_IMMUTABLE).
 * - Son kullanıcı rolleri reddedilir (END_USER_ROLE_NOT_IN_MATRIX).
 * - Yalnızca beyaz listedeki atomik permissionKey anahtarları kabul edilir.
 */
export const updateStaffRolePermissions = onCall(
  { region: REGION, cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    if (
      !(await isSuperAdminActor(
        db,
        request.auth.uid,
        request.auth.token as Record<string, unknown>
      ))
    ) {
      throw new HttpsError(
        'permission-denied',
        'Personel rol yetkileri yalnızca Süper Yönetici tarafından güncellenebilir.'
      );
    }

    const raw = (request.data ?? {}) as Record<string, unknown>;
    const roleId = typeof raw.roleId === 'string' ? raw.roleId.trim() : '';

    if (!roleId) {
      throw new HttpsError('invalid-argument', 'Geçerli bir rol kimliği gereklidir.');
    }
    if (roleId === 'super_admin') {
      throw new HttpsError(
        'permission-denied',
        'SUPER_ADMIN_IMMUTABLE: Süper Yönetici rolünün yetkileri değiştirilemez veya kısıtlanamaz.'
      );
    }
    if (END_USER_EXCLUDED_ROLES.has(roleId)) {
      throw new HttpsError(
        'invalid-argument',
        'END_USER_ROLE_NOT_IN_MATRIX: Son kullanıcı rolleri personel izin matrisinde yer almaz.'
      );
    }

    const roleDefaultMeta = EDITABLE_STAFF_ROLE_DEFAULTS[roleId];
    if (!roleDefaultMeta) {
      throw new HttpsError(
        'invalid-argument',
        `Desteklenmeyen personel alt rolü: ${roleId}`
      );
    }

    if (!Array.isArray(raw.permissions)) {
      throw new HttpsError(
        'invalid-argument',
        'Yetki anahtarları dizi formatında gönderilmelidir.'
      );
    }

    const cleanPermissions: string[] = [];
    const seen = new Set<string>();
    for (const item of raw.permissions) {
      if (typeof item !== 'string') {
        throw new HttpsError('invalid-argument', 'Geçersiz yetki anahtarı biçimi.');
      }
      const key = item.trim();
      if (!key) continue;
      if (!ALLOWED_STAFF_PERMISSION_KEYS.has(key)) {
        throw new HttpsError(
          'invalid-argument',
          `UNKNOWN_PERMISSION_KEY: Bilinmeyen eylem anahtarı (${key}).`
        );
      }
      if (!seen.has(key)) {
        seen.add(key);
        cleanPermissions.push(key);
      }
    }

    const customLabel = sanitizePlainText(raw.label, 80);
    const customDescription =
      raw.description === null
        ? null
        : raw.description !== undefined
          ? sanitizePlainText(raw.description, 300)
          : undefined;
    const nextIsActive =
      typeof raw.isActive === 'boolean' ? raw.isActive : undefined;

    const permissionsRecord: Record<string, boolean> = {};
    for (const key of cleanPermissions) {
      permissionsRecord[key] = true;
    }

    const roleRef = db.collection('rbac_roles').doc(roleId);
    const existingSnap = await roleRef.get();
    const existingData = existingSnap.exists
      ? (existingSnap.data() as Record<string, unknown>)
      : null;

    const beforePermissions = existingData
      ? Array.from(extractPermissionSetFromRoleDoc(existingData))
      : [...roleDefaultMeta.defaultPermissions];

    const now = Timestamp.now();
    const nextVersion =
      typeof existingData?.version === 'number' && Number.isFinite(existingData.version)
        ? Math.max(1, Math.round(existingData.version) + 1)
        : 1;

    const payload: Record<string, unknown> = {
      id: roleId,
      name:
        customLabel ||
        (typeof existingData?.name === 'string' && existingData.name.trim()) ||
        roleDefaultMeta.label,
      description:
        customDescription !== undefined
          ? customDescription
          : existingData?.description !== undefined
            ? existingData.description
            : roleDefaultMeta.description,
      scope:
        typeof existingData?.scope === 'string'
          ? existingData.scope
          : roleDefaultMeta.scope,
      hierarchyLevel:
        typeof existingData?.hierarchyLevel === 'number'
          ? existingData.hierarchyLevel
          : roleDefaultMeta.hierarchyLevel,
      isSystemRole: true,
      isActive:
        nextIsActive !== undefined
          ? nextIsActive
          : typeof existingData?.isActive === 'boolean'
            ? existingData.isActive
            : true,
      allowedPanels: Array.isArray(existingData?.allowedPanels)
        ? existingData.allowedPanels
        : [...roleDefaultMeta.allowedPanels],
      allowedRoutes: Array.isArray(existingData?.allowedRoutes)
        ? existingData.allowedRoutes
        : [...roleDefaultMeta.allowedRoutes],
      permissions: permissionsRecord,
      actionPermissions: cleanPermissions,
      version: nextVersion,
      updatedAt: now,
      updatedBy: request.auth.uid,
    };

    const batch = db.batch();
    batch.set(roleRef, payload, { merge: true });

    const auditRef = db.collection('audit_logs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      orgId: null,
      performedBy: request.auth.uid,
      actionType: 'role_change',
      eventCode: 'staff_role_permissions_updated',
      targetCollection: 'rbac_roles',
      targetDocId: roleId,
      changesDiff: {
        permissions: {
          before: beforePermissions,
          after: cleanPermissions,
        },
        version: {
          before: existingData?.version ?? 0,
          after: nextVersion,
        },
      },
      createdAt: now,
      expiresAt: buildTtlTimestamp(365),
    });

    await batch.commit();

    return {
      roleId,
      permissions: cleanPermissions,
      version: nextVersion,
      isActive: Boolean(payload.isActive),
    };
  }
);

/**
 * 2) updateGlobalModuleFlags — Yalnızca isSuperAdmin === true
 * - Yalnızca beyaz listedeki 9 platform modülünü kabul eder.
 * - system_settings/module_flags dokümanını günceller + audit_logs yazar.
 */
export const updateGlobalModuleFlags = onCall(
  { region: REGION, cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    if (
      !(await isSuperAdminActor(
        db,
        request.auth.uid,
        request.auth.token as Record<string, unknown>
      ))
    ) {
      throw new HttpsError(
        'permission-denied',
        'Global modül anahtarları yalnızca Süper Yönetici tarafından değiştirilebilir.'
      );
    }

    const raw = (request.data ?? {}) as Record<string, unknown>;
    const rawFlags = raw.flags;
    if (!rawFlags || typeof rawFlags !== 'object' || Array.isArray(rawFlags)) {
      throw new HttpsError(
        'invalid-argument',
        'Modül bayrak haritası (flags) geçerli bir nesne olmalıdır.'
      );
    }

    const entries = Object.entries(rawFlags as Record<string, unknown>);
    if (entries.length === 0) {
      throw new HttpsError('invalid-argument', 'En az bir modül durumu gönderilmelidir.');
    }

    const sanitizedFlags: Record<
      string,
      { enabled: boolean; maintenanceMessage: string | null }
    > = {};

    for (const [moduleKey, val] of entries) {
      if (!ALLOWED_GLOBAL_MODULE_KEYS.has(moduleKey)) {
        throw new HttpsError(
          'invalid-argument',
          `UNKNOWN_MODULE_KEY: Bilinmeyen modül anahtarı (${moduleKey}).`
        );
      }
      if (!val || typeof val !== 'object' || Array.isArray(val)) {
        throw new HttpsError(
          'invalid-argument',
          `Geçersiz modül yapılandırması (${moduleKey}).`
        );
      }
      const obj = val as Record<string, unknown>;
      if (typeof obj.enabled !== 'boolean') {
        throw new HttpsError(
          'invalid-argument',
          `Modül aktiflik durumu boolean olmalıdır (${moduleKey}).`
        );
      }
      sanitizedFlags[moduleKey] = {
        enabled: obj.enabled,
        maintenanceMessage: sanitizePlainText(obj.maintenanceMessage, 240),
      };
    }

    const settingRef = db.collection('system_settings').doc('module_flags');
    const existingSnap = await settingRef.get();
    const existingData = existingSnap.exists
      ? (existingSnap.data() as Record<string, unknown>)
      : null;

    const existingFlags =
      (existingData?.flags && typeof existingData.flags === 'object'
        ? (existingData.flags as Record<string, unknown>)
        : existingData?.config &&
            typeof existingData.config === 'object' &&
            (existingData.config as Record<string, unknown>).flags
          ? ((existingData.config as Record<string, unknown>).flags as Record<string, unknown>)
          : {}) ?? {};

    const mergedFlags: Record<
      string,
      { enabled: boolean; maintenanceMessage: string | null }
    > = {};

    for (const key of ALLOWED_GLOBAL_MODULE_KEYS) {
      if (sanitizedFlags[key]) {
        mergedFlags[key] = sanitizedFlags[key];
      } else {
        const prev = existingFlags[key] as Record<string, unknown> | undefined;
        mergedFlags[key] = {
          enabled: prev?.enabled !== false,
          maintenanceMessage: sanitizePlainText(prev?.maintenanceMessage, 240),
        };
      }
    }

    const now = Timestamp.now();
    const batch = db.batch();
    batch.set(
      settingRef,
      {
        id: 'module_flags',
        flags: mergedFlags,
        config: { flags: mergedFlags },
        updatedAt: now,
        updatedBy: request.auth.uid,
        revision: FieldValue.increment(1),
      },
      { merge: true }
    );

    const auditRef = db.collection('audit_logs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      orgId: null,
      performedBy: request.auth.uid,
      actionType: 'settings_update',
      eventCode: 'global_module_flags_updated',
      targetCollection: 'system_settings',
      targetDocId: 'module_flags',
      changesDiff: {
        flags: {
          before: existingFlags,
          after: mergedFlags,
        },
      },
      createdAt: now,
      expiresAt: buildTtlTimestamp(365),
    });

    await batch.commit();

    return {
      flags: mergedFlags,
      updatedAtIso: now.toDate().toISOString(),
    };
  }
);
