// FILE: src/pages/admin/finance/ledger-columns.tsx
import { Badge, type BadgeTone, type ColumnDef } from '@/components/ui';
import { resolveUserLabel } from '@/lib/services/user-directory.service';
import type {
  AbandonedCartDoc,
  StoreOrderDoc,
  WalletTransactionDoc,
} from '@/lib/types/domains/commerce';
import type { CommunicationLogDoc } from '@/lib/types/domains/system';
import type { FirestoreTimestamp } from '@/lib/types/primitives';
import {
  formatBalanceBucketLabel,
  formatPaymentTypeLabel,
  formatStatusLabel,
  formatWalletTransactionTypeLabel,
} from '@/lib/utils/display-labels';

type TranslateFn = (
  key: string,
  params?: Record<string, string | number>
) => string;
type FormatCurrencyFn = (amount: number) => string;
type FormatDateTimeFn = (
  input: FirestoreTimestamp | Date | string | number | null | undefined
) => string;

interface ColumnHelpers {
  t: TranslateFn;
  formatCurrency: FormatCurrencyFn;
  formatDateTime: FormatDateTimeFn;
  userNamesMap?: Record<string, string>;
}

export function ledgerStatusTone(status: string): BadgeTone {
  switch (status) {
    case 'paid':
    case 'recovered':
    case 'confirmed':
      return 'success';
    case 'pay_on_delivery':
    case 'pay_at_store':
    case 'ready_for_pickup':
      return 'info';
    case 'initiated':
    case 'pending_payment':
    case 'reminded':
      return 'warning';
    case 'failed':
    case 'expired':
    case 'cancelled':
    case 'refunded':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function buildPaymentSessionColumns({
  t,
  formatCurrency,
  formatDateTime,
  userNamesMap = {},
}: ColumnHelpers): readonly ColumnDef<CommunicationLogDoc>[] {
  return [
    {
      key: 'id',
      label: t('adminCommerceFinance.colMerchantOid'),
      render: (row) => (
        <span className="font-mono text-xs font-semibold text-[var(--text-primary)]">
          {row.id}
        </span>
      ),
    },
    {
      key: 'provider',
      label: t('adminCommerceFinance.colProviderType'),
      render: (row) => {
        const p = (row.payloadSummary ?? {}) as Record<string, unknown>;
        return (
          <div className="space-y-0.5 text-xs">
            <div className="font-medium text-[var(--text-primary)]">
              {String(p.provider ?? '-').toUpperCase()}
            </div>
            <div className="text-[var(--text-muted)]">
              {typeof p.paymentType === 'string'
                ? formatPaymentTypeLabel(p.paymentType)
                : '-'}
            </div>
          </div>
        );
      },
    },
    {
      key: 'userId',
      label: t('adminCommerceFinance.colUser'),
      render: (row) => (
        <span className="text-xs font-medium text-[var(--text-primary)]">
          {row.userId ? resolveUserLabel(row.userId, userNamesMap) : '-'}
        </span>
      ),
    },
    {
      key: 'amount',
      label: t('adminCommerceFinance.colAmount'),
      align: 'right',
      render: (row) => {
        const p = (row.payloadSummary ?? {}) as Record<string, unknown>;
        return (
          <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
            {formatCurrency(Number(p.netChargedAmount ?? 0))}
          </span>
        );
      },
    },
    {
      key: 'deliveryStatus',
      label: t('adminCommerceFinance.colStatus'),
      render: (row) => (
        <Badge tone={ledgerStatusTone(row.deliveryStatus)} size="sm" dot>
          {formatStatusLabel(row.deliveryStatus)}
        </Badge>
      ),
    },
    {
      key: 'createdAt',
      label: t('adminCommerceFinance.colDate'),
      render: (row) => (
        <span className="text-xs text-[var(--text-muted)]">
          {formatDateTime(row.createdAt)}
        </span>
      ),
    },
  ];
}

export function buildStoreOrderColumns({
  t,
  formatCurrency,
  formatDateTime,
}: ColumnHelpers): readonly ColumnDef<StoreOrderDoc>[] {
  return [
    {
      key: 'orderNumber',
      label: t('adminCommerceFinance.colOrderNo'),
      render: (row) => (
        <div className="space-y-0.5">
          <div className="font-mono text-xs font-bold text-[var(--text-primary)]">
            {row.orderNumber}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            {row.sellerOrgId}
          </div>
        </div>
      ),
    },
    {
      key: 'totalAmount',
      label: t('adminCommerceFinance.colAmount'),
      align: 'right',
      render: (row) => (
        <div className="text-right space-y-0.5">
          <div className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
            {formatCurrency(row.totalAmount)}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            {t('adminCommerceFinance.showcaseOrderDirectPayment')}
          </div>
        </div>
      ),
    },
    {
      key: 'paymentStatus',
      label: t('adminCommerceFinance.colPaymentStatus'),
      render: (row) => (
        <Badge tone={ledgerStatusTone(row.paymentStatus)} size="sm" dot>
          {formatStatusLabel(row.paymentStatus)}
        </Badge>
      ),
    },
    {
      key: 'orderStatus',
      label: t('adminCommerceFinance.colOrderStatus'),
      render: (row) => (
        <Badge tone="neutral" size="sm">
          {formatStatusLabel(row.orderStatus)}
        </Badge>
      ),
    },
    {
      key: 'createdAt',
      label: t('adminCommerceFinance.colDate'),
      render: (row) => (
        <span className="text-xs text-[var(--text-muted)]">
          {formatDateTime(row.createdAt)}
        </span>
      ),
    },
  ];
}

export function buildWalletTxColumns({
  t,
  formatCurrency,
  formatDateTime,
}: ColumnHelpers): readonly ColumnDef<WalletTransactionDoc>[] {
  return [
    {
      key: 'walletId',
      label: t('adminCommerceFinance.colWallet'),
      render: (row) => (
        <div className="space-y-0.5">
          <div className="text-xs font-medium text-[var(--text-primary)]">
            {row.description ?? formatWalletTransactionTypeLabel(row.transactionType)}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            {formatBalanceBucketLabel(row.balanceBucket)}
          </div>
        </div>
      ),
    },
    {
      key: 'transactionType',
      label: t('adminCommerceFinance.colTypeBucket'),
      render: (row) => (
        <div className="flex items-center gap-1.5">
          <Badge tone="accent" size="sm">
            {formatWalletTransactionTypeLabel(row.transactionType)}
          </Badge>
          <Badge tone="neutral" size="sm">
            {formatBalanceBucketLabel(row.balanceBucket)}
          </Badge>
        </div>
      ),
    },
    {
      key: 'amount',
      label: t('adminCommerceFinance.colAmount'),
      align: 'right',
      render: (row) => (
        <span
          className={`font-mono font-semibold tabular-nums ${
            row.amount >= 0
              ? 'text-[var(--status-success)]'
              : 'text-[var(--status-danger)]'
          }`}
        >
          {row.amount >= 0 ? '+' : ''}
          {formatCurrency(row.amount)}
        </span>
      ),
    },
    {
      key: 'balanceAfter',
      label: t('adminCommerceFinance.colBalanceAfter'),
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs tabular-nums text-[var(--text-secondary)]">
          {formatCurrency(row.balanceAfter)}
        </span>
      ),
    },
    {
      key: 'createdAt',
      label: t('adminCommerceFinance.colDate'),
      render: (row) => (
        <span className="text-xs text-[var(--text-muted)]">
          {formatDateTime(row.createdAt)}
        </span>
      ),
    },
  ];
}

export function buildAbandonedCartColumns({
  t,
  formatCurrency,
  formatDateTime,
  userNamesMap = {},
}: ColumnHelpers): readonly ColumnDef<AbandonedCartDoc>[] {
  return [
    {
      key: 'userId',
      label: t('adminCommerceFinance.colUser'),
      render: (row) => (
        <div className="space-y-0.5">
          <div className="text-xs font-medium text-[var(--text-primary)]">
            {resolveUserLabel(row.userId, userNamesMap)}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            {row.contactEmail ?? row.contactPhone ?? '-'}
          </div>
        </div>
      ),
    },
    {
      key: 'subtotalAmount',
      label: t('adminCommerceFinance.colAmount'),
      align: 'right',
      render: (row) => (
        <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
          {formatCurrency(row.subtotalAmount)}
        </span>
      ),
    },
    {
      key: 'reminderCount',
      label: t('adminCommerceFinance.colReminders'),
      align: 'center',
      render: (row) => (
        <Badge tone="info" size="sm">
          {row.reminderCount}
        </Badge>
      ),
    },
    {
      key: 'status',
      label: t('adminCommerceFinance.colStatus'),
      render: (row) => (
        <Badge tone={ledgerStatusTone(row.status)} size="sm" dot>
          {row.status}
        </Badge>
      ),
    },
    {
      key: 'updatedAt',
      label: t('adminCommerceFinance.colDate'),
      render: (row) => (
        <span className="text-xs text-[var(--text-muted)]">
          {formatDateTime(row.updatedAt)}
        </span>
      ),
    },
  ];
}
