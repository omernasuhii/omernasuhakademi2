// FILE: src/components/payments/PaymentCheckoutModal.tsx
import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Tag,
  XCircle,
} from 'lucide-react';
import { Badge, Button, Input, Modal, toast } from '@/components/ui';
import { firestoreService } from '@/lib/services/firestore.service';
import {
  callCreatePaymentCheckoutSession,
  callSimulateMockPaymentWebhook,
  callValidateCouponCode,
  type CreatePaymentCheckoutSessionResult,
  type PaymentCheckoutType,
  type PaymentGatewayProvider,
  type SimulateMockPaymentWebhookResult,
} from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface PaymentCheckoutModalProps {
  open: boolean;
  onClose: () => void;
  paymentType: PaymentCheckoutType;
  referenceId?: string;
  title: string;
  subtitle?: string;
  baseAmount: number;
  allowAmountInput?: boolean;
  allowCoupon?: boolean;
  orgId?: string | null;
  meta?: Record<string, unknown>;
  onPaymentSuccess: (
    result: SimulateMockPaymentWebhookResult
  ) => Promise<void> | void;
}

export function PaymentCheckoutModal({
  open,
  onClose,
  paymentType,
  referenceId,
  title,
  subtitle,
  baseAmount,
  allowAmountInput = false,
  allowCoupon = false,
  orgId = null,
  meta,
  onPaymentSuccess,
}: PaymentCheckoutModalProps) {
  const { t, formatCurrency } = useI18nStore();

  const metaEnv = (import.meta.env ?? {}) as Record<string, string | undefined>;
  const isEmulator = metaEnv.VITE_USE_FIREBASE_EMULATOR === 'true';

  const [amountInput, setAmountInput] = useState(String(baseAmount || 500));
  const [provider, setProvider] = useState<PaymentGatewayProvider>(
    isEmulator ? 'emulator_mock' : 'paytr'
  );
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    name: string;
    discountAmount: number;
    finalAmount: number;
  } | null>(null);
  const [checkingCoupon, setCheckingCoupon] = useState(false);

  const [session, setSession] =
    useState<CreatePaymentCheckoutSessionResult | null>(null);
  const [creatingSession, setCreatingSession] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);

  useEffect(() => {
    if (!open) {
      setSession(null);
      setAppliedCoupon(null);
      setCouponCode('');
      return;
    }
    setAmountInput(String(baseAmount > 0 ? baseAmount : 500));
    setProvider(isEmulator ? 'emulator_mock' : 'paytr');
  }, [open, baseAmount, isEmulator]);

  const effectiveBaseAmount = allowAmountInput
    ? Math.max(0, Number(amountInput) || 0)
    : Math.max(0, baseAmount);

  const displayFinalAmount = appliedCoupon
    ? appliedCoupon.finalAmount
    : effectiveBaseAmount;

  const busy = creatingSession || simulating || checkingStatus;

  const handleApplyCoupon = async () => {
    const clean = couponCode.trim().toUpperCase();
    if (!clean) {
      setAppliedCoupon(null);
      return;
    }
    setCheckingCoupon(true);
    try {
      const res = await callValidateCouponCode({
        code: clean,
        applicableTo: paymentType,
        orgId,
        grossAmount: effectiveBaseAmount,
      });
      if (!res.valid) {
        setAppliedCoupon(null);
        toast.error(res.message || t('paymentCheckout.invalidCouponError'));
        return;
      }
      setAppliedCoupon({
        code: res.code,
        name: res.name ?? res.code,
        discountAmount: res.discountAmount,
        finalAmount: res.finalAmount,
      });
      toast.success(t('paymentCheckout.couponAppliedToast'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setCheckingCoupon(false);
    }
  };

  const handleInitSession = async () => {
    if (allowAmountInput && (effectiveBaseAmount < 10 || effectiveBaseAmount > 50000)) {
      toast.error(t('paymentCheckout.invalidAmountRange'));
      return;
    }
    setCreatingSession(true);
    try {
      const res = await callCreatePaymentCheckoutSession({
        paymentType,
        provider,
        referenceId,
        amount: allowAmountInput ? effectiveBaseAmount : undefined,
        couponCode: appliedCoupon?.code ?? null,
        meta,
      });
      setSession(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setCreatingSession(false);
    }
  };

  const handleSimulateOutcome = async (outcome: 'paid' | 'failed') => {
    if (!session) return;
    setSimulating(true);
    try {
      const res = await callSimulateMockPaymentWebhook({
        merchantOid: session.merchantOid,
        outcome,
      });
      if (res.status === 'paid') {
        toast.success(t('paymentCheckout.paymentSucceededToast'));
        await onPaymentSuccess(res);
        onClose();
      } else {
        toast.error(t('paymentCheckout.paymentFailedToast'));
        setSession(null);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSimulating(false);
    }
  };

  const handleCheckLiveStatus = async () => {
    if (!session) return;
    setCheckingStatus(true);
    try {
      const comm = await firestoreService.getById(
        'communication_logs',
        session.merchantOid
      );
      if (comm?.deliveryStatus === 'paid') {
        const summary = (comm.payloadSummary ?? {}) as Record<string, unknown>;
        const result: SimulateMockPaymentWebhookResult = {
          merchantOid: session.merchantOid,
          paymentType: session.paymentType,
          status: 'paid',
          alreadyProcessed: true,
          fulfillment:
            (summary.fulfillmentResult as Record<string, unknown> | null) ?? null,
        };
        toast.success(t('paymentCheckout.paymentSucceededToast'));
        await onPaymentSuccess(result);
        onClose();
      } else if (comm?.deliveryStatus === 'failed') {
        toast.error(t('paymentCheckout.paymentFailedToast'));
        setSession(null);
      } else {
        toast.info(t('paymentCheckout.awaitingWebhookToast'));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setCheckingStatus(false);
    }
  };

  const providerOptions: Array<{
    key: PaymentGatewayProvider;
    label: string;
    desc: string;
    hidden?: boolean;
  }> = [
    {
      key: 'paytr',
      label: t('paymentCheckout.providerPaytr'),
      desc: t('paymentCheckout.providerPaytrDesc'),
    },
    {
      key: 'iyzico',
      label: t('paymentCheckout.providerIyzico'),
      desc: t('paymentCheckout.providerIyzicoDesc'),
    },
    {
      key: 'emulator_mock',
      label: t('paymentCheckout.providerEmulatorMock'),
      desc: t('paymentCheckout.providerEmulatorMockDesc'),
      hidden: !isEmulator,
    },
  ];

  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      title={t('paymentCheckout.modalTitle')}
      description={subtitle ? `${title} · ${subtitle}` : title}
      size="md"
      footer={
        !session ? (
          <>
            <Button variant="outline" disabled={busy} onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              isSubmitting={creatingSession}
              onClick={() => void handleInitSession()}
            >
              <CreditCard className="h-4 w-4 mr-1.5" aria-hidden="true" />
              {t('paymentCheckout.startCheckoutCta', {
                amount: formatCurrency(displayFinalAmount),
              })}
            </Button>
          </>
        ) : (
          <Button variant="outline" disabled={busy} onClick={onClose}>
            {t('common.close')}
          </Button>
        )
      }
    >
      <div className="space-y-4">
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3 flex items-start gap-2.5 text-xs text-[var(--text-secondary)]">
          <ShieldCheck className="h-4 w-4 text-[var(--status-success)] shrink-0 mt-0.5" />
          <span>{t('paymentCheckout.zeroTrustNotice')}</span>
        </div>

        {!session ? (
          <>
            {allowAmountInput && (
              <Input
                label={t('paymentCheckout.topUpAmountLabel')}
                type="number"
                min={10}
                max={50000}
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
              />
            )}

            {allowCoupon && (
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-2">
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <Input
                      label={t('paymentCheckout.couponLabel')}
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                      placeholder="ORNEK20"
                      leftAddon={<Tag className="h-3.5 w-3.5" aria-hidden="true" />}
                    />
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    isSubmitting={checkingCoupon}
                    onClick={() => void handleApplyCoupon()}
                  >
                    {t('paymentCheckout.applyCouponCta')}
                  </Button>
                </div>
                {appliedCoupon && (
                  <p className="text-xs text-[var(--status-success)] flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>
                      {appliedCoupon.code} (-{formatCurrency(appliedCoupon.discountAmount)})
                    </span>
                  </p>
                )}
              </div>
            )}

            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                {t('paymentCheckout.selectProviderLabel')}
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {providerOptions
                  .filter((opt) => !opt.hidden)
                  .map((opt) => {
                    const selected = provider === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setProvider(opt.key)}
                        className={`rounded-[var(--radius-md)] border p-3 text-left transition-colors cursor-pointer ${
                          selected
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'
                        }`}
                      >
                        <div className="text-xs font-bold text-[var(--text-primary)]">
                          {opt.label}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                          {opt.desc}
                        </div>
                      </button>
                    );
                  })}
              </div>
            </div>

            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-1.5 text-xs">
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>{t('paymentCheckout.grossAmountLabel')}</span>
                <span className="font-mono tabular-nums">
                  {formatCurrency(effectiveBaseAmount)}
                </span>
              </div>
              {appliedCoupon && appliedCoupon.discountAmount > 0 && (
                <div className="flex justify-between text-[var(--status-success)]">
                  <span>{t('paymentCheckout.discountLabel')}</span>
                  <span className="font-mono tabular-nums">
                    -{formatCurrency(appliedCoupon.discountAmount)}
                  </span>
                </div>
              )}
              <div className="border-t border-[var(--border-subtle)] pt-1.5 flex justify-between font-bold text-[var(--text-primary)]">
                <span>{t('paymentCheckout.finalAmountLabel')}</span>
                <span className="font-mono tabular-nums">
                  {formatCurrency(displayFinalAmount)}
                </span>
              </div>
            </div>
          </>
        ) : (
          <div className="space-y-4">
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 flex items-center justify-between gap-3 text-xs">
              <div>
                <div className="text-[var(--text-muted)]">
                  {t('paymentCheckout.sessionRefLabel')}
                </div>
                <div className="font-mono font-bold text-[var(--text-primary)]">
                  {session.merchantOid}
                </div>
              </div>
              <Badge tone="accent">
                {formatCurrency(session.finalAmount)}
              </Badge>
            </div>

            {session.gatewayMode === 'emulator_mock' ? (
              <div className="rounded-[var(--radius-md)] border border-[var(--status-warning)] bg-[var(--status-warning-soft)] p-4 space-y-3">
                <p className="text-xs font-medium text-[var(--text-primary)]">
                  {t('paymentCheckout.emulatorSimulatorDesc')}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    isSubmitting={simulating}
                    onClick={() => void handleSimulateOutcome('paid')}
                  >
                    <CheckCircle2 className="h-4 w-4 mr-1.5" />
                    {t('paymentCheckout.simulatePaidCta')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    isSubmitting={simulating}
                    onClick={() => void handleSimulateOutcome('failed')}
                  >
                    <XCircle className="h-4 w-4 mr-1.5" />
                    {t('paymentCheckout.simulateFailedCta')}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {session.iframeUrl && (
                  <iframe
                    title="PayTR Secure Checkout"
                    src={session.iframeUrl}
                    className="h-96 w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)]"
                  />
                )}
                {session.redirectUrl && (
                  <a
                    href={session.redirectUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-primary)] underline"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    {t('paymentCheckout.openHostedCheckoutLink')}
                  </a>
                )}
                <Button
                  variant="primary"
                  size="sm"
                  isSubmitting={checkingStatus}
                  onClick={() => void handleCheckLiveStatus()}
                >
                  <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                  {t('paymentCheckout.checkStatusCta')}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
