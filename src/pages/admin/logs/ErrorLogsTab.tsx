// FILE: src/pages/admin/logs/ErrorLogsTab.tsx
import { useCallback, useEffect, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { CheckCircle2, Eye, ShieldAlert, Slash } from 'lucide-react';
import {
  Badge,
  Button,
  DataStateBoundary,
  DataTable,
  Select,
  toast,
  type ColumnDef,
} from '@/components/ui';
import { auditErrorTrashService, type ErrorLogStatus } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { ErrorLogDoc } from '@/lib/types/domains/system';
import { formatStatusLabel } from '@/lib/utils/display-labels';
import { ErrorDetailDrawer } from './LogsDetailDrawers';

interface ErrorLogsTabProps {
  onDataChanged: () => Promise<void>;
}

function formatTs(ts: ErrorLogDoc['createdAt'] | null | undefined): string {
  if (!ts || typeof ts.toDate !== 'function') return '—';
  return ts.toDate().toLocaleString('tr-TR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

export function ErrorLogsTab({ onDataChanged }: ErrorLogsTabProps) {
  const { t } = useI18nStore();
  const [items, setItems] = useState<ErrorLogDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown | null>(null);
  const [cursor, setCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(
    null
  );
  const [hasMore, setHasMore] = useState(false);
  const [statusFilter, setStatusFilter] = useState<ErrorLogStatus | 'all'>('all');
  const [severityFilter, setSeverityFilter] = useState<
    'warning' | 'error' | 'critical' | 'all'
  >('all');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [selectedError, setSelectedError] = useState<ErrorLogDoc | null>(null);

  const loadErrors = useCallback(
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
        const res = await auditErrorTrashService.listErrorLogs({
          status: statusFilter,
          severity: severityFilter,
          cursor: nextCursor,
          limit: 25,
        });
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
    [statusFilter, severityFilter]
  );

  useEffect(() => {
    void loadErrors(null, false);
  }, [loadErrors]);

  const handleStatusChange = async (errorId: string, nextStatus: ErrorLogStatus) => {
    setUpdatingId(errorId);
    try {
      await auditErrorTrashService.updateErrorLogStatus(errorId, nextStatus);
      setItems((prev) =>
        prev.map((row) =>
          row.id === errorId ? { ...row, status: nextStatus } : row
        )
      );
      toast.success(t('adminLogs.errorStatusUpdatedToast'));
      await onDataChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.unknown_error'));
    } finally {
      setUpdatingId(null);
    }
  };

  const columns: ColumnDef<ErrorLogDoc>[] = [
    {
      key: 'createdAt',
      label: t('adminLogs.colTime'),
      render: (row) => (
        <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)] whitespace-nowrap">
          {formatTs(row.createdAt)}
        </span>
      ),
    },
    {
      key: 'severity',
      label: t('adminLogs.colSeverity'),
      render: (row) => (
        <Badge
          tone={
            row.severity === 'critical'
              ? 'danger'
              : row.severity === 'error'
                ? 'warning'
                : 'info'
          }
          size="sm"
        >
          {formatStatusLabel(row.severity)}
        </Badge>
      ),
    },
    {
      key: 'errorMessage',
      label: t('adminLogs.colErrorSummary'),
      render: (row) => (
        <div className="max-w-md">
          <div className="text-[length:var(--text-xs)] font-mono text-[var(--text-muted)]">
            {row.errorCode || row.source} · {row.routePath || '—'}
          </div>
          <div className="text-[length:var(--text-sm)] text-[var(--text-primary)] truncate">
            {row.errorMessage}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      label: t('common.status'),
      render: (row) => (
        <Badge
          tone={
            row.status === 'resolved'
              ? 'success'
              : row.status === 'ignored'
                ? 'neutral'
                : 'danger'
          }
          size="sm"
        >
          {formatStatusLabel(row.status)}
        </Badge>
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <div className="flex items-center justify-end gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSelectedError(row)}
            leftIcon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            {t('adminLogs.detailCta')}
          </Button>
          {row.status !== 'resolved' && (
            <Button
              variant="outline"
              size="sm"
              loading={updatingId === row.id}
              onClick={() => void handleStatusChange(row.id, 'resolved')}
              leftIcon={
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              }
            >
              {t('adminLogs.markResolvedCta')}
            </Button>
          )}
          {row.status !== 'ignored' && (
            <Button
              variant="ghost"
              size="sm"
              loading={updatingId === row.id}
              onClick={() => void handleStatusChange(row.id, 'ignored')}
              leftIcon={<Slash className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              {t('adminLogs.markIgnoredCta')}
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-xl">
        <Select
          label={t('common.status')}
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as ErrorLogStatus | 'all')
          }
          options={[
            { value: 'all', label: t('adminLogs.filterAllStatuses') },
            { value: 'open', label: t('adminLogs.statusOpen') },
            { value: 'resolved', label: t('adminLogs.statusResolved') },
            { value: 'ignored', label: t('adminLogs.statusIgnored') },
          ]}
        />
        <Select
          label={t('adminLogs.colSeverity')}
          value={severityFilter}
          onChange={(e) =>
            setSeverityFilter(
              e.target.value as 'warning' | 'error' | 'critical' | 'all'
            )
          }
          options={[
            { value: 'all', label: t('adminLogs.filterAllSeverities') },
            { value: 'critical', label: formatStatusLabel('critical') },
            { value: 'error', label: formatStatusLabel('error') },
            { value: 'warning', label: formatStatusLabel('warning') },
          ]}
        />
      </div>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={items.length === 0}
        emptyIcon={<ShieldAlert className="h-8 w-8" aria-hidden="true" />}
        emptyTitle={t('adminLogs.errorsEmptyTitle')}
        emptyDescription={t('adminLogs.errorsEmptyDesc')}
        onRetry={() => void loadErrors(null, false)}
      >
        <DataTable<ErrorLogDoc>
          columns={columns}
          data={items}
          getRowKey={(row) => row.id}
          hasMore={hasMore}
          isLoadingMore={loadingMore}
          onLoadMore={() => {
            if (cursor) void loadErrors(cursor, true);
          }}
        />
      </DataStateBoundary>

      <ErrorDetailDrawer
        errorLog={selectedError}
        onClose={() => setSelectedError(null)}
      />
    </div>
  );
}
