// FILE: src/pages/turnstile/TurnstileLogsHistoryView.tsx
import { useCallback, useEffect, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Download, ShieldAlert } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  type ColumnDef,
  DataStateBoundary,
  DataTable,
  Select,
  toast,
} from '@/components/ui';
import { useTurnstileContext } from '@/components/turnstile/TurnstileContextGuard';
import {
  turnstileService,
  type MemberDirectoryMeta,
} from '@/lib/services/turnstile.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { TurnstileEntryCategory } from '@/lib/types/constants';
import type { TurnstileLogDoc } from '@/lib/types/domains/institution-publisher';
import type { AuditLogDoc } from '@/lib/types/domains/system';
import { extractTimestampMs } from '@/lib/utils/attendance-stats';

function formatDateTimeTr(ms: number | null): string {
  if (!ms) return '—';
  return new Intl.DateTimeFormat('tr-TR', {
    timeZone: 'Europe/Istanbul',
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(new Date(ms));
}

export function TurnstileLogsHistoryView() {
  const { t } = useI18nStore();
  const { orgId } = useTurnstileContext();

  const [mode, setMode] = useState<'granted' | 'denied'>('granted');
  const [categoryFilter, setCategoryFilter] = useState<
    TurnstileEntryCategory | 'all'
  >('all');
  const [directionFilter, setDirectionFilter] = useState<'all' | 'in' | 'out'>(
    'all'
  );
  const [lateOnly, setLateOnly] = useState<boolean>(false);

  const [logs, setLogs] = useState<TurnstileLogDoc[]>([]);
  const [deniedLogs, setDeniedLogs] = useState<AuditLogDoc[]>([]);
  const [directory, setDirectory] = useState<Record<string, MemberDirectoryMeta>>(
    {}
  );
  const [cursor, setCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(
    null
  );
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<unknown>(null);

  const loadData = useCallback(
    async (reset = true) => {
      if (reset) {
        setLoading(true);
        setError(null);
      } else {
        setLoadingMore(true);
      }
      try {
        if (reset) {
          const dirRes = await turnstileService
            .getOrgMemberDirectory(orgId)
            .catch(() => ({ directory: {} as Record<string, MemberDirectoryMeta> }));
          setDirectory(dirRes.directory);
        }

        if (mode === 'denied') {
          const list = await turnstileService.listTurnstileDeniedAuditLogs(orgId);
          setDeniedLogs(list);
          setHasMore(false);
        } else {
          const res = await turnstileService.listTurnstileLogsPaginated(orgId, {
            entryCategory: categoryFilter,
            direction: directionFilter,
            lateOnly,
            cursor: reset ? null : cursor,
            limit: 30,
          });
          setLogs((prev) => (reset ? res.items : [...prev, ...res.items]));
          setCursor(res.lastCursor);
          setHasMore(res.hasMore);
        }
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [categoryFilter, cursor, directionFilter, lateOnly, mode, orgId]
  );

  useEffect(() => {
    void loadData(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, mode, categoryFilter, directionFilter, lateOnly]);

  const handleDownloadCsv = () => {
    if (logs.length === 0) return;
    const csv = turnstileService.buildAttendanceCsvExport(logs, directory);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `turnike-gecmisi-${orgId}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(t('turnstile.attendance.csvDownloadedToast'));
  };

  const grantedColumns: ColumnDef<TurnstileLogDoc>[] = [
    {
      key: 'occurredAt',
      label: t('turnstile.history.colTime'),
      render: (row) => (
        <span className="font-mono text-xs tabular-nums text-[var(--text-primary)]">
          {formatDateTimeTr(extractTimestampMs(row.occurredAt))}
        </span>
      ),
    },
    {
      key: 'person',
      label: t('turnstile.history.colPerson'),
      render: (row) => {
        const meta = row.userId ? directory[row.userId] : undefined;
        return (
          <div>
            <div className="text-sm font-medium text-[var(--text-primary)]">
              {row.visitorName || meta?.fullName || row.userId || '—'}
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              {row.gateId} · {row.entryCategory}
            </div>
          </div>
        );
      },
    },
    {
      key: 'direction',
      label: t('turnstile.history.colDirection'),
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={row.direction === 'in' ? 'success' : 'neutral'}>
            {row.direction === 'in' ? 'Giriş' : 'Çıkış'}
          </Badge>
          {row.isLate && <Badge tone="warning">Geç</Badge>}
        </div>
      ),
    },
    {
      key: 'method',
      label: t('turnstile.history.colMethod'),
      render: (row) => (
        <span className="font-mono text-xs uppercase text-[var(--text-muted)]">
          {row.accessMethod}
          {row.qrTokenUsed ? ` · ${row.qrTokenUsed}` : ''}
        </span>
      ),
    },
  ];

  const deniedColumns: ColumnDef<AuditLogDoc>[] = [
    {
      key: 'createdAt',
      label: t('turnstile.history.colTime'),
      render: (row) => (
        <span className="font-mono text-xs tabular-nums text-[var(--text-primary)]">
          {formatDateTimeTr(extractTimestampMs(row.createdAt))}
        </span>
      ),
    },
    {
      key: 'reasonCode',
      label: t('turnstile.history.colDeniedReason'),
      render: (row) => (
        <div className="flex items-center gap-1.5">
          <ShieldAlert className="h-4 w-4 text-[var(--status-danger)]" />
          <Badge tone="danger">
            {String(row.changesDiff?.reasonCode?.to ?? 'DENIED')}
          </Badge>
        </div>
      ),
    },
    {
      key: 'rawCodeMasked',
      label: t('turnstile.history.colCode'),
      render: (row) => (
        <span className="font-mono text-xs text-[var(--text-primary)]">
          {String(row.changesDiff?.rawCodeMasked?.to ?? '—')}
        </span>
      ),
    },
    {
      key: 'gate',
      label: t('turnstile.attendance.colGate'),
      render: (row) => (
        <span className="text-xs text-[var(--text-muted)]">
          {String(row.changesDiff?.gateId?.to ?? '—')}
        </span>
      ),
    },
  ];

  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={mode === 'granted' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => setMode('granted')}
          >
            {t('turnstile.history.grantedTab')}
          </Button>
          <Button
            variant={mode === 'denied' ? 'danger' : 'outline'}
            size="sm"
            onClick={() => setMode('denied')}
          >
            {t('turnstile.history.deniedTab')}
          </Button>
        </div>

        {mode === 'granted' && (
          <Button
            variant="outline"
            size="sm"
            onClick={handleDownloadCsv}
            disabled={logs.length === 0}
            leftIcon={<Download className="h-3.5 w-3.5" />}
          >
            {t('turnstile.attendance.exportCsvCta')}
          </Button>
        )}
      </div>

      {mode === 'granted' && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Select
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(
                e.target.value as TurnstileEntryCategory | 'all'
              )
            }
            options={[
              { value: 'all', label: t('turnstile.history.allCategories') },
              {
                value: 'institution_attendance',
                label: t('turnstile.history.catInstitution'),
              },
              {
                value: 'library_seat_checkin',
                label: t('turnstile.history.catLibrary'),
              },
              {
                value: 'event_ticket_checkin',
                label: t('turnstile.history.catEvent'),
              },
              {
                value: 'visitor_pass',
                label: t('turnstile.history.catVisitor'),
              },
            ]}
          />
          <Select
            value={directionFilter}
            onChange={(e) =>
              setDirectionFilter(e.target.value as 'all' | 'in' | 'out')
            }
            options={[
              { value: 'all', label: t('turnstile.history.allDirections') },
              { value: 'in', label: t('turnstile.terminal.directionIn') },
              { value: 'out', label: t('turnstile.terminal.directionOut') },
            ]}
          />
          <Button
            variant={lateOnly ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => setLateOnly((v) => !v)}
          >
            {t('turnstile.attendance.filterLateOnly')}
          </Button>
        </div>
      )}

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={
          mode === 'granted' ? logs.length === 0 : deniedLogs.length === 0
        }
        onRetry={() => void loadData(true)}
        emptyTitle={t('turnstile.history.emptyTitle')}
        emptyDescription={t('turnstile.history.emptyDesc')}
      >
        {mode === 'granted' ? (
          <DataTable
            columns={grantedColumns}
            data={logs}
            getRowKey={(row) => row.id}
            hasMore={hasMore}
            isLoadingMore={loadingMore}
            onLoadMore={() => void loadData(false)}
          />
        ) : (
          <DataTable
            columns={deniedColumns}
            data={deniedLogs}
            getRowKey={(row) => row.id}
          />
        )}
      </DataStateBoundary>
    </Card>
  );
}
