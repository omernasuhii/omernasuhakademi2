// FILE: src/pages/turnstile/TurnstileReservationsDeskView.tsx
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Armchair,
  Camera,
  CheckCircle2,
  Clock,
  LogOut,
  Search,
  UserX,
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
import { QrCameraScannerModal } from '@/components/turnstile/QrCameraScannerModal';
import { useTurnstileContext } from '@/components/turnstile/TurnstileContextGuard';
import {
  callRecordTurnstilePass,
  callUpdateLibraryReservationStatus,
  type RecordTurnstilePassResult,
} from '@/lib/services/functions-client.service';
import {
  turnstileService,
  type DeskReservationRow,
} from '@/lib/services/turnstile.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { createTurnstileAudioEngine } from '@/lib/utils/turnstile-audio';

function getTodayIsoIstanbul(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function reservationBadgeTone(
  status: string
): 'info' | 'success' | 'neutral' | 'warning' | 'danger' {
  if (status === 'checked_in') return 'success';
  if (status === 'confirmed') return 'info';
  if (status === 'no_show') return 'warning';
  if (status === 'cancelled') return 'danger';
  return 'neutral';
}

export function TurnstileReservationsDeskView() {
  const { t, formatNumber } = useI18nStore();
  const { orgId, isMuted, refreshInsideCount } = useTurnstileContext();

  const audioRef = useRef(createTurnstileAudioEngine(isMuted));
  useEffect(() => {
    audioRef.current.setMuted(isMuted);
  }, [isMuted]);
  useEffect(() => {
    const engine = audioRef.current;
    return () => engine.dispose();
  }, []);

  const [selectedDate, setSelectedDate] = useState<string>(getTodayIsoIstanbul);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [rows, setRows] = useState<DeskReservationRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<unknown>(null);

  const [busyReservationId, setBusyReservationId] = useState<string | null>(null);
  const [noShowTarget, setNoShowTarget] = useState<DeskReservationRow | null>(
    null
  );
  const [cameraModalOpen, setCameraModalOpen] = useState<boolean>(false);
  const [lastPass, setLastPass] = useState<RecordTurnstilePassResult | null>(
    null
  );

  const loadReservations = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await turnstileService.listTodayLibraryReservationsForDesk(
        orgId,
        selectedDate
      );
      setRows(list);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [orgId, selectedDate]);

  useEffect(() => {
    void loadReservations();
  }, [loadReservations]);

  const metrics = useMemo(() => {
    let checkedIn = 0;
    let confirmed = 0;
    let completed = 0;
    for (const r of rows) {
      if (r.reservation.status === 'checked_in') checkedIn += 1;
      else if (r.reservation.status === 'confirmed') confirmed += 1;
      else if (r.reservation.status === 'completed') completed += 1;
    }
    return { total: rows.length, checkedIn, confirmed, completed };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter !== 'all' && r.reservation.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        r.reservation.qrToken.toLowerCase().includes(q) ||
        r.studentName.toLowerCase().includes(q) ||
        r.seatCode.toLowerCase().includes(q) ||
        r.zoneName.toLowerCase().includes(q)
      );
    });
  }, [rows, searchTerm, statusFilter]);

  const handlePassCode = async (
    code: string,
    accessMethod: 'qr' | 'manual',
    direction: 'auto' | 'in' | 'out',
    rowId?: string
  ) => {
    if (rowId) setBusyReservationId(rowId);
    try {
      const res = await callRecordTurnstilePass({
        orgId,
        scanCode: code.trim(),
        accessMethod,
        direction,
        gateId: 'Kütüphane Danışma',
      });
      setLastPass(res);
      if (res.result === 'granted') {
        audioRef.current.playGrantedBeep();
        toast.success(res.message);
        await Promise.all([loadReservations(), refreshInsideCount()]);
      } else if (res.result === 'debounce') {
        audioRef.current.playDebounceTick();
        toast.warning(res.message);
      } else {
        audioRef.current.playDeniedBuzz();
        toast.error(res.message);
      }
    } catch (err) {
      audioRef.current.playDeniedBuzz();
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setBusyReservationId(null);
    }
  };

  const handleConfirmNoShow = async () => {
    if (!noShowTarget) return;
    setBusyReservationId(noShowTarget.reservation.id);
    try {
      await callUpdateLibraryReservationStatus({
        reservationId: noShowTarget.reservation.id,
        nextStatus: 'no_show',
      });
      toast.success(t('turnstile.reservations.noShowUpdatedToast'));
      setNoShowTarget(null);
      await loadReservations();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setBusyReservationId(null);
    }
  };

  const statusLabel = (status: string): string => {
    if (status === 'confirmed') return t('turnstile.reservations.statusConfirmed');
    if (status === 'checked_in') return t('turnstile.reservations.statusCheckedIn');
    if (status === 'completed') return t('turnstile.reservations.statusCompleted');
    if (status === 'no_show') return t('turnstile.reservations.statusNoShow');
    if (status === 'cancelled') return t('turnstile.reservations.statusCancelled');
    return status;
  };

  const columns: ColumnDef<DeskReservationRow>[] = [
    {
      key: 'qrToken',
      label: t('turnstile.reservations.colCode'),
      render: (row) => (
        <span className="font-mono text-xs font-semibold text-[var(--accent-primary)]">
          {row.reservation.qrToken}
        </span>
      ),
    },
    {
      key: 'studentName',
      label: t('turnstile.reservations.colStudent'),
      render: (row) => (
        <div>
          <div className="font-medium text-[var(--text-primary)]">
            {row.studentName}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            {row.seatCode} · {row.zoneName}
          </div>
        </div>
      ),
    },
    {
      key: 'window',
      label: t('turnstile.reservations.colSchedule'),
      render: (row) => (
        <span className="font-mono text-xs tabular-nums text-[var(--text-primary)]">
          {row.reservation.startTime} – {row.reservation.endTime}
        </span>
      ),
    },
    {
      key: 'status',
      label: t('turnstile.reservations.colStatus'),
      render: (row) => (
        <Badge tone={reservationBadgeTone(row.reservation.status)}>
          {statusLabel(row.reservation.status)}
        </Badge>
      ),
    },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (row) => {
        const isBusy = busyReservationId === row.reservation.id;
        if (row.reservation.status === 'confirmed') {
          return (
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="primary"
                size="sm"
                isSubmitting={isBusy}
                onClick={() =>
                  void handlePassCode(
                    row.reservation.qrToken,
                    'manual',
                    'in',
                    row.reservation.id
                  )
                }
                leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
              >
                {t('turnstile.reservations.checkInCta')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={isBusy}
                onClick={() => setNoShowTarget(row)}
                leftIcon={<UserX className="h-3.5 w-3.5" />}
              >
                {t('turnstile.reservations.noShowCta')}
              </Button>
            </div>
          );
        }
        if (row.reservation.status === 'checked_in') {
          return (
            <Button
              variant="secondary"
              size="sm"
              isSubmitting={isBusy}
              onClick={() =>
                void handlePassCode(
                  row.reservation.qrToken,
                  'manual',
                  'out',
                  row.reservation.id
                )
              }
              leftIcon={<LogOut className="h-3.5 w-3.5" />}
            >
              {t('turnstile.reservations.checkOutCta')}
            </Button>
          );
        }
        return null;
      },
    },
  ];

  return (
    <div className="space-y-6">
      {lastPass && (
        <Card
          className={`border-2 p-4 ${
            lastPass.result === 'granted'
              ? 'border-[var(--status-success)]'
              : 'border-[var(--status-danger)]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-semibold text-[var(--text-primary)]">
                {lastPass.displayName}
              </span>
              <p className="text-xs text-[var(--text-muted)]">
                {lastPass.message} {lastPass.detailLabel ? `· ${lastPass.detailLabel}` : ''}
              </p>
            </div>
            <Badge tone={lastPass.result === 'granted' ? 'success' : 'danger'}>
              {lastPass.reasonCode}
            </Badge>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>{t('turnstile.reservations.kpiCheckedIn')}</span>
            <CheckCircle2 className="h-4 w-4 text-[var(--status-success)]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {formatNumber(metrics.checkedIn)}
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>{t('turnstile.reservations.kpiConfirmed')}</span>
            <Clock className="h-4 w-4 text-[var(--accent-primary)]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {formatNumber(metrics.confirmed)}
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>{t('turnstile.reservations.kpiTotal')}</span>
            <Armchair className="h-4 w-4 text-[var(--text-muted)]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {formatNumber(metrics.total)}
          </div>
        </Card>
      </div>

      <Card className="space-y-4 p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-semibold text-[var(--text-primary)]">
              {t('turnstile.reservations.title')}
            </h3>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              {t('turnstile.reservations.subtitle')}
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setCameraModalOpen(true)}
            leftIcon={<Camera className="h-4 w-4" />}
          >
            {t('turnstile.terminal.openCameraCta')}
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
          />
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: 'all', label: t('turnstile.reservations.allStatuses') },
              {
                value: 'confirmed',
                label: t('turnstile.reservations.statusConfirmed'),
              },
              {
                value: 'checked_in',
                label: t('turnstile.reservations.statusCheckedIn'),
              },
              {
                value: 'completed',
                label: t('turnstile.reservations.statusCompleted'),
              },
              {
                value: 'no_show',
                label: t('turnstile.reservations.statusNoShow'),
              },
            ]}
          />
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('turnstile.reservations.searchPlaceholder')}
              className="pl-9"
            />
          </div>
        </div>

        <DataStateBoundary
          loading={loading}
          error={error}
          isEmpty={filteredRows.length === 0}
          onRetry={() => void loadReservations()}
          emptyTitle={t('turnstile.reservations.emptyTitle')}
          emptyDescription={t('turnstile.reservations.emptyDesc')}
        >
          <DataTable
            columns={columns}
            data={filteredRows}
            getRowKey={(row) => row.reservation.id}
          />
        </DataStateBoundary>
      </Card>

      <QrCameraScannerModal
        open={cameraModalOpen}
        onClose={() => setCameraModalOpen(false)}
        onDetected={(code) => {
          setCameraModalOpen(false);
          void handlePassCode(code, 'qr', 'auto');
        }}
      />

      <ConfirmModal
        open={Boolean(noShowTarget)}
        onClose={() => setNoShowTarget(null)}
        onConfirm={() => void handleConfirmNoShow()}
        isSubmitting={
          Boolean(noShowTarget) &&
          busyReservationId === noShowTarget?.reservation.id
        }
        tone="danger"
        title={t('turnstile.reservations.noShowConfirmTitle')}
        description={
          noShowTarget
            ? t('turnstile.reservations.noShowConfirmDesc', {
                code: noShowTarget.reservation.qrToken,
                name: noShowTarget.studentName,
              })
            : ''
        }
        confirmLabel={t('turnstile.reservations.noShowCta')}
      />
    </div>
  );
}
