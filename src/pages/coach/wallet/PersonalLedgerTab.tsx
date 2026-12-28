// FILE: src/pages/coach/wallet/PersonalLedgerTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Check, Pencil, Plus, Trash2, WalletCards } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  DataStateBoundary,
  DataTable,
  Select,
  toast,
  type ColumnDef,
} from '@/components/ui';
import { useUserNamesMap } from '@/lib/hooks/useUserNamesMap';
import {
  coachFinanceService,
  computePersonalLedgerSummary,
} from '@/lib/services/coach-finance.service';
import { discoveryService } from '@/lib/services/discovery.service';
import { resolveUserLabel } from '@/lib/services/user-directory.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  LEDGER_PAYMENT_METHODS,
  LEDGER_STATUSES,
  type LedgerStatus,
} from '@/lib/types/constants';
import type { ProviderClientLedgerDoc } from '@/lib/types/domains/commerce';
import type { StudentProviderLinkDoc } from '@/lib/types/domains/identity';
import { LedgerEntryModal } from './LedgerEntryModal';

export interface PersonalLedgerTabProps {
  providerId: string;
  fixedStudentId?: string;
}

export function PersonalLedgerTab({
  providerId,
  fixedStudentId,
}: PersonalLedgerTabProps) {
  const { t, formatCurrency, formatNumber } = useI18nStore();

  const [entries, setEntries] = useState<ProviderClientLedgerDoc[]>([]);
  const [studentLinks, setStudentLinks] = useState<StudentProviderLinkDoc[]>([]);
  const [cursor, setCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(
    null
  );
  const [hasMore, setHasMore] = useState(false);
  const [statusFilter, setStatusFilter] = useState<LedgerStatus | 'all'>('all');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] =
    useState<ProviderClientLedgerDoc | null>(null);
  const [deleteTarget, setDeleteTarget] =
    useState<ProviderClientLedgerDoc | null>(null);
  const [isMutating, setIsMutating] = useState(false);

  const loadLedger = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ledgerPage, linksPage] = await Promise.all([
        coachFinanceService.listCoachLedgerPaginated({
          providerId,
          studentId: fixedStudentId,
          status: statusFilter,
          limit: 25,
        }),
        discoveryService.listCoachIncomingRequestsPaginated(providerId, 'all', 30),
      ]);
      setEntries(ledgerPage.items);
      setCursor(ledgerPage.lastCursor);
      setHasMore(ledgerPage.hasMore);
      setStudentLinks(linksPage.items);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [providerId, fixedStudentId, statusFilter]);

  useEffect(() => {
    void loadLedger();
  }, [loadLedger]);

  const handleLoadMore = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const next = await coachFinanceService.listCoachLedgerPaginated({
        providerId,
        studentId: fixedStudentId,
        status: statusFilter,
        limit: 25,
        cursor,
      });
      setEntries((prev) => [...prev, ...next.items]);
      setCursor(next.lastCursor);
      setHasMore(next.hasMore);
    } finally {
      setLoadingMore(false);
    }
  };

  const handleMarkPaid = async (entry: ProviderClientLedgerDoc) => {
    setIsMutating(true);
    try {
      await coachFinanceService.markLedgerEntryPaid(
        entry,
        entry.paymentMethod ?? LEDGER_PAYMENT_METHODS.IBAN
      );
      toast.success(t('coachWallet.markedPaidToast'));
      await loadLedger();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsMutating(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsMutating(true);
    try {
      await coachFinanceService.softDeleteLedgerEntry(deleteTarget.id);
      toast.success(t('coachWallet.ledgerDeletedToast'));
      setDeleteTarget(null);
      await loadLedger();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsMutating(false);
    }
  };

  const studentNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of studentLinks) {
      if (l.studentSnapshot?.fullName) {
        map.set(l.studentId, l.studentSnapshot.fullName);
      }
    }
    return map;
  }, [studentLinks]);

  const resolvedUserNamesMap = useUserNamesMap(
    entries
      .map((e) => e.studentId)
      .filter((id) => !studentNameMap.has(id))
  );

  const summary = useMemo(() => computePersonalLedgerSummary(entries), [entries]);

  const columns: ColumnDef<ProviderClientLedgerDoc>[] = [
    {
      key: 'title',
      label: t('coachWallet.colLedgerTitle'),
      render: (row) => (
        <div>
          <div className="font-semibold text-[var(--text-primary)]">{row.title}</div>
          {!fixedStudentId && (
            <div className="text-xs text-[var(--text-muted)]">
              {studentNameMap.get(row.studentId) ??
                resolveUserLabel(row.studentId, resolvedUserNamesMap, 'Öğrenci')}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'agreedAmount',
      label: t('coachWallet.colAgreedPaid'),
      align: 'right',
      render: (row) => {
        const remaining = Math.max(0, row.agreedAmount - row.paidAmount);
        return (
          <div className="font-mono text-xs tabular-nums">
            <div className="font-semibold text-[var(--text-primary)]">
              {formatCurrency(row.paidAmount)} / {formatCurrency(row.agreedAmount)}
            </div>
            {remaining > 0 && (
              <div className="text-[var(--status-warning)]">
                {t('coachWallet.remainingPrefix')}: {formatCurrency(remaining)}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'dueDate',
      label: t('coachWallet.colDueDate'),
      render: (row) => (
        <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
          {row.dueDate}
        </span>
      ),
    },
    {
      key: 'status',
      label: t('coachWallet.colStatus'),
      render: (row) => {
        const tone =
          row.status === LEDGER_STATUSES.PAID
            ? 'success'
            : row.status === LEDGER_STATUSES.OVERDUE
              ? 'danger'
              : row.status === LEDGER_STATUSES.PARTIAL
                ? 'warning'
                : 'neutral';
        return <Badge tone={tone}>{row.status}</Badge>;
      },
    },
    {
      key: 'actions',
      label: t('coachWallet.colActions'),
      align: 'right',
      render: (row) => (
        <div className="flex items-center justify-end gap-1.5">
          {row.status !== LEDGER_STATUSES.PAID && (
            <Button
              variant="secondary"
              size="sm"
              disabled={isMutating}
              onClick={() => void handleMarkPaid(row)}
              title={t('coachWallet.markPaidCta')}
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setEditingEntry(row);
              setModalOpen(true);
            }}
            title={t('common.edit')}
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={() => setDeleteTarget(row)}
            title={t('common.delete')}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-4 py-3 text-xs text-[var(--text-secondary)] flex items-center justify-between gap-3">
        <span className="flex items-center gap-2">
          <WalletCards className="h-4 w-4 text-[var(--accent-primary)] shrink-0" />
          {t('coachWallet.personalLedgerPrivacyNotice')}
        </span>
        <Badge tone="neutral">{t('coachWallet.privateLedgerBadge')}</Badge>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="text-xs text-[var(--text-muted)]">
            {t('coachWallet.kpiTotalAgreed')}
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[var(--text-primary)]">
            {formatCurrency(summary.totalAgreedAmount)}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--text-muted)]">
            {t('coachWallet.kpiTotalCollected')}
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[var(--status-success)]">
            {formatCurrency(summary.totalCollectedAmount)}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--text-muted)]">
            {t('coachWallet.kpiRemainingReceivable')}
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[var(--accent-primary)]">
            {formatCurrency(summary.totalRemainingReceivable)}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--text-muted)]">
            {t('coachWallet.kpiOverdue')}
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[var(--status-danger)]">
            {formatCurrency(summary.overdueAmount)} ({formatNumber(summary.overdueCount)})
          </div>
        </Card>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <Select
          label={t('coachWallet.filterLedgerStatusLabel')}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as LedgerStatus | 'all')}
          options={[
            { value: 'all', label: t('coachWallet.statusAll') },
            { value: LEDGER_STATUSES.UPCOMING, label: t('coachWallet.statusUpcoming') },
            { value: LEDGER_STATUSES.PARTIAL, label: t('coachWallet.statusPartial') },
            { value: LEDGER_STATUSES.PAID, label: t('coachWallet.statusPaid') },
            { value: LEDGER_STATUSES.OVERDUE, label: t('coachWallet.statusOverdue') },
          ]}
        />
        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            setEditingEntry(null);
            setModalOpen(true);
          }}
        >
          <Plus className="h-4 w-4 mr-1" aria-hidden="true" />
          {t('coachWallet.newLedgerEntryCta')}
        </Button>
      </div>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={entries.length === 0}
        emptyTitle={t('coachWallet.emptyLedgerTitle')}
        emptyDescription={t('coachWallet.emptyLedgerDesc')}
        onRetry={() => void loadLedger()}
      >
        <DataTable
          data={entries}
          columns={columns}
          getRowKey={(row) => row.id}
        />
        {hasMore && (
          <div className="mt-4 flex justify-center">
            <Button
              variant="outline"
              size="sm"
              isSubmitting={loadingMore}
              onClick={() => void handleLoadMore()}
            >
              {t('coachWallet.loadMoreCta')}
            </Button>
          </div>
        )}
      </DataStateBoundary>

      <LedgerEntryModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingEntry(null);
        }}
        providerId={providerId}
        editingEntry={editingEntry}
        studentLinks={studentLinks}
        fixedStudentId={fixedStudentId}
        onSaved={loadLedger}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!isMutating) setDeleteTarget(null);
        }}
        onConfirm={handleConfirmDelete}
        title={t('coachWallet.confirmDeleteLedgerTitle')}
        description={t('coachWallet.confirmDeleteLedgerDesc', {
          title: deleteTarget?.title ?? '',
        })}
        tone="danger"
        isSubmitting={isMutating}
      />
    </div>
  );
}
