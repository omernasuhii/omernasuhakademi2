// FILE: src/pages/library/LibraryCatalogBorrowsView.tsx
import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertOctagon,
  BookMarked,
  CheckCircle2,
  Plus,
  QrCode,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  DataTable,
  Input,
  Modal,
  UserSelectField,
  type ColumnDef,
} from '@/components/ui';
import { useUserNamesMap } from '@/lib/hooks/useUserNamesMap';
import { useLibraryContext } from '@/components/library/LibraryContextGuard';
import { libraryAdminService } from '@/lib/services/library-admin.service';
import { resolveUserLabel } from '@/lib/services/user-directory.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { toast } from '@/lib/stores/toast.store';
import type {
  LibraryBorrowDoc,
  ResourceCatalogDoc,
} from '@/lib/types/domains/library';
import { getTodayIsoDate } from '@/lib/utils/library-layout';

export type LibraryCatalogBorrowsMode =
  | 'catalog'
  | 'borrows'
  | 'overdue'
  | 'barcodes';

export interface LibraryCatalogBorrowsViewProps {
  mode: LibraryCatalogBorrowsMode;
}

export const LibraryCatalogBorrowsView: React.FC<
  LibraryCatalogBorrowsViewProps
> = ({ mode }) => {
  const { t } = useI18nStore();
  const { orgId } = useLibraryContext();

  const [resources, setResources] = useState<ResourceCatalogDoc[]>([]);
  const [borrows, setBorrows] = useState<LibraryBorrowDoc[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [search, setSearch] = useState<string>('');

  const [issueModalOpen, setIssueModalOpen] = useState<boolean>(false);
  const [resourceId, setResourceId] = useState<string>('');
  const [barcode, setBarcode] = useState<string>('');
  const [studentId, setStudentId] = useState<string>('');
  const [dueDate, setDueDate] = useState<string>(getTodayIsoDate());

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [resList, borrowPage] = await Promise.all([
        libraryAdminService.listCatalogResources(),
        libraryAdminService.listLibraryBorrowsPaginated(orgId, {
          status: mode === 'overdue' ? 'overdue' : 'all',
          search,
          limit: 50,
        }),
      ]);
      setResources(resList);
      setBorrows(borrowPage.items);
      if (!resourceId && resList.length > 0) {
        setResourceId(resList[0].id);
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [mode, orgId, resourceId, search]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const resourceTitleMap = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const r of resources) {
      map.set(r.id, r.title);
    }
    return map;
  }, [resources]);

  const studentNamesMap = useUserNamesMap(
    borrows.map((b) => b.studentId),
    { orgId }
  );

  const handleIssueBorrow = async (): Promise<void> => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await libraryAdminService.createLibraryBorrow(orgId, {
        resourceId,
        barcode,
        studentId,
        dueDate,
      });
      toast.success(t('libraryAdmin.borrows.issuedToast'));
      setIssueModalOpen(false);
      setBarcode('');
      setStudentId('');
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleReturnBorrow = async (row: LibraryBorrowDoc): Promise<void> => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await libraryAdminService.returnLibraryBorrow(
        orgId,
        row.id,
        row.lateFeeAmount ?? 0
      );
      toast.success(t('libraryAdmin.borrows.returnedToast'));
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkOverdue = async (row: LibraryBorrowDoc): Promise<void> => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await libraryAdminService.markBorrowOverdue(
        orgId,
        row.id,
        Math.max(25, Number(row.lateFeeAmount) || 25)
      );
      toast.warning(t('libraryAdmin.borrows.markedOverdueToast'));
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  const catalogColumns: ColumnDef<ResourceCatalogDoc>[] = [
    {
      key: 'title',
      label: t('libraryAdmin.borrows.colBookTitle'),
      render: (row) => (
        <div>
          <div className="font-medium text-[var(--text-primary)]">
            {row.title}
          </div>
          <div className="font-mono text-[11px] text-[var(--text-muted)]">
            ISBN: {row.isbn || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'type',
      label: t('libraryAdmin.borrows.colType'),
      render: (row) => <Badge tone="info">{row.resourceType}</Badge>,
    },
    {
      key: 'barcodeTag',
      label: t('libraryAdmin.borrows.colBarcode'),
      render: (row) => (
        <span className="inline-flex items-center gap-1 font-mono text-xs text-[var(--text-primary)]">
          <QrCode className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
          LIB-{row.id.slice(0, 8).toUpperCase()}
        </span>
      ),
    },
  ];

  const borrowColumns: ColumnDef<LibraryBorrowDoc>[] = [
    {
      key: 'barcode',
      label: t('libraryAdmin.borrows.colBarcode'),
      render: (row) => (
        <span className="font-mono text-xs font-semibold text-[var(--accent-primary)]">
          {row.barcode}
        </span>
      ),
    },
    {
      key: 'resource',
      label: t('libraryAdmin.borrows.colBookTitle'),
      render: (row) => resourceTitleMap.get(row.resourceId) ?? row.resourceId,
    },
    {
      key: 'studentId',
      label: t('libraryAdmin.reservations.colStudent'),
      render: (row) => (
        <span className="text-xs font-medium text-[var(--text-primary)]">
          {resolveUserLabel(row.studentId, studentNamesMap, 'Öğrenci')}
        </span>
      ),
    },
    {
      key: 'dueDate',
      label: t('libraryAdmin.borrows.colDueDate'),
      render: (row) => <span className="font-mono text-xs">{row.dueDate}</span>,
    },
    {
      key: 'status',
      label: t('common.status'),
      render: (row) => (
        <Badge
          tone={
            row.status === 'returned'
              ? 'success'
              : row.status === 'overdue'
                ? 'danger'
                : 'info'
          }
        >
          {row.status}
          {row.lateFeeAmount > 0 ? ` (${row.lateFeeAmount} ₺)` : ''}
        </Badge>
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <div className="flex justify-end gap-1.5">
          {row.status !== 'returned' && (
            <Button
              size="sm"
              variant="primary"
              disabled={submitting}
              onClick={() => void handleReturnBorrow(row)}
              leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
            >
              {t('libraryAdmin.borrows.returnCta')}
            </Button>
          )}
          {row.status === 'borrowed' && (
            <Button
              size="sm"
              variant="outline"
              disabled={submitting}
              onClick={() => void handleMarkOverdue(row)}
              leftIcon={<AlertOctagon className="h-3.5 w-3.5" />}
            >
              {t('libraryAdmin.borrows.overdueCta')}
            </Button>
          )}
        </div>
      ),
    },
  ];

  const isCatalogMode = mode === 'catalog' || mode === 'barcodes';

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-end justify-between gap-3 border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div className="w-full sm:w-72">
          <Input
            label={t('common.search')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('libraryAdmin.borrows.searchPlaceholder')}
          />
        </div>
        {!isCatalogMode && (
          <Button
            size="sm"
            variant="primary"
            onClick={() => setIssueModalOpen(true)}
            leftIcon={<Plus className="h-4 w-4" />}
          >
            {t('libraryAdmin.borrows.issueNewCta')}
          </Button>
        )}
      </Card>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={false}
        onRetry={() => void loadData()}
      >
        {isCatalogMode ? (
          <DataTable
            columns={catalogColumns}
            data={resources.filter(
              (r) =>
                !search.trim() ||
                r.title.toLocaleLowerCase('tr').includes(search.toLocaleLowerCase('tr')) ||
                (r.isbn ?? '').includes(search)
            )}
            getRowKey={(row) => row.id}
            emptyTitle={t('libraryAdmin.borrows.emptyCatalogTitle')}
            emptyDescription={t('libraryAdmin.borrows.emptyCatalogDesc')}
          />
        ) : (
          <DataTable
            columns={borrowColumns}
            data={borrows}
            getRowKey={(row) => row.id}
            emptyTitle={t('libraryAdmin.borrows.emptyBorrowsTitle')}
            emptyDescription={t('libraryAdmin.borrows.emptyBorrowsDesc')}
          />
        )}
      </DataStateBoundary>

      <Modal
        open={issueModalOpen}
        onClose={() => !submitting && setIssueModalOpen(false)}
        title={t('libraryAdmin.borrows.issueModalTitle')}
        footer={
          <>
            <Button
              variant="outline"
              disabled={submitting}
              onClick={() => setIssueModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              isSubmitting={submitting}
              onClick={() => void handleIssueBorrow()}
              leftIcon={<BookMarked className="h-4 w-4" />}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-primary)]">
              {t('libraryAdmin.borrows.colBookTitle')}
            </label>
            <select
              value={resourceId}
              onChange={(e) => setResourceId(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
            >
              {resources.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
            </select>
          </div>
          <Input
            label={t('libraryAdmin.borrows.colBarcode')}
            value={barcode}
            onChange={(e) => setBarcode(e.target.value)}
            placeholder="LIB-2026-001"
          />
          <UserSelectField
            label={t('libraryAdmin.reservations.manualStudentUidLabel')}
            value={studentId}
            onChange={setStudentId}
            orgId={orgId}
            roleFilter="student"
            placeholder="Öğrenci seçin..."
          />
          <Input
            type="date"
            label={t('libraryAdmin.borrows.colDueDate')}
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
};
