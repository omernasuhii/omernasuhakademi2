// FILE: src/pages/admin/ai-rag/RagKnowledgeBaseTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Database, Eye, RefreshCw, Search } from 'lucide-react';
import {
  Badge,
  Button,
  ConfirmModal,
  DataTable,
  Drawer,
  ErrorState,
  Input,
  Modal,
  Select,
  SkeletonLoader,
  toast,
  type ColumnDef,
} from '@/components/ui';
import {
  aiRagAdminService,
  INDEXABLE_RAG_COLLECTIONS,
} from '@/lib/services/ai-rag-admin.service';
import {
  callEnqueueManualRagReindex,
  type IndexableRagCollection,
} from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { AiKnowledgeIndexDoc } from '@/lib/types/domains/ai-crm-media';
import type { FirestoreTimestamp } from '@/lib/types/primitives';
import {
  formatCollectionLabel,
  formatRoleLabel,
  formatStatusLabel,
} from '@/lib/utils/display-labels';

interface RagKnowledgeBaseTabProps {
  onReindexEnqueued?: () => void;
}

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

const VISIBILITY_TONE: Record<string, 'success' | 'info' | 'warning' | 'neutral'> = {
  public_global: 'success',
  org_internal: 'info',
  student_private: 'warning',
  role_restricted: 'neutral',
};

export function RagKnowledgeBaseTab({
  onReindexEnqueued,
}: RagKnowledgeBaseTabProps) {
  const { t } = useI18nStore();

  const [collectionFilter, setCollectionFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [rows, setRows] = useState<AiKnowledgeIndexDoc[]>([]);
  const [lastCursor, setLastCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);

  const [selectedDoc, setSelectedDoc] = useState<AiKnowledgeIndexDoc | null>(
    null
  );
  const [isReindexModalOpen, setIsReindexModalOpen] = useState(false);
  const [isReindexConfirmOpen, setIsReindexConfirmOpen] = useState(false);
  const [reindexCollection, setReindexCollection] =
    useState<IndexableRagCollection>('curriculum_topics');
  const [reindexLimit, setReindexLimit] = useState<string>('50');
  const [isEnqueuing, setIsEnqueuing] = useState(false);

  const collectionOptions = useMemo(
    () => [
      { value: 'all', label: t('adminAiRag.allCollections') },
      ...INDEXABLE_RAG_COLLECTIONS.map((col) => ({
        value: col,
        label: formatCollectionLabel(col),
      })),
    ],
    [t]
  );

  const loadFirstPage = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const page = await aiRagAdminService.listRagKnowledgePaginated({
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
  }, [collectionFilter]);

  useEffect(() => {
    void loadFirstPage();
  }, [loadFirstPage]);

  const handleLoadMore = async () => {
    if (!hasMore || !lastCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const page = await aiRagAdminService.listRagKnowledgePaginated({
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

  const handleConfirmReindex = async () => {
    setIsEnqueuing(true);
    try {
      const result = await callEnqueueManualRagReindex({
        sourceCollection: reindexCollection,
        limit: Number(reindexLimit) || 50,
      });
      setIsReindexConfirmOpen(false);
      setIsReindexModalOpen(false);
      toast.success(
        `${result.sourceCollection} için ${result.enqueuedCount} kayıt RAG kuyruğuna eklendi.`
      );
      onReindexEnqueued?.();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('adminAiRag.reindexError')
      );
    } finally {
      setIsEnqueuing(false);
    }
  };

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (item) =>
        item.sourceDocId.toLowerCase().includes(q) ||
        item.sourceCollection.toLowerCase().includes(q) ||
        item.structuredSummary.toLowerCase().includes(q) ||
        item.contentHash.toLowerCase().includes(q)
    );
  }, [rows, searchTerm]);

  const columns: readonly ColumnDef<AiKnowledgeIndexDoc>[] = useMemo(
    () => [
      {
        key: 'source',
        label: t('adminAiRag.colSource'),
        render: (row) => (
          <div className="min-w-0">
            <p className="font-medium text-[var(--text-primary)] truncate">
              {formatCollectionLabel(row.sourceCollection)}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] font-mono truncate">
              {row.sourceDocId} (parça #{row.chunkIndex})
            </p>
          </div>
        ),
      },
      {
        key: 'visibility',
        label: t('adminAiRag.colVisibility'),
        render: (row) => (
          <Badge tone={VISIBILITY_TONE[row.visibilityScope] ?? 'neutral'}>
            {formatStatusLabel(row.visibilityScope)}
          </Badge>
        ),
      },
      {
        key: 'roles',
        label: t('adminAiRag.colAllowedRoles'),
        render: (row) => (
          <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            {row.allowedRoles
              .slice(0, 3)
              .map((r) => formatRoleLabel(r))
              .join(', ')}
            {row.allowedRoles.length > 3
              ? ` +${row.allowedRoles.length - 3}`
              : ''}
          </span>
        ),
      },
      {
        key: 'tokens',
        label: t('adminAiRag.colTokens'),
        align: 'right',
        render: (row) => (
          <span className="font-mono text-[length:var(--text-xs)]">
            {row.tokenCount}
          </span>
        ),
      },
      {
        key: 'hash',
        label: 'SHA-256',
        render: (row) => (
          <span className="font-mono text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {row.contentHash.slice(0, 12)}…
          </span>
        ),
      },
      {
        key: 'indexedAt',
        label: t('adminAiRag.colLastIndexed'),
        render: (row) => (
          <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            {formatTs(row.lastIndexedAt)}
          </span>
        ),
      },
      {
        key: 'inspect',
        label: '',
        align: 'right',
        render: (row) => (
          <Button
            size="sm"
            variant="ghost"
            leftIcon={<Eye className="h-3.5 w-3.5" />}
            onClick={(e) => {
              e.stopPropagation();
              setSelectedDoc(row);
            }}
          >
            {t('common.inspect')}
          </Button>
        ),
      },
    ],
    [t]
  );

  if (isLoading) {
    return <SkeletonLoader variant="table" count={5} />;
  }

  if (loadError) {
    return (
      <ErrorState error={loadError} onRetry={() => void loadFirstPage()} />
    );
  }

  return (
    <div className="space-y-4">
      <DataTable
        columns={columns}
        data={filteredRows}
        getRowKey={(row) => row.id}
        onRowClick={(row) => setSelectedDoc(row)}
        hasMore={hasMore}
        isLoadingMore={isLoadingMore}
        onLoadMore={() => void handleLoadMore()}
        emptyTitle={t('adminAiRag.ragEmptyTitle')}
        emptyDescription={t('adminAiRag.ragEmptyDesc')}
        emptyActionLabel={t('adminAiRag.bulkReindexCta')}
        onEmptyAction={() => setIsReindexModalOpen(true)}
        toolbar={
          <div className="flex flex-wrap items-end justify-between gap-3 w-full">
            <div className="flex flex-wrap items-end gap-3 flex-1 min-w-[260px]">
              <div className="w-56">
                <Select
                  label={t('adminAiRag.filterCollection')}
                  options={collectionOptions}
                  value={collectionFilter}
                  onChange={(e) => setCollectionFilter(e.target.value)}
                />
              </div>
              <div className="flex-1 min-w-[220px] max-w-sm">
                <Input
                  label={t('common.search')}
                  placeholder={t('adminAiRag.searchRagPlaceholder')}
                  leftAddon={<Search className="h-4 w-4" />}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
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
                leftIcon={<Database className="h-4 w-4" />}
                onClick={() => setIsReindexModalOpen(true)}
              >
                {t('adminAiRag.bulkReindexCta')}
              </Button>
            </div>
          </div>
        }
      />

      <Modal
        open={isReindexModalOpen}
        onClose={() => setIsReindexModalOpen(false)}
        title={t('adminAiRag.bulkReindexModalTitle')}
        description={t('adminAiRag.bulkReindexModalDesc')}
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => setIsReindexModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => setIsReindexConfirmOpen(true)}
            >
              {t('adminAiRag.enqueueReindexCta')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Select
            label={t('adminAiRag.reindexCollectionLabel')}
            options={INDEXABLE_RAG_COLLECTIONS.map((col) => ({
              value: col,
              label: formatCollectionLabel(col),
            }))}
            value={reindexCollection}
            onChange={(e) =>
              setReindexCollection(e.target.value as IndexableRagCollection)
            }
          />
          <Select
            label={t('adminAiRag.reindexLimitLabel')}
            options={[
              { value: '10', label: '10 kayıt' },
              { value: '25', label: '25 kayıt' },
              { value: '50', label: '50 kayıt' },
              { value: '100', label: '100 kayıt (Maksimum)' },
            ]}
            value={reindexLimit}
            onChange={(e) => setReindexLimit(e.target.value)}
          />
        </div>
      </Modal>

      <ConfirmModal
        open={isReindexConfirmOpen}
        onClose={() => setIsReindexConfirmOpen(false)}
        onConfirm={() => void handleConfirmReindex()}
        isSubmitting={isEnqueuing}
        tone="primary"
        title={t('adminAiRag.confirmReindexTitle')}
        description={`${formatCollectionLabel(reindexCollection)} kategorisinden en fazla ${reindexLimit} aktif kayıt senkronizasyon kuyruğuna eklenecek.`}
        confirmLabel={t('adminAiRag.enqueueReindexCta')}
      />

      <Drawer
        open={Boolean(selectedDoc)}
        onClose={() => setSelectedDoc(null)}
        widthClassName="max-w-xl"
        title={
          selectedDoc
            ? `${formatCollectionLabel(selectedDoc.sourceCollection)} #${selectedDoc.chunkIndex}`
            : ''
        }
        description={selectedDoc?.sourceDocId}
      >
        {selectedDoc && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge tone={VISIBILITY_TONE[selectedDoc.visibilityScope] ?? 'neutral'}>
                {formatStatusLabel(selectedDoc.visibilityScope)}
              </Badge>
              <Badge tone="accent">
                {formatCollectionLabel(selectedDoc.entityType)}
              </Badge>
              <Badge tone="info">{selectedDoc.tokenCount} token</Badge>
            </div>

            <div className="space-y-1.5">
              <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                {t('adminAiRag.piiCleanedSummaryLabel')}
              </p>
              <div className="p-3.5 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-[length:var(--text-sm)] text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                {selectedDoc.structuredSummary}
              </div>
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[length:var(--text-xs)]">
              <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)]">
                <dt className="text-[var(--text-muted)]">SHA-256 Content Hash</dt>
                <dd className="font-mono text-[var(--text-primary)] break-all mt-1">
                  {selectedDoc.contentHash}
                </dd>
              </div>
              <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)]">
                <dt className="text-[var(--text-muted)]">
                  {t('adminAiRag.colAllowedRoles')}
                </dt>
                <dd className="text-[var(--text-primary)] mt-1">
                  {selectedDoc.allowedRoles.join(', ') || '—'}
                </dd>
              </div>
              <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)]">
                <dt className="text-[var(--text-muted)]">
                  {t('adminAiRag.colLastIndexed')}
                </dt>
                <dd className="text-[var(--text-primary)] mt-1">
                  {formatTs(selectedDoc.lastIndexedAt)}
                </dd>
              </div>
              <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)]">
                <dt className="text-[var(--text-muted)]">Embedding / Model</dt>
                <dd className="font-mono text-[var(--text-primary)] mt-1">
                  {selectedDoc.embeddingModel ?? '—'}
                </dd>
              </div>
            </dl>
          </div>
        )}
      </Drawer>
    </div>
  );
}
