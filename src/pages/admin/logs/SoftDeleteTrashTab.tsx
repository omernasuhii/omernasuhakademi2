// FILE: src/pages/admin/logs/SoftDeleteTrashTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { RotateCcw, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  ConfirmModal,
  DataStateBoundary,
  DataTable,
  Select,
  toast,
  type ColumnDef,
} from '@/components/ui';
import { useUserNamesMap } from '@/lib/hooks/useUserNamesMap';
import {
  auditErrorTrashService,
  resolveUserLabel,
  TRASH_RESTORABLE_COLLECTIONS,
  type TrashRecordSummary,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { RootCollectionName } from '@/lib/types/schema';
import { formatCollectionLabel } from '@/lib/utils/display-labels';

interface SoftDeleteTrashTabProps {
  onDataChanged: () => Promise<void>;
}

function formatTs(ts: TrashRecordSummary['deletedAt']): string {
  if (!ts || typeof ts.toDate !== 'function') return '—';
  return ts.toDate().toLocaleString('tr-TR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

export function SoftDeleteTrashTab({ onDataChanged }: SoftDeleteTrashTabProps) {
  const { t } = useI18nStore();
  const [selectedCollection, setSelectedCollection] =
    useState<RootCollectionName>('users');
  const [items, setItems] = useState<TrashRecordSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown | null>(null);
  const [cursor, setCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(
    null
  );
  const [hasMore, setHasMore] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<TrashRecordSummary | null>(
    null
  );
  const [restoring, setRestoring] = useState(false);

  const deletedByUids = useMemo(() => items.map((r) => r.deletedBy), [items]);
  const actorNamesMap = useUserNamesMap(deletedByUids);

  const loadTrash = useCallback(
    async (
      nextCursor: QueryDocumentSnapshot<DocumentData> | null,
      append: boolean
    ) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await auditErrorTrashService.listSoftDeletedDocs(
          selectedCollection,
          { cursor: nextCursor, limit: 25 }
        );
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setCursor(res.lastCursor);
        setHasMore(res.hasMore);
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [selectedCollection]
  );

  useEffect(() => {
    void loadTrash(null, false);
  }, [loadTrash]);

  const handleConfirmRestore = async () => {
    if (!restoreTarget) return;
    setRestoring(true);
    try {
      await auditErrorTrashService.restoreSoftDeletedDoc(
        restoreTarget.collectionName,
        restoreTarget.id
      );
      toast.success(
        t('adminLogs.restoreSuccessToast', { name: restoreTarget.displayName })
      );
      setRestoreTarget(null);
      await loadTrash(null, false);
      await onDataChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.unknown_error'));
    } finally {
      setRestoring(false);
    }
  };

  const columns: ColumnDef<TrashRecordSummary>[] = [
    {
      key: 'displayName',
      label: t('adminLogs.colTrashRecord'),
      render: (row) => (
        <div>
          <div className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
            {row.displayName}
          </div>
          <div className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {row.subtitle}
          </div>
        </div>
      ),
    },
    {
      key: 'deletedAt',
      label: t('adminLogs.colDeletedAt'),
      render: (row) => (
        <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          {row.hasFullAuditFields
            ? formatTs(row.deletedAt)
            : formatTs(row.updatedAt)}
        </span>
      ),
    },
    {
      key: 'deletedBy',
      label: t('adminLogs.colDeletedBy'),
      render: (row) =>
        row.hasFullAuditFields ? (
          <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-primary)]">
            {resolveUserLabel(row.deletedBy, actorNamesMap)}
          </span>
        ) : (
          <Badge tone="neutral" size="sm">
            {t('adminLogs.flagOnlyBadge')}
          </Badge>
        ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <Button
          variant="primary"
          size="sm"
          onClick={() => setRestoreTarget(row)}
          leftIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          {t('common.restore')}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div className="w-full max-w-sm">
          <Select
            label={t('adminLogs.trashCollectionSelectLabel')}
            value={selectedCollection}
            onChange={(e) =>
              setSelectedCollection(e.target.value as RootCollectionName)
            }
            options={TRASH_RESTORABLE_COLLECTIONS.map((meta) => ({
              value: meta.collectionName,
              label: t(meta.labelKey),
            }))}
          />
        </div>
        <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          {t('adminLogs.noHardDeletePolicyNote')}
        </p>
      </div>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={items.length === 0}
        emptyIcon={<Trash2 className="h-8 w-8" aria-hidden="true" />}
        emptyTitle={t('adminLogs.trashEmptyTitle')}
        emptyDescription={t('adminLogs.trashEmptyDesc')}
        onRetry={() => void loadTrash(null, false)}
      >
        <DataTable<TrashRecordSummary>
          columns={columns}
          data={items}
          getRowKey={(row) => row.id}
          hasMore={hasMore}
          isLoadingMore={loadingMore}
          onLoadMore={() => {
            if (cursor) void loadTrash(cursor, true);
          }}
        />
      </DataStateBoundary>

      <ConfirmModal
        open={Boolean(restoreTarget)}
        onClose={() => setRestoreTarget(null)}
        onConfirm={handleConfirmRestore}
        title={t('adminLogs.restoreConfirmTitle')}
        description={t('adminLogs.restoreConfirmDesc', {
          name: restoreTarget?.displayName ?? '',
          collection: formatCollectionLabel(restoreTarget?.collectionName),
        })}
        confirmLabel={t('common.restore')}
        tone="primary"
        isSubmitting={restoring}
      />
    </div>
  );
}
