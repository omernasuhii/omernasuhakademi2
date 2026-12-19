// FILE: src/pages/coach/requests/CoachRequestsKpiBar.tsx
import { Card } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface CoachRequestsKpiBarProps {
  pendingCount: number;
  totalAvailable: number;
  cashBalance: number;
  bonusBalance: number;
  activationFee28d: number;
}

export function CoachRequestsKpiBar({
  pendingCount,
  totalAvailable,
  cashBalance,
  bonusBalance,
  activationFee28d,
}: CoachRequestsKpiBarProps) {
  const { t, formatCurrency, formatNumber } = useI18nStore();

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      <Card className="p-4">
        <div className="text-xs text-[var(--text-muted)]">
          {t('coachRequests.kpiPendingLabel')}
        </div>
        <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[var(--text-primary)]">
          {formatNumber(pendingCount)}
        </div>
      </Card>
      <Card className="p-4">
        <div className="text-xs text-[var(--text-muted)]">
          {t('coachRequests.kpiWalletBalanceLabel')}
        </div>
        <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[var(--accent-primary)]">
          {formatCurrency(totalAvailable)}
        </div>
        <div className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
          {t('coachRequests.cashBonusBreakdown', {
            cash: formatCurrency(cashBalance),
            bonus: formatCurrency(bonusBalance),
          })}
        </div>
      </Card>
      <Card className="p-4">
        <div className="text-xs text-[var(--text-muted)]">
          {t('coachRequests.kpiActivationFeeLabel')}
        </div>
        <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[var(--text-primary)]">
          {formatCurrency(activationFee28d)}
        </div>
        <div className="mt-1 text-xs text-[var(--text-muted)]">
          {t('coachRequests.cycle28dNote')}
        </div>
      </Card>
    </div>
  );
}
