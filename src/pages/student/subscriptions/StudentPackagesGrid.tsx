// FILE: src/pages/student/subscriptions/StudentPackagesGrid.tsx
import { Check, Crown, Sparkles, ShieldCheck } from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  calculateStudentPackagePricing,
  resolveEffectiveDeductionParams,
  type CoachPricingOverrides,
  type DualWalletFinancialPolicy,
  type SubscriptionPackageDefinition,
} from '@/lib/utils/dual-wallet-pricing';

export interface StudentPackagesGridProps {
  packages: SubscriptionPackageDefinition[];
  specialDiscounts: Record<string, number>;
  activePackageId: string | null;
  isActiveSubscription: boolean;
  isTrial: boolean;
  hasUsedTrial: boolean;
  activeCoachId: string | null;
  globalPolicy: DualWalletFinancialPolicy;
  coachOverrides: CoachPricingOverrides;
  isStartingTrialId: string | null;
  onStartTrial: (pkg: SubscriptionPackageDefinition) => Promise<void>;
  onSelectPackage: (pkg: SubscriptionPackageDefinition) => void;
  onDiscoverCoaches: () => void;
}

export function StudentPackagesGrid({
  packages,
  specialDiscounts,
  activePackageId,
  isActiveSubscription,
  isTrial,
  hasUsedTrial,
  activeCoachId,
  globalPolicy,
  coachOverrides,
  isStartingTrialId,
  onStartTrial,
  onSelectPackage,
  onDiscoverCoaches,
}: StudentPackagesGridProps) {
  const { t, formatCurrency, formatNumber } = useI18nStore();

  const activePackages = packages.filter((pkg) => pkg.isActive);

  if (activePackages.length === 0) {
    return (
      <Card className="p-6 text-center text-sm text-[var(--text-muted)]">
        {t('dualWallet.studentNoPackagesAvailable')}
      </Card>
    );
  }

  return (
    <section aria-label={t('dualWallet.studentPackagesHeading')} className="space-y-4">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {t('dualWallet.studentPackagesHeading')}
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            {t('dualWallet.studentPackagesSubtitle')}
          </p>
        </div>
        {!activeCoachId && (
          <Button variant="secondary" size="sm" onClick={onDiscoverCoaches}>
            {t('studentEntitlements.discoverCoachesCta')}
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {activePackages.map((pkg) => {
          const specialDiscountPercent = Math.max(
            0,
            Math.min(100, Number(specialDiscounts[pkg.id] ?? 0) || 0)
          );
          const { rate, minSystemDeduction } = resolveEffectiveDeductionParams({
            templateKey: pkg.templateKey,
            customMinDeduction: pkg.minSystemDeduction,
            globalPolicy,
            coachOverrides,
          });
          const pricing = calculateStudentPackagePricing({
            coachOriginalPrice: pkg.listPrice,
            studentSpecialDiscountPercent: specialDiscountPercent,
            systemDeductionRate: rate,
            minSystemDeduction,
            discountPayer: globalPolicy.discountPayer,
          });

          const isCurrentPlan =
            isActiveSubscription &&
            (activePackageId === pkg.id || activePackageId === pkg.templateKey);
          const isHighlighted = pkg.templateKey === 'gold' || isCurrentPlan;

          const featureLines: string[] = [];
          if (pkg.features.weekly_monthly_tracking) {
            featureLines.push(t('dualWallet.featWeeklyTracking'));
          }
          if (pkg.features.basic_exam_tracking) {
            featureLines.push(t('dualWallet.featBasicExam'));
          }
          if (pkg.features.monthly_parent_report) {
            featureLines.push(t('dualWallet.featMonthlyParentReport'));
          }
          if (pkg.features.institutional_detailed_exam) {
            featureLines.push(t('dualWallet.featDetailedExam'));
          }
          if (pkg.features.weekly_parent_report) {
            featureLines.push(t('dualWallet.featWeeklyParentReport'));
          }
          if (pkg.quotas.personalityAnalyses > 0) {
            featureLines.push(
              t('dualWallet.featPersonalityQuota', {
                count: formatNumber(pkg.quotas.personalityAnalyses),
              })
            );
          }
          if (pkg.quotas.timeManagementAssistants > 0) {
            featureLines.push(
              t('dualWallet.featTimeManagementQuota', {
                count: formatNumber(pkg.quotas.timeManagementAssistants),
              })
            );
          }
          if (pkg.quotas.supportiveOnlinePrograms > 0) {
            featureLines.push(
              t('dualWallet.featOnlineProgramsQuota', {
                count: formatNumber(pkg.quotas.supportiveOnlinePrograms),
              })
            );
          }
          if (pkg.features.auto_error_remediation_test) {
            featureLines.push(t('dualWallet.featAutoRemediation'));
          }
          if (pkg.features.comprehensive_parent_report) {
            featureLines.push(t('dualWallet.featComprehensiveParentReport'));
          }
          if (pkg.features.student_parent_ai_assistant) {
            featureLines.push(t('dualWallet.featAiAssistant'));
          }
          if (pkg.quotas.aiQuestionQuota > 0) {
            featureLines.push(
              t('dualWallet.featAiQuestionQuota', {
                count: formatNumber(pkg.quotas.aiQuestionQuota),
              })
            );
          }

          const ctaLabel = isCurrentPlan
            ? isTrial
              ? t('dualWallet.upgradeFromTrialCta')
              : t('dualWallet.renewPackageCta')
            : isActiveSubscription
              ? t('dualWallet.switchPackageCta')
              : t('dualWallet.subscribe28DaysCta');

          return (
            <Card
              key={pkg.id}
              className={`flex flex-col justify-between p-5 transition-colors ${
                isHighlighted
                  ? 'border-[var(--accent-primary)]/50 ring-1 ring-[var(--accent-primary)]/20'
                  : ''
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {pkg.templateKey === 'gold' && (
                        <Crown
                          className="h-4 w-4 text-[var(--status-warning)] shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      <h3 className="text-base font-semibold text-[var(--text-primary)]">
                        {pkg.name}
                      </h3>
                    </div>
                    {pkg.description && (
                      <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                        {pkg.description}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    {isCurrentPlan ? (
                      <Badge tone="success" size="sm" dot>
                        {isTrial
                          ? t('dualWallet.activeTrialBadge')
                          : t('dualWallet.activePlanBadge')}
                      </Badge>
                    ) : pkg.badgeText ? (
                      <Badge
                        tone={pkg.templateKey === 'gold' ? 'warning' : 'info'}
                        size="sm"
                      >
                        {pkg.badgeText}
                      </Badge>
                    ) : null}
                    {specialDiscountPercent > 0 && (
                      <Badge tone="success" size="sm">
                        -%{specialDiscountPercent} {t('dualWallet.specialDiscountTag')}
                      </Badge>
                    )}
                  </div>
                </div>

                {/* Fiyat Bloğu */}
                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span className="font-mono text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                      {formatCurrency(pricing.studentPriceBeforeCoupon)}
                    </span>
                    {specialDiscountPercent > 0 && (
                      <span className="font-mono text-sm line-through tabular-nums text-[var(--text-muted)]">
                        {formatCurrency(pricing.coachOriginalPrice)}
                      </span>
                    )}
                    <span className="text-xs text-[var(--text-muted)]">
                      / {t('dualWallet.per28Days')}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                    {t('dualWallet.paidFromStudentWalletNote')}
                  </p>
                </div>

                {/* Özellikler */}
                <ul className="space-y-2 text-xs text-[var(--text-secondary)]">
                  {featureLines.map((line) => (
                    <li key={line} className="flex items-start gap-2">
                      <Check
                        className="h-3.5 w-3.5 mt-0.5 text-[var(--status-success)] shrink-0"
                        aria-hidden="true"
                      />
                      <span>{line}</span>
                    </li>
                  ))}
                  <li className="flex items-start gap-2 text-[var(--text-muted)]">
                    <ShieldCheck
                      className="h-3.5 w-3.5 mt-0.5 text-[var(--accent-primary)] shrink-0"
                      aria-hidden="true"
                    />
                    <span>{t('dualWallet.cabaAlwaysFreeItem')}</span>
                  </li>
                </ul>
              </div>

              {/* Aksiyon Butonları */}
              <div className="mt-5 pt-4 border-t border-[var(--border-subtle)] flex flex-col gap-2">
                {activeCoachId ? (
                  <>
                    <Button
                      variant={isHighlighted ? 'primary' : 'secondary'}
                      size="md"
                      onClick={() => onSelectPackage(pkg)}
                      className="w-full"
                    >
                      {ctaLabel}
                    </Button>
                    {!hasUsedTrial && !isActiveSubscription && (
                      <Button
                        variant="ghost"
                        size="sm"
                        leftIcon={<Sparkles className="h-3.5 w-3.5" />}
                        loading={isStartingTrialId === pkg.id}
                        disabled={isStartingTrialId !== null}
                        onClick={() => void onStartTrial(pkg)}
                        className="w-full"
                      >
                        {t('dualWallet.startFreeTrialCta')}
                      </Button>
                    )}
                  </>
                ) : (
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={onDiscoverCoaches}
                    className="w-full"
                  >
                    {t('dualWallet.assignCoachFirstCta')}
                  </Button>
                )}
              </div>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
