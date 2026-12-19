// FILE: src/pages/turnstile/TurnstileLiveTerminalView.tsx
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  CreditCard,
  Keyboard,
  QrCode,
  Radio,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  FormField,
  Input,
  Select,
  toast,
} from '@/components/ui';
import { QrCameraScannerModal } from '@/components/turnstile/QrCameraScannerModal';
import { useTurnstileContext } from '@/components/turnstile/TurnstileContextGuard';
import {
  callRecordTurnstilePass,
  type RecordTurnstilePassResult,
  type TurnstileDirectionInput,
  type TurnstileScanMethodInput,
} from '@/lib/services/functions-client.service';
import {
  turnstileService,
  type MemberDirectoryMeta,
} from '@/lib/services/turnstile.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { TurnstileLogDoc } from '@/lib/types/domains/institution-publisher';
import { extractTimestampMs } from '@/lib/utils/attendance-stats';
import {
  attachHidScannerListener,
  classifyScannedCode,
} from '@/lib/utils/hid-scanner';
import { createTurnstileAudioEngine } from '@/lib/utils/turnstile-audio';

function formatClockOnly(ms: number | null): string {
  if (!ms) return '—';
  return new Intl.DateTimeFormat('tr-TR', {
    timeZone: 'Europe/Istanbul',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(ms));
}

export function TurnstileLiveTerminalView() {
  const { t } = useI18nStore();
  const { orgId, isMuted, refreshInsideCount } = useTurnstileContext();

  const audioRef = useRef(createTurnstileAudioEngine(isMuted));
  useEffect(() => {
    audioRef.current.setMuted(isMuted);
  }, [isMuted]);
  useEffect(() => {
    const engine = audioRef.current;
    return () => engine.dispose();
  }, []);

  const [hidEnabled, setHidEnabled] = useState<boolean>(true);
  const [directionMode, setDirectionMode] =
    useState<TurnstileDirectionInput>('auto');
  const [gateId, setGateId] = useState<string>('Ana Turnike');
  const [lateThreshold, setLateThreshold] = useState<string>('09:15');
  const [scanInput, setScanInput] = useState<string>('');
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [cameraModalOpen, setCameraModalOpen] = useState<boolean>(false);

  const [lastResult, setLastResult] =
    useState<RecordTurnstilePassResult | null>(null);
  const [recentLogs, setRecentLogs] = useState<TurnstileLogDoc[]>([]);
  const [memberDirectory, setMemberDirectory] = useState<
    Record<string, MemberDirectoryMeta>
  >({});
  const [loadingFeed, setLoadingFeed] = useState<boolean>(true);
  const [feedError, setFeedError] = useState<unknown>(null);

  useEffect(() => {
    let active = true;
    setLoadingFeed(true);
    setFeedError(null);

    void turnstileService
      .getOrgMemberDirectory(orgId)
      .then((res) => {
        if (active) setMemberDirectory(res.directory);
      })
      .catch(() => undefined);

    const unsubscribe = turnstileService.subscribeRecentOrgTurnstileLogs(
      orgId,
      15,
      (logs) => {
        if (!active) return;
        setRecentLogs(logs);
        setLoadingFeed(false);
      },
      (err) => {
        if (!active) return;
        setFeedError(err);
        setLoadingFeed(false);
      }
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, [orgId]);

  useEffect(() => {
    if (!lastResult) return;
    const timer = window.setTimeout(() => {
      setLastResult(null);
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [lastResult]);

  const processScan = useCallback(
    async (rawCode: string, accessMethod: TurnstileScanMethodInput) => {
      const clean = rawCode.trim();
      if (!clean || isScanning) return;
      setIsScanning(true);
      try {
        const res = await callRecordTurnstilePass({
          orgId,
          scanCode: clean,
          accessMethod,
          direction: directionMode,
          gateId,
          lateThresholdHHMM: lateThreshold,
        });
        setLastResult(res);
        setScanInput('');

        if (res.result === 'granted') {
          audioRef.current.playGrantedBeep();
          void refreshInsideCount();
        } else if (res.result === 'debounce') {
          audioRef.current.playDebounceTick();
        } else {
          audioRef.current.playDeniedBuzz();
        }
      } catch (err) {
        audioRef.current.playDeniedBuzz();
        toast.error(
          err instanceof Error ? err.message : t('errors.defaultMessage')
        );
      } finally {
        setIsScanning(false);
      }
    },
    [directionMode, gateId, isScanning, lateThreshold, orgId, refreshInsideCount, t]
  );

  useEffect(() => {
    return attachHidScannerListener({
      enabled: hidEnabled && !cameraModalOpen,
      onScan: (code) => {
        const classified = classifyScannedCode(code);
        const method: TurnstileScanMethodInput =
          classified.kind === 'card_uid' ? 'card' : 'qr';
        void processScan(code, method);
      },
    });
  }, [cameraModalOpen, hidEnabled, processScan]);

  const classifiedPreview = useMemo(() => {
    if (!scanInput.trim()) return null;
    return classifyScannedCode(scanInput);
  }, [scanInput]);

  const handleManualSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!scanInput.trim()) return;
    const kind = classifyScannedCode(scanInput).kind;
    const method: TurnstileScanMethodInput =
      kind === 'card_uid'
        ? 'card'
        : kind === 'event_ticket' || kind === 'library_reservation'
          ? 'qr'
          : 'manual';
    void processScan(scanInput, method);
  };

  return (
    <div className="space-y-6">
      {lastResult && (
        <Card
          role="status"
          aria-live="polite"
          className={`border-2 p-5 transition-all ${
            lastResult.result === 'granted'
              ? 'border-[var(--status-success)] bg-[var(--bg-surface)]'
              : lastResult.result === 'debounce'
                ? 'border-[var(--status-warning)] bg-[var(--bg-surface)]'
                : 'border-[var(--status-danger)] bg-[var(--bg-surface)]'
          }`}
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <div
                className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl ${
                  lastResult.result === 'granted'
                    ? 'bg-[var(--status-success)] text-[var(--text-on-accent)]'
                    : lastResult.result === 'debounce'
                      ? 'bg-[var(--status-warning)] text-[var(--text-on-accent)]'
                      : 'bg-[var(--status-danger)] text-[var(--text-on-danger)]'
                }`}
              >
                {lastResult.result === 'granted' ? (
                  <CheckCircle2 className="h-8 w-8" />
                ) : lastResult.result === 'debounce' ? (
                  <AlertTriangle className="h-8 w-8" />
                ) : (
                  <ShieldAlert className="h-8 w-8" />
                )}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-lg font-bold text-[var(--text-primary)]">
                    {lastResult.displayName}
                  </span>
                  {lastResult.direction && (
                    <Badge
                      tone={lastResult.direction === 'in' ? 'success' : 'info'}
                    >
                      {lastResult.direction === 'in'
                        ? t('turnstile.terminal.directionIn')
                        : t('turnstile.terminal.directionOut')}
                    </Badge>
                  )}
                  {lastResult.isLate && (
                    <Badge tone="warning">{t('turnstile.terminal.lateBadge')}</Badge>
                  )}
                  {lastResult.parentNotified && (
                    <Badge tone="info">
                      {t('turnstile.terminal.parentNotifiedBadge')}
                    </Badge>
                  )}
                </div>
                <p className="mt-1 text-sm font-medium text-[var(--text-primary)]">
                  {lastResult.message}
                </p>
                {lastResult.detailLabel && (
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    {lastResult.detailLabel} · {lastResult.reasonCode}
                  </p>
                )}
              </div>
            </div>
            <div className="font-mono text-xs text-[var(--text-muted)] tabular-nums">
              {formatClockOnly(lastResult.occurredAtMs)}
            </div>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="space-y-5 p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-[var(--text-primary)]">
                {t('turnstile.terminal.scannerTitle')}
              </h3>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                {t('turnstile.terminal.scannerSubtitle')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant={hidEnabled ? 'secondary' : 'outline'}
                size="sm"
                onClick={() => setHidEnabled((v) => !v)}
                leftIcon={<Radio className="h-3.5 w-3.5" />}
              >
                {hidEnabled
                  ? t('turnstile.terminal.hidActive')
                  : t('turnstile.terminal.hidPaused')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => setCameraModalOpen(true)}
                leftIcon={<Camera className="h-3.5 w-3.5" />}
              >
                {t('turnstile.terminal.openCameraCta')}
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FormField label={t('turnstile.terminal.gateLabel')}>
              <Input
                value={gateId}
                onChange={(e) => setGateId(e.target.value)}
                placeholder="Ana Turnike"
              />
            </FormField>
            <FormField label={t('turnstile.terminal.directionLabel')}>
              <Select
                value={directionMode}
                onChange={(e) =>
                  setDirectionMode(e.target.value as TurnstileDirectionInput)
                }
                options={[
                  { value: 'auto', label: t('turnstile.terminal.dirAuto') },
                  { value: 'in', label: t('turnstile.terminal.dirInOnly') },
                  { value: 'out', label: t('turnstile.terminal.dirOutOnly') },
                ]}
              />
            </FormField>
            <FormField label={t('turnstile.terminal.lateCutoffLabel')}>
              <Input
                type="time"
                value={lateThreshold}
                onChange={(e) => setLateThreshold(e.target.value)}
              />
            </FormField>
          </div>

          <form onSubmit={handleManualSubmit} className="space-y-3">
            <FormField
              label={t('turnstile.terminal.scanInputLabel')}
              hint={t('turnstile.terminal.scanInputHint')}
            >
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  data-hid-capture="true"
                  value={scanInput}
                  onChange={(e) => setScanInput(e.target.value)}
                  placeholder="RES-XXXX / EVT-XXXX / FOC-XXXX / RFID-NFC UID / E-posta"
                  className="font-mono text-sm"
                />
                <Button
                  type="submit"
                  variant="primary"
                  isSubmitting={isScanning}
                  disabled={!scanInput.trim()}
                  leftIcon={<QrCode className="h-4 w-4" />}
                  className="shrink-0"
                >
                  {t('turnstile.terminal.verifyAndPassCta')}
                </Button>
              </div>
            </FormField>

            {classifiedPreview && (
              <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                <Badge tone="info">{classifiedPreview.label}</Badge>
                <span className="font-mono">{classifiedPreview.normalizedCode}</span>
              </div>
            )}
          </form>

          <div className="grid grid-cols-1 gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs text-[var(--text-muted)] sm:grid-cols-3">
            <div className="flex items-center gap-2">
              <QrCode className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
              <span>{t('turnstile.terminal.legendQr')}</span>
            </div>
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
              <span>{t('turnstile.terminal.legendCard')}</span>
            </div>
            <div className="flex items-center gap-2">
              <Keyboard className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
              <span>{t('turnstile.terminal.legendHid')}</span>
            </div>
          </div>
        </Card>

        <Card className="space-y-4 p-6 lg:col-span-5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-[var(--text-primary)]">
                {t('turnstile.terminal.liveFeedTitle')}
              </h3>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                {t('turnstile.terminal.liveFeedSubtitle')}
              </p>
            </div>
            <Badge tone="success">{t('turnstile.terminal.realtimeBadge')}</Badge>
          </div>

          <DataStateBoundary
            loading={loadingFeed}
            error={feedError}
            isEmpty={recentLogs.length === 0}
            emptyTitle={t('turnstile.terminal.emptyFeedTitle')}
            emptyDescription={t('turnstile.terminal.emptyFeedDesc')}
          >
            <div className="max-h-[420px] space-y-2.5 overflow-y-auto pr-1">
              {recentLogs.map((log) => {
                const meta = log.userId
                  ? memberDirectory[log.userId]
                  : undefined;
                const displayName =
                  log.visitorName ||
                  meta?.fullName ||
                  log.qrTokenUsed ||
                  log.userId ||
                  'Geçiş';
                const ms = extractTimestampMs(log.occurredAt);
                return (
                  <div
                    key={log.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <UserCheck className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
                        <span className="truncate text-sm font-medium text-[var(--text-primary)]">
                          {displayName}
                        </span>
                        <Badge tone={log.direction === 'in' ? 'success' : 'neutral'}>
                          {log.direction === 'in' ? 'Giriş' : 'Çıkış'}
                        </Badge>
                        {log.isLate && <Badge tone="warning">Geç</Badge>}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                        <span>{log.gateId}</span>
                        <span>•</span>
                        <span>{log.entryCategory}</span>
                        <span>•</span>
                        <span className="uppercase">{log.accessMethod}</span>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-xs text-[var(--text-muted)] tabular-nums">
                      {formatClockOnly(ms)}
                    </span>
                  </div>
                );
              })}
            </div>
          </DataStateBoundary>
        </Card>
      </div>

      <QrCameraScannerModal
        open={cameraModalOpen}
        onClose={() => setCameraModalOpen(false)}
        onDetected={(code) => {
          setCameraModalOpen(false);
          void processScan(code, 'qr');
        }}
      />
    </div>
  );
}
