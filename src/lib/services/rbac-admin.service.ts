// FILE: src/lib/services/rbac-admin.service.ts
import {
  collection,
  doc,
  getCountFromServer,
  increment,
  query,
  serverTimestamp,
  Timestamp,
  where,
} from 'firebase/firestore';
import { buildDefaultRbacRoles } from '@/lib/config/default-rbac-roles';
import { db } from '@/lib/infra/firebase';
import { rbacStore } from '@/lib/stores/rbac.store';
import {
  RBAC_SCOPES,
  ROLE_IDS,
  type RbacScope,
  type RoleId,
} from '@/lib/types/constants';
import type { RbacRoleDoc } from '@/lib/types/domains/identity';
import type { AuditFieldChange } from '@/lib/types/domains/system';
import { computeChangesDiff } from '@/lib/utils/service-guards';
import { auditService } from './audit.service';
import { AppError } from './error.service';
import { firestoreService, getActiveActorContext } from './firestore.service';
import { matchRoutePattern } from './rbac.service';

export interface RoleMatrixPatch {
  name?: string;
  description?: string | null;
  scope?: RbacScope;
  hierarchyLevel?: number;
  isActive?: boolean;
  allowedPanels?: string[];
  allowedRoutes?: string[];
  permissions?: Record<string, boolean>;
}

export interface CreateCustomRoleInput {
  id: string;
  name: string;
  description?: string | null;
  scope: RbacScope;
  hierarchyLevel: number;
  allowedPanels: string[];
  allowedRoutes: string[];
  permissions: Record<string, boolean>;
}

export interface PermissionCatalogItem {
  key: string;
  moduleKey: string;
  label: string;
  description: string;
}

export const PERMISSION_MODULE_GROUPS = [
  { key: 'academic', label: 'Akademik & Müfredat' },
  { key: 'coaching', label: 'Koçluk & Rehberlik' },
  { key: 'tutoring', label: 'Özel Ders' },
  { key: 'institution', label: 'Kurum & Sınıf' },
  { key: 'library', label: 'Kütüphane & Salon' },
  { key: 'store', label: 'Mağaza & Kırtasiye' },
  { key: 'publisher', label: 'Yayıncı & Soru Bankası' },
  { key: 'turnstile', label: 'Turnike & Danışma' },
  { key: 'finance', label: 'Finans & Cüzdan' },
  { key: 'ai_rag', label: 'Yapay Zekâ & RAG' },
  { key: 'crm', label: 'CRM & Başvurular' },
  { key: 'system', label: 'Sistem & Yönetici' },
] as const;

export const PERMISSION_CATALOG: ReadonlyArray<PermissionCatalogItem> = [
  // Akademik & Müfredat
  {
    key: 'student.*',
    moduleKey: 'academic',
    label: 'Öğrenci Paneli Tam Yetki',
    description: 'Öğrenci panelindeki tüm standart ekranlara erişim.',
  },
  {
    key: 'exams.create',
    moduleKey: 'academic',
    label: 'Deneme Sonucu Ekleme',
    description: 'Yeni deneme sınavı ve net analizi kaydı oluşturabilme.',
  },
  {
    key: 'programs.publish',
    moduleKey: 'academic',
    label: 'Program Yayınlama',
    description: 'Günlük ve haftalık çalışma programlarını onaylayıp yayınlama.',
  },
  {
    key: 'books.assign',
    moduleKey: 'academic',
    label: 'Kaynak Kitap Atama',
    description: 'Öğrenci kitaplığına yeni kaynak kitap ve takip görevi ekleme.',
  },
  // Koçluk & Rehberlik
  {
    key: 'coach.*',
    moduleKey: 'coaching',
    label: 'Koçluk Paneli Tam Yetki',
    description: 'Öğrenci portföyü, görüşme ve koçluk modülü yetkileri.',
  },
  {
    key: 'events.manage',
    moduleKey: 'coaching',
    label: 'Etkinlik & Seminer Yönetimi',
    description: 'Akademi etkinlik ve grup seansı oluşturma/yönetme.',
  },
  {
    key: 'assessments.review',
    moduleKey: 'coaching',
    label: 'PDR & Psikometri İnceleme',
    description: 'ÇABA ve psikometrik envanter yanıtlarını görüntüleme.',
  },
  // Özel Ders
  {
    key: 'private_tutor.*',
    moduleKey: 'tutoring',
    label: 'Özel Ders Paneli Tam Yetki',
    description: 'Birebir ders takvimi, hizmetler ve ödev takibi yetkisi.',
  },
  {
    key: 'tutor.*',
    moduleKey: 'tutoring',
    label: 'Eğitmen Takvim & Seans Yetkisi',
    description: 'Randevu kabulü ve ders notu girişi yapabilme.',
  },
  // Kurum & Sınıf
  {
    key: 'institution.*',
    moduleKey: 'institution',
    label: 'Kurum Paneli Tam Yetki',
    description: 'Şube, sınıf, öğretmen ve kurum operasyon yönetimi.',
  },
  {
    key: 'org.classes.manage',
    moduleKey: 'institution',
    label: 'Sınıf & Şube Düzenleme',
    description: 'Kurumsal sınıf listesi ve kontenjan tanımlama.',
  },
  {
    key: 'org.assignments.manage',
    moduleKey: 'institution',
    label: 'Öğrenci-Koç Eşleştirme',
    description: 'Kurum içi öğrenci ve koç/öğretmen atamaları.',
  },
  // Kütüphane & Salon
  {
    key: 'library.*',
    moduleKey: 'library',
    label: 'Kütüphane Paneli Tam Yetki',
    description: 'Katalog, masa düzeni, rezervasyon ve ödünç yönetimi.',
  },
  {
    key: 'library.catalog.edit',
    moduleKey: 'library',
    label: 'Kütüphane Envanter Düzenleme',
    description: 'Fiziksel kitap ve masa envanteri ekleme/güncelleme.',
  },
  // Mağaza & Kırtasiye
  {
    key: 'store.*',
    moduleKey: 'store',
    label: 'Mağaza Paneli Tam Yetki',
    description: 'Ürün, stok, sipariş ve iade operasyonları.',
  },
  {
    key: 'bookstore.*',
    moduleKey: 'store',
    label: 'Kırtasiye Katalog Öneri Yetkisi',
    description: 'Master kaynak kataloğuna kitap önerisi sunabilme.',
  },
  // Yayıncı & Soru Bankası
  {
    key: 'publisher.*',
    moduleKey: 'publisher',
    label: 'Yayıncı Paneli Tam Yetki',
    description: 'Soru havuzu, taslak kitap ve telif hakediş ekranları.',
  },
  {
    key: 'publisher.questions.write',
    moduleKey: 'publisher',
    label: 'Soru Yazımı',
    description: 'Yeni soru taslağı oluşturma ve düzenleme.',
  },
  {
    key: 'publisher.questions.review',
    moduleKey: 'publisher',
    label: 'Soru Redaksiyon Onayı',
    description: 'Yayıncı sorularını yayına onaylama.',
  },
  // Turnike & Danışma
  {
    key: 'turnstile.*',
    moduleKey: 'turnstile',
    label: 'Turnike & Danışma Tam Yetki',
    description: 'QR okutma, canlı geçiş ve ziyaretçi kaydı yetkisi.',
  },
  {
    key: 'turnstile.scan',
    moduleKey: 'turnstile',
    label: 'QR / Kart Geçiş Okutma',
    description: 'Giriş-çıkış turnike doğrulaması yapabilme.',
  },
  // Finans & Cüzdan
  {
    key: 'hq.*',
    moduleKey: 'finance',
    label: 'Genel Merkez & Finans Özeti',
    description: 'Ekosistem geneli ciro, hakediş ve abonelik izleme.',
  },
  {
    key: 'finance.payouts.view',
    moduleKey: 'finance',
    label: 'Hakediş & Cüzdan İzleme',
    description: 'Ön ödemeli cüzdan hareketleri ve hakediş raporları.',
  },
  // Yapay Zekâ & RAG
  {
    key: 'ai.rag.manage',
    moduleKey: 'ai_rag',
    label: 'RBAC RAG İndeks Yönetimi',
    description: 'Vektör indeks parçaları ve AI senkronizasyon kuyruğu.',
  },
  {
    key: 'ai.assistant.use',
    moduleKey: 'ai_rag',
    label: 'Rol Bazlı AI Asistan Kullanımı',
    description: 'Panel içi yapay zekâ asistanına sorgu gönderebilme.',
  },
  // CRM & Başvurular
  {
    key: 'crm.leads.manage',
    moduleKey: 'crm',
    label: 'CRM Satış Hattı & Form Yönetimi',
    description: 'Lead kartları, satış aşamaları ve form yanıtları.',
  },
  {
    key: 'hr.applications.review',
    moduleKey: 'crm',
    label: 'İK & Eğitimci Başvuru Onayı',
    description: 'Koç ve öğretmen başvurularını inceleme/onaylama.',
  },
  // Sistem & Yönetici
  {
    key: '*',
    moduleKey: 'system',
    label: 'Süper Admin Tam Geçiş (*)',
    description: 'Tüm paneller, rotalar ve izin anahtarları üzerinde sınırsız yetki.',
  },
  {
    key: 'admin.system.manage',
    moduleKey: 'system',
    label: 'Sistem Ayarları & Duyuru Yönetimi',
    description: 'Sistem konfigürasyonu, duyurular ve bildirim motoru.',
  },
  {
    key: 'admin.rbac.manage',
    moduleKey: 'system',
    label: 'RBAC Rol & Yetki Matrisi Yönetimi',
    description: 'Sistem rollerinin panel, rota ve izinlerini düzenleme.',
  },
  {
    key: 'admin.blueprint.manage',
    moduleKey: 'system',
    label: 'Site Planı & Geliştirici Notları',
    description: 'Blueprint Firestore eşitleme ve geliştirici notları.',
  },
  {
    key: 'admin.audit.view',
    moduleKey: 'system',
    label: 'Denetim & Hata Logları İzleme',
    description: 'Audit trail ve istemci/sunucu hata kayıtlarını görüntüleme.',
  },
];

const PROTECTED_ADMIN_ROUTES = [
  '/yonetici/rbac-yetkiler',
  '/yonetici/sistem-ayarlari',
] as const;

function sanitizeRoleSlug(rawId: string): string {
  return rawId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function assertSuperAdminAntiLockout(
  roleId: string,
  candidate: {
    isActive: boolean;
    allowedPanels: readonly string[];
    allowedRoutes: readonly string[];
  }
): void {
  if (roleId !== ROLE_IDS.SUPER_ADMIN) {
    return;
  }

  if (!candidate.isActive) {
    throw new AppError(
      'SUPER_ADMIN_LOCKOUT_PREVENTED',
      'Süper Admin (super_admin) rolü güvenlik gereği pasifleştirilemez.',
      'error',
      { roleId }
    );
  }

  const hasAdminPanel =
    candidate.allowedPanels.includes('*') ||
    candidate.allowedPanels.includes('admin');
  if (!hasAdminPanel) {
    throw new AppError(
      'SUPER_ADMIN_LOCKOUT_PREVENTED',
      'Süper Admin rolünden "admin" (Yönetici) paneli erişimi kaldırılamaz.',
      'error',
      { roleId }
    );
  }

  for (const requiredRoute of PROTECTED_ADMIN_ROUTES) {
    const canReach = candidate.allowedRoutes.some((pattern) =>
      matchRoutePattern(pattern, requiredRoute)
    );
    if (!canReach) {
      throw new AppError(
        'SUPER_ADMIN_LOCKOUT_PREVENTED',
        `Süper Admin rolünden "${requiredRoute}" erişimi kaldırılamaz.`,
        'error',
        { roleId, requiredRoute }
      );
    }
  }
}

class RbacAdminService {
  /**
   * `rbac_roles` kayıtlarını `hierarchyLevel ASC` sırasıyla (limit 50) getirir.
   */
  async listRoles(): Promise<RbacRoleDoc[]> {
    const result = await firestoreService.getPaginated('rbac_roles', {
      orderBy: [{ field: 'hierarchyLevel', direction: 'asc' }],
      limit: 50,
    });
    return result.items;
  }

  /**
   * `memberships` üzerinde tüm kullanıcı belgelerini indirmeden
   * sunucu tarafı `getCountFromServer` agregasyonu ile aktif üye dağılımını hesaplar.
   */
  async getRoleDistributionCounts(
    roleIds: readonly string[]
  ): Promise<Record<string, number>> {
    const uniqueIds = Array.from(new Set(roleIds.filter(Boolean)));
    const membershipsRef = collection(db, 'memberships');

    const pairs = await Promise.all(
      uniqueIds.map(async (roleId): Promise<[string, number]> => {
        try {
          const countQuery = query(
            membershipsRef,
            where('roleId', '==', roleId),
            where('status', '==', 'active'),
            where('isDeleted', '==', false)
          );
          const snap = await getCountFromServer(countQuery);
          return [roleId, snap.data().count];
        } catch {
          return [roleId, 0];
        }
      })
    );

    const distribution: Record<string, number> = {};
    for (const [roleId, count] of pairs) {
      distribution[roleId] = count;
    }
    return distribution;
  }

  /**
   * Rol matrisini Anti-Lockout koruması + atomik `version + 1` artışı +
   * `audit_logs` (`permission_change`) kaydı ile günceller ve `rbacStore` önbelleğini yeniler.
   */
  async updateRoleMatrix(
    roleId: string,
    patch: RoleMatrixPatch
  ): Promise<RbacRoleDoc> {
    const actor = getActiveActorContext();
    const existing = await firestoreService.getById('rbac_roles', roleId);

    if (!existing) {
      throw new AppError(
        'NOT_FOUND',
        `Güncellenecek rol bulunamadı: ${roleId}`,
        'warning',
        { roleId }
      );
    }

    const nextIsActive =
      patch.isActive !== undefined ? patch.isActive : existing.isActive;
    const nextPanels =
      patch.allowedPanels !== undefined
        ? Array.from(new Set(patch.allowedPanels))
        : [...existing.allowedPanels];
    const nextRoutes =
      patch.allowedRoutes !== undefined
        ? Array.from(new Set(patch.allowedRoutes))
        : [...existing.allowedRoutes];
    const nextPermissions =
      patch.permissions !== undefined
        ? { ...patch.permissions }
        : { ...existing.permissions };
    const nextName =
      patch.name !== undefined ? patch.name.trim() : existing.name;
    const nextDescription =
      patch.description !== undefined
        ? patch.description?.trim() || null
        : existing.description;
    const nextScope = patch.scope ?? existing.scope;
    const nextHierarchy =
      patch.hierarchyLevel !== undefined
        ? patch.hierarchyLevel
        : existing.hierarchyLevel;

    if (!nextName) {
      throw new AppError('INVALID_ARGUMENT', 'Rol adı boş olamaz.');
    }

    assertSuperAdminAntiLockout(roleId, {
      isActive: nextIsActive,
      allowedPanels: nextPanels,
      allowedRoutes: nextRoutes,
    });

    const roleRef = doc(db, 'rbac_roles', roleId);
    const nextPayloadForDiff: Record<string, unknown> = {
      name: nextName,
      description: nextDescription,
      scope: nextScope,
      hierarchyLevel: nextHierarchy,
      isActive: nextIsActive,
      allowedPanels: nextPanels,
      allowedRoutes: nextRoutes,
      permissions: nextPermissions,
    };

    const newVersion = await firestoreService.runAtomicTransaction(
      async (tx) => {
        const snap = await tx.get(roleRef);
        const currentVersion =
          snap.exists() && typeof snap.data().version === 'number'
            ? (snap.data().version as number)
            : existing.version;

        tx.update(roleRef, {
          ...nextPayloadForDiff,
          version: increment(1),
          updatedAt: serverTimestamp(),
          updatedBy: actor?.uid ?? null,
        });

        return currentVersion + 1;
      },
      'rbacAdminService.updateRoleMatrix'
    );

    const diff = computeChangesDiff(
      existing as unknown as Record<string, unknown>,
      {
        ...nextPayloadForDiff,
        version: newVersion,
      }
    );

    if (diff) {
      await auditService.record({
        orgId: null,
        performedBy: actor?.uid ?? null,
        actionType: 'permission_change',
        targetCollection: 'rbac_roles',
        targetDocId: roleId,
        changesDiff: diff,
      });
    }

    await rbacStore.refreshRoles();

    const updated = await firestoreService.getById('rbac_roles', roleId);
    if (updated) {
      return updated;
    }

    return {
      ...existing,
      name: nextName,
      description: nextDescription,
      scope: nextScope,
      hierarchyLevel: nextHierarchy,
      isActive: nextIsActive,
      allowedPanels: nextPanels,
      allowedRoutes: nextRoutes,
      permissions: nextPermissions,
      version: newVersion,
      updatedAt: Timestamp.now(),
      updatedBy: actor?.uid ?? null,
    };
  }

  /**
   * Sistem dışı yeni bir özel rol tanımı oluşturur (`isSystemRole: false`, `version: 1`).
   */
  async createCustomRole(input: CreateCustomRoleInput): Promise<RbacRoleDoc> {
    const actor = getActiveActorContext();
    const slugId = sanitizeRoleSlug(input.id);

    if (!slugId || slugId.length < 2) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Geçerli bir rol slug ID değeri girin (en az 2 karakter, küçük harf ve alt çizgi).'
      );
    }

    const cleanName = input.name.trim();
    if (!cleanName) {
      throw new AppError('INVALID_ARGUMENT', 'Rol adı zorunludur.');
    }

    const existing = await firestoreService.getById('rbac_roles', slugId);
    if (existing) {
      throw new AppError(
        'ALREADY_EXISTS',
        `"${slugId}" kimliğine sahip bir rol zaten mevcut.`
      );
    }

    const payload = {
      id: slugId as RoleId,
      name: cleanName,
      description: input.description?.trim() || null,
      scope: input.scope ?? RBAC_SCOPES.ORGANIZATION,
      hierarchyLevel: Number.isFinite(input.hierarchyLevel)
        ? Math.max(1, Math.min(99, Math.round(input.hierarchyLevel)))
        : 40,
      isSystemRole: false,
      isActive: true,
      allowedPanels: Array.from(new Set(input.allowedPanels)),
      allowedRoutes: Array.from(new Set(input.allowedRoutes)),
      permissions: { ...input.permissions },
      version: 1,
      updatedBy: actor?.uid ?? null,
    };

    await firestoreService.setWithId('rbac_roles', slugId, payload, {
      audit: false,
    });

    const createDiff: Record<string, AuditFieldChange> = {
      id: { from: null, to: slugId, before: null, after: slugId },
      name: { from: null, to: cleanName, before: null, after: cleanName },
      scope: { from: null, to: payload.scope, before: null, after: payload.scope },
      isSystemRole: { from: null, to: false, before: null, after: false },
    };

    await auditService.record({
      orgId: null,
      performedBy: actor?.uid ?? null,
      actionType: 'permission_change',
      targetCollection: 'rbac_roles',
      targetDocId: slugId,
      changesDiff: createDiff,
    });

    await rbacStore.refreshRoles();

    const created = await firestoreService.getById('rbac_roles', slugId);
    if (created) {
      return created;
    }

    return {
      ...payload,
      updatedAt: Timestamp.now(),
    };
  }

  /**
   * Eksik varsayılan sistem rollerini (12 çekirdek rol) Firestore `rbac_roles`
   * koleksiyonuna idempotent WriteBatch ile ekler (mevcut özelleştirilmiş rolleri ezmez).
   */
  async seedDefaultSystemRoles(): Promise<{
    createdCount: number;
    skippedCount: number;
    totalCount: number;
  }> {
    const actor = getActiveActorContext();
    const defaults = buildDefaultRbacRoles();
    const existingRoles = await this.listRoles();
    const existingIds = new Set(existingRoles.map((r) => r.id));

    const missingRoles = defaults.filter((role) => !existingIds.has(role.id));
    if (missingRoles.length === 0) {
      return {
        createdCount: 0,
        skippedCount: defaults.length,
        totalCount: defaults.length,
      };
    }

    const { batch, commit } = firestoreService.createWriteBatch();
    for (const role of missingRoles) {
      const ref = doc(db, 'rbac_roles', role.id);
      batch.set(ref, {
        ...role,
        updatedAt: serverTimestamp(),
        updatedBy: actor?.uid ?? null,
      });
    }
    await commit('rbacAdminService.seedDefaultSystemRoles');

    await auditService.record({
      orgId: null,
      performedBy: actor?.uid ?? null,
      actionType: 'permission_change',
      targetCollection: 'rbac_roles',
      targetDocId: 'system_roles_seed',
      changesDiff: {
        createdRoleIds: {
          from: [],
          to: missingRoles.map((r) => r.id),
          before: [],
          after: missingRoles.map((r) => r.id),
        },
      },
    });

    await rbacStore.refreshRoles();

    return {
      createdCount: missingRoles.length,
      skippedCount: defaults.length - missingRoles.length,
      totalCount: defaults.length,
    };
  }

  /**
   * Rolü aktif/pasif yapar (`rbac_roles` içinde `isDeleted` olmadığı için `isActive` kullanılır).
   * `super_admin` rolü asla pasifleştirilemez.
   */
  async toggleRoleActive(
    roleId: string,
    isActive: boolean
  ): Promise<RbacRoleDoc> {
    if (roleId === ROLE_IDS.SUPER_ADMIN && !isActive) {
      throw new AppError(
        'SUPER_ADMIN_LOCKOUT_PREVENTED',
        'Süper Admin (super_admin) rolü güvenlik gereği pasifleştirilemez.'
      );
    }
    return this.updateRoleMatrix(roleId, { isActive });
  }
}

export const rbacAdminService = new RbacAdminService();
