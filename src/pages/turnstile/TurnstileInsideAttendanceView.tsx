// FILE: src/pages/turnstile/TurnstileInsideAttendanceView.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ClockAlert,
  Download,
  LogOut,
  Search,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  type ColumnDef,
  ConfirmModal,
  DataStateBoundary,
  DataTable,
  Input,
  Select,
  toast,
} from '@/components/ui';
import { useTurnstileContext } from '@/components/turnstile/TurnstileContextGuard';
import { callManualBulkCheckoutOpenEntries } from '@/lib/services/functions-client.service';
import {
  turnstileService,
  type InsideMemberRecord,
  type MemberDirectoryMeta,
  type TodayAttendanceBundle,
} from '@/lib/services/turnstile.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

function formatTimeHHMM(ms: number): string {
  return new Intl.DateTimeFormat('tr-TR', {
    timeZone: 'Europe/Istanbul',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function TurnstileInsideAttendanceView() {
  const { t, formatNumber } = useI18nStore();
  const { orgId, refreshInsideCount } = useTurnstileContext();

  const [bundle, setBundle] = useState<TodayAttendanceBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<unknown>(null);

  const [searchTerm, setSearchTerm] = useState<string>('');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [lateOnly, setLateOnly] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<'inside' | 'absent'>('inside');

  const [checkingOutUid, setCheckingOutUid] = useState<string | null>(null);
  const [bulkModalOpen, setBulkModalOpen] = useState<boolean>(false);
  const [isBulkCheckingOut, setIsBulkCheckingOut] = useState<boolean>(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await turnstileService.getTodayAttendanceBundle(orgId);
      setBundle(res);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredInside = useMemo(() => {
    if (!bundle) return [];
    const q = searchTerm.trim().toLowerCase();
    return bundle.insideMembers.filter((m) => {
      if (lateOnly && !m.isLate) return false;
      if (classFilter !== 'all' && (m.className ?? '') !== classFilter) {
        return false;
      }
      if (q && !m.fullName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [bundle, classFilter, lateOnly, searchTerm]);

  const filteredAbsent = useMemo(() => {
    if (!bundle) return [];
    const q = searchTerm.trim().toLowerCase();
    return bundle.absentMembers.filter((m) => {
      if (classFilter !== 'all' && (m.className ?? '') !== classFilter) {
        return false;
      }
      if (q && !m.fullName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [bundle, classFilter, searchTerm]);

  const handleSingleCheckout = async (userId: string, fullName: string) => {
    setCheckingOutUid(userId);
    try {
      const res = await callManualBulkCheckoutOpenEntries({
        orgId,
        userIds: [userId],
        gateId: 'Danışma Manuel Çıkış',
      });
      toast.success(
        t('turnstile.attendance.singleCheckoutToast', {
          name: fullName,
          count: res.checkedOutCount,
        })
      );
      await Promise.all([loadData(), refreshInsideCount()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setCheckingOutUid(null);
    }
  };

  const handleBulkCheckout = async () => {
    setIsBulkCheckingOut(true);
    try {
      const res = await callManualBulkCheckoutOpenEntries({
        orgId,
        gateId: 'Gün Sonu Toplu Çıkış',
        note: 'Danışma gün sonu toplu çıkış',
      });
      toast.success(
        t('turnstile.attendance.bulkCheckoutToast', {
          count: res.checkedOutCount,
          reservations: res.closedReservationsCount,
        })
      );
      setBulkModalOpen(false);
      await Promise.all([loadData(), refreshInsideCount()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setIsBulkCheckingOut(false);
    }
  };

  const handleExportTodayCsv = async () => {
    if (!bundle) return;
    try {
      const page = await turnstileService.listTurnstileLogsPaginated(orgId, {
        limit: 100,
      });
      const csv = turnstileService.buildAttendanceCsvExport(
        page.items,
        bundle.memberDirectory
      );
      downloadCsvFile(`yoklama-${bundle.todayIso}.csv`, csv);
      toast.success(t('turnstile.attendance.csvDownloadedToast'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    }
  };

  const insideColumns: ColumnDef<InsideMemberRecord>[] = [
    {
      key: 'fullName',
      label: t('turnstile.attendance.colStudent'),
      render: (row) => (
        <div>
          <div className="font-medium text-[var(--text-primary)]">{row.fullName}</div>
          <div className="text-xs text-[var(--text-muted)]">
            {row.className || row.roleId}
          </div>
        </div>
      ),
    },
    {
      key: 'gateId',
      label: t('turnstile.attendance.colGate'),
      render: (row) => (
        <span className="text-xs text-[var(--text-primary)]">{row.gateId}</span>
      ),
    },
    {
      key: 'enteredAtMs',
      label: t('turnstile.attendance.colEntryTime'),
      render: (row) => (
        <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums">
          <span>{formatTimeHHMM(row.enteredAtMs)}</span>
          {row.isLate && <Badge tone="warning">Geç</Badge>}
        </div>
      ),
    },
    {
      key: 'parentNotified',
      label: t('turnstile.attendance.colParentSms'),
      render: (row) => (
        <Badge tone={row.parentNotified ? 'info' : 'neutral'}>
          {row.parentNotified
            ? t('turnstile.attendance.notified')
            : t('turnstile.attendance.notNotified')}
        </Badge>
      ),
    },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (row) => (
        <Button
          variant="outline"
          size="sm"
          isSubmitting={checkingOutUid === row.userId}
          onClick={() => void handleSingleCheckout(row.userId, row.fullName)}
          leftIcon={<LogOut className="h-3.5 w-3.5" />}
        >
          {t('turnstile.attendance.singleCheckoutCta')}
        </Button>
      ),
    },
  ];

  const absentColumns: ColumnDef<MemberDirectoryMeta>[] = [
    {
      key: 'fullName',
      label: t('turnstile.attendance.colStudent'),
      render: (row) => (
        <span className="font-medium text-[var(--text-primary)]">{row.fullName}</span>
      ),
    },
    {
      key: 'className',
      label: t('turnstile.attendance.colClass'),
      render: (row) => (
        <span className="text-xs text-[var(--text-muted)]">
          {row.className || '—'}
        </span>
      ),
    },
    {
      key: 'email',
      label: t('common.email'),
      render: (row) => (
        <span className="text-xs text-[var(--text-muted)]">{row.email || '—'}</span>
      ),
    },
  ];

  const classOptions = [
    { value: 'all', label: t('turnstile.attendance.allClassesOption') },
    ...(bundle?.classes ?? []).map((c) => ({ value: c.name, label: c.name })),
  ];

  return (
    <DataStateBoundary
      loading={loading}
      error={error}
      isEmpty={!bundle}
      onRetry={() => void loadData()}
    >
      {bundle && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="p-4">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>{t('turnstile.attendance.kpiInside')}</span>
                <Users className="h-4 w-4 text-[var(--status-success)]" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                {formatNumber(bundle.currentlyInsideCount)}
              </div>
            </Card>
            <Card className="p-4">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>{t('turnstile.attendance.kpiTodayEntries')}</span>
                <UserCheck className="h-4 w-4 text-[var(--accent-primary)]" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                {formatNumber(bundle.todayTotalEntries)}
              </div>
            </Card>
            <Card className="p-4">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>{t('turnstile.attendance.kpiLateArrivals')}</span>
                <ClockAlert className="h-4 w-4 text-[var(--status-warning)]" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                {formatNumber(bundle.todayLateCount)}
              </div>
            </Card>
            <Card className="p-4">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>{t('turnstile.attendance.kpiAbsent')}</span>
                <UserMinus className="h-4 w-4 text-[var(--status-danger)]" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                {formatNumber(bundle.absentStudentsCount)}
              </div>
            </Card>
          </div>

          <Card className="space-y-4 p-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant={viewMode === 'inside' ? 'primary' : 'outline'}
                  size="sm"
                  onClick={() => setViewMode('inside')}
                >
                  {t('turnstile.attendance.tabInside', {
                    count: bundle.currentlyInsideCount,
                  })}
                </Button>
                <Button
                  variant={viewMode === 'absent' ? 'primary' : 'outline'}
                  size="sm"
                  onClick={() => setViewMode('absent')}
                >
                  {t('turnstile.attendance.tabAbsent', {
                    count: bundle.absentStudentsCount,
                  })}
                </Button>
                {viewMode === 'inside' && (
                  <Button
                    variant={lateOnly ? 'secondary' : 'outline'}
                    size="sm"
                    onClick={() => setLateOnly((v) => !v)}
                  >
                    {t('turnstile.attendance.filterLateOnly')}
                  </Button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void handleExportTodayCsv()}
                  leftIcon={<Download className="h-3.5 w-3.5" />}
                >
                  {t('turnstile.attendance.exportCsvCta')}
                </Button>
                {bundle.currentlyInsideCount > 0 && (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => setBulkModalOpen(true)}
                    leftIcon={<LogOut className="h-3.5 w-3.5" />}
                  >
                    {t('turnstile.attendance.bulkCheckoutCta')}
                  </Button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <Input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={t('turnstile.attendance.searchPlaceholder')}
                  className="pl-9"
                />
              </div>
              <Select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                options={classOptions}
              />
            </div>

            {viewMode === 'inside' ? (
              <DataTable
                columns={insideColumns}
                data={filteredInside}
                getRowKey={(row) => row.userId}
                emptyTitle={t('turnstile.attendance.emptyInsideTitle')}
                emptyDescription={t('turnstile.attendance.emptyInsideDesc')}
              />
            ) : (
              <DataTable
                columns={absentColumns}
                data={filteredAbsent}
                getRowKey={(row) => row.userId}
                emptyTitle={t('turnstile.attendance.emptyAbsentTitle')}
                emptyDescription={t('turnstile.attendance.emptyAbsentDesc')}
              />
            )}
          </Card>

          <ConfirmModal
            open={bulkModalOpen}
            onClose={() => setBulkModalOpen(false)}
            onConfirm={() => void handleBulkCheckout()}
            isSubmitting={isBulkCheckingOut}
            tone="danger"
            title={t('turnstile.attendance.bulkModalTitle')}
            description={t('turnstile.attendance.bulkModalDesc', {
              count: bundle.currentlyInsideCount,
            })}
            confirmLabel={t('turnstile.attendance.bulkModalConfirm')}
          />
        </div>
      )}
    </DataStateBoundary>
  );
}
