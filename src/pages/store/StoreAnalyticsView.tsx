// FILE: src/pages/store/StoreAnalyticsView.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, ShoppingBag, TrendingUp, Truck } from 'lucide-react';
import { useStoreContext } from '@/components/commerce/StoreContextGuard';
import {
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  SkeletonLoader,
  type ColumnDef,
} from '@/components/ui';
import { storeAdminService } from '@/lib/services/store-admin.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { StoreOrderDoc } from '@/lib/types/domains/commerce';
import { formatOrderCurrency } from '@/lib/utils/commerce-calc';

interface TopProductMetricRow {
  productId: string;
  title: string;
  unitsSold: number;
  revenue: number;
}

export const StoreAnalyticsView: React.FC = () => {
  const { orgId } = useStoreContext();
  const { t } = useI18nStore();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [orders, setOrders] = useState<StoreOrderDoc[]>([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const orderList = await storeAdminService.listStoreOrders(orgId, {
        limit: 100,
      });
      setOrders(orderList);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('storeAdmin.analytics.loadError')
      );
    } finally {
      setLoading(false);
    }
  }, [orgId, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const metrics = useMemo(() => {
    const activeOrders = orders.filter((o) => o.orderStatus !== 'cancelled');
    let grossTotal = 0;
    let commissionTotal = 0;
    let cargoCount = 0;
    let pickupCount = 0;
    let digitalCount = 0;

    const productAgg = new Map<string, TopProductMetricRow>();

    for (const order of activeOrders) {
      grossTotal += order.totalAmount || 0;
      commissionTotal += order.commissionAmount || 0;
      if (order.deliveryMethod === 'cargo') cargoCount += 1;
      else if (order.deliveryMethod === 'store_pickup') pickupCount += 1;
      else digitalCount += 1;

      for (const item of order.items) {
        const cur = productAgg.get(item.productId) ?? {
          productId: item.productId,
          title: item.title,
          unitsSold: 0,
          revenue: 0,
        };
        cur.unitsSold += item.quantity || 0;
        cur.revenue += item.lineTotal || 0;
        productAgg.set(item.productId, cur);
      }
    }

    const netTotal = Math.max(0, grossTotal - commissionTotal);
    const aov = activeOrders.length > 0 ? grossTotal / activeOrders.length : 0;
    const topProducts = Array.from(productAgg.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 15);

    return {
      orderCount: activeOrders.length,
      cancelledCount: orders.length - activeOrders.length,
      grossTotal,
      netTotal,
      aov,
      cargoCount,
      pickupCount,
      digitalCount,
      topProducts,
    };
  }, [orders]);

  if (loading) return <SkeletonLoader variant="card" count={3} />;
  if (error) {
    return (
      <ErrorState
        error={error}
        title={t('storeAdmin.analytics.loadErrorTitle')}
        onRetry={() => void loadData()}
      />
    );
  }

  const maxRev = Math.max(
    1,
    ...metrics.topProducts.map((p) => p.revenue)
  );

  const columns: ColumnDef<TopProductMetricRow>[] = [
    {
      key: 'title',
      label: t('storeAdmin.analytics.colProduct'),
      render: (row) => (
        <span className="font-medium text-[var(--text-primary)]">
          {row.title}
        </span>
      ),
    },
    {
      key: 'unitsSold',
      label: t('storeAdmin.analytics.colUnits'),
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums text-[var(--text-primary)]">
          {row.unitsSold}
        </span>
      ),
    },
    {
      key: 'share',
      label: t('storeAdmin.analytics.colShare'),
      render: (row) => {
        const pct = Math.round((row.revenue / maxRev) * 100);
        return (
          <div className="w-36 h-2 rounded-full bg-[var(--bg-surface-muted)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--accent-primary)]"
              style={{ width: `${pct}%` }}
            />
          </div>
        );
      },
    },
    {
      key: 'revenue',
      label: t('storeAdmin.analytics.colRevenue'),
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
          {formatOrderCurrency(row.revenue)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>{t('storeAdmin.analytics.kpiGrossRevenue')}</span>
            <TrendingUp className="h-4 w-4 text-[var(--status-success)]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {formatOrderCurrency(metrics.grossTotal)}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)] font-mono tabular-nums">
            {t('storeAdmin.analytics.netRevenueSub', {
              net: formatOrderCurrency(metrics.netTotal),
            })}
          </div>
        </Card>

        <Card className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>{t('storeAdmin.analytics.kpiOrdersCount')}</span>
            <ShoppingBag className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {metrics.orderCount}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)]">
            {t('storeAdmin.analytics.cancelledSub', {
              count: metrics.cancelledCount,
            })}
          </div>
        </Card>

        <Card className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>{t('storeAdmin.analytics.kpiAverageOrder')}</span>
            <BarChart3 className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {formatOrderCurrency(metrics.aov)}
          </div>
        </Card>

        <Card className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>{t('storeAdmin.analytics.kpiDeliverySplit')}</span>
            <Truck className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-sm font-mono tabular-nums text-[var(--text-primary)]">
            {t('storeAdmin.analytics.deliveryBreakdown', {
              cargo: metrics.cargoCount,
              pickup: metrics.pickupCount,
              digital: metrics.digitalCount,
            })}
          </div>
        </Card>
      </div>

      <Card className="p-5 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mb-4">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            {t('storeAdmin.analytics.topProductsTitle')}
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            {t('storeAdmin.analytics.topProductsDesc')}
          </p>
        </div>

        {metrics.topProducts.length > 0 ? (
          <DataTable
            columns={columns}
            data={metrics.topProducts}
            getRowKey={(row) => row.productId}
          />
        ) : (
          <EmptyState
            title={t('storeAdmin.analytics.emptyTitle')}
            description={t('storeAdmin.analytics.emptyDesc')}
          />
        )}
      </Card>
    </div>
  );
};
