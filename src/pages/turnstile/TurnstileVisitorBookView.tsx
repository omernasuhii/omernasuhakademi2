// FILE: src/pages/turnstile/TurnstileVisitorBookView.tsx
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { BookUser, LogIn, LogOut, Users } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  type ColumnDef,
  DataStateBoundary,
  DataTable,
  FormField,
  Input,
  toast,
} from '@/components/ui';
import { useTurnstileContext } from '@/components/turnstile/TurnstileContextGuard';
import { callRecordTurnstilePass } from '@/lib/services/functions-client.service';
import { turnstileService } from '@/lib/services/turnstile.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { TurnstileLogDoc } from '@/lib/types/domains/institution-publisher';
import { extractTimestampMs } from '@/lib/utils/attendance-stats';
import { createTurnstileAudioEngine } from '@/lib/utils/turnstile-audio';

function formatVisitorDateTime(ms: number | null): string {
  if (!ms) return '—';
  return new Intl.DateTimeFormat('tr-TR', {
    timeZone: 'Europe/Istanbul',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(ms));
}

export function TurnstileVisitorBookView() {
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

  const [visitorName, setVisitorName] = useState<string>('');
  const [gateId, setGateId] = useState<string>('Ana Danışma');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [checkingOutKey, setCheckingOutKey] = useState<string | null>(null);

  const [allLogs, setAllLogs] = useState<TurnstileLogDoc[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const unsub = turnstileService.subscribeRecentOrgTurnstileLogs(
      orgId,
      60,
      (logs) => {
        if (!active) return;
        setAllLogs(logs);
        setLoading(false);
      },
      (err) => {
        if (!active) return;
        setError(err);
        setLoading(false);
      }
    );
    return () => {
      active = false;
      unsub();
    };
  }, [orgId]);

  const visitorLogs = useMemo(
    () => allLogs.filter((l) => l.entryCategory === 'visitor_pass'),
    [allLogs]
  );

  const activeVisitorsInside = useMemo(() => {
    const latestByVisitor = new Map<string, TurnstileLogDoc>();
    for (const log of visitorLogs) {
      const key = (log.visitorName ?? '').trim().toLowerCase();
      if (!key) continue;
      if (!latestByVisitor.has(key)) {
        latestByVisitor.set(key, log);
      }
    }
    return Array.from(latestByVisitor.values()).filter(
      (log) => log.direction === 'in'
    );
  }, [visitorLogs]);

  const handleVisitorCheckIn = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = visitorName.trim();
    if (cleanName.length < 2) {
      toast.warning(t('turnstile.visitors.nameTooShort'));
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await callRecordTurnstilePass({
        orgId,
        visitorName: cleanName,
        gateId: gateId.trim() || 'Ana Danışma',
        direction: 'in',
        accessMethod: 'manual',
      });
      if (res.result === 'granted') {
        audioRef.current.playGrantedBeep();
        toast.success(t('turnstile.visitors.checkInSuccess', { name: cleanName }));
        setVisitorName('');
        void refreshInsideCount();
      } else {
        audioRef.current.playDeniedBuzz();
        toast.warning(res.message);
      }
    } catch (err) {
      audioRef.current.playDeniedBuzz();
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVisitorCheckOut = async (log: TurnstileLogDoc) => {
    const name = (log.visitorName ?? '').trim();
    if (!name) return;
    setCheckingOutKey(log.id);
    try {
      const res = await callRecordTurnstilePass({
        orgId,
        visitorName: name,
        gateId: log.gateId || 'Ana Danışma',
        direction: 'out',
        accessMethod: 'manual',
      });
      if (res.result === 'granted') {
        audioRef.current.playGrantedBeep();
        toast.success(t('turnstile.visitors.checkOutSuccess', { name }));
        void refreshInsideCount();
      } else {
        toast.warning(res.message);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setCheckingOutKey(null);
    }
  };

  const columns: ColumnDef<TurnstileLogDoc>[] = [
    {
      key: 'occurredAt',
      label: t('turnstile.history.colTime'),
      render: (row) => (
        <span className="font-mono text-xs tabular-nums text-[var(--text-primary)]">
          {formatVisitorDateTime(extractTimestampMs(row.occurredAt))}
        </span>
      ),
    },
    {
      key: 'visitorName',
      label: t('turnstile.visitors.colVisitorName'),
      render: (row) => (
        <span className="font-medium text-[var(--text-primary)]">
          {row.visitorName || '—'}
        </span>
      ),
    },
    {
      key: 'gateId',
      label: t('turnstile.attendance.colGate'),
      render: (row) => (
        <span className="text-xs text-[var(--text-muted)]">{row.gateId}</span>
      ),
    },
    {
      key: 'direction',
      label: t('turnstile.history.colDirection'),
      render: (row) => (
        <Badge tone={row.direction === 'in' ? 'success' : 'neutral'}>
          {row.direction === 'in'
            ? t('turnstile.terminal.directionIn')
            : t('turnstile.terminal.directionOut')}
        </Badge>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="space-y-4 p-5 lg:col-span-5">
          <div className="flex items-center gap-2">
            <BookUser className="h-5 w-5 text-[var(--accent-primary)]" />
            <div>
              <h3 className="text-base font-semibold text-[var(--text-primary)]">
                {t('turnstile.visitors.formTitle')}
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                {t('turnstile.visitors.formSubtitle')}
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleVisitorCheckIn(e)} className="space-y-4">
            <FormField label={t('turnstile.visitors.nameLabel')} required>
              <Input
                value={visitorName}
                onChange={(e) => setVisitorName(e.target.value)}
                placeholder={t('turnstile.visitors.namePlaceholder')}
                required
              />
            </FormField>

            <FormField label={t('turnstile.terminal.gateLabel')}>
              <Input
                value={gateId}
                onChange={(e) => setGateId(e.target.value)}
                placeholder="Ana Danışma"
              />
            </FormField>

            <Button
              type="submit"
              variant="primary"
              isSubmitting={isSubmitting}
              disabled={visitorName.trim().length < 2}
              leftIcon={<LogIn className="h-4 w-4" />}
              className="w-full"
            >
              {t('turnstile.visitors.checkInCta')}
            </Button>
          </form>
        </Card>

        <Card className="space-y-4 p-5 lg:col-span-7">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-[var(--status-success)]" />
              <div>
                <h3 className="text-base font-semibold text-[var(--text-primary)]">
                  {t('turnstile.visitors.insideTitle')}
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  {t('turnstile.visitors.insideSubtitle')}
                </p>
              </div>
            </div>
            <Badge tone="success">
              {formatNumber(activeVisitorsInside.length)}
            </Badge>
          </div>

          <DataStateBoundary
            loading={loading}
            error={error}
            isEmpty={activeVisitorsInside.length === 0}
            emptyTitle={t('turnstile.visitors.emptyInsideTitle')}
            emptyDescription={t('turnstile.visitors.emptyInsideDesc')}
          >
            <div className="space-y-2.5">
              {activeVisitorsInside.map((visitor) => (
                <div
                  key={visitor.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-3"
                >
                  <div>
                    <div className="font-medium text-[var(--text-primary)]">
                      {visitor.visitorName}
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">
                      {visitor.gateId} ·{' '}
                      {formatVisitorDateTime(extractTimestampMs(visitor.occurredAt))}
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    isSubmitting={checkingOutKey === visitor.id}
                    onClick={() => void handleVisitorCheckOut(visitor)}
                    leftIcon={<LogOut className="h-3.5 w-3.5" />}
                  >
                    {t('turnstile.visitors.checkOutCta')}
                  </Button>
                </div>
              ))}
            </div>
          </DataStateBoundary>
        </Card>
      </div>

      <Card className="space-y-4 p-5">
        <div>
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            {t('turnstile.visitors.historyTitle')}
          </h3>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {t('turnstile.visitors.historySubtitle')}
          </p>
        </div>

        <DataStateBoundary
          loading={loading}
          error={error}
          isEmpty={visitorLogs.length === 0}
          emptyTitle={t('turnstile.visitors.emptyHistoryTitle')}
          emptyDescription={t('turnstile.visitors.emptyHistoryDesc')}
        >
          <DataTable
            columns={columns}
            data={visitorLogs}
            getRowKey={(row) => row.id}
          />
        </DataStateBoundary>
      </Card>
    </div>
  );
}
