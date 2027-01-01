// FILE: src/pages/hq/HqFinanceCenterPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Layers,
  ShieldCheck,
  Sliders,
  Tag,
  Wallet,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  LockedState,
  SkeletonLoader,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  commerceFinanceAdminService,
  type CommerceFinanceKpis,
} from '@/lib/services/commerce-finance-admin.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useRbacStore } from '@/lib/stores/rbac.store';
import { HqCostPnlWorkspace } from '@/pages/admin/finance/costs/HqCostPnlWorkspace';

/**
 * Genel Merkez (`/genel-merkez/finans-merkezi`) — Büyük Resmi Gören Üst Göz Ekranı.
 * Yalnızca site kazançlarını, AI + WhatsApp + diğer giderleri, P&L özetini ve
 * emanet cüzdan / abonelik likidite göstergelerini üst yönetim bakışıyla sunar.
 * Operasyonel fiyatlandırma, kupon ve ödeme ağ geçidi ayarları `/yonetici/ticaret-finans`
 * ekranından ayrıştırılmıştır.
 */
export function HqFinanceCenterPage({ page, onNavigate }: PageComponentProps) {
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

  const canViewHqFinance =
    accessDecision.allowed &&
    (can('hq.finance.view') ||
      can('admin.finance.manage') ||
      can('admin.system.manage') ||
      can('*'));

  const canOpenAdminSettings =
    can('admin.finance.manage') || can('admin.system.manage') || can('*');

  const [liquidity, setLiquidity] = useState<CommerceFinanceKpis | null>(null);
  const [loadingLiquidity, setLoadingLiquidity] = useState(true);
  const [liquidityError, setLiquidityError] = useState<unknown>(null);

  const loadLiquidity = useCallback(async () => {
    if (!canViewHqFinance) {
      setLoadingLiquidity(false);
      return;
    }
    setLoadingLiquidity(true);
    setLiquidityError(null);
    try {
      const next = await commerceFinanceAdminService.getCommerceFinanceKpis();
      setLiquidity(next);
    } catch (err) {
      setLiquidityError(err);
    } finally {
      setLoadingLiquidity(false);
    }
  }, [canViewHqFinance]);

  useEffect(() => {
    void loadLiquidity();
  }, [loadLiquidity]);

  if (!canViewHqFinance) {
    return (
      <LockedState
        decision={
          accessDecision.allowed
            ? {
                allowed: false,
                reason: 'role_denied',
                lockedFeatureKey: 'hq.finance.view',
              }
            : accessDecision
        }
        title={t('hqCostPnl.hqLockedTitle')}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Executive Header */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
              {t('hqCostPnl.hqPageTitle')}
            </h1>
            <Badge
              tone="info"
              icon={<ShieldCheck className="h-3.5 w-3.5" />}
            >
              {t('hqCostPnl.hqExecutiveBadge')}
            </Badge>
          </div>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] max-w-3xl">
            {t('hqCostPnl.hqPageSubtitle')}
          </p>
        </div>

        {canOpenAdminSettings && (
          <Button
            variant="outline"
            leftIcon={<Sliders className="h-4 w-4" />}
            rightIcon={<ArrowUpRight className="h-3.5 w-3.5" />}
            onClick={() => onNavigate('/yonetici/ticaret-finans')}
          >
            {t('hqCostPnl.openAdminFinanceSettingsCta')}
          </Button>
        )}
      </header>

      {/* Balance-Sheet & SaaS Liquidity Strip */}
      {loadingLiquidity && !liquidity ? (
        <SkeletonLoader variant="card" count={3} />
      ) : liquidityError ? (
        <ErrorState
          error={liquidityError}
          onRetry={() => void loadLiquidity()}
        />
      ) : (
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card padding="sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                {t('hqCostPnl.liquidityWalletLiabilityLabel')}
              </span>
              <Wallet className="h-4 w-4 text-[var(--status-info)] shrink-0" />
            </div>
            <p className="text-[length:var(--text-xl)] font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1">
              {formatCurrency(liquidity?.totalSystemWalletLiability ?? 0)}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5">
              {t('hqCostPnl.liquidityWalletLiabilitySub')}
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                {t('hqCostPnl.liquidityActiveSubsLabel')}
              </span>
              <Layers className="h-4 w-4 text-[var(--accent-primary)] shrink-0" />
            </div>
            <p className="text-[length:var(--text-xl)] font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1">
              {formatNumber(liquidity?.activeQuotaSubscriptionsCount ?? 0)}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5">
              {t('hqCostPnl.liquidityActiveSubsSub')}
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                {t('hqCostPnl.liquidityCouponUsageLabel')}
              </span>
              <Tag className="h-4 w-4 text-[var(--status-warning)] shrink-0" />
            </div>
            <p className="text-[length:var(--text-xl)] font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1">
              {formatNumber(liquidity?.activeCouponsCount ?? 0)}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5">
              {t('hqCostPnl.liquidityCouponUsageSub', {
                usage: formatNumber(liquidity?.activeCouponUsageTotal ?? 0),
              })}
            </p>
          </Card>
        </section>
      )}

      {/* Executive P&L, Site-Only Revenue, AI, WhatsApp & Other Costs Cockpit */}
      <HqCostPnlWorkspace onConfigSaved={() => void loadLiquidity()} />
    </div>
  );
}

export default HqFinanceCenterPage;
