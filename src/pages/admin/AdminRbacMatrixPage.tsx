// FILE: src/pages/admin/AdminRbacMatrixPage.tsx
import { useMemo, useState } from 'react';
import { Info, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import {
  DataStateBoundary,
  Tabs,
  type TabItem,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useModuleFlagsStore } from '@/lib/stores/moduleFlagsStore';
import { useRbacStore } from '@/lib/stores/rbac.store';
import {
  GLOBAL_MODULE_CATALOG,
  STAFF_ROLE_CATALOG,
} from '@/lib/utils/rbac-policy';
import { GlobalModuleFlagsTab } from './rbac/GlobalModuleFlagsTab';
import { StaffRolesPermissionsTab } from './rbac/StaffRolesPermissionsTab';

type AdminRbacTabKey = 'staff_roles' | 'module_flags';

export default function AdminRbacMatrixPage({ page }: PageComponentProps) {
  const { t } = useI18nStore();
  const { checkAccess } = useRbacStore();
  const { flags } = useModuleFlagsStore();
  const [activeTab, setActiveTab] = useState<AdminRbacTabKey>('staff_roles');

  const accessDecision = useMemo(
    () =>
      checkAccess({
        routePath: page.routePath,
        panelKey: page.panelKey,
        requiredPermissions: page.requiredPermissions,
      }),
    [checkAccess, page.panelKey, page.requiredPermissions, page.routePath]
  );

  const maintenanceModulesCount = useMemo(
    () =>
      GLOBAL_MODULE_CATALOG.filter(
        (item) => flags[item.moduleKey]?.enabled === false
      ).length,
    [flags]
  );

  const tabs: ReadonlyArray<TabItem<AdminRbacTabKey>> = useMemo(
    () => [
      {
        key: 'staff_roles',
        label: t('staffRbac.tabStaffRoles'),
        icon: <ShieldCheck className="h-4 w-4" />,
        badgeCount: STAFF_ROLE_CATALOG.length,
      },
      {
        key: 'module_flags',
        label: t('moduleFlags.tabGlobalModules'),
        icon: <SlidersHorizontal className="h-4 w-4" />,
        badgeCount:
          maintenanceModulesCount > 0
            ? maintenanceModulesCount
            : GLOBAL_MODULE_CATALOG.length,
      },
    ],
    [maintenanceModulesCount, t]
  );

  return (
    <DataStateBoundary
      loading={false}
      error={null}
      accessDecision={accessDecision}
      isEmpty={false}
    >
      <div className="space-y-[var(--space-6)]">
        {/* Başlık */}
        <div className="space-y-1">
          <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] tracking-tight">
            {t('staffRbac.pageTitle')}
          </h1>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            {t('staffRbac.pageSubtitle')}
          </p>
        </div>

        {/* Sadeleştirme Bilgi Şeridi */}
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-[var(--space-4)] py-[var(--space-3)] flex items-start gap-3">
          <Info
            className="h-5 w-5 text-[var(--accent-primary)] shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <p className="text-[length:var(--text-xs)] sm:text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed">
            {t('staffRbac.simplifiedArchitectureNotice')}
          </p>
        </div>

        {/* 2 Temiz Sekme */}
        <Tabs
          items={tabs}
          activeKey={activeTab}
          onChange={setActiveTab}
        />

        {activeTab === 'staff_roles' ? (
          <StaffRolesPermissionsTab />
        ) : (
          <GlobalModuleFlagsTab />
        )}
      </div>
    </DataStateBoundary>
  );
}
