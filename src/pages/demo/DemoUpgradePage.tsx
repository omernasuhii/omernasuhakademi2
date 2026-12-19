// FILE: src/pages/demo/DemoUpgradePage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  ShieldCheck,
  Sparkles,
  Tag,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CitySelect,
  DataStateBoundary,
  Input,
  Textarea,
  toast,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  demoSandboxService,
  type DemoUpgradePlanOption,
} from '@/lib/services';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CouponDoc, SubscriptionDoc } from '@/lib/types/domains/commerce';

export default function DemoUpgradePage({ page, onNavigate }: PageComponentProps) {
  const { t } = useI18nStore();
  const auth = useAuthStore();
  const [plans, setPlans] = useState<DemoUpgradePlanOption[]>([]);
  const [coupons, setCoupons] = useState<CouponDoc[]>([]);
  const [activeSubs, setActiveSubs] = useState<SubscriptionDoc[]>([]);
  const [selectedPlanCode, setSelectedPlanCode] = useState<string>(
    'prepaid_coach_28d'
  );
  const [couponInput, setCouponInput] = useState('');
  const [appliedCode, setAppliedCode] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [gradeOrOrgInfo, setGradeOrOrgInfo] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submittedLeadId, setSubmittedLeadId] = useState<string | null>(null);
  const [error, setError] = useState<unknown | null>(null);

  const exploredPercent = demoSandboxService.computeExploredFeaturesPercent(
    auth.firebaseUser?.uid
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await demoSandboxService.loadUpgradeOptions();
      setPlans(res.plans);
      setCoupons(res.activeCoupons);
      setActiveSubs(res.activeSubscriptions);
      if (auth.profile) {
        setFirstName((prev) => prev || auth.profile?.firstName || '');
        setLastName((prev) => prev || auth.profile?.lastName || '');
        setEmail((prev) => prev || auth.profile?.email || '');
        setPhone((prev) => prev || auth.profile?.phone || '');
        setCity((prev) => prev || auth.profile?.city || '');
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [auth.profile]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectedPlan = useMemo(
    () => plans.find((p) => p.planCode === selectedPlanCode) ?? plans[0] ?? null,
    [plans, selectedPlanCode]
  );

  const couponEval = useMemo(() => {
    const base = selectedPlan?.basePriceTry ?? 0;
    if (!appliedCode) {
      return {
        valid: false,
        coupon: null,
        discountAmountTry: 0,
        finalPriceTry: base,
        reasonKey: '',
      };
    }
    return demoSandboxService.evaluateCouponAgainstPlan(
      appliedCode,
      base,
      coupons
    );
  }, [appliedCode, selectedPlan, coupons]);

  const handleApplyCoupon = () => {
    const clean = couponInput.trim().toUpperCase();
    setAppliedCode(clean);
    if (!selectedPlan) return;
    const check = demoSandboxService.evaluateCouponAgainstPlan(
      clean,
      selectedPlan.basePriceTry,
      coupons
    );
    if (check.valid) {
      toast.success(t('demo.couponAppliedToast'));
    } else {
      toast.warning(t(check.reasonKey));
    }
  };

  const handleSubmit = async () => {
    if (!selectedPlan) return;
    setSubmitting(true);
    try {
      const result = await demoSandboxService.submitConversionLead(
        {
          selectedPlanCode: selectedPlan.planCode,
          leadType: selectedPlan.leadType,
          firstName,
          lastName,
          email,
          phone,
          city,
          gradeOrOrgInfo,
          couponCode: couponEval.valid ? couponEval.coupon?.code : null,
          notes,
        },
        selectedPlan.basePriceTry,
        coupons
      );
      setSubmittedLeadId(result.leadId);
      toast.success(t('demo.leadSubmittedToast'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.unknown_error'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full space-y-6">
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Badge tone="accent" size="sm">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {t('demo.upgradeBadge')}
            </Badge>
            <Badge tone={auth.isDemoExpired ? 'danger' : 'info'} size="sm">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              {auth.isDemoExpired
                ? t('demo.expiredBadge')
                : auth.demoRemainingHours !== null
                  ? t('demo.remainingHours', { hours: auth.demoRemainingHours })
                  : t('demo.sandboxActiveBadge')}
            </Badge>
          </div>
          <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
            {page.title}
          </h1>
          {page.ragSummary && (
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
              {page.ragSummary}
            </p>
          )}
        </div>
        <Button variant="outline" onClick={() => onNavigate('/demo/baslat')}>
          {t('demo.backToSandboxCta')}
        </Button>
      </header>

      <Card>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1 flex-1">
            <div className="flex items-center justify-between text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
              <span>{t('demo.exploredProgressLabel')}</span>
              <span className="text-[var(--accent-primary)] font-semibold">
                %{exploredPercent}
              </span>
            </div>
            <progress
              value={exploredPercent}
              max={100}
              className="h-2.5 w-full rounded-[var(--radius-full)] accent-[var(--accent-primary)]"
            />
          </div>
          {activeSubs.length > 0 && (
            <Badge tone="success" size="md">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              {t('demo.activeSubExistsBadge', { count: activeSubs.length })}
            </Badge>
          )}
        </div>
      </Card>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={plans.length === 0}
        emptyTitle={t('demo.plansEmptyTitle')}
        emptyDescription={t('demo.plansEmptyDesc')}
        onRetry={() => void loadData()}
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
              {t('demo.selectPlanTitle')}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {plans.map((plan) => {
                const isSelected = plan.planCode === selectedPlanCode;
                return (
                  <Card
                    key={plan.planCode}
                    variant={isSelected ? 'elevated' : 'interactive'}
                    onClick={() => setSelectedPlanCode(plan.planCode)}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                          {t(plan.titleKey)}
                        </span>
                        {plan.recommended && (
                          <Badge tone="accent" size="sm">
                            {t('demo.recommendedBadge')}
                          </Badge>
                        )}
                      </div>
                      <div className="text-[length:var(--text-2xl)] font-bold text-[var(--accent-primary)]">
                        {plan.basePriceTry.toLocaleString('tr-TR')} ₺
                        <span className="text-[length:var(--text-xs)] font-normal text-[var(--text-muted)] ml-1">
                          / {t(plan.billingCycleLabelKey)}
                        </span>
                      </div>
                      <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                        {t(plan.subtitleKey)}
                      </p>
                      <ul className="space-y-1 pt-1">
                        {plan.featureKeys.map((fk) => (
                          <li
                            key={fk}
                            className="flex items-center gap-1.5 text-[length:var(--text-xs)] text-[var(--text-secondary)]"
                          >
                            <CheckCircle2
                              className="h-3.5 w-3.5 text-[var(--status-success)] shrink-0"
                              aria-hidden="true"
                            />
                            <span>{t(fk)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </Card>
                );
              })}
            </div>

            <Card>
              <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                <div className="flex-1">
                  <Input
                    label={t('demo.couponLabel')}
                    placeholder={t('demo.couponPlaceholder')}
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value)}
                  />
                </div>
                <Button
                  variant="secondary"
                  onClick={handleApplyCoupon}
                  leftIcon={<Tag className="h-4 w-4" aria-hidden="true" />}
                >
                  {t('demo.applyCouponCta')}
                </Button>
              </div>
              {selectedPlan && (
                <div className="mt-4 pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 text-[length:var(--text-sm)]">
                  <span className="text-[var(--text-secondary)]">
                    {t('demo.estimatedTotalLabel')}:
                  </span>
                  <div className="flex items-center gap-2">
                    {couponEval.valid && (
                      <span className="text-[length:var(--text-xs)] text-[var(--status-success)]">
                        -{couponEval.discountAmountTry.toLocaleString('tr-TR')} ₺
                      </span>
                    )}
                    <span className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)]">
                      {couponEval.finalPriceTry.toLocaleString('tr-TR')} ₺
                    </span>
                  </div>
                </div>
              )}
            </Card>
          </div>

          <div className="lg:col-span-5">
            <Card>
              {submittedLeadId ? (
                <div className="space-y-4 py-4 text-center">
                  <div className="mx-auto h-12 w-12 rounded-[var(--radius-full)] bg-[var(--status-success-soft)] text-[var(--status-success)] flex items-center justify-center">
                    <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <h3 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
                    {t('demo.leadSuccessTitle')}
                  </h3>
                  <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
                    {t('demo.leadSuccessDesc', { leadId: submittedLeadId })}
                  </p>
                  <Button
                    variant="primary"
                    onClick={() => onNavigate('/demo/baslat')}
                  >
                    {t('demo.backToSandboxCta')}
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
                    {t('demo.conversionFormTitle')}
                  </h2>
                  <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                    {t('demo.conversionFormDesc')}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      label={t('demo.fieldFirstName')}
                      required
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                    />
                    <Input
                      label={t('demo.fieldLastName')}
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      label={t('demo.fieldPhone')}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="05XX XXX XX XX"
                    />
                    <Input
                      label={t('demo.fieldEmail')}
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <CitySelect
                      label={t('demo.fieldCity')}
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                    />
                    <Input
                      label={t('demo.fieldGradeOrOrg')}
                      value={gradeOrOrgInfo}
                      onChange={(e) => setGradeOrOrgInfo(e.target.value)}
                      placeholder={t('demo.fieldGradeOrOrgPlaceholder')}
                    />
                  </div>
                  <Textarea
                    label={t('demo.fieldNotes')}
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                  <Button
                    variant="primary"
                    fullWidth
                    loading={submitting}
                    onClick={() => void handleSubmit()}
                    leftIcon={
                      <CreditCard className="h-4 w-4" aria-hidden="true" />
                    }
                  >
                    {t('demo.submitConversionCta')}
                  </Button>
                </div>
              )}
            </Card>
          </div>
        </div>
      </DataStateBoundary>
    </div>
  );
}
