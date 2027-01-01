// FILE: src/pages/admin/AdminCommerceFinancePage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  GraduationCap,
  Landmark,
  Layers,
  Percent,
  PieChart,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Tag,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  LockedState,
  SkeletonLoader,
  Tabs,
  type TabItem,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  commerceFinanceAdminService,
  type CommerceFinanceKpis,
} from '@/lib/services/commerce-finance-admin.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useRbacStore } from '@/lib/stores/rbac.store';
import { AdminAutoDiscountsTab } from './finance/AdminAutoDiscountsTab';
import { CoachBalancesOverrideTab } from './finance/CoachBalancesOverrideTab';
import { CouponsCampaignsTab } from './finance/CouponsCampaignsTab';
import { FeatureCatalogPricingTab } from './finance/FeatureCatalogPricingTab';
import { PaymentGatewayPolicyTab } from './finance/PaymentGatewayPolicyTab';
import { PaymentsLedgerTab } from './finance/PaymentsLedgerTab';

type CommerceFinanceTabKey =
  | 'feature_pricing'
  | 'coach_balances'
  | 'coupons'
  | 'auto_discounts'
  | 'gateway'
  | 'ledger';

function resolveInitialAdminFinanceTab(): CommerceFinanceTabKey {
  if (typeof window === 'undefined') return 'feature_pricing';
  const param = new URLSearchParams(window.location.search).get('tab');
  if (param === 'coupons') return 'coupons';
  if (param === 'orders' || param === 'ledger') return 'ledger';
  if (param === 'coach_balances') return 'coach_balances';
  if (param === 'auto_discounts') return 'auto_discounts';
  if (param === 'gateway') return 'gateway';
  return 'feature_pricing';
}

/**
 * Yönetici Paneli (`/yonetici/ticaret-finans`) — Operasyonel Finans & Fiyatlandırma Ayarları Merkezi.
 * Paket/özellik fiyatları, koç bakiye müdahaleleri, kuponlar, otomatik indirim kuralları,
 * 1. taraf ödeme ağ geçidi politikaları ve tahsilat defteri burada yönetilir.
 * Büyük resim Gelir-Gider (P&L) ve maliyet analizi `/genel-merkez/finans-merkezi` ekranındadır.
 */
export function AdminCommerceFinancePage({
  page,
  onNavigate,
}: PageComponentProps) {
  const { t, formatCurrency, formatNumber } = useI18nStore();
  const { checkAccess, can } = useRbacStore();

  const accessDecision = useMemo(
    () =>
      checkAccess({
        routePath: page.routePath,
        panelKey: page.panelKey,
        requiredPermissions: page.requiredPermissions,
      }),
    [checkAccess, page.panelKey, page.requiredPermissions, page.routePath]
  );

  const canManageFinance =
    accessDecision.allowed &&
    (can('admin.finance.manage') ||
      can('admin.system.manage') ||
      can('hq.finance.view') ||
      can('*'));

  const canOpenHqExecutive =
    can('hq.finance.view') || can('admin.system.manage') || can('*');

  const [activeTab, setActiveTab] = useState<CommerceFinanceTabKey>(
    resolveInitialAdminFinanceTab
  );
  const [kpis, setKpis] = useState<CommerceFinanceKpis | null>(null);
  const [loadingKpis, setLoadingKpis] = useState(true);
  const [kpisError, setKpisError] = useState<unknown>(null);

  // Sync URL query param (?tab=coupons | ?tab=orders) when navigating via sidebar shortcuts
  useEffect(() => {
    setActiveTab(resolveInitialAdminFinanceTab());
  }, [page.routePath]);

  const loadKpis = useCallback(async () => {
    if (!canManageFinance) {
      setLoadingKpis(false);
      return;
    }
    setLoadingKpis(true);
    setKpisError(null);
    try {
      const next = await commerceFinanceAdminService.getCommerceFinanceKpis();
      setKpis(next);
    } catch (err) {
      setKpisError(err);
    } finally {
      setLoadingKpis(false);
    }
  }, [canManageFinance]);

  useEffect(() => {
    void loadKpis();
  }, [loadKpis]);

  if (!canManageFinance) {
    return (
      <LockedState
        decision={
          accessDecision.allowed
            ? {
                allowed: false,
                reason: 'role_denied',
                lockedFeatureKey: 'admin.finance.manage',
              }
            : accessDecision
        }
        title={t('adminCommerceFinance.lockedTitle')}
      />
    );
  }

  const tabs: readonly TabItem<CommerceFinanceTabKey>[] = [
    {
      key: 'feature_pricing',
      label: t('dualWallet.adminTabFeaturePricing'),
      icon: <Layers className="h-4 w-4" />,
    },
    {
      key: 'coach_balances',
      label: t('dualWallet.adminTabCoachBalances'),
      icon: <Users className="h-4 w-4" />,
    },
    {
      key: 'coupons',
      label: t('adminCommerceFinance.tabCoupons'),
      icon: <Tag className="h-4 w-4" />,
    },
    {
      key: 'auto_discounts',
      label: 'Otomatik İndirimler',
      icon: <Percent className="h-4 w-4" />,
    },
    {
      key: 'gateway',
      label: t('adminCommerceFinance.tabGatewayPolicy'),
      icon: <Sliders className="h-4 w-4" />,
    },
    {
      key: 'ledger',
      label: t('adminCommerceFinance.tabLedger'),
      icon: <Receipt className="h-4 w-4" />,
    },
  ];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
              {t('adminCommerceFinance.pageTitle')}
            </h1>
            <Badge
              tone="success"
              icon={<ShieldCheck className="h-3.5 w-3.5" />}
            >
              {t('adminCommerceFinance.firstPartyModelBadge')}
            </Badge>
          </div>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] max-w-3xl">
            {t('adminCommerceFinance.firstPartySubtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canOpenHqExecutive && (
            <Button
              variant="outline"
              leftIcon={<PieChart className="h-4 w-4" />}
              rightIcon={<ArrowUpRight className="h-3.5 w-3.5" />}
              onClick={() => onNavigate('/genel-merkez/finans-merkezi')}
            >
              {t('adminCommerceFinance.openHqExecutiveCta')}
            </Button>
          )}
          <Button
            variant="secondary"
            leftIcon={<RefreshCw className="h-4 w-4" />}
            loading={loadingKpis}
            onClick={() => void loadKpis()}
          >
            {t('common.refresh')}
          </Button>
        </div>
      </header>

      {loadingKpis && !kpis ? (
        <SkeletonLoader variant="card" count={4} />
      ) : kpisError ? (
        <ErrorState error={kpisError} onRetry={() => void loadKpis()} />
      ) : (
        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <Card padding="sm">
            <div className="flex items-center justify-between">
              <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                {t('adminCommerceFinance.kpiPlatformRevenue')}
              </span>
              <Landmark className="h-4 w-4 text-[var(--status-success)]" />
            </div>
            <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1.5">
              {formatCurrency(kpis?.totalPlatformRevenue ?? 0)}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5">
              {t('adminCommerceFinance.kpiPaidSessionsCount', {
                count: kpis?.paidSessionsCount ?? 0,
              })}
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between">
              <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                {t('adminCommerceFinance.kpiSaasWalletRevenue')}
              </span>
              <Wallet className="h-4 w-4 text-[var(--status-info)]" />
            </div>
            <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1.5">
              {formatCurrency(kpis?.saasAndWalletRevenue ?? 0)}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5">
              {t('adminCommerceFinance.kpiActiveSubscriptionsAndWallet', {
                count: kpis?.activeQuotaSubscriptionsCount ?? 0,
                wallet: formatCurrency(kpis?.totalSystemWalletLiability ?? 0),
              })}
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between">
              <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                {t('adminCommerceFinance.kpiPlatformCoursesEventsRevenue')}
              </span>
              <GraduationCap className="h-4 w-4 text-[var(--accent-primary)]" />
            </div>
            <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1.5">
              {formatCurrency(kpis?.platformCoursesEventsRevenue ?? 0)}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5">
              {t('adminCommerceFinance.kpiPlatformContentSessionsCount', {
                count: kpis?.platformContentSessionsCount ?? 0,
              })}
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between">
              <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                {t('adminCommerceFinance.kpiActiveCouponUsage')}
              </span>
              <Tag className="h-4 w-4 text-[var(--status-warning)]" />
            </div>
            <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1.5">
              {formatNumber(kpis?.activeCouponUsageTotal ?? 0)}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5">
              {t('adminCommerceFinance.kpiActiveCouponsCount', {
                count: kpis?.activeCouponsCount ?? 0,
              })}
            </p>
          </Card>
        </section>
      )}

      <Tabs
        items={tabs}
        activeKey={activeTab}
        onChange={setActiveTab}
        ariaLabel={t('adminCommerceFinance.pageTitle')}
      />

      {activeTab === 'feature_pricing' && (
        <FeatureCatalogPricingTab onPolicySaved={() => void loadKpis()} />
      )}
      {activeTab === 'coach_balances' && (
        <CoachBalancesOverrideTab onBalanceChanged={() => void loadKpis()} />
      )}
      {activeTab === 'coupons' && <CouponsCampaignsTab />}
      {activeTab === 'auto_discounts' && <AdminAutoDiscountsTab />}
      {activeTab === 'gateway' && (
        <PaymentGatewayPolicyTab onPolicySaved={() => void loadKpis()} />
      )}
      {activeTab === 'ledger' && <PaymentsLedgerTab />}
    </div>
  );
}

export default AdminCommerceFinancePage;
