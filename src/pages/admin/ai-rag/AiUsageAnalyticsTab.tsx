// FILE: src/pages/admin/ai-rag/AiUsageAnalyticsTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Activity, Clock, Cpu, RefreshCw, Search } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataTable,
  ErrorState,
  Input,
  Select,
  SkeletonLoader,
  toast,
  type ColumnDef,
} from '@/components/ui';
import { useUserNamesMap } from '@/lib/hooks/useUserNamesMap';
import {
  aiRagAdminService,
  summarizeAiUsageMetrics,
  type AiUsageLogRow,
} from '@/lib/services/ai-rag-admin.service';
import { resolveUserLabel } from '@/lib/services/user-directory.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { FirestoreTimestamp } from '@/lib/types/primitives';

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

export function AiUsageAnalyticsTab() {
  const { t } = useI18nStore();

  const [rows, setRows] = useState<AiUsageLogRow[]>([]);
  const [lastCursor, setLastCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);

  const [featureQuery, setFeatureQuery] = useState('');
  const [modelFilter, setModelFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const logUserIds = useMemo(() => rows.map((r) => r.userId), [rows]);
  const userNamesMap = useUserNamesMap(logUserIds);

  const loadFirstPage = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const page = await aiRagAdminService.listAiUsageLogsPaginated({
        limit: 25,
      });
      setRows(page.items);
      setLastCursor(page.lastCursor);
      setHasMore(page.hasMore);
    } catch (err) {
      setLoadError(err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFirstPage();
  }, [loadFirstPage]);

  const handleLoadMore = async () => {
    if (!hasMore || !lastCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const page = await aiRagAdminService.listAiUsageLogsPaginated({
        limit: 25,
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

  const filteredRows = useMemo(() => {
    const q = featureQuery.trim().toLowerCase();
    return rows.filter((row) => {
      if (modelFilter !== 'all' && row.modelUsed !== modelFilter) return false;
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (q) {
        const userName = resolveUserLabel(row.userId, userNamesMap).toLowerCase();
        if (
          !row.featureKey.toLowerCase().includes(q) &&
          !userName.includes(q) &&
          !row.userId.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [featureQuery, modelFilter, rows, statusFilter, userNamesMap]);

  const summary = useMemo(
    () => summarizeAiUsageMetrics(filteredRows),
    [filteredRows]
  );

  const modelFilterOptions = useMemo(() => {
    const models = Array.from(
      new Set(rows.map((r) => r.modelUsed).filter(Boolean))
    ).sort();
    return [
      { value: 'all', label: t('adminAiRag.allModels') },
      ...models.map((m) => ({ value: m, label: m })),
    ];
  }, [rows, t]);

  const columns: readonly ColumnDef<AiUsageLogRow>[] = useMemo(
    () => [
      {
        key: 'createdAt',
        label: t('adminAiRag.colTimestamp'),
        render: (row) => (
          <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            {formatTs(row.createdAt)}
          </span>
        ),
      },
      {
        key: 'featureKey',
        label: t('adminAiRag.colFeature'),
        render: (row) => (
          <div>
            <p className="font-medium text-[var(--text-primary)]">
              {row.featureKey}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {resolveUserLabel(row.userId, userNamesMap)}
            </p>
          </div>
        ),
      },
      {
        key: 'modelUsed',
        label: t('adminAiRag.colModel'),
        render: (row) => (
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="accent">{row.modelUsed}</Badge>
            {row.providerMode === 'emulator_stub' && (
              <Badge tone="warning" size="sm">
                stub
              </Badge>
            )}
          </div>
        ),
      },
      {
        key: 'status',
        label: t('adminAiRag.colStatus'),
        render: (row) => (
          <Badge dot tone={row.status === 'success' ? 'success' : 'danger'}>
            {row.status}
          </Badge>
        ),
      },
      {
        key: 'tokens',
        label: t('adminAiRag.colTokensSplit'),
        align: 'right',
        render: (row) => (
          <div className="font-mono text-[length:var(--text-xs)]">
            <span className="font-semibold text-[var(--text-primary)]">
              {row.totalTokens}
            </span>
            <span className="text-[var(--text-muted)] ml-1">
              ({row.promptTokens}/{row.completionTokens})
            </span>
          </div>
        ),
      },
      {
        key: 'latencyMs',
        label: t('adminAiRag.colLatency'),
        align: 'right',
        render: (row) => (
          <span className="font-mono text-[length:var(--text-xs)]">
            {row.latencyMs} ms
          </span>
        ),
      },
    ],
    [t, userNamesMap]
  );

  if (isLoading) {
    return <SkeletonLoader variant="table" count={5} />;
  }

  if (loadError) {
    return (
      <ErrorState error={loadError} onRetry={() => void loadFirstPage()} />
    );
  }

  const modelEntries = Object.entries(summary.byModel);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Card padding="sm">
          <div className="flex items-center justify-between">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('adminAiRag.analyticsTotalCalls')}
            </span>
            <Activity className="h-4 w-4 text-[var(--accent-primary)]" />
          </div>
          <p className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)] mt-1">
            {summary.totalCalls}
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            %{summary.successRatePercent} başarılı ({summary.errorCalls} hata)
          </p>
        </Card>

        <Card padding="sm">
          <div className="flex items-center justify-between">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('adminAiRag.analyticsTotalTokens')}
            </span>
            <Cpu className="h-4 w-4 text-[var(--status-info)]" />
          </div>
          <p className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)] mt-1">
            {summary.totalTokens.toLocaleString('tr-TR')}
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            Girdi: {summary.promptTokens.toLocaleString('tr-TR')} · Çıktı:{' '}
            {summary.completionTokens.toLocaleString('tr-TR')}
          </p>
        </Card>

        <Card padding="sm">
          <div className="flex items-center justify-between">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('adminAiRag.analyticsAvgLatency')}
            </span>
            <Clock className="h-4 w-4 text-[var(--status-warning)]" />
          </div>
          <p className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)] mt-1">
            {summary.averageLatencyMs} ms
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            {t('adminAiRag.analyticsLoadedSampleNote')}
          </p>
        </Card>

        <Card padding="sm">
          <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {t('adminAiRag.analyticsModelSplit')}
          </span>
          <div className="mt-2 space-y-1">
            {modelEntries.length === 0 ? (
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                —
              </p>
            ) : (
              modelEntries.map(([model, stats]) => (
                <div
                  key={model}
                  className="flex items-center justify-between text-[length:var(--text-xs)]"
                >
                  <span className="font-mono text-[var(--text-primary)] truncate">
                    {model}
                  </span>
                  <span className="text-[var(--text-secondary)] shrink-0 ml-2">
                    {stats.calls} çağrı · {stats.totalTokens} tok
                  </span>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      <DataTable
        columns={columns}
        data={filteredRows}
        getRowKey={(row) => row.id}
        hasMore={hasMore}
        isLoadingMore={isLoadingMore}
        onLoadMore={() => void handleLoadMore()}
        emptyTitle={t('adminAiRag.usageEmptyTitle')}
        emptyDescription={t('adminAiRag.usageEmptyDesc')}
        toolbar={
          <div className="flex flex-wrap items-end justify-between gap-3 w-full">
            <div className="flex flex-wrap items-end gap-3 flex-1">
              <div className="flex-1 min-w-[200px] max-w-xs">
                <Input
                  label={t('adminAiRag.filterFeature')}
                  placeholder={t('adminAiRag.filterFeaturePlaceholder')}
                  leftAddon={<Search className="h-4 w-4" />}
                  value={featureQuery}
                  onChange={(e) => setFeatureQuery(e.target.value)}
                />
              </div>
              <div className="w-52">
                <Select
                  label={t('adminAiRag.colModel')}
                  options={modelFilterOptions}
                  value={modelFilter}
                  onChange={(e) => setModelFilter(e.target.value)}
                />
              </div>
              <div className="w-40">
                <Select
                  label={t('adminAiRag.colStatus')}
                  options={[
                    { value: 'all', label: t('adminAiRag.statusAll') },
                    { value: 'success', label: 'success' },
                    { value: 'error', label: 'error' },
                  ]}
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                />
              </div>
            </div>
            <Button
              variant="secondary"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={() => void loadFirstPage()}
            >
              {t('common.refresh')}
            </Button>
          </div>
        }
      />
    </div>
  );
}
