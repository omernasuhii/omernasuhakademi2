// FILE: src/pages/coach/CoachOverviewPage.tsx
import { useCallback, useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { DataStateBoundary, Select } from '@/components/ui';
import { resolveParametricRoute } from '@/lib/config/blueprint';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  coachPortfolioService,
  type CoachOverviewBundle,
  type CoachPortfolioContextFilter,
} from '@/lib/services/coach-portfolio.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { RiskAlertDoc } from '@/lib/types/domains/system';
import { CoachOverviewFeeds } from './overview/CoachOverviewFeeds';
import { RiskInterventionModal } from './overview/RiskInterventionModal';

export function CoachOverviewPage({ onNavigate }: PageComponentProps) {
  const { firebaseUser } = useAuthStore();
  const { t } = useI18nStore();
  const coachId = firebaseUser?.uid ?? null;

  const [contextFilter, setContextFilter] =
    useState<CoachPortfolioContextFilter>('all');
  const [orgIdFilter, setOrgIdFilter] = useState<string>('');
  const [bundle, setBundle] = useState<CoachOverviewBundle | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedRisk, setSelectedRisk] = useState<RiskAlertDoc | null>(null);

  const loadBundle = useCallback(async (): Promise<void> => {
    if (!coachId) {
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await coachPortfolioService.getCoachOverviewBundle(
        coachId,
        contextFilter,
        contextFilter === 'organization' && orgIdFilter ? orgIdFilter : null
      );
      setBundle(data);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : t('coachOverview.loadError')
      );
    } finally {
      setIsLoading(false);
    }
  }, [coachId, contextFilter, orgIdFilter, t]);

  useEffect(() => {
    void loadBundle();
  }, [loadBundle]);

  const filterChips: Array<{
    key: CoachPortfolioContextFilter;
    label: string;
  }> = [
    { key: 'all', label: t('coachOverview.filterAll') },
    { key: 'independent', label: t('coachOverview.filterIndependent') },
    { key: 'organization', label: t('coachOverview.filterOrganization') },
  ];

  const openStudentOverview = (studentId: string): void => {
    onNavigate(
      resolveParametricRoute('/koc/ogrenciler/:studentId/ozet', { studentId })
    );
  };

  return (
    <div className="max-w-[var(--container-max)] mx-auto space-y-[var(--space-5)]">
      <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-[var(--space-4)]">
        <div className="space-y-1 min-w-0">
          <h1 className="text-[length:var(--text-2xl)] font-semibold tracking-tight text-[var(--text-primary)]">
            {t('coachOverview.title')}
          </h1>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            {t('coachOverview.subtitle')}
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div
            role="group"
            aria-label={t('coachOverview.contextFilterAria')}
            className="inline-flex items-center rounded-[var(--radius-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-1 gap-1"
          >
            {filterChips.map((chip) => {
              const active = contextFilter === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => {
                    setContextFilter(chip.key);
                    if (chip.key !== 'organization') {
                      setOrgIdFilter('');
                    }
                  }}
                  className={`px-3 py-1.5 rounded-[var(--radius-sm)] text-[length:var(--text-xs)] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          {contextFilter === 'organization' &&
            bundle &&
            bundle.contextOrgs.length > 0 && (
              <div className="w-56">
                <Select
                  value={orgIdFilter}
                  onChange={(e) => setOrgIdFilter(e.target.value)}
                  options={[
                    { value: '', label: t('coachOverview.allOrgsOption') },
                    ...bundle.contextOrgs.map((org) => ({
                      value: org.id,
                      label: org.name,
                    })),
                  ]}
                />
              </div>
            )}
        </div>
      </header>

      <DataStateBoundary
        loading={isLoading}
        error={errorMessage}
        isEmpty={!bundle}
        onRetry={() => void loadBundle()}
      >
        {bundle && (
          <div className="space-y-[var(--space-5)]">
            <section
              aria-label={t('coachOverview.kpiAria')}
              className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-[var(--space-4)]"
            >
              <article className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-4)] space-y-1.5">
                <p className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                  {t('coachOverview.kpiActiveStudents')}
                </p>
                <p className="text-[length:var(--text-2xl)] font-semibold font-mono tabular-nums text-[var(--text-primary)]">
                  {bundle.activeStudentsCount}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('/koc/ogrencilerim')}
                  className="text-[length:var(--text-xs)] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer inline-flex items-center gap-1"
                >
                  <span>{t('coachOverview.viewPortfolioLink')}</span>
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
              </article>

              <article className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-4)] space-y-1.5">
                <p className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                  {t('coachOverview.kpiPendingRequests')}
                </p>
                <p className="text-[length:var(--text-2xl)] font-semibold font-mono tabular-nums text-[var(--text-primary)]">
                  {bundle.pendingApprovalCount}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('/koc/talepler')}
                  className="text-[length:var(--text-xs)] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer inline-flex items-center gap-1"
                >
                  <span>{t('coachOverview.reviewRequestsLink')}</span>
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
              </article>

              <article className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-4)] space-y-1.5">
                <p className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                  {t('coachOverview.kpiExpiringSoon')}
                </p>
                <p className="text-[length:var(--text-2xl)] font-semibold font-mono tabular-nums text-[var(--status-warning)]">
                  {bundle.expiringSoonCount}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                  {t('coachOverview.kpiExpiringHint')}
                </p>
              </article>

              <article className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-4)] space-y-1.5">
                <p className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                  {t('coachOverview.kpiWalletAndRisk')}
                </p>
                <p className="text-[length:var(--text-2xl)] font-semibold font-mono tabular-nums text-[var(--text-primary)]">
                  {(bundle.wallet?.cashBalance ?? 0).toLocaleString('tr-TR')}{' '}
                  <span className="text-[length:var(--text-xs)] font-normal text-[var(--text-muted)]">
                    TRY
                  </span>
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] font-mono tabular-nums">
                  {t('coachOverview.openRiskCountMeta', {
                    count: bundle.openRiskAlertsCount,
                  })}
                </p>
              </article>
            </section>

            <CoachOverviewFeeds
              bundle={bundle}
              onNavigate={onNavigate}
              onOpenStudentOverview={openStudentOverview}
              onSelectRisk={setSelectedRisk}
            />
          </div>
        )}
      </DataStateBoundary>

      <RiskInterventionModal
        alert={selectedRisk}
        actorUid={coachId}
        onClose={() => setSelectedRisk(null)}
        onSuccess={loadBundle}
      />
    </div>
  );
}

export default CoachOverviewPage;
