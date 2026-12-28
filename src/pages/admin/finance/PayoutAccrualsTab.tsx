// FILE: src/pages/admin/finance/PayoutAccrualsTab.tsx
import { useCallback, useEffect, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  Banknote,
  CheckCircle2,
  Download,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  DataStateBoundary,
  DataTable,
  Select,
  toast,
  type BadgeTone,
  type ColumnDef,
} from '@/components/ui';
import {
  buildCsvWithBom,
  commerceFinanceAdminService,
  triggerCsvDownload,
} from '@/lib/services/commerce-finance-admin.service';
import { callUpdatePayoutAccrualStatus } from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { PayoutAccrualDoc } from '@/lib/types/domains/commerce';
import {
  formatAccrualSourceTypeLabel,
  formatPayeeTypeLabel,
} from '@/lib/utils/display-labels';
import { PayoutMarkPaidModal } from './PayoutMarkPaidModal';

interface PayoutAccrualsTabProps {
  onAccrualUpdated?: () => void;
}

function payoutTone(status: string): BadgeTone {
  switch (status) {
    case 'paid':
      return 'success';
    case 'approved':
      return 'info';
    case 'accrued':
    case 'pending':
      return 'warning';
    case 'cancelled':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function PayoutAccrualsTab({ onAccrualUpdated }: PayoutAccrualsTabProps) {
  const { t, formatCurrency, formatDateTime } = useI18nStore();

  const [statusFilter, setStatusFilter] = useState('all');
  const [items, setItems] = useState<PayoutAccrualDoc[]>([]);
  const [cursor, setCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(
    null
  );
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [mutatingId, setMutatingId] = useState<string | null>(null);

  const [payModalTarget, setPayModalTarget] = useState<PayoutAccrualDoc | null>(
    null
  );
  const [bankReferenceNo, setBankReferenceNo] = useState('');
  const [adminNote, setAdminNote] = useState('');
  const [cancelTarget, setCancelTarget] = useState<PayoutAccrualDoc | null>(null);

  const loadAccruals = useCallback(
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
        const res =
          await commerceFinanceAdminService.listPayoutAccrualsAdminPaginated({
            payoutStatus: statusFilter,
            limit: 25,
            cursor: nextCursor,
          });
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setCursor(res.lastCursor);
        setHasMore(res.hasMore);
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
    [statusFilter, t]
  );

  useEffect(() => {
    void loadAccruals(false, null);
  }, [loadAccruals]);

  const handleApprove = async (accrual: PayoutAccrualDoc) => {
    setMutatingId(accrual.id);
    try {
      await callUpdatePayoutAccrualStatus({
        accrualId: accrual.id,
        nextStatus: 'approved',
      });
      toast.success(t('adminCommerceFinance.payoutApprovedToast'));
      await loadAccruals(false, null);
      onAccrualUpdated?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setMutatingId(null);
    }
  };

  const handleMarkPaid = async () => {
    if (!payModalTarget) return;
    if (bankReferenceNo.trim().length < 3) {
      toast.error(t('adminCommerceFinance.bankRefRequiredError'));
      return;
    }
    setMutatingId(payModalTarget.id);
    try {
      await callUpdatePayoutAccrualStatus({
        accrualId: payModalTarget.id,
        nextStatus: 'paid',
        bankReferenceNo: bankReferenceNo.trim(),
        adminNote: adminNote.trim() || null,
      });
      toast.success(t('adminCommerceFinance.payoutPaidToast'));
      setPayModalTarget(null);
      setBankReferenceNo('');
      setAdminNote('');
      await loadAccruals(false, null);
      onAccrualUpdated?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setMutatingId(null);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    setMutatingId(cancelTarget.id);
    try {
      await callUpdatePayoutAccrualStatus({
        accrualId: cancelTarget.id,
        nextStatus: 'cancelled',
      });
      toast.success(t('adminCommerceFinance.payoutCancelledToast'));
      setCancelTarget(null);
      await loadAccruals(false, null);
      onAccrualUpdated?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setMutatingId(null);
    }
  };

  const handleExportCsv = () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    const headers = [
      'id',
      'payeeType',
      'payeeTarget',
      'sourceType',
      'sourceId',
      'grossAmount',
      'platformCommission',
      'netPayableAmount',
      'payoutStatus',
      'createdAt',
    ];
    const rows = items.map((acc) => [
      acc.id,
      acc.payeeType,
      acc.payeeOrgId ?? acc.payeeUserId ?? '',
      acc.sourceType,
      acc.sourceId,
      acc.grossAmount,
      acc.platformCommission,
      acc.netPayableAmount,
      acc.payoutStatus,
      formatDateTime(acc.createdAt),
    ]);
    triggerCsvDownload(
      `hakedis-listesi-${dateStamp}.csv`,
      buildCsvWithBom(headers, rows)
    );
  };

  const columns: readonly ColumnDef<PayoutAccrualDoc>[] = [
    {
      key: 'payee',
      label: t('adminCommerceFinance.colPayee'),
      render: (row) => (
        <div className="space-y-0.5">
          <div className="text-xs font-semibold text-[var(--text-primary)]">
            {formatPayeeTypeLabel(row.payeeType)}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            {formatAccrualSourceTypeLabel(row.sourceType)}
          </div>
        </div>
      ),
    },
    {
      key: 'grossAmount',
      label: t('adminCommerceFinance.colGrossCommission'),
      align: 'right',
      render: (row) => (
        <div className="text-right space-y-0.5 text-xs">
          <div className="font-mono text-[var(--text-secondary)]">
            {formatCurrency(row.grossAmount)}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            -{formatCurrency(row.platformCommission)}
          </div>
        </div>
      ),
    },
    {
      key: 'netPayableAmount',
      label: t('adminCommerceFinance.colNetPayable'),
      align: 'right',
      render: (row) => (
        <span className="font-mono font-bold tabular-nums text-[var(--text-primary)]">
          {formatCurrency(row.netPayableAmount)}
        </span>
      ),
    },
    {
      key: 'payoutStatus',
      label: t('adminCommerceFinance.colStatus'),
      render: (row) => (
        <Badge tone={payoutTone(row.payoutStatus)} size="sm" dot>
          {row.payoutStatus}
        </Badge>
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => {
        const isBusy = mutatingId === row.id;
        return (
          <div className="inline-flex flex-wrap justify-end gap-1.5">
            {(row.payoutStatus === 'accrued' || row.payoutStatus === 'pending') && (
              <Button
                size="sm"
                variant="primary"
                isSubmitting={isBusy}
                leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                onClick={() => void handleApprove(row)}
              >
                {t('adminCommerceFinance.approvePayoutCta')}
              </Button>
            )}
            {row.payoutStatus === 'approved' && (
              <Button
                size="sm"
                variant="secondary"
                isSubmitting={isBusy}
                leftIcon={<Banknote className="h-3.5 w-3.5" />}
                onClick={() => {
                  setBankReferenceNo('');
                  setAdminNote('');
                  setPayModalTarget(row);
                }}
              >
                {t('adminCommerceFinance.markPaidCta')}
              </Button>
            )}
            {(row.payoutStatus === 'accrued' ||
              row.payoutStatus === 'pending' ||
              row.payoutStatus === 'approved') && (
              <Button
                size="sm"
                variant="outline"
                disabled={isBusy}
                leftIcon={<XCircle className="h-3.5 w-3.5" />}
                onClick={() => setCancelTarget(row)}
              >
                {t('common.cancel')}
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-4">
      <Card padding="sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Select
            aria-label={t('common.filter')}
            options={[
              { value: 'all', label: t('common.all') },
              { value: 'accrued', label: 'accrued' },
              { value: 'pending', label: 'pending' },
              { value: 'approved', label: 'approved' },
              { value: 'paid', label: 'paid' },
              { value: 'cancelled', label: 'cancelled' },
            ]}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            containerClassName="min-w-[170px]"
          />

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              loading={loading}
              onClick={() => void loadAccruals(false, null)}
            >
              {t('common.refresh')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={items.length === 0}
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
        isEmpty={items.length === 0}
        skeletonVariant="table"
        emptyTitle={t('adminCommerceFinance.emptyPayoutsTitle')}
        emptyDescription={t('adminCommerceFinance.emptyPayoutsDesc')}
        onRetry={() => void loadAccruals(false, null)}
      >
        <DataTable
          columns={columns}
          data={items}
          getRowKey={(row) => row.id}
          hasMore={hasMore}
          isLoadingMore={loadingMore}
          onLoadMore={() => void loadAccruals(true, cursor)}
        />
      </DataStateBoundary>

      <PayoutMarkPaidModal
        target={payModalTarget}
        submitting={Boolean(mutatingId)}
        bankReferenceNo={bankReferenceNo}
        adminNote={adminNote}
        onBankRefChange={setBankReferenceNo}
        onAdminNoteChange={setAdminNote}
        onClose={() => setPayModalTarget(null)}
        onConfirm={() => void handleMarkPaid()}
      />

      <ConfirmModal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={() => handleConfirmCancel()}
        title={t('adminCommerceFinance.cancelPayoutTitle')}
        description={t('adminCommerceFinance.cancelPayoutDesc')}
        confirmLabel={t('adminCommerceFinance.confirmCancelPayoutCta')}
        isSubmitting={Boolean(mutatingId)}
      />
    </div>
  );
}
