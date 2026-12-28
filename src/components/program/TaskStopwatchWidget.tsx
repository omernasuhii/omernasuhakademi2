// FILE: src/components/program/TaskStopwatchWidget.tsx
import React, { useEffect, useState } from 'react';
import {
  AlertCircle, Check, ChevronDown, ChevronUp, Loader2, Pause, Play, Timer, Trash2,
} from 'lucide-react';
import { useI18nStore } from '@/lib/stores/i18n.store';

export const STOPWATCH_MIN_COMMIT_SECONDS = 10;
const STOPWATCH_MAX_SESSION_SECONDS = 21_600;
const STORAGE_PREFIX = 'focuson_stopwatch_';
const SESSION_ID_RE = /^[a-zA-Z0-9_-]{8,96}$/;

export interface ActiveStopwatchSessionState {
  sessionId: string;
  studentUid: string;
  weekStartIso: string;
  blockId: string;
  blockTitle: string;
  subjectTitle: string | null;
  plannedMinutes: number;
  existingStopwatchSeconds: number;
  startedAtMs: number;
  accumulatedSeconds: number;
  runningSinceMs: number | null;
}

export interface TaskStopwatchWidgetProps {
  actorUid: string;
  activeSession: ActiveStopwatchSessionState | null;
  isSubmitting: boolean;
  errorMessage: string | null;
  onUpdateSession: (next: ActiveStopwatchSessionState | null) => void;
  onCommitSession: (payload: {
    studentUid: string;
    weekStartIso: string;
    blockId: string;
    sessionId: string;
    startedAtMs: number;
    endedAtMs: number;
    elapsedSeconds: number;
    studentNote: string | null;
  }) => Promise<boolean>;
}

/** Adım 3.9 sunucu idempotency kuralıyla (/^[a-zA-Z0-9_-]{8,96}$/) uyumlu benzersiz oturum kimliği üretir. */
export function createStopwatchSessionId(): string {
  const rand = Math.random().toString(36).slice(2, 10).padEnd(8, '0');
  return `sw_${Date.now().toString(36)}_${rand}`;
}

export function readPersistedStopwatchSession(actorUid: string): ActiveStopwatchSessionState | null {
  const cleanUid = actorUid.trim();
  if (!cleanUid || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${cleanUid}`);
    if (!raw) return null;
    const p: unknown = JSON.parse(raw);
    if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
    const rec = p as Record<string, unknown>;
    if (
      typeof rec.sessionId !== 'string' || !SESSION_ID_RE.test(rec.sessionId) ||
      typeof rec.studentUid !== 'string' || !rec.studentUid.trim() ||
      typeof rec.weekStartIso !== 'string' || !rec.weekStartIso.trim() ||
      typeof rec.blockId !== 'string' || !rec.blockId.trim() ||
      typeof rec.blockTitle !== 'string' || !rec.blockTitle.trim() ||
      typeof rec.startedAtMs !== 'number' || !Number.isFinite(rec.startedAtMs) ||
      typeof rec.accumulatedSeconds !== 'number' || !Number.isFinite(rec.accumulatedSeconds)
    ) {
      return null;
    }
    return {
      sessionId: rec.sessionId, studentUid: rec.studentUid, weekStartIso: rec.weekStartIso,
      blockId: rec.blockId, blockTitle: rec.blockTitle,
      subjectTitle: typeof rec.subjectTitle === 'string' && rec.subjectTitle.trim() ? rec.subjectTitle : null,
      plannedMinutes: typeof rec.plannedMinutes === 'number' && Number.isFinite(rec.plannedMinutes) ? Math.max(1, Math.trunc(rec.plannedMinutes)) : 30,
      existingStopwatchSeconds: typeof rec.existingStopwatchSeconds === 'number' && Number.isFinite(rec.existingStopwatchSeconds) ? Math.max(0, Math.trunc(rec.existingStopwatchSeconds)) : 0,
      startedAtMs: Math.trunc(rec.startedAtMs),
      accumulatedSeconds: Math.min(STOPWATCH_MAX_SESSION_SECONDS, Math.max(0, Math.trunc(rec.accumulatedSeconds))),
      runningSinceMs: typeof rec.runningSinceMs === 'number' && Number.isFinite(rec.runningSinceMs) ? Math.trunc(rec.runningSinceMs) : null,
    };
  } catch { return null; }
}

export function writePersistedStopwatchSession(actorUid: string, session: ActiveStopwatchSessionState | null): void {
  const cleanUid = actorUid.trim();
  if (!cleanUid || typeof window === 'undefined') return;
  try {
    const key = `${STORAGE_PREFIX}${cleanUid}`;
    if (session === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(session));
  } catch { /* Private Mode / quota hatası kullanıcı akışını bozmaz */ }
}

function computeElapsedSeconds(session: ActiveStopwatchSessionState, nowMs: number): number {
  const liveDelta = session.runningSinceMs !== null ? Math.max(0, Math.floor((nowMs - session.runningSinceMs) / 1000)) : 0;
  return Math.min(STOPWATCH_MAX_SESSION_SECONDS, Math.max(0, session.accumulatedSeconds + liveDelta));
}

function formatHms(totalSeconds: number): string {
  const clamped = Math.max(0, Math.trunc(totalSeconds));
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const TaskStopwatchWidget: React.FC<TaskStopwatchWidgetProps> = ({
  actorUid, activeSession, isSubmitting, errorMessage, onUpdateSession, onCommitSession,
}) => {
  const { t } = useI18nStore();
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [note, setNote] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  useEffect(() => {
    setNote('');
    setConfirmDiscard(false);
    setNowMs(Date.now());
  }, [activeSession?.sessionId]);

  useEffect(() => {
    if (!activeSession || activeSession.runningSinceMs === null) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeSession]);

  if (!activeSession || !actorUid) return null;

  const isRunning = activeSession.runningSinceMs !== null;
  const elapsedSeconds = computeElapsedSeconds(activeSession, nowMs);
  const canCommit = elapsedSeconds >= STOPWATCH_MIN_COMMIT_SECONDS && !isSubmitting;
  const targetSeconds = Math.max(60, activeSession.plannedMinutes * 60);
  const totalWithPrevious = activeSession.existingStopwatchSeconds + elapsedSeconds;
  const progressPct = Math.min(100, Math.round((totalWithPrevious / targetSeconds) * 100));

  const handleToggleRun = () => {
    const now = Date.now();
    onUpdateSession(isRunning
      ? { ...activeSession, accumulatedSeconds: computeElapsedSeconds(activeSession, now), runningSinceMs: null }
      : { ...activeSession, runningSinceMs: now });
    setNowMs(now);
  };

  const handleCommit = async () => {
    if (!canCommit) return;
    const endedAtMs = Date.now();
    const finalElapsed = Math.max(STOPWATCH_MIN_COMMIT_SECONDS, computeElapsedSeconds(activeSession, endedAtMs));
    const safeStartedAtMs = Math.min(activeSession.startedAtMs, endedAtMs - finalElapsed * 1000);
    const ok = await onCommitSession({
      studentUid: activeSession.studentUid, weekStartIso: activeSession.weekStartIso,
      blockId: activeSession.blockId, sessionId: activeSession.sessionId,
      startedAtMs: safeStartedAtMs, endedAtMs, elapsedSeconds: finalElapsed,
      studentNote: note.trim() ? note.trim().slice(0, 240) : null,
    });
    if (ok) { setNote(''); setConfirmDiscard(false); onUpdateSession(null); }
  };

  const handleDiscardClick = () => {
    if (isSubmitting) return;
    if (elapsedSeconds < STOPWATCH_MIN_COMMIT_SECONDS) onUpdateSession(null);
    else setConfirmDiscard(true);
  };

  return (
    <aside
      aria-label={t('weeklyProgram.stopwatch.panelTitle')}
      className="fixed bottom-4 left-4 z-[64] w-[min(410px,calc(100vw-2rem))] overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-lg)] print:hidden"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${isRunning ? 'animate-pulse bg-[var(--accent-primary)]' : 'bg-[var(--status-warning)]'}`} aria-hidden="true" />
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-[var(--text-primary)]">{activeSession.blockTitle}</p>
            {activeSession.subjectTitle && <p className="truncate text-[10px] text-[var(--text-muted)]">{activeSession.subjectTitle}</p>}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-mono text-sm font-bold text-[var(--accent-primary)] tabular-nums">{formatHms(elapsedSeconds)}</span>
          <button
            type="button"
            onClick={() => setIsCollapsed((p) => !p)}
            aria-label={isCollapsed ? t('weeklyProgram.stopwatch.expandAria') : t('weeklyProgram.stopwatch.collapseAria')}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
          >
            {isCollapsed ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
          </button>
        </div>
      </div>

      <div className="h-1 w-full bg-[var(--bg-surface-elevated)]">
        <div className="h-full bg-[var(--accent-primary)] transition-all duration-300" style={{ width: `${progressPct}%` }} />
      </div>

      {!isCollapsed && (
        <div className="flex flex-col gap-2.5 p-3.5">
          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] tabular-nums">
            <span className="inline-flex items-center gap-1"><Timer className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" /><span>{t('weeklyProgram.stopwatch.panelTitle')}</span></span>
            <span>{Math.floor(totalWithPrevious / 60)} / {activeSession.plannedMinutes} dk (%{progressPct})</span>
          </div>

          <input
            type="text"
            maxLength={240}
            value={note}
            disabled={isSubmitting}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t('weeklyProgram.stopwatch.notePlaceholder')}
            className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none"
          />

          {errorMessage && (
            <div role="alert" className="flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--status-danger)]/40 bg-[var(--status-danger-soft)] px-2.5 py-1.5 text-[11px] text-[var(--status-danger)]">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          {confirmDiscard ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--status-warning)]/50 bg-[var(--status-warning-soft)] px-2.5 py-2 text-xs">
              <span className="font-medium text-[var(--text-primary)]">{t('weeklyProgram.stopwatch.discardConfirmText')}</span>
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={() => setConfirmDiscard(false)} className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)]">{t('weeklyProgram.stopwatch.discardConfirmNo')}</button>
                <button type="button" onClick={() => { setConfirmDiscard(false); onUpdateSession(null); }} className="rounded-[var(--radius-sm)] bg-[var(--status-danger)] px-2 py-1 text-[11px] font-semibold text-white">{t('weeklyProgram.stopwatch.discardConfirmYes')}</button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button type="button" disabled={isSubmitting} onClick={handleToggleRun} className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-50">
                  {isRunning ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
                  <span>{isRunning ? t('weeklyProgram.stopwatch.pauseButton') : t('weeklyProgram.stopwatch.resumeButton')}</span>
                </button>
                <button type="button" disabled={isSubmitting} onClick={handleDiscardClick} title={t('weeklyProgram.stopwatch.discardButton')} aria-label={t('weeklyProgram.stopwatch.discardButton')} className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:border-[var(--status-danger)] hover:text-[var(--status-danger)] disabled:opacity-50">
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
              <button type="button" disabled={!canCommit} onClick={() => void handleCommit()} className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-55">
                {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                <span>{isSubmitting ? t('weeklyProgram.stopwatch.committingButton') : t('weeklyProgram.stopwatch.commitButton')}</span>
              </button>
            </div>
          )}

          {elapsedSeconds < STOPWATCH_MIN_COMMIT_SECONDS && (
            <p className="text-[11px] text-[var(--text-muted)]">{t('weeklyProgram.stopwatch.minSecondsHint')}</p>
          )}
        </div>
      )}
    </aside>
  );
};
