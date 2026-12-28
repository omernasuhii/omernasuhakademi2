// FILE: src/pages/admin/finance/PaymentsLedgerTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useUserNamesMap } from '@/lib/hooks/useUserNamesMap';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  CreditCard,
  Download,
  RefreshCw,
  ShoppingBag,
  ShoppingCart,
  Wallet,
} from 'lucide-react';
import {
  Button,
  Card,
  DataStateBoundary,
  DataTable,
  Select,
  toast,
} from '@/components/ui';
import {
  buildCsvWithBom,
  commerceFinanceAdminService,
  triggerCsvDownload,
} from '@/lib/services/commerce-finance-admin.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  AbandonedCartDoc,
  StoreOrderDoc,
  WalletTransactionDoc,
} from '@/lib/types/domains/commerce';
import type { CommunicationLogDoc } from '@/lib/types/domains/system';
import {
  buildAbandonedCartColumns,
  buildPaymentSessionColumns,
  buildStoreOrderColumns,
  buildWalletTxColumns,
} from './ledger-columns';

type LedgerViewKind = 'sessions' | 'orders' | 'wallet_tx' | 'abandoned_carts';

export function PaymentsLedgerTab() {
  const { t, formatCurrency, formatDateTime } = useI18nStore();

  const [viewKind, setViewKind] = useState<LedgerViewKind>('sessions');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [paymentTypeFilter, setPaymentTypeFilter] = useState<string>('all');

  const [sessions, setSessions] = useState<CommunicationLogDoc[]>([]);
  const [orders, setOrders] = useState<StoreOrderDoc[]>([]);
  const [walletTxs, setWalletTxs] = useState<WalletTransactionDoc[]>([]);
  const [abandonedCarts, setAbandonedCarts] = useState<AbandonedCartDoc[]>([]);

  const [cursor, setCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(
    null
  );
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const loadData = useCallback(
    async (
      append = false,
      nextCursor: QueryDocumentSnapshot<DocumentData> | null = null
    ) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }

      try {
        if (viewKind === 'sessions') {
          const res =
            await commerceFinanceAdminService.listPaymentSessionsPaginated({
              deliveryStatus: statusFilter,
              paymentType: paymentTypeFilter,
              limit: 25,
              cursor: nextCursor,
            });
          setSessions((prev) => (append ? [...prev, ...res.items] : res.items));
          setCursor(res.lastCursor);
          setHasMore(res.hasMore);
        } else if (viewKind === 'orders') {
          const res =
            await commerceFinanceAdminService.listStoreOrdersAdminPaginated({
              paymentStatus: statusFilter,
              limit: 25,
              cursor: nextCursor,
            });
          setOrders((prev) => (append ? [...prev, ...res.items] : res.items));
          setCursor(res.lastCursor);
          setHasMore(res.hasMore);
        } else if (viewKind === 'wallet_tx') {
          const res =
            await commerceFinanceAdminService.listWalletTransactionsAdminPaginated({
              limit: 25,
              cursor: nextCursor,
            });
          setWalletTxs((prev) => (append ? [...prev, ...res.items] : res.items));
          setCursor(res.lastCursor);
          setHasMore(res.hasMore);
        } else {
          const res =
            await commerceFinanceAdminService.listAbandonedCartsAdminPaginated({
              status: statusFilter,
              limit: 25,
              cursor: nextCursor,
            });
          setAbandonedCarts((prev) =>
            append ? [...prev, ...res.items] : res.items
          );
          setCursor(res.lastCursor);
          setHasMore(res.hasMore);
        }
      } catch (err) {
        if (append) {
          toast.error(err instanceof Error ? err.message : t('common.error'));
        } else {
          setError(err);
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [paymentTypeFilter, statusFilter, t, viewKind]
  );

  useEffect(() => {
    void loadData(false, null);
  }, [loadData]);

  const handleViewChange = (next: LedgerViewKind) => {
    setViewKind(next);
    setStatusFilter('all');
    setPaymentTypeFilter('all');
    setCursor(null);
    setHasMore(false);
  };

  const handleExportCsv = () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    if (viewKind === 'sessions') {
      const headers = [
        'merchantOid',
        'provider',
        'paymentType',
        'userId',
        'netChargedAmount',
        'deliveryStatus',
        'createdAt',
      ];
      const rows = sessions.map((s) => {
        const p = (s.payloadSummary ?? {}) as Record<string, unknown>;
        return [
          s.id,
          String(p.provider ?? ''),
          String(p.paymentType ?? ''),
          s.userId ?? '',
          Number(p.netChargedAmount ?? 0),
          s.deliveryStatus,
          formatDateTime(s.createdAt),
        ];
      });
      triggerCsvDownload(
        `platform-tahsilatlari-${dateStamp}.csv`,
        buildCsvWithBom(headers, rows)
      );
      return;
    }

    if (viewKind === 'orders') {
      const headers = [
        'orderNumber',
        'buyerUserId',
        'sellerOrgId',
        'totalAmount',
        'paymentStatus',
        'orderStatus',
        'createdAt',
      ];
      const rows = orders.map((o) => [
        o.orderNumber,
        o.buyerUserId,
        o.sellerOrgId,
        o.totalAmount,
        o.paymentStatus,
        o.orderStatus,
        formatDateTime(o.createdAt),
      ]);
      triggerCsvDownload(
        `vitrin-siparis-talepleri-${dateStamp}.csv`,
        buildCsvWithBom(headers, rows)
      );
      return;
    }

    if (viewKind === 'wallet_tx') {
      const headers = [
        'id',
        'walletId',
        'transactionType',
        'balanceBucket',
        'amount',
        'balanceAfter',
        'description',
        'createdAt',
      ];
      const rows = walletTxs.map((tx) => [
        tx.id,
        tx.walletId,
        tx.transactionType,
        tx.balanceBucket,
        tx.amount,
        tx.balanceAfter,
        tx.description ?? '',
        formatDateTime(tx.createdAt),
      ]);
      triggerCsvDownload(
        `cuzdan-hareketleri-${dateStamp}.csv`,
        buildCsvWithBom(headers, rows)
      );
      return;
    }

    const headers = [
      'id',
      'userId',
      'subtotalAmount',
      'reminderCount',
      'status',
      'recoveredOrderId',
      'updatedAt',
    ];
    const rows = abandonedCarts.map((c) => [
      c.id,
      c.userId,
      c.subtotalAmount,
      c.reminderCount,
      c.status,
      c.recoveredOrderId ?? '',
      formatDateTime(c.updatedAt),
    ]);
    triggerCsvDownload(
      `terk-edilen-sepetler-${dateStamp}.csv`,
      buildCsvWithBom(headers, rows)
    );
  };

  const userUids = useMemo(
    () => [
      ...sessions.map((s) => s.userId),
      ...abandonedCarts.map((c) => c.userId),
    ],
    [sessions, abandonedCarts]
  );
  const userNamesMap = useUserNamesMap(userUids);

  const colHelpers = { t, formatCurrency, formatDateTime, userNamesMap };
  const activeRowsCount =
    viewKind === 'sessions'
      ? sessions.length
      : viewKind === 'orders'
        ? orders.length
        : viewKind === 'wallet_tx'
          ? walletTxs.length
          : abandonedCarts.length;

  const paymentTypeOptions = [
    { value: 'all', label: t('adminCommerceFinance.allPaymentTypes') },
    { value: 'wallet_topup', label: 'Cüzdan Bakiye Yükleme' },
    { value: 'b2b_subscription_invoice', label: 'Kurumsal Paket Ödemesi' },
    { value: 'platform_online_course', label: 'Online Eğitim Satışı' },
    { value: 'platform_event', label: 'Etkinlik Bileti' },
  ];

  const filterOptions =
    viewKind === 'sessions'
      ? [
          { value: 'all', label: t('common.all') },
          { value: 'initiated', label: 'Başlatıldı' },
          { value: 'paid', label: 'Ödendi' },
          { value: 'failed', label: 'Başarısız' },
        ]
      : viewKind === 'orders'
        ? [
            { value: 'all', label: t('common.all') },
            { value: 'pay_on_delivery', label: 'Kapıda Ödeme' },
            { value: 'pay_at_store', label: 'Mağazada Ödeme' },
            { value: 'cancelled', label: 'İptal Edildi' },
          ]
        : viewKind === 'abandoned_carts'
          ? [
              { value: 'all', label: t('common.all') },
              { value: 'abandoned', label: 'Terk Edildi' },
              { value: 'reminded', label: 'Hatırlatıldı' },
              { value: 'recovered', label: 'Kurtarıldı' },
              { value: 'expired', label: 'Süresi Doldu' },
            ]
          : [];

  return (
    <div className="space-y-4">
      <Card padding="sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={viewKind === 'sessions' ? 'primary' : 'outline'}
              leftIcon={<CreditCard className="h-3.5 w-3.5" />}
              onClick={() => handleViewChange('sessions')}
            >
              {t('adminCommerceFinance.subSessions')}
            </Button>
            <Button
              size="sm"
              variant={viewKind === 'orders' ? 'primary' : 'outline'}
              leftIcon={<ShoppingBag className="h-3.5 w-3.5" />}
              onClick={() => handleViewChange('orders')}
            >
              {t('adminCommerceFinance.subOrders')}
            </Button>
            <Button
              size="sm"
              variant={viewKind === 'wallet_tx' ? 'primary' : 'outline'}
              leftIcon={<Wallet className="h-3.5 w-3.5" />}
              onClick={() => handleViewChange('wallet_tx')}
            >
              {t('adminCommerceFinance.subWalletTx')}
            </Button>
            <Button
              size="sm"
              variant={viewKind === 'abandoned_carts' ? 'primary' : 'outline'}
              leftIcon={<ShoppingCart className="h-3.5 w-3.5" />}
              onClick={() => handleViewChange('abandoned_carts')}
            >
              {t('adminCommerceFinance.subAbandonedCarts')}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {viewKind === 'sessions' && (
              <Select
                aria-label={t('adminCommerceFinance.paymentTypeFilterLabel')}
                options={paymentTypeOptions}
                value={paymentTypeFilter}
                onChange={(e) => setPaymentTypeFilter(e.target.value)}
                containerClassName="min-w-[190px]"
              />
            )}
            {filterOptions.length > 0 && (
              <Select
                aria-label={t('common.filter')}
                options={filterOptions}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                containerClassName="min-w-[160px]"
              />
            )}
            <Button
              size="sm"
              variant="outline"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              loading={loading}
              onClick={() => void loadData(false, null)}
            >
              {t('common.refresh')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={activeRowsCount === 0}
              leftIcon={<Download className="h-3.5 w-3.5" />}
              onClick={handleExportCsv}
            >
              {t('adminCommerceFinance.exportCsvCta')}
            </Button>
          </div>
        </div>
      </Card>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={activeRowsCount === 0}
        skeletonVariant="table"
        emptyTitle={t('adminCommerceFinance.emptyLedgerTitle')}
        emptyDescription={t('adminCommerceFinance.emptyLedgerDesc')}
        onRetry={() => void loadData(false, null)}
      >
        {viewKind === 'sessions' && (
          <DataTable
            columns={buildPaymentSessionColumns(colHelpers)}
            data={sessions}
            getRowKey={(row) => row.id}
            hasMore={hasMore}
            isLoadingMore={loadingMore}
            onLoadMore={() => void loadData(true, cursor)}
          />
        )}
        {viewKind === 'orders' && (
          <DataTable
            columns={buildStoreOrderColumns(colHelpers)}
            data={orders}
            getRowKey={(row) => row.id}
            hasMore={hasMore}
            isLoadingMore={loadingMore}
            onLoadMore={() => void loadData(true, cursor)}
          />
        )}
        {viewKind === 'wallet_tx' && (
          <DataTable
            columns={buildWalletTxColumns(colHelpers)}
            data={walletTxs}
            getRowKey={(row) => row.id}
            hasMore={hasMore}
            isLoadingMore={loadingMore}
            onLoadMore={() => void loadData(true, cursor)}
          />
        )}
        {viewKind === 'abandoned_carts' && (
          <DataTable
            columns={buildAbandonedCartColumns(colHelpers)}
            data={abandonedCarts}
            getRowKey={(row) => row.id}
            hasMore={hasMore}
            isLoadingMore={loadingMore}
            onLoadMore={() => void loadData(true, cursor)}
          />
        )}
      </DataStateBoundary>
    </div>
  );
}
