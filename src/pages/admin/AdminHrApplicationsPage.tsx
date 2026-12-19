// FILE: src/pages/admin/AdminHrApplicationsPage.tsx
import { useMemo, useState } from 'react';
import { CheckCircle2, Clock, UserCheck } from 'lucide-react';
import { Card, LockedState } from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useRbacStore } from '@/lib/stores/rbac.store';
import type { HrApplicationDoc } from '@/lib/types/domains/ai-crm-media';
import { computeHrPipelineStats } from '@/lib/utils/crm-pipeline';
import { HrCareerApplicationsTab } from './crm-hr/HrCareerApplicationsTab';

export function AdminHrApplicationsPage({ page }: PageComponentProps) {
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

  const canManageHr =
    accessDecision.allowed &&
    (can('admin.hr.manage') ||
      can('admin.system.manage') ||
      can('hq.hr.view') ||
      can('*'));

  const [loadedApps, setLoadedApps] = useState<HrApplicationDoc[]>([]);

  const stats = useMemo(
    () => computeHrPipelineStats(loadedApps),
    [loadedApps]
  );

  if (!canManageHr) {
    return (
      <LockedState
        decision={
          accessDecision.allowed
            ? {
                allowed: false,
                reason: 'role_denied',
                lockedFeatureKey: 'admin.hr.manage',
              }
            : accessDecision
        }
        title={t('adminHr.lockedTitle')}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1.5">
        <h1 className="text-[clamp(1.35rem,2.2vw,1.75rem)] font-bold tracking-tight text-[var(--text-primary)]">
          {t('adminHr.pageTitle')}
        </h1>
        <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
          {t('adminHr.subtitle')}
        </p>
      </header>

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card padding="md" className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('adminHr.kpiPendingReview')}
            </p>
            <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] tabular-nums mt-1">
              {stats.pendingReviewCount}
            </p>
          </div>
          <Clock className="h-6 w-6 text-[var(--status-warning)] shrink-0" />
        </Card>

        <Card padding="md" className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('adminHr.kpiInterview')}
            </p>
            <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] tabular-nums mt-1">
              {stats.interviewCount}
            </p>
          </div>
          <UserCheck className="h-6 w-6 text-[var(--status-info)] shrink-0" />
        </Card>

        <Card padding="md" className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('adminHr.kpiApprovalRate')}
            </p>
            <p className="text-[length:var(--text-2xl)] font-bold text-[var(--status-success)] tabular-nums mt-1">
              %{stats.approvalRatePercent}
            </p>
          </div>
          <CheckCircle2 className="h-6 w-6 text-[var(--status-success)] shrink-0" />
        </Card>
      </section>

      <HrCareerApplicationsTab onApplicationsLoaded={setLoadedApps} />
    </div>
  );
}

export default AdminHrApplicationsPage;
