// FILE: scripts/verify/panel-navigation.test.ts
import assert from 'node:assert/strict';
import {
  DEFAULT_LOCALE,
  I18N_FALLBACK_DICTIONARY,
} from '../../src/lib/config/i18n-fallbacks';
import {
  findPanelNavItemByPath,
  getMobileBottomBarItems,
  PANEL_NAVIGATION_REGISTRY,
  resolvePanelContextKey,
  resolveVisiblePanelNavigation,
  type PanelContextKey,
  type ResolvedPanelNavGroup,
} from '../../src/lib/config/panel-navigation.config';
import {
  DEFAULT_STAFF_ROLE_PERMISSIONS,
  GLOBAL_MODULE_CATALOG,
  GLOBAL_MODULE_KEYS,
  STAFF_ROLE_IDS,
  type GlobalModuleFlagEntry,
} from '../../src/lib/utils/rbac-policy';

interface TestCase {
  group: string;
  name: string;
  fn: () => void;
}

const tests: TestCase[] = [];

function registerTest(group: string, name: string, fn: () => void): void {
  tests.push({ group, name, fn });
}

function flattenItemIds(groups: readonly ResolvedPanelNavGroup[]): Set<string> {
  return new Set(groups.flatMap((g) => g.items.map((item) => item.id)));
}

function splitFirstDot(fullKey: string): { namespace: string; entryKey: string } {
  const idx = fullKey.indexOf('.');
  if (idx <= 0 || idx === fullKey.length - 1) {
    return { namespace: 'common', entryKey: fullKey };
  }
  return {
    namespace: fullKey.slice(0, idx),
    entryKey: fullKey.slice(idx + 1),
  };
}

// ============================================================================
// Test 1: 5 Senaryo Cüzdan & Abonelik Görünürlüğü (Student & Parent)
// ============================================================================

registerTest(
  '1. 5-Senaryo Cüzdan Kuralı',
  'Senaryo 3 (bağımsız öğrenci: activeCoachOrgId null) cüzdan menüsünü açık tutar',
  () => {
    const groups = resolveVisiblePanelNavigation({
      contextKey: 'student',
      userRoleId: 'student',
      activeCoachOrgId: null,
    });
    const ids = flattenItemIds(groups);
    assert.equal(ids.has('student.wallet'), true);
    assert.equal(ids.has('student.overview'), true);
  }
);

registerTest(
  '1. 5-Senaryo Cüzdan Kuralı',
  'Senaryo 2/4/5 (kurumsal koçluk: activeCoachOrgId dolu) öğrenci ve velide cüzdanı gizler',
  () => {
    const studentGroups = resolveVisiblePanelNavigation({
      contextKey: 'student',
      userRoleId: 'student',
      activeCoachOrgId: 'org-a',
      entitlementFeatures: { ai_assistant: false },
    });
    const studentIds = flattenItemIds(studentGroups);
    assert.equal(studentIds.has('student.wallet'), false);

    // Kurumsal öğrenci (activeCoachOrgId dolu) entitlementFeatures false olsa bile AI Asistanı kilitli görmez
    const aiItem = studentGroups
      .flatMap((g) => g.items)
      .find((item) => item.id === 'student.ai_assistant');
    assert.ok(aiItem, 'student.ai_assistant görünür olmalı');
    assert.equal(aiItem.isLockedByEntitlement, false);

    // Veli tarafında da kurumsal koçluk altında student_entitlements (cüzdan/abonelik) gizlenir
    const parentGroups = resolveVisiblePanelNavigation({
      contextKey: 'parent',
      userRoleId: 'parent',
      activeCoachOrgId: 'org-a',
    });
    const parentIds = flattenItemIds(parentGroups);
    assert.equal(parentIds.has('parent.wallet'), false);
    assert.equal(parentIds.has('parent.orders'), true);
  }
);

registerTest(
  '1. 5-Senaryo Cüzdan Kuralı',
  'Bağımsız öğrencide entitlementFeatures.ai_assistant = false ise kilit bayrağı aktif olur',
  () => {
    const groups = resolveVisiblePanelNavigation({
      contextKey: 'student',
      userRoleId: 'student',
      activeCoachOrgId: null,
      entitlementFeatures: { ai_assistant: false },
    });
    const aiItem = groups
      .flatMap((g) => g.items)
      .find((item) => item.id === 'student.ai_assistant');
    assert.ok(aiItem);
    assert.equal(aiItem.isLockedByEntitlement, true);
  }
);

// ============================================================================
// Test 2: Global Modül Kilidi (community_hub) + Super Admin Önizleme
// ============================================================================

registerTest(
  '2. Global Modül Kilidi',
  'community_hub kapalıyken normal öğrencide gizlenir, super_admin bakım önizlemesiyle görür',
  () => {
    assert.equal(GLOBAL_MODULE_KEYS.COMMUNITY_HUB, 'community_hub');
    const catalogEntry = GLOBAL_MODULE_CATALOG.find(
      (entry) => entry.moduleKey === 'community_hub'
    );
    assert.ok(catalogEntry, 'GLOBAL_MODULE_CATALOG içinde community_hub bulunmalı');
    assert.equal(catalogEntry.defaultEnabled, true);

    const moduleFlags: Partial<Record<string, GlobalModuleFlagEntry>> = {
      community_hub: {
        enabled: false,
        maintenanceMessage: 'Topluluk bakımda',
      },
    };

    const studentGroups = resolveVisiblePanelNavigation({
      contextKey: 'student',
      userRoleId: 'student',
      moduleFlags,
    });
    assert.equal(flattenItemIds(studentGroups).has('student.community'), false);

    const adminPreviewGroups = resolveVisiblePanelNavigation({
      contextKey: 'student',
      userRoleId: 'student',
      isSuperAdmin: true,
      moduleFlags,
    });
    const communityItem = adminPreviewGroups
      .flatMap((g) => g.items)
      .find((item) => item.id === 'student.community');
    assert.ok(communityItem, 'Super Admin bakım modunda student.community önizlemesini görmeli');
    assert.equal(communityItem.isMaintenancePreview, true);
    assert.equal(communityItem.maintenanceMessage, 'Topluluk bakımda');
  }
);

// ============================================================================
// Test 3: AI Sosyal Medya Ajansı Kapsam Dışı (Zero Trace)
// ============================================================================

registerTest(
  '3. Kapsam Dışı Modül',
  'PANEL_NAVIGATION_REGISTRY ve GLOBAL_MODULE_CATALOG içinde kapsam dışı veya kaldırılmış modüller bulunmaz',
  () => {
    const forbiddenTokens = ['social_media', 'social-media', 'ai-agency', 'ai_agency'];
    const removedModuleKeys = new Set([
      'referral_program',
      'public_b2b_intake',
      'public_career_intake',
    ]);

    for (const entry of GLOBAL_MODULE_CATALOG) {
      assert.equal(
        removedModuleKeys.has(entry.moduleKey),
        false,
        `GLOBAL_MODULE_CATALOG kaldırılmış modül içeremez: ${entry.moduleKey}`
      );
      const hay = `${entry.moduleKey} ${entry.label} ${entry.description} ${entry.affectedRoutes.join(' ')}`.toLowerCase();
      for (const token of forbiddenTokens) {
        assert.equal(
          hay.includes(token),
          false,
          `GLOBAL_MODULE_CATALOG yasaklı ifade içeremez: ${token}`
        );
      }
    }

    for (const meta of Object.values(PANEL_NAVIGATION_REGISTRY)) {
      for (const group of meta.groups) {
        for (const item of group.items) {
          const hay = [
            item.id,
            item.path,
            item.labelKey,
            item.moduleFlagKey ?? '',
            ...(item.matchPrefixes ?? []),
          ]
            .join(' ')
            .toLowerCase();

          for (const token of forbiddenTokens) {
            assert.equal(
              hay.includes(token),
              false,
              `${meta.contextKey} -> ${item.id} yasaklı ifade içeremez: ${token}`
            );
          }
        }
      }
    }
  }
);

// ============================================================================
// Test 4: Koç Çift-Bağlam Geçişi & Öğrenci Cüzdan Kuralı
// ============================================================================

registerTest(
  '4. Koç Çift-Bağlamı',
  'hasSelectedStudent bayrağına göre coach_general <-> coach_student_context geçişi ve cüzdan gizleme',
  () => {
    assert.equal(
      resolvePanelContextKey({ roleId: 'coach', hasSelectedStudent: false }),
      'coach_general'
    );
    assert.equal(
      resolvePanelContextKey({ roleId: 'coach', hasSelectedStudent: true }),
      'coach_student_context'
    );

    const independentStudentGroups = resolveVisiblePanelNavigation({
      contextKey: 'coach_student_context',
      userRoleId: 'coach',
      selectedStudentCoachOrgId: null,
    });
    assert.equal(
      flattenItemIds(independentStudentGroups).has('coach_student.wallet'),
      true
    );

    const orgStudentGroups = resolveVisiblePanelNavigation({
      contextKey: 'coach_student_context',
      userRoleId: 'coach',
      selectedStudentCoachOrgId: 'org-a',
    });
    assert.equal(
      flattenItemIds(orgStudentGroups).has('coach_student.wallet'),
      false
    );
  }
);

// ============================================================================
// Test 5: Admin Alt-Rol Yetki Filtrelemesi ve Boş Grup Budaması
// ============================================================================

registerTest(
  '5. Personel RBAC & Budama',
  'curriculum_editor yalnızca Akademik grubu görür; finans/sistem/CRM grupları tamamen budanır',
  () => {
    const editorGroups = resolveVisiblePanelNavigation({
      contextKey: 'admin',
      userRoleId: STAFF_ROLE_IDS.CURRICULUM_EDITOR,
      rolePermissionsMap: DEFAULT_STAFF_ROLE_PERMISSIONS,
    });

    const groupIds = editorGroups.map((g) => g.id);
    assert.deepEqual(groupIds, ['admin.academic']);

    const itemIds = flattenItemIds(editorGroups);
    assert.equal(itemIds.has('admin.overview'), true);
    assert.equal(itemIds.has('admin.curriculum'), true);
    assert.equal(itemIds.has('admin.catalog'), true);
    assert.equal(itemIds.has('admin.assessments'), true);
    assert.equal(itemIds.has('admin.ai_rag'), false);
    assert.equal(itemIds.has('admin.ledger'), false);
    assert.equal(itemIds.has('admin.rbac_modules'), false);
    assert.equal(itemIds.has('admin.error_logs'), false);
  }
);

registerTest(
  '5. Personel RBAC & Budama',
  'super_admin tüm yönetici gruplarını ve system.view_error_logs rotasını görür',
  () => {
    const superAdminGroups = resolveVisiblePanelNavigation({
      contextKey: 'admin',
      userRoleId: STAFF_ROLE_IDS.SUPER_ADMIN,
      isSuperAdmin: true,
      rolePermissionsMap: DEFAULT_STAFF_ROLE_PERMISSIONS,
    });

    assert.deepEqual(
      superAdminGroups.map((g) => g.id),
      ['admin.academic', 'admin.operations_crm', 'admin.finance', 'admin.system']
    );
    assert.equal(flattenItemIds(superAdminGroups).has('admin.error_logs'), true);
  }
);

// ============================================================================
// Test 6: Aktif Rota Eşleme + Alt-Rota + Mobil Alt Bar + i18n Tutarlılığı
// ============================================================================

registerTest(
  '6. Aktif Rota & i18n',
  'findPanelNavItemByPath kök panel yolu ve alt rota ön eklerini doğru eşler',
  () => {
    const overviewMatch = findPanelNavItemByPath('student', '/ogrenci');
    assert.equal(overviewMatch?.id, 'student.overview');

    const bookDetailMatch = findPanelNavItemByPath(
      'student',
      '/ogrenci/kitaplar/kitap-42'
    );
    assert.equal(bookDetailMatch?.id, 'student.books');

    const overviewWithQuery = findPanelNavItemByPath(
      'student',
      '/ogrenci/ozet?welcome=1'
    );
    assert.equal(overviewWithQuery?.id, 'student.overview');

    const coachSubMatch = findPanelNavItemByPath(
      'coach_student_context',
      '/koc/ogrenciler/:studentId/sinav-analizleri/ayt-3'
    );
    assert.equal(coachSubMatch?.id, 'coach_student.exam_analyses');
  }
);

registerTest(
  '6. Aktif Rota & i18n',
  'Tüm 13 bağlam (12 panel + koç öğrenci bağlamı) için mobil alt çubuk <= 4 öğe döner ve tüm labelKey / titleKey değerleri i18n sözlüğünde mevcuttur',
  () => {
    const dictTr = I18N_FALLBACK_DICTIONARY[DEFAULT_LOCALE];
    assert.ok(dictTr, 'Varsayılan Türkçe i18n sözlüğü tanımlı olmalı');

    assert.equal(
      resolvePanelContextKey({ roleId: STAFF_ROLE_IDS.TURNSTILE_DESK, activePath: '/danisma/canli-gecis' }),
      'turnstile'
    );
    assert.equal(
      resolvePanelContextKey({ roleId: STAFF_ROLE_IDS.HQ_ADMIN, activePath: '/genel-merkez/ozet' }),
      'hq'
    );
    assert.equal(
      resolvePanelContextKey({ roleId: 'demo_user', activePath: '/demo/baslat' }),
      'demo'
    );

    const contextKeys = Object.keys(PANEL_NAVIGATION_REGISTRY) as PanelContextKey[];
    assert.equal(contextKeys.length, 13);

    for (const contextKey of contextKeys) {
      const meta = PANEL_NAVIGATION_REGISTRY[contextKey];
      const titleParts = splitFirstDot(meta.titleKey);
      const titleVal = dictTr[titleParts.namespace]?.[titleParts.entryKey];
      assert.ok(
        typeof titleVal === 'string' && titleVal.length > 0,
        `Eksik i18n titleKey: ${meta.titleKey}`
      );

      for (const group of meta.groups) {
        const groupParts = splitFirstDot(group.labelKey);
        const groupVal = dictTr[groupParts.namespace]?.[groupParts.entryKey];
        assert.ok(
          typeof groupVal === 'string' && groupVal.length > 0,
          `Eksik i18n group labelKey: ${group.labelKey}`
        );

        for (const item of group.items) {
          const itemParts = splitFirstDot(item.labelKey);
          const itemVal = dictTr[itemParts.namespace]?.[itemParts.entryKey];
          assert.ok(
            typeof itemVal === 'string' && itemVal.length > 0,
            `Eksik i18n item labelKey: ${item.labelKey}`
          );
        }
      }

      const resolved = resolveVisiblePanelNavigation({
        contextKey,
        userRoleId:
          contextKey === 'admin' ? STAFF_ROLE_IDS.SUPER_ADMIN : contextKey,
        isSuperAdmin: contextKey === 'admin',
        rolePermissionsMap: DEFAULT_STAFF_ROLE_PERMISSIONS,
      });
      const mobileItems = getMobileBottomBarItems(resolved, 4);
      assert.equal(mobileItems.length <= 4, true);
      assert.equal(mobileItems.length >= 1, true);
    }
  }
);

// ============================================================================
// Test Çalıştırıcı
// ============================================================================

let passed = 0;
let failed = 0;

for (const tc of tests) {
  try {
    tc.fn();
    passed += 1;
    console.log(`PASS [${tc.group}] ${tc.name}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL [${tc.group}] ${tc.name}`);
    console.error(error);
  }
}

console.log(
  `\npanel-navigation.test.ts özeti: ${passed}/${tests.length} başarılı, ${failed} başarısız.`
);

if (failed > 0) {
  process.exit(1);
}
