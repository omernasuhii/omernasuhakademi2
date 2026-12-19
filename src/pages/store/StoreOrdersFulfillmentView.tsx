// FILE: src/pages/store/StoreOrdersFulfillmentView.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Eye, PackageCheck, Truck, XCircle } from 'lucide-react';
import { useStoreContext } from '@/components/commerce/StoreContextGuard';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  Input,
  Modal,
  SkeletonLoader,
  Tabs,
  toast,
  type ColumnDef,
} from '@/components/ui';
import { callUpdateStoreOrderStatus } from '@/lib/services/functions-client.service';
import { storeAdminService } from '@/lib/services/store-admin.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { StoreOrderDoc } from '@/lib/types/domains/commerce';
import {
  formatOrderCurrency,
  getNextOrderStatuses,
} from '@/lib/utils/commerce-calc';

type OrderTabKey =
  | 'all'
  | 'paid'
  | 'preparing'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export interface StoreOrdersFulfillmentViewProps {
  mode: 'orders' | 'shipping';
}

export const StoreOrdersFulfillmentView: React.FC<
  StoreOrdersFulfillmentViewProps
> = ({ mode }) => {
  const { orgId } = useStoreContext();
  const { t } = useI18nStore();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [orders, setOrders] = useState<StoreOrderDoc[]>([]);
  const [activeTab, setActiveTab] = useState<OrderTabKey>(
    mode === 'shipping' ? 'preparing' : 'all'
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<StoreOrderDoc | null>(null);
  const [updating, setUpdating] = useState(false);

  const [shipModalOrder, setShipModalOrder] = useState<StoreOrderDoc | null>(
    null
  );
  const [cargoCompany, setCargoCompany] = useState('');
  const [cargoTrackingCode, setCargoTrackingCode] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await storeAdminService.listStoreOrders(orgId, {
        limit: 80,
      });
      setOrders(list);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('storeAdmin.orders.loadError')
      );
    } finally {
      setLoading(false);
    }
  }, [orgId, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredOrders = useMemo(() => {
    const qLower = searchTerm.trim().toLowerCase();
    return orders.filter((o) => {
      if (mode === 'shipping' && o.deliveryMethod !== 'cargo') {
        return false;
      }
      if (activeTab !== 'all' && o.orderStatus !== activeTab) {
        return false;
      }
      if (!qLower) return true;
      return (
        o.orderNumber.toLowerCase().includes(qLower) ||
        (o.cargoTrackingCode ?? '').toLowerCase().includes(qLower) ||
        (o.shippingAddress?.recipientName ?? '').toLowerCase().includes(qLower)
      );
    });
  }, [orders, mode, activeTab, searchTerm]);

  const handleTransition = async (
    order: StoreOrderDoc,
    nextStatus: 'preparing' | 'shipped' | 'delivered' | 'cancelled',
    cargoInfo?: { company: string; tracking: string }
  ) => {
    setUpdating(true);
    try {
      await callUpdateStoreOrderStatus({
        orderId: order.id,
        nextStatus,
        cargoCompany: cargoInfo?.company ?? order.cargoCompany ?? null,
        cargoTrackingCode:
          cargoInfo?.tracking ?? order.cargoTrackingCode ?? null,
      });
      toast.success(t('storeAdmin.orders.statusUpdatedToast'));
      setSelectedOrder(null);
      setShipModalOrder(null);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setUpdating(false);
    }
  };

  if (loading) return <SkeletonLoader variant="table" count={4} />;
  if (error) {
    return (
      <ErrorState
        error={error}
        title={t('storeAdmin.orders.loadErrorTitle')}
        onRetry={() => void loadData()}
      />
    );
  }

  const statusTone = (
    status: string
  ): 'neutral' | 'info' | 'warning' | 'success' | 'danger' => {
    if (status === 'delivered' || status === 'ready_for_pickup') return 'success';
    if (status === 'shipped' || status === 'preparing' || status === 'confirmed') return 'info';
    if (status === 'paid' || status === 'pending_payment') return 'warning';
    if (status === 'cancelled') return 'danger';
    return 'neutral';
  };

  const columns: ColumnDef<StoreOrderDoc>[] = [
    {
      key: 'orderNumber',
      label: t('storeAdmin.orders.colOrder'),
      render: (row) => (
        <div>
          <div className="font-mono font-semibold text-[var(--text-primary)]">
            {row.orderNumber}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            {t(`storeAdmin.delivery.${row.deliveryMethod}`)} ·{' '}
            {row.items.length} {t('storeAdmin.orders.itemCountUnit')}
          </div>
        </div>
      ),
    },
    {
      key: 'tracking',
      label: t('storeAdmin.orders.colTracking'),
      render: (row) => (
        <div className="text-xs">
          <div className="font-mono text-[var(--text-primary)]">
            {row.cargoTrackingCode || '—'}
          </div>
          <div className="text-[var(--text-muted)]">
            {row.cargoCompany || row.shippingAddress?.city || ''}
          </div>
        </div>
      ),
    },
    {
      key: 'totalAmount',
      label: t('storeAdmin.orders.colTotal'),
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
          {formatOrderCurrency(row.totalAmount)}
        </span>
      ),
    },
    {
      key: 'orderStatus',
      label: t('storeAdmin.orders.colStatus'),
      render: (row) => (
        <Badge tone={statusTone(row.orderStatus)} size="sm">
          {t(`storeAdmin.orderStatus.${row.orderStatus}`)}
        </Badge>
      ),
    },
    {
      key: 'actions',
      label: t('storeAdmin.orders.colActions'),
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Eye className="h-3.5 w-3.5" />}
            onClick={() => setSelectedOrder(row)}
          >
            {t('storeAdmin.orders.detailCta')}
          </Button>
          {row.orderStatus === 'preparing' && row.deliveryMethod === 'cargo' && (
            <Button
              size="sm"
              variant="primary"
              leftIcon={<Truck className="h-3.5 w-3.5" />}
              onClick={() => {
                setShipModalOrder(row);
                setCargoCompany(row.cargoCompany ?? '');
                setCargoTrackingCode(row.cargoTrackingCode ?? '');
              }}
            >
              {t('storeAdmin.orders.shipCta')}
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <Card className="p-5 border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h3 className="text-base font-semibold text-[var(--text-primary)]">
              {mode === 'shipping'
                ? t('storeAdmin.orders.shippingTitle')
                : t('storeAdmin.orders.title')}
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              {mode === 'shipping'
                ? t('storeAdmin.orders.shippingSubtitle')
                : t('storeAdmin.orders.subtitle')}
            </p>
          </div>
          <div className="w-full md:w-72">
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('storeAdmin.orders.searchPlaceholder')}
            />
          </div>
        </div>

        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          items={[
            { key: 'all', label: t('storeAdmin.orders.tabAll') },
            { key: 'paid', label: t('storeAdmin.orderStatus.paid') },
            { key: 'preparing', label: t('storeAdmin.orderStatus.preparing') },
            { key: 'shipped', label: t('storeAdmin.orderStatus.shipped') },
            { key: 'delivered', label: t('storeAdmin.orderStatus.delivered') },
            { key: 'cancelled', label: t('storeAdmin.orderStatus.cancelled') },
          ]}
        />

        {filteredOrders.length > 0 ? (
          <DataTable
            columns={columns}
            data={filteredOrders}
            getRowKey={(row) => row.id}
          />
        ) : (
          <EmptyState
            title={t('storeAdmin.orders.emptyTitle')}
            description={t('storeAdmin.orders.emptyDesc')}
          />
        )}
      </Card>

      <Drawer
        open={Boolean(selectedOrder)}
        onClose={() => !updating && setSelectedOrder(null)}
        title={
          selectedOrder
            ? `${selectedOrder.orderNumber}`
            : t('storeAdmin.orders.detailCta')
        }
        widthClassName="max-w-lg"
        footer={
          selectedOrder ? (
            <div className="flex flex-wrap justify-end gap-2">
              {getNextOrderStatuses(
                selectedOrder.orderStatus,
                selectedOrder.deliveryMethod
              ).map((action) => {
                if (action === 'shipped') {
                  return (
                    <Button
                      key={action}
                      variant="primary"
                      leftIcon={<Truck className="h-4 w-4" />}
                      onClick={() => {
                        setShipModalOrder(selectedOrder);
                        setCargoCompany(selectedOrder.cargoCompany ?? '');
                        setCargoTrackingCode(
                          selectedOrder.cargoTrackingCode ?? ''
                        );
                      }}
                    >
                      {t('storeAdmin.orders.shipCta')}
                    </Button>
                  );
                }
                if (action === 'cancelled') {
                  return (
                    <Button
                      key={action}
                      variant="danger"
                      loading={updating}
                      leftIcon={<XCircle className="h-4 w-4" />}
                      onClick={() =>
                        void handleTransition(selectedOrder, 'cancelled')
                      }
                    >
                      {t('storeAdmin.orders.cancelOrderCta')}
                    </Button>
                  );
                }
                if (action === 'delivered') {
                  return (
                    <Button
                      key={action}
                      variant="primary"
                      loading={updating}
                      leftIcon={<CheckCircle2 className="h-4 w-4" />}
                      onClick={() =>
                        void handleTransition(selectedOrder, 'delivered')
                      }
                    >
                      {t('storeAdmin.orders.markDeliveredCta')}
                    </Button>
                  );
                }
                return (
                  <Button
                    key={action}
                    variant="primary"
                    loading={updating}
                    leftIcon={<PackageCheck className="h-4 w-4" />}
                    onClick={() =>
                      void handleTransition(selectedOrder, 'preparing')
                    }
                  >
                    {t('storeAdmin.orders.markPreparingCta')}
                  </Button>
                );
              })}
            </div>
          ) : null
        }
      >
        {selectedOrder && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <Badge tone={statusTone(selectedOrder.orderStatus)}>
                {t(`storeAdmin.orderStatus.${selectedOrder.orderStatus}`)}
              </Badge>
              <span className="text-xs font-mono text-[var(--text-muted)]">
                {selectedOrder.paymentStatus}
              </span>
            </div>

            {selectedOrder.deliveryMethod === 'store_pickup' &&
              selectedOrder.cargoTrackingCode && (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                  <div className="text-xs text-[var(--text-muted)]">
                    {t('storeAdmin.orders.pickupCodeLabel')}
                  </div>
                  <div className="mt-1 text-lg font-mono font-bold text-[var(--accent-primary)]">
                    {selectedOrder.cargoTrackingCode}
                  </div>
                </div>
              )}

            {selectedOrder.shippingAddress && (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs space-y-1">
                <div className="font-semibold text-[var(--text-primary)]">
                  {selectedOrder.shippingAddress.recipientName} ·{' '}
                  {selectedOrder.shippingAddress.phone}
                </div>
                <div className="text-[var(--text-secondary)]">
                  {selectedOrder.shippingAddress.addressLine},{' '}
                  {selectedOrder.shippingAddress.district} /{' '}
                  {selectedOrder.shippingAddress.city}
                </div>
              </div>
            )}

            <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
              {selectedOrder.items.map((item) => (
                <div
                  key={item.productId}
                  className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                >
                  <div>
                    <div className="font-medium text-[var(--text-primary)]">
                      {item.title}
                    </div>
                    <div className="text-[var(--text-muted)] font-mono tabular-nums">
                      {item.quantity} × {formatOrderCurrency(item.unitPrice)}
                    </div>
                  </div>
                  <div className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
                    {formatOrderCurrency(item.lineTotal)}
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-1 text-xs font-mono tabular-nums border-t border-[var(--border-subtle)] pt-3">
              <div className="flex justify-between text-[var(--text-muted)]">
                <span>{t('storeAdmin.orders.subtotalLabel')}</span>
                <span>{formatOrderCurrency(selectedOrder.subtotalAmount)}</span>
              </div>
              <div className="flex justify-between text-[var(--text-muted)]">
                <span>{t('storeAdmin.orders.discountLabel')}</span>
                <span>-{formatOrderCurrency(selectedOrder.discountAmount)}</span>
              </div>
              <div className="flex justify-between text-[var(--text-muted)]">
                <span>{t('storeAdmin.orders.shippingLabel')}</span>
                <span>{formatOrderCurrency(selectedOrder.shippingAmount)}</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-[var(--text-primary)] pt-1">
                <span>{t('storeAdmin.orders.colTotal')}</span>
                <span>{formatOrderCurrency(selectedOrder.totalAmount)}</span>
              </div>
            </div>
          </div>
        )}
      </Drawer>

      <Modal
        open={Boolean(shipModalOrder)}
        onClose={() => !updating && setShipModalOrder(null)}
        title={t('storeAdmin.orders.shipModalTitle')}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              disabled={updating}
              onClick={() => setShipModalOrder(null)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={updating}
              onClick={() => {
                if (!shipModalOrder) return;
                void handleTransition(shipModalOrder, 'shipped', {
                  company: cargoCompany,
                  tracking: cargoTrackingCode,
                });
              }}
            >
              {t('storeAdmin.orders.confirmShipCta')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Input
            label={t('storeAdmin.orders.cargoCompanyLabel')}
            required
            value={cargoCompany}
            onChange={(e) => setCargoCompany(e.target.value)}
            placeholder="Yurtiçi Kargo / Aras Kargo"
          />
          <Input
            label={t('storeAdmin.orders.cargoTrackingLabel')}
            required
            value={cargoTrackingCode}
            onChange={(e) => setCargoTrackingCode(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
};
