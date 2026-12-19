// FILE: src/pages/admin/assessments/AssessmentKpiStrip.tsx
import {
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Trophy,
} from 'lucide-react';
import { Card } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface AssessmentKpiStripProps {
  totalCount: number;
  activeCount: number;
  totalResponses: number;
  topTemplateTitle: string;
  topCount: number;
}

export function AssessmentKpiStrip({
  totalCount,
  activeCount,
  totalResponses,
  topTemplateTitle,
  topCount,
}: AssessmentKpiStripProps) {
  const { t, formatNumber } = useI18nStore();

  return (
    <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <Card variant="glass" padding="md">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {t('adminAssessments.kpiTotalTemplates')}
          </span>
          <ClipboardList
            className="h-4 w-4 text-[var(--accent-primary)]"
            aria-hidden="true"
          />
        </div>
        <div className="mt-2 text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
          {formatNumber(totalCount)}
        </div>
      </Card>

      <Card variant="glass" padding="md">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {t('adminAssessments.kpiActiveTemplates')}
          </span>
          <CheckCircle2
            className="h-4 w-4 text-[var(--status-success)]"
            aria-hidden="true"
          />
        </div>
        <div className="mt-2 text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
          {formatNumber(activeCount)}
        </div>
      </Card>

      <Card variant="glass" padding="md">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {t('adminAssessments.kpiTotalResponses')}
          </span>
          <BarChart3
            className="h-4 w-4 text-[var(--status-info)]"
            aria-hidden="true"
          />
        </div>
        <div className="mt-2 text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
          {formatNumber(totalResponses)}
        </div>
      </Card>

      <Card variant="glass" padding="md">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {t('adminAssessments.kpiTopTemplate')}
          </span>
          <Trophy
            className="h-4 w-4 text-[var(--status-warning)]"
            aria-hidden="true"
          />
        </div>
        <div className="mt-2 text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] truncate">
          {topTemplateTitle}
        </div>
        {topCount > 0 && (
          <div className="text-[length:var(--text-xs)] text-[var(--text-muted)] tabular-nums">
            {t('adminAssessments.kpiTopCountLabel', {
              count: formatNumber(topCount),
            })}
          </div>
        )}
      </Card>
    </section>
  );
}
