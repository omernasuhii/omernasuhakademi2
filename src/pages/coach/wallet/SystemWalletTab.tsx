// FILE: src/pages/coach/wallet/SystemWalletTab.tsx
import { useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { AlertTriangle, CreditCard, PlusCircle, ShieldCheck } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Input,
  Modal,
  Select,
  toast,
  type ColumnDef,
} from '@/components/ui';
import { PaymentCheckoutModal } from '@/components/payments/PaymentCheckoutModal';
import {
  coachFinanceService,
  type CoachSystemWalletBundle,
} from '@/lib/services/coach-finance.service';
import { callTopUpWalletSandbox } from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  PayoutAccrualDoc,
  WalletTransactionDoc,
} from '@/lib/types/domains/commerce';
import {
  formatAccrualSourceTypeLabel,
  formatBalanceBucketLabel,
  formatStatusLabel,
  formatWalletTransactionTypeLabel,
} from '@/lib/utils/display-labels';
import { computeCoachLedgerFinancialSummary } from '@/lib/utils/dual-wallet-pricing';

export interface SystemWalletTabProps {
  coachUid: string;
  bundle: CoachSystemWalletBundle;
  dualTransactions?: WalletTransactionDoc[];
  onRefresh: () => Promise<void>;
}

export function SystemWalletTab({
  coachUid,
  bundle,
  dualTransactions,
  onRefresh,
}: SystemWalletTabProps) {
  const { t, formatCurrency, formatDateTime } = useI18nStore();

  const [transactions, setTransactions] = useState<WalletTransactionDoc[]>(
    bundle.transactions
  );
  const [nextCursor, setNextCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(
      bundle.transactionsNextCursor
    );
  const [hasMore, setHasMore] = useState(bundle.transactionsHasMore);

  useEffect(() => {
    setTransactions(bundle.transactions);
    setNextCursor(bundle.transactionsNextCursor);
    setHasMore(bundle.transactionsHasMore);
  }, [
    bundle.transactions,
    bundle.transactionsNextCursor,
    bundle.transactionsHasMore,
  ]);
  const [loadingMore, setLoadingMore] = useState(false);

  const [sandboxModalOpen, setSandboxModalOpen] = useState(false);
  const [gatewayModalOpen, setGatewayModalOpen] = useState(false);
  const [topUpAmount, setTopUpAmount] = useState('500');
  const [topUpBucket, setTopUpBucket] = useState<'cash' | 'bonus'>('cash');
  const [isSubmittingTopUp, setIsSubmittingTopUp] = useState(false);

  const handleLoadMoreTx = async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const res = await coachFinanceService.loadMoreWalletTransactions(
        coachUid,
        nextCursor
      );
      setTransactions((prev) => [...prev, ...res.items]);
      setNextCursor(res.lastCursor);
      setHasMore(res.hasMore);
    } finally {
      setLoadingMore(false);
    }
  };

  const handleSandboxTopUp = async () => {
    const parsed = Number(topUpAmount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      toast.error(t('coachWallet.invalidTopUpAmount'));
      return;
    }
    setIsSubmittingTopUp(true);
    try {
      await callTopUpWalletSandbox({ amount: parsed, bucket: topUpBucket });
      toast.success(t('coachWallet.sandboxTopUpSuccessToast'));
      setSandboxModalOpen(false);
      await onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsSubmittingTopUp(false);
    }
  };

  const txColumns: ColumnDef<WalletTransactionDoc>[] = [
    {
      key: 'transactionType',
      label: t('coachWallet.colTxType'),
      render: (row) => (
        <div>
          <div className="font-medium text-[var(--text-primary)]">
            {row.description || formatWalletTransactionTypeLabel(row.transactionType)}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            {formatWalletTransactionTypeLabel(row.transactionType)} ·{' '}
            {formatBalanceBucketLabel(row.balanceBucket)}
          </div>
        </div>
      ),
    },
    {
      key: 'amount',
      label: t('coachWallet.colAmount'),
      align: 'right',
      render: (row) => (
        <span
          className={`font-mono text-sm font-semibold tabular-nums ${
            row.amount >= 0
              ? 'text-[var(--status-success)]'
              : 'text-[var(--status-danger)]'
          }`}
        >
          {row.amount >= 0 ? `+${formatCurrency(row.amount)}` : formatCurrency(row.amount)}
        </span>
      ),
    },
    {
      key: 'balanceAfter',
      label: t('coachWallet.colBalanceAfter'),
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
          {formatCurrency(row.balanceAfter)}
        </span>
      ),
    },
    {
      key: 'createdAt',
      label: t('coachWallet.colCreatedAt'),
      render: (row) => (
        <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
          {formatDateTime(row.createdAt)}
        </span>
      ),
    },
  ];

  const accrualColumns: ColumnDef<PayoutAccrualDoc>[] = [
    {
      key: 'sourceType',
      label: t('coachWallet.colAccrualSource'),
      render: (row) => (
        <div className="text-xs">
          <div className="font-medium text-[var(--text-primary)]">
            {formatAccrualSourceTypeLabel(row.sourceType)}
          </div>
          <div className="font-mono text-[var(--text-muted)]">{row.sourceId}</div>
        </div>
      ),
    },
    {
      key: 'netPayableAmount',
      label: t('coachWallet.colNetPayable'),
      align: 'right',
      render: (row) => (
        <span className="font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
          {formatCurrency(row.netPayableAmount)}
        </span>
      ),
    },
    {
      key: 'payoutStatus',
      label: t('coachWallet.colStatus'),
      render: (row) => (
        <Badge tone="neutral">{formatStatusLabel(row.payoutStatus)}</Badge>
      ),
    },
    {
      key: 'createdAt',
      label: t('coachWallet.colCreatedAt'),
      render: (row) => (
        <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
          {formatDateTime(row.createdAt)}
        </span>
      ),
    },
  ];

  const effectiveTxList =
    dualTransactions && dualTransactions.length > 0 ? dualTransactions : transactions;

  const netFinancialSummary = useMemo(
    () => computeCoachLedgerFinancialSummary(effectiveTxList),
    [effectiveTxList]
  );

  const totalSystemBalance =
    (bundle.wallet.cashBalance || 0) + (bundle.wallet.bonusBalance || 0);

  return (
    <div className="space-y-6">
      {totalSystemBalance < 500 && (
        <div className="rounded-[var(--radius-md)] border border-[var(--status-danger)]/40 bg-[var(--status-danger-soft)] px-4 py-3 text-xs text-[var(--status-danger)] flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {t('dualWallet.criticalCoachBalanceBanner', {
              balance: formatCurrency(totalSystemBalance),
            })}
          </span>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setGatewayModalOpen(true)}
          >
            {t('coachWallet.gatewayTopUpCta')}
          </Button>
        </div>
      )}

      <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-4 py-3 text-xs text-[var(--text-secondary)] flex items-center justify-between gap-3">
        <span className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[var(--accent-primary)] shrink-0" />
          {t('coachWallet.systemWalletReadOnlyNotice')}
        </span>
        <Badge tone="accent">{t('coachWallet.platformPrepaidBadge')}</Badge>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="p-5">
          <div className="text-xs text-[var(--text-muted)]">
            {t('coachWallet.cashBalanceLabel')}
          </div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {formatCurrency(bundle.wallet.cashBalance)}
          </div>
        </Card>

        <Card className="p-5">
          <div className="text-xs text-[var(--text-muted)]">
            {t('coachWallet.bonusBalanceLabel')}
          </div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[var(--accent-primary)]">
            {formatCurrency(bundle.wallet.bonusBalance)}
          </div>
        </Card>

        <Card className="p-5 flex flex-col justify-between gap-3">
          <div>
            <div className="text-xs text-[var(--text-muted)]">
              {t('dualWallet.totalSystemBalanceLabel')}
            </div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[var(--text-primary)]">
              {formatCurrency(totalSystemBalance)}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              size="sm"
              onClick={() => setGatewayModalOpen(true)}
            >
              <CreditCard className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
              {t('coachWallet.gatewayTopUpCta')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSandboxModalOpen(true)}
            >
              <PlusCircle className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
              {t('coachWallet.sandboxTopUpCta')}
            </Button>
          </div>
        </Card>
      </div>

      {/* Muhasebe Ayrımı: Öğrenciden Tahsilat − Platform Kesintisi = Koç Net Kazancı */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <div className="text-xs text-[var(--text-muted)]">
            {t('dualWallet.kpiStudentDeposits')}
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[var(--text-primary)]">
            {formatCurrency(netFinancialSummary.totalStudentDeposits)}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--text-muted)]">
            {t('dualWallet.kpiPlatformDeductions')}
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[var(--status-warning)]">
            -{formatCurrency(netFinancialSummary.totalSystemDeductions)}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--text-muted)]">
            {t('dualWallet.kpiCoachNetEarnings')}
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[var(--status-success)]">
            {formatCurrency(netFinancialSummary.coachNetEarnings)}
          </div>
        </Card>
      </div>

      <Card className="p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            {t('coachWallet.transactionsSectionTitle')}
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            {t('coachWallet.transactionsSectionDesc')}
          </p>
        </div>
        <DataTable
          data={transactions}
          columns={txColumns}
          getRowKey={(row) => row.id}
          emptyTitle={t('coachWallet.emptyTransactionsTitle')}
          emptyDescription={t('coachWallet.emptyTransactionsDesc')}
        />
        {hasMore && (
          <div className="flex justify-center">
            <Button
              variant="outline"
              size="sm"
              isSubmitting={loadingMore}
              onClick={() => void handleLoadMoreTx()}
            >
              {t('coachWallet.loadMoreCta')}
            </Button>
          </div>
        )}
      </Card>

      <Card className="p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            {t('coachWallet.payoutAccrualsTitle')}
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            {t('coachWallet.payoutAccrualsDesc')}
          </p>
        </div>
        <DataTable
          data={bundle.payoutAccruals}
          columns={accrualColumns}
          getRowKey={(row) => row.id}
          emptyTitle={t('coachWallet.emptyAccrualsTitle')}
          emptyDescription={t('coachWallet.emptyAccrualsDesc')}
        />
      </Card>

      <Modal
        open={sandboxModalOpen}
        onClose={() => {
          if (!isSubmittingTopUp) setSandboxModalOpen(false);
        }}
        title={t('coachWallet.sandboxModalTitle')}
        description={t('coachWallet.sandboxModalDesc')}
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              disabled={isSubmittingTopUp}
              onClick={() => setSandboxModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              isSubmitting={isSubmittingTopUp}
              onClick={() => void handleSandboxTopUp()}
            >
              {t('coachWallet.confirmSandboxTopUpCta')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label={t('coachWallet.topUpAmountLabel')}
            type="number"
            min={1}
            max={50000}
            value={topUpAmount}
            onChange={(e) => setTopUpAmount(e.target.value)}
          />
          <Select
            label={t('coachWallet.topUpBucketLabel')}
            value={topUpBucket}
            onChange={(e) => setTopUpBucket(e.target.value as 'cash' | 'bonus')}
            options={[
              { value: 'cash', label: t('coachWallet.bucketCash') },
              { value: 'bonus', label: t('coachWallet.bucketBonus') },
            ]}
          />
        </div>
      </Modal>

      <PaymentCheckoutModal
        open={gatewayModalOpen}
        onClose={() => setGatewayModalOpen(false)}
        paymentType="wallet_topup"
        referenceId={coachUid}
        title={t('coachWallet.gatewayTopUpCta')}
        subtitle={t('coachWallet.cashBalanceLabel')}
        baseAmount={500}
        allowAmountInput
        allowCoupon={false}
        onPaymentSuccess={async () => {
          await onRefresh();
        }}
      />
    </div>
  );
}
