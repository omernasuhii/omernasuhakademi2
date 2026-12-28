// FILE: src/pages/admin/finance/CoachBalancesOverrideTab.tsx
import { useCallback, useEffect, useState } from 'react';
import { BellRing, PlusCircle, SlidersHorizontal, Wallet } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  DataTable,
  Input,
  Modal,
  Select,
  toast,
  type ColumnDef,
} from '@/components/ui';
import {
  dualWalletBillingService,
  type CoachAccountFinancialRow,
} from '@/lib/services/dual-wallet-billing.service';
import {
  callAdminDepositCoachSystemBalance,
  callAdminUpdateCoachPricingOverrides,
  callRunSubscriptionRemindersNow,
} from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface CoachBalancesOverrideTabProps {
  onBalanceChanged?: () => void;
}

export function CoachBalancesOverrideTab({
  onBalanceChanged,
}: CoachBalancesOverrideTabProps) {
  const { t, formatCurrency } = useI18nStore();

  const [coaches, setCoaches] = useState<CoachAccountFinancialRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [depositTarget, setDepositTarget] =
    useState<CoachAccountFinancialRow | null>(null);
  const [depositAmount, setDepositAmount] = useState('1500');
  const [depositBucket, setDepositBucket] = useState<'cash' | 'bonus'>('cash');
  const [depositNote, setDepositNote] = useState('');
  const [isDepositing, setIsDepositing] = useState(false);

  const [overrideTarget, setOverrideTarget] =
    useState<CoachAccountFinancialRow | null>(null);
  const [rateInput, setRateInput] = useState('');
  const [bronzeInput, setBronzeInput] = useState('');
  const [silverInput, setSilverInput] = useState('');
  const [goldInput, setGoldInput] = useState('');
  const [isSavingOverride, setIsSavingOverride] = useState(false);

  const [isRunningCron, setIsRunningCron] = useState(false);

  const loadCoaches = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const rows = await dualWalletBillingService.listCoachesForAdminFinance(60);
      setCoaches(rows);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCoaches();
  }, [loadCoaches]);

  const openOverrideModal = (row: CoachAccountFinancialRow) => {
    setOverrideTarget(row);
    setRateInput(
      row.overrides.specialDeductionRate !== null &&
        row.overrides.specialDeductionRate !== undefined
        ? String(row.overrides.specialDeductionRate)
        : ''
    );
    setBronzeInput(
      row.overrides.specialMinDeductionBronze !== null &&
        row.overrides.specialMinDeductionBronze !== undefined
        ? String(row.overrides.specialMinDeductionBronze)
        : ''
    );
    setSilverInput(
      row.overrides.specialMinDeductionSilver !== null &&
        row.overrides.specialMinDeductionSilver !== undefined
        ? String(row.overrides.specialMinDeductionSilver)
        : ''
    );
    setGoldInput(
      row.overrides.specialMinDeductionGold !== null &&
        row.overrides.specialMinDeductionGold !== undefined
        ? String(row.overrides.specialMinDeductionGold)
        : ''
    );
  };

  const handleDepositSubmit = async () => {
    if (!depositTarget) return;
    const parsed = Number(depositAmount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      toast.error(t('dualWallet.invalidAmountError'));
      return;
    }
    setIsDepositing(true);
    try {
      const res = await callAdminDepositCoachSystemBalance({
        coachId: depositTarget.uid,
        amount: parsed,
        bucket: depositBucket,
        note: depositNote.trim() || undefined,
      });
      toast.success(
        t('dualWallet.adminDepositSuccessToast', {
          name: depositTarget.fullName,
          balance: formatCurrency(res.newSystemBalance),
        })
      );
      setDepositTarget(null);
      setDepositNote('');
      await loadCoaches();
      onBalanceChanged?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsDepositing(false);
    }
  };

  const handleOverrideSubmit = async () => {
    if (!overrideTarget) return;
    setIsSavingOverride(true);
    try {
      const parseOpt = (val: string): number | null => {
        const trimmed = val.trim();
        if (!trimmed) return null;
        const n = Number(trimmed);
        return Number.isFinite(n) ? n : null;
      };
      await callAdminUpdateCoachPricingOverrides({
        coachId: overrideTarget.uid,
        specialDeductionRate: parseOpt(rateInput),
        specialMinDeductionBronze: parseOpt(bronzeInput),
        specialMinDeductionSilver: parseOpt(silverInput),
        specialMinDeductionGold: parseOpt(goldInput),
      });
      toast.success(t('dualWallet.adminOverrideSavedToast'));
      setOverrideTarget(null);
      await loadCoaches();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsSavingOverride(false);
    }
  };

  const handleRunReminders = async () => {
    setIsRunningCron(true);
    try {
      const summary = await callRunSubscriptionRemindersNow();
      toast.success(
        t('dualWallet.remindersRunSuccessToast', {
          scanned: summary.scannedStudents,
          coachCount: summary.coachAlertsSent,
          parentCount: summary.parentWhatsAppSent,
        })
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsRunningCron(false);
    }
  };

  const columns: ColumnDef<CoachAccountFinancialRow>[] = [
    {
      key: 'fullName',
      label: t('dualWallet.colCoach'),
      render: (row) => (
        <div>
          <div className="font-medium text-[var(--text-primary)]">{row.fullName}</div>
          <div className="text-xs text-[var(--text-muted)]">
            {row.email} {row.city ? `· ${row.city}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'systemBalance',
      label: t('dualWallet.colSystemBalance'),
      align: 'right',
      render: (row) => (
        <div className="text-right">
          <div
            className={`font-mono text-sm font-semibold tabular-nums ${
              row.systemBalance < 500
                ? 'text-[var(--status-danger)]'
                : 'text-[var(--status-success)]'
            }`}
          >
            {formatCurrency(row.systemBalance)}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            Nakit: {formatCurrency(row.cashBalance)} · Bonus:{' '}
            {formatCurrency(row.bonusBalance)}
          </div>
        </div>
      ),
    },
    {
      key: 'overrides',
      label: t('dualWallet.colCustomRateOverrides'),
      render: (row) => {
        const hasAny =
          row.overrides.specialDeductionRate !== null ||
          row.overrides.specialMinDeductionBronze !== null ||
          row.overrides.specialMinDeductionSilver !== null ||
          row.overrides.specialMinDeductionGold !== null;
        if (!hasAny) {
          return <Badge tone="neutral">{t('dualWallet.globalDefaultBadge')}</Badge>;
        }
        return (
          <div className="flex flex-wrap gap-1 text-xs">
            {row.overrides.specialDeductionRate !== null && (
              <Badge tone="accent">%{row.overrides.specialDeductionRate}</Badge>
            )}
            {row.overrides.specialMinDeductionBronze !== null && (
              <Badge tone="neutral">B: {row.overrides.specialMinDeductionBronze} TL</Badge>
            )}
            {row.overrides.specialMinDeductionSilver !== null && (
              <Badge tone="neutral">G: {row.overrides.specialMinDeductionSilver} TL</Badge>
            )}
            {row.overrides.specialMinDeductionGold !== null && (
              <Badge tone="neutral">A: {row.overrides.specialMinDeductionGold} TL</Badge>
            )}
          </div>
        );
      },
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <div className="flex items-center justify-end gap-2">
          <Button
            size="sm"
            variant="primary"
            leftIcon={<PlusCircle className="h-3.5 w-3.5" />}
            onClick={() => {
              setDepositTarget(row);
              setDepositAmount('1500');
              setDepositBucket('cash');
              setDepositNote('');
            }}
          >
            {t('dualWallet.depositSystemCta')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}
            onClick={() => openOverrideModal(row)}
          >
            {t('dualWallet.overrideRatesCta')}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <Card className="p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Wallet className="h-4 w-4 text-[var(--accent-primary)]" />
            {t('dualWallet.adminCoachBalancesTitle')}
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {t('dualWallet.adminCoachBalancesDesc')}
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<BellRing className="h-4 w-4" />}
          isSubmitting={isRunningCron}
          onClick={() => void handleRunReminders()}
        >
          {t('dualWallet.runRemindersNowCta')}
        </Button>
      </Card>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={coaches.length === 0}
        emptyTitle={t('dualWallet.emptyCoachesTitle')}
        emptyDescription={t('dualWallet.emptyCoachesDesc')}
        onRetry={() => void loadCoaches()}
      >
        <Card className="p-4">
          <DataTable
            columns={columns}
            data={coaches}
            getRowKey={(r) => r.uid}
          />
        </Card>
      </DataStateBoundary>

      <Modal
        open={Boolean(depositTarget)}
        onClose={() => {
          if (!isDepositing) setDepositTarget(null);
        }}
        title={t('dualWallet.depositModalTitle')}
        description={
          depositTarget
            ? `${depositTarget.fullName} — Mevcut: ${formatCurrency(depositTarget.systemBalance)}`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              disabled={isDepositing}
              onClick={() => setDepositTarget(null)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              isSubmitting={isDepositing}
              onClick={() => void handleDepositSubmit()}
            >
              {t('dualWallet.confirmDepositCta')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label={t('dualWallet.amountTryLabel')}
            type="number"
            min={1}
            max={500000}
            value={depositAmount}
            onChange={(e) => setDepositAmount(e.target.value)}
          />
          <Select
            label={t('dualWallet.balanceBucketLabel')}
            value={depositBucket}
            onChange={(e) => setDepositBucket(e.target.value as 'cash' | 'bonus')}
            options={[
              { value: 'cash', label: t('dualWallet.bucketCashLabel') },
              { value: 'bonus', label: t('dualWallet.bucketBonusLabel') },
            ]}
          />
          <Input
            label={t('dualWallet.transactionNoteLabel')}
            value={depositNote}
            placeholder={t('dualWallet.adminDepositNotePlaceholder')}
            onChange={(e) => setDepositNote(e.target.value)}
          />
        </div>
      </Modal>

      <Modal
        open={Boolean(overrideTarget)}
        onClose={() => {
          if (!isSavingOverride) setOverrideTarget(null);
        }}
        title={t('dualWallet.overrideModalTitle')}
        description={overrideTarget?.fullName}
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              disabled={isSavingOverride}
              onClick={() => setOverrideTarget(null)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              isSubmitting={isSavingOverride}
              onClick={() => void handleOverrideSubmit()}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-[var(--text-muted)]">
            {t('dualWallet.overrideEmptyMeansGlobalHint')}
          </p>
          <Input
            label={t('dualWallet.specialRateLabel')}
            type="number"
            min={0}
            max={100}
            placeholder="Varsayılan: %20"
            value={rateInput}
            onChange={(e) => setRateInput(e.target.value)}
          />
          <Input
            label={t('dualWallet.specialMinBronzeLabel')}
            type="number"
            min={0}
            placeholder="Varsayılan: 1000 TL"
            value={bronzeInput}
            onChange={(e) => setBronzeInput(e.target.value)}
          />
          <Input
            label={t('dualWallet.specialMinSilverLabel')}
            type="number"
            min={0}
            placeholder="Varsayılan: 1500 TL"
            value={silverInput}
            onChange={(e) => setSilverInput(e.target.value)}
          />
          <Input
            label={t('dualWallet.specialMinGoldLabel')}
            type="number"
            min={0}
            placeholder="Varsayılan: 2000 TL"
            value={goldInput}
            onChange={(e) => setGoldInput(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}
