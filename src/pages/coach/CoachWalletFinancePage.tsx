// FILE: src/pages/coach/CoachWalletFinancePage.tsx
import { useCallback, useEffect, useState } from 'react';
import { Coins, Layers, Receipt, Users, Wallet } from 'lucide-react';
import { Button, DataStateBoundary, Tabs } from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  coachFinanceService,
  type CoachSystemWalletBundle,
} from '@/lib/services/coach-finance.service';
import { dualWalletBillingService } from '@/lib/services/dual-wallet-billing.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { WalletTransactionDoc } from '@/lib/types/domains/commerce';
import { CoachPackagesBuilderTab } from './wallet/CoachPackagesBuilderTab';
import { CoachStudentWalletsTab } from './wallet/CoachStudentWalletsTab';
import { PersonalLedgerTab } from './wallet/PersonalLedgerTab';
import { SystemWalletTab } from './wallet/SystemWalletTab';

type WalletTabKey = 'system' | 'packages' | 'student_wallets' | 'personal_ledger';

export default function CoachWalletFinancePage({
  page,
  onNavigate,
}: PageComponentProps) {
  const { t } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const activeUid = firebaseUser?.uid ?? profile?.uid ?? 'demo-coach-01';

  const [activeTab, setActiveTab] = useState<WalletTabKey>('system');
  const [walletBundle, setWalletBundle] = useState<CoachSystemWalletBundle | null>(
    null
  );
  const [dualLedgerTx, setDualLedgerTx] = useState<WalletTransactionDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const loadWallet = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [data, dualTx] = await Promise.all([
        coachFinanceService.getCoachSystemWalletSummary(activeUid),
        dualWalletBillingService
          .listCoachDualWalletTransactions(activeUid, 60)
          .catch(() => []),
      ]);
      setWalletBundle(data);
      setDualLedgerTx(dualTx);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [activeUid]);

  useEffect(() => {
    void loadWallet();
  }, [loadWallet]);

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
            <Coins className="h-5 w-5 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>{t(page.titleKey)}</span>
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {t('coachWallet.pageSubtitle')}
          </p>
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => onNavigate('/koc/talepler')}
        >
          {t('coachWallet.backToRequestsCta')}
        </Button>
      </header>

      <Tabs
        activeKey={activeTab}
        onChange={(k) => setActiveTab(k as WalletTabKey)}
        items={[
          {
            key: 'system',
            label: t('dualWallet.coachTabSystemAndNet'),
            icon: <Wallet className="h-4 w-4" />,
          },
          {
            key: 'packages',
            label: t('dualWallet.coachTabPackages'),
            icon: <Layers className="h-4 w-4" />,
          },
          {
            key: 'student_wallets',
            label: t('dualWallet.coachTabStudentWallets'),
            icon: <Users className="h-4 w-4" />,
          },
          {
            key: 'personal_ledger',
            label: t('coachWallet.tabPersonalLedger'),
            icon: <Receipt className="h-4 w-4" />,
          },
        ]}
      />

      {activeTab === 'system' && (
        <DataStateBoundary
          loading={loading}
          error={error}
          isEmpty={!walletBundle}
          onRetry={() => void loadWallet()}
        >
          {walletBundle && (
            <SystemWalletTab
              coachUid={activeUid}
              bundle={walletBundle}
              dualTransactions={dualLedgerTx}
              onRefresh={loadWallet}
            />
          )}
        </DataStateBoundary>
      )}

      {activeTab === 'packages' && <CoachPackagesBuilderTab coachUid={activeUid} />}

      {activeTab === 'student_wallets' && (
        <CoachStudentWalletsTab
          coachUid={activeUid}
          onWalletUpdated={loadWallet}
        />
      )}

      {activeTab === 'personal_ledger' && (
        <PersonalLedgerTab providerId={activeUid} />
      )}
    </div>
  );
}

