// FILE: src/pages/hq/organizations/HqOrgKpiCards.tsx
import { Building2, Clock, ShieldCheck } from 'lucide-react';
import { Badge, Card } from '@/components/ui';
import type { OrganizationsHqMetrics } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { getOrgTypeTone } from './org-ui-helpers';

export interface HqOrgKpiCardsProps {
  metrics: OrganizationsHqMetrics;
}

export function HqOrgKpiCards({ metrics }: HqOrgKpiCardsProps) {
  const { t } = useI18nStore();

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <Card>
        <div className="flex items-center justify-between gap-3">
          <div className="space-y-1">
            <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              {t('hqOrganizations.kpiActiveOrgs')}
            </span>
            <div className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
              {metrics.activeOrgsCount}
            </div>
          </div>
          <Building2
            className="h-6 w-6 text-[var(--accent-primary)] shrink-0"
            aria-hidden="true"
          />
        </div>
      </Card>

      <Card>
        <div className="flex items-center justify-between gap-3">
          <div className="space-y-1">
            <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              {t('hqOrganizations.kpiPendingApprovals')}
            </span>
            <div className="text-[length:var(--text-2xl)] font-bold text-[var(--status-warning)]">
              {metrics.pendingOrgApprovalsCount}
            </div>
          </div>
          <Clock
            className="h-6 w-6 text-[var(--status-warning)] shrink-0"
            aria-hidden="true"
          />
        </div>
      </Card>

      <Card>
        <div className="flex items-center justify-between gap-3">
          <div className="space-y-1">
            <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              {t('hqOrganizations.kpiExpiringContracts')}
            </span>
            <div className="text-[length:var(--text-2xl)] font-bold text-[var(--status-danger)]">
              {metrics.expiringContracts30d}
            </div>
          </div>
          <ShieldCheck
            className="h-6 w-6 text-[var(--status-danger)] shrink-0"
            aria-hidden="true"
          />
        </div>
      </Card>

      <Card>
        <div className="space-y-1.5">
          <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            {t('hqOrganizations.kpiTypeBreakdown')}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(metrics.activeOrgsByType).length === 0 ? (
              <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                —
              </span>
            ) : (
              Object.entries(metrics.activeOrgsByType).map(([type, count]) => (
                <Badge key={type} tone={getOrgTypeTone(type)} size="sm">
                  {type}: {count}
                </Badge>
              ))
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
