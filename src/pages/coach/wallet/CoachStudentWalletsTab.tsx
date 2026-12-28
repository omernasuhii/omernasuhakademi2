// FILE: src/pages/coach/wallet/CoachStudentWalletsTab.tsx
import { useCallback, useEffect, useState } from 'react';
import { Percent, PlusCircle, ShieldCheck, Users } from 'lucide-react';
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
  type CoachPortfolioStudentWalletRow,
} from '@/lib/services/dual-wallet-billing.service';
import {
  callCoachDepositStudentWallet,
  callCoachUpsertPackageOrDiscount,
} from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { SubscriptionPackageDefinition } from '@/lib/utils/dual-wallet-pricing';
import { formatPlanCodeLabel, formatStatusLabel } from '@/lib/utils/display-labels';

export interface CoachStudentWalletsTabProps {
  coachUid: string;
  onWalletUpdated?: () => Promise<void>;
}

export function CoachStudentWalletsTab({
  coachUid,
  onWalletUpdated,
}: CoachStudentWalletsTabProps) {
  const { t, formatCurrency, formatDate } = useI18nStore();

  const [students, setStudents] = useState<CoachPortfolioStudentWalletRow[]>([]);
  const [packages, setPackages] = useState<SubscriptionPackageDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [depositTarget, setDepositTarget] =
    useState<CoachPortfolioStudentWalletRow | null>(null);
  const [depositAmount, setDepositAmount] = useState('3000');
  const [depositNote, setDepositNote] = useState('');
  const [isDepositing, setIsDepositing] = useState(false);

  const [discountTarget, setDiscountTarget] =
    useState<CoachPortfolioStudentWalletRow | null>(null);
  const [discountPackageId, setDiscountPackageId] = useState('silver');
  const [discountPercent, setDiscountPercent] = useState('15');
  const [isSavingDiscount, setIsSavingDiscount] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rows, pkgBundle] = await Promise.all([
        dualWalletBillingService.listCoachStudentWallets(coachUid),
        dualWalletBillingService.getCoachPackagesAndPolicy(coachUid),
      ]);
      setStudents(rows);
      setPackages(pkgBundle.packages);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [coachUid]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleDepositSubmit = async () => {
    if (!depositTarget) return;
    const parsed = Number(depositAmount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      toast.error(t('dualWallet.invalidAmountError'));
      return;
    }
    setIsDepositing(true);
    try {
      const res = await callCoachDepositStudentWallet({
        studentId: depositTarget.studentId,
        amount: parsed,
        note: depositNote.trim() || undefined,
      });
      if (res.autoRenewalResult?.status === 'renewed') {
        toast.success(
          t('dualWallet.studentDepositWithAutoRenewToast', {
            name: depositTarget.fullName,
            balance: formatCurrency(res.newStudentBalance),
          })
        );
      } else {
        toast.success(
          t('dualWallet.studentDepositSuccessToast', {
            name: depositTarget.fullName,
            balance: formatCurrency(res.newStudentBalance),
          })
        );
      }
      setDepositTarget(null);
      setDepositNote('');
      await loadData();
      if (onWalletUpdated) await onWalletUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsDepositing(false);
    }
  };

  const handleDiscountSubmit = async () => {
    if (!discountTarget) return;
    const pct = Number(discountPercent);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      toast.error(t('dualWallet.invalidDiscountRangeError'));
      return;
    }
    setIsSavingDiscount(true);
    try {
      await callCoachUpsertPackageOrDiscount({
        action: 'set_student_discount',
        studentId: discountTarget.studentId,
        packageId: discountPackageId,
        discountPercent: pct,
      });
      toast.success(t('dualWallet.studentDiscountSavedToast'));
      setDiscountTarget(null);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsSavingDiscount(false);
    }
  };

  const columns: ColumnDef<CoachPortfolioStudentWalletRow>[] = [
    {
      key: 'fullName',
      label: t('dualWallet.colStudent'),
      render: (row) => (
        <div>
          <div className="font-medium text-[var(--text-primary)]">{row.fullName}</div>
          <div className="text-xs text-[var(--text-muted)]">{row.email}</div>
        </div>
      ),
    },
    {
      key: 'walletBalance',
      label: t('dualWallet.colStudentWalletBalance'),
      align: 'right',
      render: (row) => (
        <span className="font-mono text-sm font-bold tabular-nums text-[var(--status-success)]">
          {formatCurrency(row.walletBalance)}
        </span>
      ),
    },
    {
      key: 'subscriptionStatus',
      label: t('dualWallet.colSubscription'),
      render: (row) => (
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <Badge
              tone={
                row.subscriptionStatus === 'active'
                  ? 'success'
                  : row.subscriptionStatus === 'trial'
                    ? 'info'
                    : row.subscriptionStatus === 'expired'
                      ? 'danger'
                      : 'neutral'
              }
            >
              {formatStatusLabel(row.subscriptionStatus)}
            </Badge>
            {row.subscriptionPlan && (
              <span className="text-xs font-medium text-[var(--text-primary)]">
                {formatPlanCodeLabel(row.subscriptionPlan)}
              </span>
            )}
          </div>
          {row.subscriptionEndDateMs && (
            <div className="text-[11px] text-[var(--text-muted)]">
              Bitiş: {formatDate(new Date(row.subscriptionEndDateMs))}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'specialDiscounts',
      label: t('dualWallet.colSpecialDiscounts'),
      render: (row) => {
        const entries = Object.entries(row.specialDiscounts).filter(([, v]) => v > 0);
        if (entries.length === 0) {
          return <span className="text-xs text-[var(--text-muted)]">—</span>;
        }
        return (
          <div className="flex flex-wrap gap-1">
            {entries.map(([pkgKey, pct]) => (
              <Badge key={pkgKey} tone="accent">
                {formatPlanCodeLabel(pkgKey)}: %{pct}
              </Badge>
            ))}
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
              setDepositAmount('3000');
              setDepositNote('');
            }}
          >
            {t('dualWallet.loadStudentTlCta')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Percent className="h-3.5 w-3.5" />}
            onClick={() => {
              setDiscountTarget(row);
              const firstPkg = packages[0]?.id ?? 'bronze';
              setDiscountPackageId(firstPkg);
              setDiscountPercent(String(row.specialDiscounts[firstPkg] ?? 15));
            }}
          >
            {t('dualWallet.specialDiscountCta')}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-4 py-3 text-xs text-[var(--text-secondary)] flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-[var(--status-success)] shrink-0" />
        <span>{t('dualWallet.layer2NoSystemDeductionNotice')}</span>
      </div>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={students.length === 0}
        emptyTitle={t('dualWallet.emptyStudentsTitle')}
        emptyDescription={t('dualWallet.emptyStudentsDesc')}
        onRetry={() => void loadData()}
      >
        <Card className="p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <Users className="h-4 w-4 text-[var(--accent-primary)]" />
            <span>{t('dualWallet.coachStudentWalletsHeading')}</span>
          </div>
          <DataTable
            columns={columns}
            data={students}
            getRowKey={(r) => r.studentId}
          />
        </Card>
      </DataStateBoundary>

      <Modal
        open={Boolean(depositTarget)}
        onClose={() => {
          if (!isDepositing) setDepositTarget(null);
        }}
        title={t('dualWallet.loadStudentWalletModalTitle')}
        description={
          depositTarget
            ? `${depositTarget.fullName} — Mevcut Cüzdan: ${formatCurrency(depositTarget.walletBalance)}`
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
              {t('dualWallet.confirmLoadStudentWalletCta')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-xs text-[var(--text-muted)]">
            {t('dualWallet.loadStudentWalletModalHint')}
          </p>
          <Input
            label={t('dualWallet.amountTryLabel')}
            type="number"
            min={1}
            max={200000}
            value={depositAmount}
            onChange={(e) => setDepositAmount(e.target.value)}
          />
          <Input
            label={t('dualWallet.transactionNoteLabel')}
            value={depositNote}
            placeholder="Örn: Veli havalesi / Ekim ayı koçluk ödemesi"
            onChange={(e) => setDepositNote(e.target.value)}
          />
        </div>
      </Modal>

      <Modal
        open={Boolean(discountTarget)}
        onClose={() => {
          if (!isSavingDiscount) setDiscountTarget(null);
        }}
        title={t('dualWallet.specialDiscountModalTitle')}
        description={discountTarget?.fullName}
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              disabled={isSavingDiscount}
              onClick={() => setDiscountTarget(null)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              isSubmitting={isSavingDiscount}
              onClick={() => void handleDiscountSubmit()}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-xs text-[var(--text-muted)]">
            {t('dualWallet.specialDiscountPlatformNote')}
          </p>
          <Select
            label={t('dualWallet.selectPackageLabel')}
            value={discountPackageId}
            onChange={(e) => {
              const nextId = e.target.value;
              setDiscountPackageId(nextId);
              if (discountTarget) {
                setDiscountPercent(String(discountTarget.specialDiscounts[nextId] ?? 0));
              }
            }}
            options={packages.map((pkg) => ({
              value: pkg.id,
              label: `${pkg.name} (${formatCurrency(pkg.listPrice)})`,
            }))}
          />
          <Input
            label={t('dualWallet.discountPercentLabel')}
            type="number"
            min={0}
            max={100}
            value={discountPercent}
            onChange={(e) => setDiscountPercent(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}
