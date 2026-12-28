// FILE: src/pages/student/subscriptions/StudentCheckoutModal.tsx
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Tag, Wallet } from 'lucide-react';
import { Badge, Button, FormField, Input, Modal, toast } from '@/components/ui';
import { callPurchaseOrUpgradeStudentSubscription } from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  calculateStudentPackagePricing,
  resolveEffectiveDeductionParams,
  type CoachPricingOverrides,
  type DualWalletFinancialPolicy,
  type SubscriptionPackageDefinition,
} from '@/lib/utils/dual-wallet-pricing';

export interface StudentCheckoutModalProps {
  open: boolean;
  onClose: () => void;
  pkg: SubscriptionPackageDefinition | null;
  walletBalance: number;
  activeCoachName: string | null;
  specialDiscountPercent: number;
  globalPolicy: DualWalletFinancialPolicy;
  coachOverrides: CoachPricingOverrides;
  isUpgrade: boolean;
  onPurchased: () => Promise<void>;
}

export function StudentCheckoutModal({
  open,
  onClose,
  pkg,
  walletBalance,
  activeCoachName,
  specialDiscountPercent,
  globalPolicy,
  coachOverrides,
  isUpgrade,
  onPurchased,
}: StudentCheckoutModalProps) {
  const { t, formatCurrency } = useI18nStore();
  const [couponCode, setCouponCode] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (open) {
      setCouponCode('');
      setIsSubmitting(false);
    }
  }, [open, pkg?.id]);

  const pricing = useMemo(() => {
    if (!pkg) return null;
    const { rate, minSystemDeduction } = resolveEffectiveDeductionParams({
      templateKey: pkg.templateKey,
      customMinDeduction: pkg.minSystemDeduction,
      globalPolicy,
      coachOverrides,
    });
    return calculateStudentPackagePricing({
      coachOriginalPrice: pkg.listPrice,
      studentSpecialDiscountPercent: specialDiscountPercent,
      systemDeductionRate: rate,
      minSystemDeduction,
      discountPayer: globalPolicy.discountPayer,
    });
  }, [pkg, specialDiscountPercent, globalPolicy, coachOverrides]);

  if (!pkg || !pricing) {
    return null;
  }

  const trimmedCoupon = couponCode.trim().toUpperCase();
  const estimatedPayable = pricing.studentPriceBeforeCoupon;
  const shortfallWithoutCoupon = Math.max(0, estimatedPayable - walletBalance);
  const canSubmit =
    !isSubmitting && (walletBalance >= estimatedPayable || trimmedCoupon.length >= 3);

  const handleConfirm = async (): Promise<void> => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const result = await callPurchaseOrUpgradeStudentSubscription({
        packageId: pkg.id,
        couponCode: trimmedCoupon || undefined,
      });
      toast.success(
        t('dualWallet.purchaseSuccessToast', {
          packageName: result.packageName,
          amount: formatCurrency(result.pricing.finalStudentPrice),
        })
      );
      await onPurchased();
      onClose();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : t('dualWallet.purchaseErrorFallback');
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      title={
        isUpgrade
          ? t('dualWallet.checkoutModalUpgradeTitle')
          : t('dualWallet.checkoutModalTitle')
      }
      description={t('dualWallet.checkoutModalDesc', {
        coachName: activeCoachName || 'Eğitim Koçu',
      })}
      size="md"
    >
      <div className="space-y-4">
        {/* Paket Özeti */}
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {pkg.name}
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                {t('dualWallet.subscription28DaysLabel')}
              </p>
            </div>
            <Badge tone="info" size="sm">
              28 {t('dualWallet.daysUnit')}
            </Badge>
          </div>

          <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-muted)]">
                {t('dualWallet.coachListPriceLabel')}
              </span>
              <span className="font-mono tabular-nums text-[var(--text-primary)]">
                {formatCurrency(pricing.coachOriginalPrice)}
              </span>
            </div>

            {pricing.studentSpecialDiscountAmount > 0 && (
              <div className="flex items-center justify-between text-[var(--status-success)]">
                <span>
                  {t('dualWallet.specialStudentDiscountLabel', {
                    percent: pricing.studentSpecialDiscountPercent,
                  })}
                </span>
                <span className="font-mono tabular-nums font-medium">
                  -{formatCurrency(pricing.studentSpecialDiscountAmount)}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)] text-sm font-semibold text-[var(--text-primary)]">
              <span>{t('dualWallet.walletPayableTotalLabel')}</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(estimatedPayable)}
              </span>
            </div>
          </div>
        </div>

        {/* Kupon / Referans Kodu */}
        <FormField
          label={t('dualWallet.couponCodeLabel')}
          hint={t('dualWallet.couponCodeServerHint')}
        >
          <div className="relative">
            <Tag
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <Input
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
              placeholder={t('dualWallet.couponCodePlaceholder')}
              maxLength={40}
              disabled={isSubmitting}
              className="pl-9 uppercase"
            />
          </div>
        </FormField>

        {/* Katman 2 Cüzdan Bakiyesi Özeti */}
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-[var(--radius-md)] bg-[var(--accent-primary)]/10 text-[var(--accent-primary)] flex items-center justify-center shrink-0">
              <Wallet className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-medium text-[var(--text-muted)]">
                {t('dualWallet.currentStudentWalletLabel')}
              </p>
              <p className="font-mono text-base font-bold tabular-nums text-[var(--text-primary)]">
                {formatCurrency(walletBalance)}
              </p>
            </div>
          </div>
          {shortfallWithoutCoupon === 0 ? (
            <Badge tone="success" size="sm">
              {t('dualWallet.balanceSufficientBadge')}
            </Badge>
          ) : (
            <Badge tone="warning" size="sm">
              {t('dualWallet.balanceInsufficientBadge')}
            </Badge>
          )}
        </div>

        {shortfallWithoutCoupon > 0 && (
          <div className="rounded-[var(--radius-md)] border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-3 flex items-start gap-2.5 text-xs text-[var(--text-primary)]">
            <AlertTriangle
              className="h-4 w-4 mt-0.5 text-[var(--status-warning)] shrink-0"
              aria-hidden="true"
            />
            <p className="leading-relaxed">
              {t('dualWallet.insufficientWalletContactCoachNotice', {
                missing: formatCurrency(shortfallWithoutCoupon),
              })}
            </p>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            variant="secondary"
            size="md"
            disabled={isSubmitting}
            onClick={onClose}
          >
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            size="md"
            leftIcon={<CheckCircle2 className="h-4 w-4" />}
            loading={isSubmitting}
            disabled={!canSubmit}
            onClick={() => void handleConfirm()}
          >
            {t('dualWallet.confirmWalletPaymentCta')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
