// FILE: src/pages/admin/ai-rag/AiSyncQueueTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { PlayCircle, RefreshCw, RotateCcw } from 'lucide-react';
import {
  Badge,
  Button,
  DataTable,
  Drawer,
  ErrorState,
  Select,
  SkeletonLoader,
  toast,
  type BadgeTone,
  type ColumnDef,
} from '@/components/ui';
import {
  aiRagAdminService,
  INDEXABLE_RAG_COLLECTIONS,
} from '@/lib/services/ai-rag-admin.service';
import {
  callRetryAiSyncQueueItem,
  callRunAiSyncQueueNow,
} from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { AiSyncQueueDoc } from '@/lib/types/domains/ai-crm-media';
import type { FirestoreTimestamp } from '@/lib/types/primitives';
import {
  formatCollectionLabel,
  formatStatusLabel,
} from '@/lib/utils/display-labels';

interface AiSyncQueueTabProps {
  onQueueProcessed?: () => void;
}

const STATUS_TONE: Record<string, BadgeTone> = {
  pending: 'warning',
  processing: 'info',
  completed: 'success',
  failed: 'danger',
};

function formatTs(ts: FirestoreTimestamp | null | undefined): string {
  if (!ts) return '—';
  const date =
    typeof (ts as { toDate?: () => Date }).toDate === 'function'
      ? (ts as { toDate: () => Date }).toDate()
      : new Date(String(ts));
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('tr-TR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);
}

export function AiSyncQueueTab({ onQueueProcessed }: AiSyncQueueTabProps) {
  const { t } = useI18nStore();

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [collectionFilter, setCollectionFilter] = useState<string>('all');
  const [rows, setRows] = useState<AiSyncQueueDoc[]>([]);
  const [lastCursor, setLastCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);

  const [isRunningBatch, setIsRunningBatch] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [selectedRow, setSelectedRow] = useState<AiSyncQueueDoc | null>(null);

  const loadFirstPage = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const page = await aiRagAdminService.listAiSyncQueuePaginated({
        status: statusFilter,
        sourceCollection: collectionFilter,
        limit: 20,
      });
      setRows(page.items);
      setLastCursor(page.lastCursor);
      setHasMore(page.hasMore);
    } catch (err) {
      setLoadError(err);
    } finally {
      setIsLoading(false);
    }
  }, [collectionFilter, statusFilter]);

  useEffect(() => {
    void loadFirstPage();
  }, [loadFirstPage]);

  const handleLoadMore = async () => {
    if (!hasMore || !lastCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const page = await aiRagAdminService.listAiSyncQueuePaginated({
        status: statusFilter,
        sourceCollection: collectionFilter,
        limit: 20,
        cursor: lastCursor,
      });
      setRows((prev) => [...prev, ...page.items]);
      setLastCursor(page.lastCursor);
      setHasMore(page.hasMore);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('adminAiRag.loadMoreError')
      );
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleRunQueueNow = async () => {
    setIsRunningBatch(true);
    try {
      const summary = await callRunAiSyncQueueNow({ maxBatch: 25 });
      toast.success(
        `Kuyruk işlendi: ${summary.completed} tamamlandı, ${summary.failed} hatalı, ${summary.chunksWritten} yeni RAG parçası yazıldı.`
      );
      await loadFirstPage();
      onQueueProcessed?.();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('adminAiRag.runQueueError')
      );
    } finally {
      setIsRunningBatch(false);
    }
  };

  const handleRetryItem = useCallback(
    async (queueId: string) => {
      setRetryingId(queueId);
      try {
        await callRetryAiSyncQueueItem(queueId);
        toast.success(t('adminAiRag.retrySuccess'));
        await loadFirstPage();
        onQueueProcessed?.();
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : t('adminAiRag.retryError')
        );
      } finally {
        setRetryingId(null);
      }
    },
    [loadFirstPage, onQueueProcessed, t]
  );

  const columns: readonly ColumnDef<AiSyncQueueDoc>[] = useMemo(
    () => [
      {
        key: 'source',
        label: t('adminAiRag.colSource'),
        render: (row) => (
          <div>
            <p className="font-medium text-[var(--text-primary)]">
              {formatCollectionLabel(row.sourceCollection)}
            </p>
            <p className="font-mono text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {row.sourceDocId}
            </p>
          </div>
        ),
      },
      {
        key: 'eventType',
        label: t('adminAiRag.colEventType'),
        render: (row) => (
          <Badge tone="neutral">{formatStatusLabel(row.eventType)}</Badge>
        ),
      },
      {
        key: 'status',
        label: t('adminAiRag.colStatus'),
        render: (row) => (
          <Badge dot tone={STATUS_TONE[row.status] ?? 'neutral'}>
            {formatStatusLabel(row.status)}
          </Badge>
        ),
      },
      {
        key: 'retryCount',
        label: t('adminAiRag.colRetryCount'),
        align: 'center',
        render: (row) => (
          <span className="font-mono text-[length:var(--text-xs)]">
            {row.retryCount}
          </span>
        ),
      },
      {
        key: 'createdAt',
        label: t('adminAiRag.colCreatedAt'),
        render: (row) => (
          <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            {formatTs(row.createdAt)}
          </span>
        ),
      },
      {
        key: 'actions',
        label: '',
        align: 'right',
        render: (row) =>
          row.status === 'failed' ? (
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              loading={retryingId === row.id}
              onClick={(e) => {
                e.stopPropagation();
                void handleRetryItem(row.id);
              }}
            >
              {t('common.retry')}
            </Button>
          ) : null,
      },
    ],
    [handleRetryItem, retryingId, t]
  );

  if (isLoading) {
    return <SkeletonLoader variant="table" count={5} />;
  }

  if (loadError) {
    return (
      <ErrorState error={loadError} onRetry={() => void loadFirstPage()} />
    );
  }

  const lastErrorText =
    selectedRow &&
    selectedRow.payload &&
    typeof selectedRow.payload.lastError === 'string'
      ? selectedRow.payload.lastError
      : null;

  return (
    <div className="space-y-4">
      <DataTable
        columns={columns}
        data={rows}
        getRowKey={(row) => row.id}
        onRowClick={(row) => setSelectedRow(row)}
        hasMore={hasMore}
        isLoadingMore={isLoadingMore}
        onLoadMore={() => void handleLoadMore()}
        emptyTitle={t('adminAiRag.queueEmptyTitle')}
        emptyDescription={t('adminAiRag.queueEmptyDesc')}
        toolbar={
          <div className="flex flex-wrap items-end justify-between gap-3 w-full">
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-44">
                <Select
                  label={t('adminAiRag.filterStatus')}
                  options={[
                    { value: 'all', label: t('adminAiRag.statusAll') },
                    { value: 'pending', label: formatStatusLabel('pending') },
                    { value: 'processing', label: formatStatusLabel('processing') },
                    { value: 'completed', label: formatStatusLabel('completed') },
                    { value: 'failed', label: formatStatusLabel('failed') },
                  ]}
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                />
              </div>
              <div className="w-56">
                <Select
                  label={t('adminAiRag.filterCollection')}
                  options={[
                    { value: 'all', label: t('adminAiRag.allCollections') },
                    ...INDEXABLE_RAG_COLLECTIONS.map((col) => ({
                      value: col,
                      label: formatCollectionLabel(col),
                    })),
                  ]}
                  value={collectionFilter}
                  onChange={(e) => setCollectionFilter(e.target.value)}
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                leftIcon={<RefreshCw className="h-4 w-4" />}
                onClick={() => void loadFirstPage()}
              >
                {t('common.refresh')}
              </Button>
              <Button
                variant="primary"
                leftIcon={<PlayCircle className="h-4 w-4" />}
                loading={isRunningBatch}
                onClick={() => void handleRunQueueNow()}
              >
                {t('adminAiRag.runQueueNowCta')}
              </Button>
            </div>
          </div>
        }
      />

      <Drawer
        open={Boolean(selectedRow)}
        onClose={() => setSelectedRow(null)}
        widthClassName="max-w-lg"
        title={
          selectedRow
            ? `${formatCollectionLabel(selectedRow.sourceCollection)} / ${selectedRow.sourceDocId}`
            : ''
        }
        description={selectedRow?.id}
      >
        {selectedRow && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge dot tone={STATUS_TONE[selectedRow.status] ?? 'neutral'}>
                {formatStatusLabel(selectedRow.status)}
              </Badge>
              <Badge tone="neutral">
                {formatStatusLabel(selectedRow.eventType)}
              </Badge>
              <Badge tone="info">Deneme: {selectedRow.retryCount}</Badge>
            </div>

            {lastErrorText && (
              <div className="p-3 rounded-[var(--radius-md)] bg-[var(--status-danger-soft)] border border-[var(--status-danger)]/30 text-[length:var(--text-xs)] text-[var(--status-danger)]">
                <p className="font-semibold mb-1">{t('adminAiRag.lastErrorLabel')}</p>
                <p className="break-words">{lastErrorText}</p>
              </div>
            )}

            <div className="space-y-1.5">
              <p className="text-[length:var(--text-xs)] font-semibold uppercase text-[var(--text-muted)]">
                Payload
              </p>
              <pre className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-[length:var(--text-xs)] text-[var(--text-primary)] overflow-x-auto">
                {JSON.stringify(selectedRow.payload ?? {}, null, 2)}
              </pre>
            </div>

            <div className="text-[length:var(--text-xs)] text-[var(--text-muted)] space-y-1">
              <p>Oluşturulma: {formatTs(selectedRow.createdAt)}</p>
              <p>İşlenme: {formatTs(selectedRow.processedAt)}</p>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
