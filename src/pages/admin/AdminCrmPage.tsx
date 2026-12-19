// FILE: src/pages/admin/AdminCrmPage.tsx
import { useMemo, useState } from 'react';
import { Flame, Kanban, TrendingUp, Users, Wallet } from 'lucide-react';
import { Card, LockedState, Tabs, type TabItem } from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useRbacStore } from '@/lib/stores/rbac.store';
import type { CrmLeadDoc } from '@/lib/types/domains/ai-crm-media';
import { computeCrmFunnelStats } from '@/lib/utils/crm-pipeline';
import { CrmLeadsPipelineTab } from './crm-hr/CrmLeadsPipelineTab';
import { ReferralsOverviewTab } from './crm-hr/ReferralsOverviewTab';

type CrmTabKey = 'leads' | 'referrals';

export function AdminCrmPage({ page, onNavigate }: PageComponentProps) {
  const { t } = useI18nStore();
  const { checkAccess, can } = useRbacStore();

  const accessDecision = useMemo(
    () =>
      checkAccess({
        routePath: page.routePath,
        panelKey: page.panelKey,
        requiredPermissions: page.requiredPermissions,
      }),
    [checkAccess, page.panelKey, page.requiredPermissions, page.routePath]
  );

  const canManageCrm =
    accessDecision.allowed &&
    (can('admin.crm.manage') ||
      can('admin.system.manage') ||
      can('hq.crm.view') ||
      can('*'));

  const [activeTab, setActiveTab] = useState<CrmTabKey>('leads');
  const [loadedLeads, setLoadedLeads] = useState<CrmLeadDoc[]>([]);

  const stats = useMemo(
    () => computeCrmFunnelStats(loadedLeads),
    [loadedLeads]
  );

  if (!canManageCrm) {
    return (
      <LockedState
        decision={
          accessDecision.allowed
            ? {
                allowed: false,
                reason: 'role_denied',
                lockedFeatureKey: 'admin.crm.manage',
              }
            : accessDecision
        }
        title={t('adminCrm.lockedTitle')}
      />
    );
  }

  const tabs: TabItem[] = [
    {
      key: 'leads',
      label: t('adminCrm.tabPipeline'),
      icon: <Kanban className="h-4 w-4" />,
    },
    {
      key: 'referrals',
      label: t('adminCrm.tabReferrals'),
      icon: <Wallet className="h-4 w-4" />,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1.5">
        <h1 className="text-[clamp(1.35rem,2.2vw,1.75rem)] font-bold tracking-tight text-[var(--text-primary)]">
          {t('adminCrm.pageTitle')}
        </h1>
        <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
          {t('adminCrm.subtitle')}
        </p>
      </header>

      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card padding="md" className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('adminCrm.kpiTotalLeads')}
            </p>
            <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] tabular-nums mt-1">
              {stats.totalLeads}
            </p>
          </div>
          <Users className="h-6 w-6 text-[var(--accent-primary)] shrink-0" />
        </Card>

        <Card padding="md" className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('adminCrm.kpiOpenOpportunities')}
            </p>
            <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] tabular-nums mt-1">
              {stats.openLeadsCount}
            </p>
          </div>
          <Kanban className="h-6 w-6 text-[var(--status-info)] shrink-0" />
        </Card>

        <Card padding="md" className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('adminCrm.kpiHotLeads')}
            </p>
            <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] tabular-nums mt-1">
              {stats.hotLeadsCount}
            </p>
          </div>
          <Flame className="h-6 w-6 text-[var(--status-warning)] shrink-0" />
        </Card>

        <Card padding="md" className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('adminCrm.kpiConversionRate')}
            </p>
            <p className="text-[length:var(--text-2xl)] font-bold text-[var(--status-success)] tabular-nums mt-1">
              %{stats.conversionRatePercent}
            </p>
          </div>
          <TrendingUp className="h-6 w-6 text-[var(--status-success)] shrink-0" />
        </Card>
      </section>

      <Tabs
        items={tabs}
        activeKey={activeTab}
        onChange={(key) => setActiveTab(key as CrmTabKey)}
      />

      {activeTab === 'leads' ? (
        <CrmLeadsPipelineTab
          onLeadsLoaded={setLoadedLeads}
          onNavigate={onNavigate}
        />
      ) : (
        <ReferralsOverviewTab />
      )}
    </div>
  );
}

export default AdminCrmPage;
