// FILE: src/lib/config/default-rbac-roles.ts
import { BLUEPRINT_PAGES, getPagesByPanel } from '@/lib/config/blueprint';
import {
  RBAC_SCOPES,
  ROLE_IDS,
  type RbacScope,
  type RoleId,
} from '@/lib/types/constants';

export interface RbacRoleSeedRecord {
  id: RoleId;
  name: string;
  description: string;
  scope: RbacScope;
  hierarchyLevel: number;
  isSystemRole: boolean;
  isActive: boolean;
  allowedPanels: string[];
  allowedRoutes: string[];
  permissions: Record<string, boolean>;
  version: number;
}

function collectPanelRoutes(panelKeys: readonly string[]): string[] {
  const routes = new Set<string>();
  for (const page of BLUEPRINT_PAGES) {
    if (panelKeys.includes(page.panelKey)) {
      routes.add(page.routePath);
    }
  }
  return Array.from(routes);
}

function collectPanelPermissions(
  panelKeys: readonly string[],
  extraPermissions: Record<string, boolean> = {}
): Record<string, boolean> {
  const map: Record<string, boolean> = { ...extraPermissions };
  for (const page of BLUEPRINT_PAGES) {
    if (panelKeys.includes(page.panelKey)) {
      for (const perm of page.requiredPermissions) {
        map[perm] = true;
      }
    }
  }
  return map;
}

export function buildDefaultRbacRoles(): RbacRoleSeedRecord[] {
  const allBlueprintRoutes = BLUEPRINT_PAGES.map((p) => p.routePath);

  return [
    {
      id: ROLE_IDS.SUPER_ADMIN,
      name: 'Süper Admin (Kurucu Yönetici)',
      description: '12 panel ve 126 sayfanın tamamında tam sistem yetkisi.',
      scope: RBAC_SCOPES.GLOBAL,
      hierarchyLevel: 100,
      isSystemRole: true,
      isActive: true,
      allowedPanels: [
        'student',
        'coach',
        'parent',
        'private_tutor',
        'institution',
        'library',
        'store',
        'publisher',
        'turnstile',
        'hq',
        'admin',
        'demo',
      ],
      allowedRoutes: allBlueprintRoutes,
      permissions: collectPanelPermissions(
        [
          'student',
          'coach',
          'parent',
          'private_tutor',
          'institution',
          'library',
          'store',
          'publisher',
          'turnstile',
          'hq',
          'admin',
          'demo',
        ],
        { '*': true }
      ),
      version: 1,
    },
    {
      id: ROLE_IDS.HQ_ADMIN,
      name: 'Genel Merkez (HQ) Yöneticisi',
      description: 'Genel Merkez, franchise/şube ağları ve kurumsal operasyon yönetimi.',
      scope: RBAC_SCOPES.ORGANIZATION,
      hierarchyLevel: 90,
      isSystemRole: true,
      isActive: true,
      allowedPanels: ['hq', 'institution'],
      allowedRoutes: collectPanelRoutes(['hq', 'institution']),
      permissions: collectPanelPermissions(['hq', 'institution'], {
        'hq.*': true,
        'institution.*': true,
      }),
      version: 1,
    },
    {
      id: ROLE_IDS.INSTITUTION_ADMIN,
      name: 'Kurum Yöneticisi',
      description: 'Dershane, kurs merkezi ve okul içi akademik/idari yönetim.',
      scope: RBAC_SCOPES.ORGANIZATION,
      hierarchyLevel: 80,
      isSystemRole: true,
      isActive: true,
      allowedPanels: ['institution', 'turnstile'],
      allowedRoutes: collectPanelRoutes(['institution', 'turnstile']),
      permissions: collectPanelPermissions(['institution', 'turnstile'], {
        'institution.*': true,
        'turnstile.*': true,
        'org.classes.manage': true,
        'org.assignments.manage': true,
      }),
      version: 1,
    },
    {
      id: ROLE_IDS.LIBRARY_ADMIN,
      name: 'Kütüphane & Çalışma Salonu Yöneticisi',
      description: 'Kütüphane katalog, masa/koltuk rezervasyon, ödünç ve turnike yönetimi.',
      scope: RBAC_SCOPES.ORGANIZATION,
      hierarchyLevel: 70,
      isSystemRole: true,
      isActive: true,
      allowedPanels: ['library', 'turnstile'],
      allowedRoutes: collectPanelRoutes(['library', 'turnstile']),
      permissions: collectPanelPermissions(['library', 'turnstile'], {
        'library.*': true,
        'turnstile.*': true,
        'library.catalog.edit': true,
      }),
      version: 1,
    },
    {
      id: ROLE_IDS.STORE_ADMIN,
      name: 'Mağaza & Kırtasiye Yöneticisi',
      description: 'Ürün/envanter, sipariş, kargo, iade ve kupon yönetimi.',
      scope: RBAC_SCOPES.ORGANIZATION,
      hierarchyLevel: 70,
      isSystemRole: true,
      isActive: true,
      allowedPanels: ['store', 'turnstile'],
      allowedRoutes: collectPanelRoutes(['store', 'turnstile']),
      permissions: collectPanelPermissions(['store', 'turnstile'], {
        'store.*': true,
        'bookstore.*': true,
      }),
      version: 1,
    },
    {
      id: ROLE_IDS.PUBLISHER,
      name: 'Yayıncı & Soru Bankası Yazarı',
      description: 'Soru yazımı, dizgi/taslak, telif hakediş ve katalog yönetimi.',
      scope: RBAC_SCOPES.ORGANIZATION,
      hierarchyLevel: 70,
      isSystemRole: true,
      isActive: true,
      allowedPanels: ['publisher'],
      allowedRoutes: collectPanelRoutes(['publisher']),
      permissions: collectPanelPermissions(['publisher'], {
        'publisher.*': true,
        'publisher.questions.write': true,
        'publisher.questions.review': true,
      }),
      version: 1,
    },
    {
      id: ROLE_IDS.TURNSTILE_DESK,
      name: 'Turnike & Danışma Görevlisi',
      description: 'Canlı QR/kart geçiş kontrolü, yoklama, koltuk ve ziyaretçi kaydı.',
      scope: RBAC_SCOPES.ORGANIZATION,
      hierarchyLevel: 50,
      isSystemRole: true,
      isActive: true,
      allowedPanels: ['turnstile'],
      allowedRoutes: collectPanelRoutes(['turnstile']),
      permissions: collectPanelPermissions(['turnstile'], {
        'turnstile.*': true,
        'turnstile.scan': true,
      }),
      version: 1,
    },
    {
      id: ROLE_IDS.COACH,
      name: 'Eğitim Koçu & Rehber Öğretmen',
      description: 'Öğrenci haftalık programı, deneme/PDR analizi, kaynak atama ve ön ödemeli koçluk yönetimi.',
      scope: RBAC_SCOPES.INDEPENDENT,
      hierarchyLevel: 60,
      isSystemRole: true,
      isActive: true,
      allowedPanels: ['coach'],
      allowedRoutes: collectPanelRoutes(['coach']),
      permissions: collectPanelPermissions(['coach'], {
        'coach.*': true,
        'books.assign': true,
        'programs.publish': true,
        'events.manage': true,
      }),
      version: 1,
    },
    {
      id: ROLE_IDS.PRIVATE_TUTOR,
      name: 'Özel Ders Öğretmeni',
      description: 'Özel ders takvimi, öğrenci ödev/soru kasası, konu takibi ve cari tahsilat defteri.',
      scope: RBAC_SCOPES.INDEPENDENT,
      hierarchyLevel: 60,
      isSystemRole: true,
      isActive: true,
      allowedPanels: ['private_tutor'],
      allowedRoutes: collectPanelRoutes(['private_tutor']),
      permissions: collectPanelPermissions(['private_tutor'], {
        'tutor.*': true,
        'private_tutor.*': true,
      }),
      version: 1,
    },
    {
      id: ROLE_IDS.PARENT,
      name: 'Öğrenci Velisi',
      description: 'KVKK onaylı akademik gelişim, deneme karnesi, yoklama ve finansal takip paneli.',
      scope: RBAC_SCOPES.INDEPENDENT,
      hierarchyLevel: 30,
      isSystemRole: true,
      isActive: true,
      allowedPanels: ['parent'],
      allowedRoutes: collectPanelRoutes(['parent']),
      permissions: collectPanelPermissions(['parent'], {
        'parent.*': true,
      }),
      version: 1,
    },
    {
      id: ROLE_IDS.STUDENT,
      name: 'Öğrenci (Merkez Çapa Rol)',
      description: 'Günlük çalışma planı, deneme analizi, soru kasası, yerel keşif ve 28 günlük koçluk paketi.',
      scope: RBAC_SCOPES.INDEPENDENT,
      hierarchyLevel: 20,
      isSystemRole: true,
      isActive: true,
      allowedPanels: ['student'],
      allowedRoutes: getPagesByPanel('student').map((p) => p.routePath),
      permissions: collectPanelPermissions(['student'], {
        'student.*': true,
        'exams.create': true,
      }),
      version: 1,
    },
    {
      id: ROLE_IDS.DEMO_USER,
      name: 'Demo Sandbox Kullanıcısı',
      description: 'İzole sandbox ortamında platform özelliklerini deneyimleme ve tam pakete geçiş.',
      scope: RBAC_SCOPES.INDEPENDENT,
      hierarchyLevel: 10,
      isSystemRole: true,
      isActive: true,
      allowedPanels: ['demo', 'student', 'coach', 'institution'],
      allowedRoutes: collectPanelRoutes([
        'demo',
        'student',
        'coach',
        'institution',
      ]),
      permissions: collectPanelPermissions(
        ['demo', 'student', 'coach', 'institution'],
        {
          'demo.*': true,
          'student.*': true,
        }
      ),
      version: 1,
    },
  ];
}
