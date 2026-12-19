// FILE: src/pages/student/store/StudentOrderDetailDrawer.tsx
import React, { useState } from 'react';
import {
  CheckCircle2,
  MapPin,
  Package,
  RotateCcw,
  Truck,
  XCircle,
} from 'lucide-react';
import {
  Badge,
  Button,
  ConfirmModal,
  Drawer,
  Modal,
  Select,
  Textarea,
  toast,
} from '@/components/ui';
import { callCancelStudentOrder } from '@/lib/services/functions-client.service';
import { studentStoreService } from '@/lib/services/student-store.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { ORDER_DELIVERY_METHODS } from '@/lib/types/constants';
import type {
  OrderReturnDoc,
  StoreOrderDoc,
} from '@/lib/types/domains/commerce';
import { formatOrderCurrency } from '@/lib/utils/commerce-calc';

export interface StudentOrderDetailDrawerProps {
  order: StoreOrderDoc | null;
  storeName?: string;
  existingReturns: OrderReturnDoc[];
  onClose: () => void;
  onUpdated: () => Promise<void> | void;
}

const ORDER_STATUS_TONES: Record<
  string,
  'neutral' | 'info' | 'warning' | 'success' | 'danger'
> = {
  confirmed: 'info',
  pending_payment: 'warning',
  paid: 'info',
  preparing: 'info',
  ready_for_pickup: 'success',
  shipped: 'info',
  delivered: 'success',
  cancelled: 'danger',
};

export const StudentOrderDetailDrawer: React.FC<
  StudentOrderDetailDrawerProps
> = ({ order, storeName, existingReturns, onClose, onUpdated }) => {
  const { t, formatDate } = useI18nStore();

  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [returnType, setReturnType] = useState<'return' | 'exchange'>('return');
  const [returnReason, setReturnReason] = useState('');
  const [submittingReturn, setSubmittingReturn] = useState(false);

  if (!order) return null;

  const canCancel =
    order.orderStatus === 'confirmed' ||
    order.orderStatus === 'pending_payment' ||
    order.orderStatus === 'paid';
  const hasExistingReturn = existingReturns.some(
    (r) => r.orderId === order.id && r.status !== 'rejected'
  );
  const canRequestReturn =
    order.orderStatus === 'delivered' && !hasExistingReturn;

  const handleConfirmCancel = async () => {
    setCancelling(true);
    try {
      await callCancelStudentOrder({
        orderId: order.id,
        reason: t('studentStore.orders.studentCancelDefaultReason'),
      });
      toast.success(t('studentStore.orders.cancelledToast'));
      setCancelConfirmOpen(false);
      onClose();
      await onUpdated();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('studentStore.orders.cancelError')
      );
    } finally {
      setCancelling(false);
    }
  };

  const handleSubmitReturn = async () => {
    if (returnReason.trim().length < 5) {
      toast.error(t('studentStore.orders.returnReasonMinError'));
      return;
    }
    setSubmittingReturn(true);
    try {
      await studentStoreService.createOrderReturnRequest({
        orderId: order.id,
        sellerOrgId: order.sellerOrgId,
        returnType,
        items: order.items,
        reason: returnReason.trim(),
        refundAmount: returnType === 'return' ? order.totalAmount : 0,
      });
      toast.success(t('studentStore.orders.returnCreatedToast'));
      setReturnModalOpen(false);
      setReturnReason('');
      await onUpdated();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('studentStore.orders.returnCreateError')
      );
    } finally {
      setSubmittingReturn(false);
    }
  };

  const pickupCode =
    order.deliveryMethod === ORDER_DELIVERY_METHODS.STORE_PICKUP
      ? order.cargoTrackingCode
      : null;

  return (
    <>
      <Drawer
        open={Boolean(order)}
        onClose={onClose}
        side="right"
        widthClassName="max-w-lg"
        title={order.orderNumber}
        description={storeName || order.sellerOrgId}
        footer={
          canCancel || canRequestReturn ? (
            <div className="flex items-center justify-end gap-2">
              {canCancel && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => setCancelConfirmOpen(true)}
                >
                  <XCircle className="h-4 w-4 mr-1.5" aria-hidden="true" />
                  {t('studentStore.orders.cancelOrderCta')}
                </Button>
              )}
              {canRequestReturn && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setReturnModalOpen(true)}
                >
                  <RotateCcw className="h-4 w-4 mr-1.5" aria-hidden="true" />
                  {t('studentStore.orders.requestReturnCta')}
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
            <div className="space-y-0.5">
              <p className="text-xs text-[var(--text-muted)]">
                {t('studentStore.orders.statusLabel')}
              </p>
              <Badge tone={ORDER_STATUS_TONES[order.orderStatus] ?? 'neutral'}>
                {t(`storeAdmin.orderStatus.${order.orderStatus}`)}
              </Badge>
            </div>
            <div className="text-right space-y-0.5">
              <p className="text-xs text-[var(--text-muted)]">
                {t('studentStore.orders.dateLabel')}
              </p>
              <p className="text-xs font-medium text-[var(--text-primary)] tabular-nums">
                {formatDate(order.createdAt)}
              </p>
            </div>
          </div>

          {pickupCode && (
            <div className="rounded-[var(--radius-md)] border border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] p-3 space-y-1">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-primary)]">
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('studentStore.orders.pickupCodeLabel')}</span>
              </p>
              <p className="font-mono text-lg font-bold tracking-wider text-[var(--text-primary)] tabular-nums">
                {pickupCode}
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {t('studentStore.orders.pickupCodeHint')}
              </p>
            </div>
          )}

          {order.deliveryMethod === ORDER_DELIVERY_METHODS.CARGO &&
            (order.cargoCompany || order.cargoTrackingCode) && (
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-1">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                  <Truck className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                  <span>{t('studentStore.orders.cargoTrackingLabel')}</span>
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {order.cargoCompany ?? '-'}{' '}
                  {order.cargoTrackingCode ? (
                    <span className="font-mono font-semibold text-[var(--text-primary)]">
                      · {order.cargoTrackingCode}
                    </span>
                  ) : null}
                </p>
              </div>
            )}

          {order.shippingAddress && (
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-1 text-xs">
              <p className="font-semibold text-[var(--text-primary)]">
                {t('studentStore.cart.shippingAddressTitle')}
              </p>
              <p className="text-[var(--text-secondary)]">
                {order.shippingAddress.recipientName} ·{' '}
                {order.shippingAddress.phone}
              </p>
              <p className="text-[var(--text-muted)]">
                {order.shippingAddress.addressLine},{' '}
                {order.shippingAddress.district} / {order.shippingAddress.city}
              </p>
            </div>
          )}

          {order.autoSyncToStudentBooks && (
            <div className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-2.5 text-xs text-[var(--status-success)]">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('studentStore.orders.bookSyncEnabledNote')}</span>
            </div>
          )}

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              {t('studentStore.orders.itemsLabel')}
            </p>
            <div className="space-y-2">
              {order.items.map((item) => (
                <div
                  key={`${item.productId}_${item.title}`}
                  className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Package className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                    <span className="truncate font-medium text-[var(--text-primary)]">
                      {item.title}
                    </span>
                    <span className="text-[var(--text-muted)] tabular-nums">
                      x{item.quantity}
                    </span>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                    {formatOrderCurrency(item.lineTotal)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3 space-y-1.5 text-xs">
            <div className="flex justify-between text-[var(--text-secondary)]">
              <span>{t('studentStore.cart.subtotalLabel')}</span>
              <span className="font-mono tabular-nums">
                {formatOrderCurrency(order.subtotalAmount)}
              </span>
            </div>
            {order.discountAmount > 0 && (
              <div className="flex justify-between text-[var(--status-success)]">
                <span>
                  {t('studentStore.cart.discountLabel')}
                  {order.couponCode ? ` (${order.couponCode})` : ''}
                </span>
                <span className="font-mono tabular-nums">
                  -{formatOrderCurrency(order.discountAmount)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-[var(--text-secondary)]">
              <span>{t('studentStore.cart.shippingLabel')}</span>
              <span className="font-mono tabular-nums">
                {order.shippingAmount > 0
                  ? formatOrderCurrency(order.shippingAmount)
                  : t('studentStore.cart.freeShippingLabel')}
              </span>
            </div>
            <div className="border-t border-[var(--border-subtle)] pt-1.5 flex justify-between font-bold text-[var(--text-primary)]">
              <span>{t('studentStore.orders.totalLabel')}</span>
              <span className="font-mono tabular-nums">
                {formatOrderCurrency(order.totalAmount)}
              </span>
            </div>
          </div>
        </div>
      </Drawer>

      <ConfirmModal
        open={cancelConfirmOpen}
        onClose={() => setCancelConfirmOpen(false)}
        onConfirm={handleConfirmCancel}
        isSubmitting={cancelling}
        tone="danger"
        title={t('studentStore.orders.cancelConfirmTitle')}
        description={t('studentStore.orders.cancelConfirmDesc')}
        confirmLabel={t('studentStore.orders.cancelOrderCta')}
      />

      <Modal
        open={returnModalOpen}
        onClose={() => setReturnModalOpen(false)}
        title={t('studentStore.orders.returnModalTitle')}
        description={order.orderNumber}
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={submittingReturn}
              onClick={() => setReturnModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              isSubmitting={submittingReturn}
              onClick={() => void handleSubmitReturn()}
            >
              {t('studentStore.orders.submitReturnCta')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Select
            label={t('studentStore.orders.returnTypeLabel')}
            value={returnType}
            onChange={(e) =>
              setReturnType(e.target.value as 'return' | 'exchange')
            }
            options={[
              {
                value: 'return',
                label: t('studentStore.orders.returnTypeRefund'),
              },
              {
                value: 'exchange',
                label: t('studentStore.orders.returnTypeExchange'),
              },
            ]}
          />
          <Textarea
            label={t('studentStore.orders.returnReasonLabel')}
            required
            rows={3}
            value={returnReason}
            onChange={(e) => setReturnReason(e.target.value)}
            placeholder={t('studentStore.orders.returnReasonPlaceholder')}
          />
        </div>
      </Modal>
    </>
  );
};
