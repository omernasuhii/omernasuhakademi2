// FILE: src/pages/parent/ParentOrdersPaymentsPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Package, Receipt, ShieldCheck, Truck } from 'lucide-react';
import { ParentObservationGuard } from '@/components/parent/ParentObservationGuard';
import {
  Badge,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  SkeletonLoader,
  type ColumnDef,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  parentSubscriptionsOrdersService,
  type ParentOrdersPaymentsSummary,
} from '@/lib/services/parent-subscriptions-orders.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { StoreOrderDoc } from '@/lib/types/domains/commerce';
import { extractTimestampMs } from '@/lib/utils/attendance-stats';

interface OrdersContentProps {
  parentUid: string;
  studentId: string;
  studentName: string;
}

function OrdersContent({
  parentUid,
  studentId,
  studentName,
}: OrdersContentProps) {
  const { t, locale } = useI18nStore();
  const [data, setData] = useState<ParentOrdersPaymentsSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const currencyFormatter = useMemo(
    () =>
      new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'tr-TR', {
        style: 'currency',
        currency: 'TRY',
        maximumFractionDigits: 2,
      }),
    [locale]
  );

  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'tr-TR', {
        dateStyle: 'medium',
      }),
    [locale]
  );

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res =
        await parentSubscriptionsOrdersService.getParentOrdersForChild(
          parentUid,
          studentId
        );
      setData(res);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : t('parentRemaining.ordersLoadError')
      );
    } finally {
      setLoading(false);
    }
  }, [parentUid, studentId, t]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const columns = useMemo<ColumnDef<StoreOrderDoc>[]>(() => {
    const resolveOrderTone = (
      status: string
    ): 'success' | 'info' | 'warning' | 'danger' | 'neutral' => {
      if (status === 'delivered') return 'success';
      if (status === 'shipped' || status === 'preparing') return 'info';
      if (status === 'pending_payment' || status === 'paid') return 'warning';
      if (status === 'cancelled' || status === 'refunded') return 'danger';
      return 'neutral';
    };

    return [
      {
        key: 'orderNumber',
        label: t('parentRemaining.colOrderNumber'),
        render: (row) => {
          const createdMs = extractTimestampMs(row.createdAt);
          return (
            <div className="space-y-0.5">
              <p className="font-semibold text-[var(--text-primary)]">
                #{row.orderNumber}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {createdMs !== null
                  ? dateFormatter.format(new Date(createdMs))
                  : '—'}
              </p>
            </div>
          );
        },
      },
      {
        key: 'items',
        label: t('parentRemaining.colOrderItems'),
        render: (row) => (
          <span className="text-[length:var(--text-sm)] text-[var(--text-primary)]">
            {t('parentRemaining.itemCountUnit', {
              count: row.items?.length ?? 0,
            })}
          </span>
        ),
      },
      {
        key: 'amount',
        label: t('parentRemaining.colOrderAmount'),
        render: (row) => (
          <span className="font-semibold text-[var(--text-primary)]">
            {currencyFormatter.format(row.totalAmount || 0)}
          </span>
        ),
      },
      {
        key: 'status',
        label: t('parentRemaining.colOrderStatus'),
        render: (row) => (
          <Badge tone={resolveOrderTone(row.orderStatus)} dot>
            {row.orderStatus}
          </Badge>
        ),
      },
    ];
  }, [t, dateFormatter, currencyFormatter]);

  if (loading) {
    return <SkeletonLoader variant="card" count={2} />;
  }

  if (errorMsg) {
    return (
      <ErrorState
        title={t('parentRemaining.ordersLoadErrorTitle')}
        error={errorMsg}
        onRetry={() => void loadOrders()}
      />
    );
  }

  const orders = data?.orders ?? [];

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-4 py-3 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
        <ShieldCheck
          className="h-4 w-4 text-[var(--status-success)] shrink-0"
          aria-hidden="true"
        />
        <span>
          {t('parentRemaining.ordersIsolationNotice', { studentName })}
        </span>
      </div>

      <section
        aria-label={t('parentRemaining.ordersKpiAria')}
        className="grid grid-cols-1 gap-4 sm:grid-cols-3"
      >
        <Card className="p-4 space-y-1">
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span className="text-[length:var(--text-xs)] font-medium">
              {t('parentRemaining.kpiTotalSpent')}
            </span>
            <Receipt className="h-4 w-4" aria-hidden="true" />
          </div>
          <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
            {currencyFormatter.format(data?.totalSpentAmount ?? 0)}
          </p>
        </Card>

        <Card className="p-4 space-y-1">
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span className="text-[length:var(--text-xs)] font-medium">
              {t('parentRemaining.kpiActiveOrders')}
            </span>
            <Truck className="h-4 w-4" aria-hidden="true" />
          </div>
          <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
            {data?.activeOrderCount ?? 0}
          </p>
        </Card>

        <Card className="p-4 space-y-1">
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span className="text-[length:var(--text-xs)] font-medium">
              {t('parentRemaining.kpiDeliveredOrders')}
            </span>
            <Package className="h-4 w-4" aria-hidden="true" />
          </div>
          <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
            {data?.deliveredOrderCount ?? 0}
          </p>
        </Card>
      </section>

      <Card className="p-5 space-y-4">
        <div>
          <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
            {t('parentRemaining.ordersTableTitle')}
          </h2>
          <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {t('parentRemaining.ordersTableSubtitle')}
          </p>
        </div>

        {orders.length === 0 ? (
          <EmptyState
            icon={<Package className="h-8 w-8" />}
            title={t('parentRemaining.ordersEmptyTitle')}
            description={t('parentRemaining.ordersEmptyDesc')}
          />
        ) : (
          <DataTable
            columns={columns}
            data={orders}
            getRowKey={(row) => row.id}
            ariaLabel={t('parentRemaining.ordersTableAria')}
          />
        )}
      </Card>
    </div>
  );
}

export default function ParentOrdersPaymentsPage({
  page,
  onNavigate,
}: PageComponentProps) {
  const { t } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const parentUid = firebaseUser?.uid ?? profile?.uid ?? '';

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[length:var(--text-2xl)] font-bold tracking-tight text-[var(--text-primary)]">
          {t(page.titleKey)}
        </h1>
        <p className="mt-1 text-[length:var(--text-sm)] text-[var(--text-muted)]">
          {t('parentRemaining.ordersPageSubtitle')}
        </p>
      </header>

      <ParentObservationGuard
        requiredPermission="canManagePayments"
        onNavigate={onNavigate}
      >
        {({ studentId, studentName }) => (
          <OrdersContent
            parentUid={parentUid}
            studentId={studentId}
            studentName={studentName}
          />
        )}
      </ParentObservationGuard>
    </div>
  );
}
