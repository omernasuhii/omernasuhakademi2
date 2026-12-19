// FILE: src/pages/turnstile/TurnstileEventsDeskView.tsx
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Camera,
  CheckCircle2,
  QrCode,
  Search,
  TicketCheck,
  Users,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  type ColumnDef,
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
  type RecordTurnstilePassResult,
} from '@/lib/services/functions-client.service';
import {
  turnstileService,
  type DeskEventTicketRow,
  type MemberDirectoryMeta,
} from '@/lib/services/turnstile.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { AcademyEventDoc } from '@/lib/types/domains/engagement';
import { extractTimestampMs } from '@/lib/utils/attendance-stats';
import { createTurnstileAudioEngine } from '@/lib/utils/turnstile-audio';

function formatEventDate(ms: number | null): string {
  if (!ms) return '—';
  return new Intl.DateTimeFormat('tr-TR', {
    timeZone: 'Europe/Istanbul',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(ms));
}

function rsvpTone(
  status: string
): 'success' | 'info' | 'danger' | 'neutral' {
  if (status === 'checked_in' || status === 'attended') return 'success';
  if (status === 'registered') return 'info';
  if (status === 'cancelled') return 'danger';
  return 'neutral';
}

export function TurnstileEventsDeskView() {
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

  const [events, setEvents] = useState<AcademyEventDoc[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [tickets, setTickets] = useState<DeskEventTicketRow[]>([]);
  const [directory, setDirectory] = useState<Record<string, MemberDirectoryMeta>>(
    {}
  );
  const [loadingEvents, setLoadingEvents] = useState<boolean>(true);
  const [loadingTickets, setLoadingTickets] = useState<boolean>(false);
  const [error, setError] = useState<unknown>(null);

  const [searchTerm, setSearchTerm] = useState<string>('');
  const [manualTicketCode, setManualTicketCode] = useState<string>('');
  const [busyTicketId, setBusyTicketId] = useState<string | null>(null);
  const [cameraModalOpen, setCameraModalOpen] = useState<boolean>(false);
  const [lastPass, setLastPass] = useState<RecordTurnstilePassResult | null>(
    null
  );

  const loadEvents = useCallback(async () => {
    setLoadingEvents(true);
    setError(null);
    try {
      const [evList, dirRes] = await Promise.all([
        turnstileService.listOrgEventsForDesk(orgId),
        turnstileService
          .getOrgMemberDirectory(orgId)
          .catch(() => ({ directory: {} as Record<string, MemberDirectoryMeta> })),
      ]);
      setEvents(evList);
      setDirectory(dirRes.directory);
      setSelectedEventId((prev) =>
        evList.some((e) => e.id === prev) ? prev : (evList[0]?.id ?? '')
      );
    } catch (err) {
      setError(err);
    } finally {
      setLoadingEvents(false);
    }
  }, [orgId]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const selectedEvent = useMemo(
    () => events.find((e) => e.id === selectedEventId) ?? null,
    [events, selectedEventId]
  );

  const loadTickets = useCallback(async () => {
    if (!selectedEvent) {
      setTickets([]);
      return;
    }
    setLoadingTickets(true);
    try {
      const list = await turnstileService.listEventRegistrationsForDesk(
        selectedEvent.id,
        selectedEvent.title
      );
      setTickets(list);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setLoadingTickets(false);
    }
  }, [selectedEvent, t]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const metrics = useMemo(() => {
    let checkedIn = 0;
    let remaining = 0;
    for (const row of tickets) {
      const st = row.registration.rsvpStatus;
      if (st === 'checked_in' || st === 'attended') checkedIn += 1;
      else if (st === 'registered') remaining += 1;
    }
    return { checkedIn, remaining, total: tickets.length };
  }, [tickets]);

  const filteredTickets = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return tickets;
    return tickets.filter((row) => {
      const code = (row.registration.ticketCode ?? '').toLowerCase();
      const name = (
        directory[row.registration.userId]?.fullName ?? row.registration.userId
      ).toLowerCase();
      return code.includes(q) || name.includes(q);
    });
  }, [directory, searchTerm, tickets]);

  const verifyTicket = async (
    ticketCode: string,
    method: 'qr' | 'manual',
    regId?: string
  ) => {
    const clean = ticketCode.trim();
    if (!clean) return;
    if (regId) setBusyTicketId(regId);
    try {
      const res = await callRecordTurnstilePass({
        orgId,
        scanCode: clean,
        accessMethod: method,
        direction: 'in',
        gateId: 'Etkinlik Kapısı',
      });
      setLastPass(res);
      if (res.result === 'granted') {
        audioRef.current.playGrantedBeep();
        toast.success(res.message);
        setManualTicketCode('');
        await Promise.all([loadTickets(), refreshInsideCount()]);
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
      setBusyTicketId(null);
    }
  };

  const handleManualVerifySubmit = (e: FormEvent) => {
    e.preventDefault();
    void verifyTicket(manualTicketCode, 'manual');
  };

  const rsvpLabel = (status: string): string => {
    if (status === 'checked_in') return t('turnstile.events.statusCheckedIn');
    if (status === 'attended') return t('turnstile.events.statusAttended');
    if (status === 'registered') return t('turnstile.events.statusRegistered');
    if (status === 'cancelled') return t('turnstile.events.statusCancelled');
    return status;
  };

  const columns: ColumnDef<DeskEventTicketRow>[] = [
    {
      key: 'ticketCode',
      label: t('turnstile.events.colTicket'),
      render: (row) => (
        <span className="font-mono text-xs font-semibold text-[var(--accent-primary)]">
          {row.registration.ticketCode || '—'}
        </span>
      ),
    },
    {
      key: 'attendee',
      label: t('turnstile.events.colAttendee'),
      render: (row) => {
        const meta = directory[row.registration.userId];
        return (
          <div>
            <div className="font-medium text-[var(--text-primary)]">
              {meta?.fullName ?? row.registration.userId}
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              {meta?.className || meta?.email || row.registration.userId}
            </div>
          </div>
        );
      },
    },
    {
      key: 'rsvpStatus',
      label: t('turnstile.events.colStatus'),
      render: (row) => (
        <Badge tone={rsvpTone(row.registration.rsvpStatus)}>
          {rsvpLabel(row.registration.rsvpStatus)}
        </Badge>
      ),
    },
    {
      key: 'checkedInAt',
      label: t('turnstile.events.colCheckedInAt'),
      render: (row) => (
        <span className="font-mono text-xs text-[var(--text-muted)] tabular-nums">
          {formatEventDate(extractTimestampMs(row.registration.checkedInAt))}
        </span>
      ),
    },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (row) => {
        const canAdmit =
          row.registration.rsvpStatus === 'registered' &&
          Boolean(row.registration.ticketCode);
        if (!canAdmit) return null;
        return (
          <Button
            variant="primary"
            size="sm"
            isSubmitting={busyTicketId === row.registration.id}
            onClick={() =>
              void verifyTicket(
                row.registration.ticketCode ?? '',
                'manual',
                row.registration.id
              )
            }
            leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
          >
            {t('turnstile.events.admitTicketCta')}
          </Button>
        );
      },
    },
  ];

  return (
    <DataStateBoundary
      loading={loadingEvents}
      error={error}
      isEmpty={events.length === 0}
      onRetry={() => void loadEvents()}
      emptyTitle={t('turnstile.events.noEventsTitle')}
      emptyDescription={t('turnstile.events.noEventsDesc')}
    >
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
                  {lastPass.message}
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
              <span>{t('turnstile.events.kpiCheckedIn')}</span>
              <TicketCheck className="h-4 w-4 text-[var(--status-success)]" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[var(--text-primary)]">
              {formatNumber(metrics.checkedIn)}
            </div>
          </Card>
          <Card className="p-4">
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>{t('turnstile.events.kpiRemaining')}</span>
              <Users className="h-4 w-4 text-[var(--accent-primary)]" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[var(--text-primary)]">
              {formatNumber(metrics.remaining)}
            </div>
          </Card>
          <Card className="p-4">
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>{t('turnstile.events.kpiTotalReg')}</span>
              <Calendar className="h-4 w-4 text-[var(--text-muted)]" />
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
                {t('turnstile.events.title')}
              </h3>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                {selectedEvent
                  ? `${selectedEvent.title} · ${formatEventDate(extractTimestampMs(selectedEvent.startsAt))}`
                  : t('turnstile.events.subtitle')}
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setCameraModalOpen(true)}
              leftIcon={<Camera className="h-4 w-4" />}
            >
              {t('turnstile.events.scanTicketQrCta')}
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            <Select
              value={selectedEventId}
              onChange={(e) => setSelectedEventId(e.target.value)}
              options={events.map((ev) => ({
                value: ev.id,
                label: ev.title,
              }))}
            />
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t('turnstile.events.searchPlaceholder')}
                className="pl-9"
              />
            </div>
            <form onSubmit={handleManualVerifySubmit} className="flex gap-2">
              <Input
                value={manualTicketCode}
                onChange={(e) => setManualTicketCode(e.target.value)}
                placeholder="EVT-XXXX"
                className="font-mono"
              />
              <Button
                type="submit"
                variant="secondary"
                disabled={!manualTicketCode.trim()}
                leftIcon={<QrCode className="h-4 w-4" />}
              >
                {t('turnstile.events.verifyCodeCta')}
              </Button>
            </form>
          </div>

          <DataStateBoundary
            loading={loadingTickets}
            error={null}
            isEmpty={filteredTickets.length === 0}
            onRetry={() => void loadTickets()}
            emptyTitle={t('turnstile.events.emptyTicketsTitle')}
            emptyDescription={t('turnstile.events.emptyTicketsDesc')}
          >
            <DataTable
              columns={columns}
              data={filteredTickets}
              getRowKey={(row) => row.registration.id}
            />
          </DataStateBoundary>
        </Card>

        <QrCameraScannerModal
          open={cameraModalOpen}
          onClose={() => setCameraModalOpen(false)}
          onDetected={(code) => {
            setCameraModalOpen(false);
            void verifyTicket(code, 'qr');
          }}
        />
      </div>
    </DataStateBoundary>
  );
}
