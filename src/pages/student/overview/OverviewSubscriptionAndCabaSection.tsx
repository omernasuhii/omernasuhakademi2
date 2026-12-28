// FILE: src/pages/student/overview/OverviewSubscriptionAndCabaSection.tsx
import { ArrowRight, Brain, CheckCircle2, Clock, RefreshCw } from 'lucide-react';
import { Badge, Button } from '@/components/ui';
import type { StudentSubscriptionOverview } from '@/lib/services/student-overview.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface OverviewSubscriptionAndCabaSectionProps {
  hideBillingAndSubscriptions: boolean;
  subscriptionSummary: StudentSubscriptionOverview;
  hasCompletedCabaTest: boolean;
  onNavigate: (path: string) => void;
}

export function OverviewSubscriptionAndCabaSection({
  hideBillingAndSubscriptions,
  subscriptionSummary,
  hasCompletedCabaTest,
  onNavigate,
}: OverviewSubscriptionAndCabaSectionProps) {
  const { t } = useI18nStore();

  const showSubscriptionBar =
    !hideBillingAndSubscriptions && subscriptionSummary.hasPackage;
  const showCabaBanner = !hasCompletedCabaTest;

  if (!showSubscriptionBar && !showCabaBanner) {
    return null;
  }

  const isExpired = subscriptionSummary.status === 'expired';
  const elapsedDays = Math.max(
    0,
    subscriptionSummary.totalDays - subscriptionSummary.remainingDays
  );

  return (
    <section
      aria-label={t('studentOverview.subAndCabaSectionAria')}
      className="space-y-[var(--space-4)]"
    >
      {showSubscriptionBar && (
        <article className="rounded-[var(--radius-lg)] bg-[var(--bg-glass)] backdrop-blur-[var(--glass-blur)] border border-[var(--border-subtle)] p-[var(--space-4)] space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] truncate">
                {subscriptionSummary.packageName}
              </h2>
              <Badge
                tone={isExpired ? 'danger' : subscriptionSummary.isTrial ? 'warning' : 'success'}
                size="sm"
              >
                {isExpired
                  ? t('studentOverview.subStatusExpired')
                  : subscriptionSummary.isTrial
                    ? t('studentOverview.subStatusTrial')
                    : t('studentOverview.subStatusActive')}
              </Badge>
            </div>

            {isExpired ? (
              <Button
                variant="primary"
                size="sm"
                className="whitespace-nowrap shrink-0"
                leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                onClick={() => onNavigate('/ogrenci/abonelikler')}
              >
                {t('studentOverview.renewPackageCta')}
              </Button>
            ) : (
              <div className="flex items-center gap-2 text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-secondary)] shrink-0">
                <Clock className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                <span>
                  {t('studentOverview.subRemainingDaysLabel', {
                    days: subscriptionSummary.remainingDays,
                  })}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {t('studentOverview.subElapsedRatio', {
                    elapsed: elapsedDays,
                    total: subscriptionSummary.totalDays,
                  })}
                </span>
              </div>
            )}
          </div>

          {!isExpired && (
            <div className="space-y-1.5">
              <div
                role="progressbar"
                aria-valuenow={subscriptionSummary.elapsedPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={t('studentOverview.subProgressAria')}
                className="h-2 w-full rounded-[var(--radius-full)] bg-[var(--bg-surface-elevated)] overflow-hidden"
              >
                <div
                  className="h-full rounded-[var(--radius-full)] bg-[var(--accent-primary)] transition-transform duration-300"
                  style={{ width: `${subscriptionSummary.elapsedPercent}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[length:var(--text-xs)] text-[var(--text-muted)]">
                <span>
                  {subscriptionSummary.autoRenew
                    ? t('studentOverview.subAutoRenewOn')
                    : t('studentOverview.subAutoRenewOff')}
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('/ogrenci/abonelikler')}
                  className="text-[var(--accent-primary)] font-medium hover:underline cursor-pointer"
                >
                  {t('studentOverview.manageSubscriptionLink')}
                </button>
              </div>
            </div>
          )}
        </article>
      )}

      {showCabaBanner && (
        <article className="rounded-[var(--radius-lg)] bg-[var(--bg-glass)] backdrop-blur-[var(--glass-blur)] border border-[var(--accent-primary)]/35 p-[var(--space-5)] flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="h-11 w-11 shrink-0 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center">
              <Brain className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1 min-w-0">
              <p className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                {t('studentOverview.cabaBannerTitle')}
              </p>
              <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] max-w-2xl">
                {t('studentOverview.cabaBannerDesc')}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] flex items-center gap-1.5 pt-0.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--status-success)]" aria-hidden="true" />
                <span>{t('studentOverview.cabaBannerBenefit')}</span>
              </p>
            </div>
          </div>

          <Button
            variant="primary"
            size="md"
            className="whitespace-nowrap shrink-0"
            rightIcon={<ArrowRight className="h-4 w-4" />}
            onClick={() => onNavigate('/ogrenci/kisilik-analizleri?template=caba')}
          >
            {t('studentOverview.startCabaTestCta')}
          </Button>
        </article>
      )}
    </section>
  );
}
