// FILE: src/pages/student/time/PomodoroTimerCard.tsx
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Coffee,
  Pause,
  Play,
  RotateCcw,
  Timer,
} from 'lucide-react';
import { Badge, Button, Card, toast } from '@/components/ui';
import type { RecordStudySessionInput } from '@/lib/services/study-sessions.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { STUDY_TOOL_TYPES } from '@/lib/types/constants';
import type {
  CurriculumSubjectDoc,
  DailyProgramTask,
} from '@/lib/types/domains/academic';
import { createFocusAudioEngine } from '@/lib/utils/focus-audio';
import { formatDurationClock } from '@/lib/utils/study-time';
import {
  PomodoroPresetControls,
  type PomodoroPresetKey,
} from './PomodoroPresetControls';
import {
  StudyContextSelectors,
  type StudyContextValue,
} from './StudyContextSelectors';

type PomodoroPhase = 'focus' | 'short_break' | 'long_break';

const PRESET_DURATIONS: Record<
  Exclude<PomodoroPresetKey, 'custom'>,
  { focusMin: number; breakMin: number }
> = {
  '25_5': { focusMin: 25, breakMin: 5 },
  '40_10': { focusMin: 40, breakMin: 10 },
  '50_10': { focusMin: 50, breakMin: 10 },
};

export interface PomodoroTimerCardProps {
  studentId: string;
  orgId: string | null;
  subjects: readonly CurriculumSubjectDoc[];
  todayTasks: readonly DailyProgramTask[];
  preferredLevelHint?: string | null;
  isSubmitting: boolean;
  onSaveSession: (input: RecordStudySessionInput) => Promise<void>;
  onRunningChange?: (running: boolean) => void;
}

export function PomodoroTimerCard({
  studentId,
  orgId,
  subjects,
  todayTasks,
  preferredLevelHint,
  isSubmitting,
  onSaveSession,
  onRunningChange,
}: PomodoroTimerCardProps) {
  const { t, formatNumber } = useI18nStore();
  const [preset, setPreset] = useState<PomodoroPresetKey>('25_5');
  const [customFocusMin, setCustomFocusMin] = useState(30);
  const [customBreakMin, setCustomBreakMin] = useState(5);
  const [phase, setPhase] = useState<PomodoroPhase>('focus');
  const [completedFocusCount, setCompletedFocusCount] = useState(0);

  const [isRunning, setIsRunning] = useState(false);
  const [startedAtMs, setStartedAtMs] = useState<number | null>(null);
  const [accumulatedMs, setAccumulatedMs] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [sessionStartIso, setSessionStartIso] = useState<string | null>(null);
  const [distractionCount, setDistractionCount] = useState(0);
  const [contextVal, setContextVal] = useState<StudyContextValue>({
    subjectId: '',
    topicId: '',
    dailyTaskId: '',
  });

  const audioRef = useRef(createFocusAudioEngine());
  const completionHandledRef = useRef(false);

  const activeFocusMinutes = useMemo(() => {
    if (preset === 'custom') {
      return Math.max(5, Math.min(120, Math.round(customFocusMin) || 25));
    }
    return PRESET_DURATIONS[preset].focusMin;
  }, [preset, customFocusMin]);

  const activeBreakMinutes = useMemo(() => {
    if (phase === 'long_break') return 15;
    if (preset === 'custom') {
      return Math.max(1, Math.min(30, Math.round(customBreakMin) || 5));
    }
    return PRESET_DURATIONS[preset].breakMin;
  }, [preset, customBreakMin, phase]);

  const targetSeconds =
    (phase === 'focus' ? activeFocusMinutes : activeBreakMinutes) * 60;
  const remainingSeconds = Math.max(0, targetSeconds - elapsedSeconds);
  const progressPct =
    targetSeconds > 0
      ? Math.min(100, Math.round((elapsedSeconds / targetSeconds) * 100))
      : 0;

  useEffect(() => {
    onRunningChange?.(isRunning);
  }, [isRunning, onRunningChange]);

  useEffect(() => {
    const engine = audioRef.current;
    return () => engine.dispose();
  }, []);

  useEffect(() => {
    if (!isRunning && elapsedSeconds === 0) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isRunning, elapsedSeconds]);

  const resetTimerState = useCallback(
    (nextPhase: PomodoroPhase = phase) => {
      setIsRunning(false);
      setStartedAtMs(null);
      setAccumulatedMs(0);
      setElapsedSeconds(0);
      setSessionStartIso(null);
      setDistractionCount(0);
      setPhase(nextPhase);
      completionHandledRef.current = false;
    },
    [phase]
  );

  const finalizeFocusBlock = useCallback(
    async (actualSecs: number) => {
      if (actualSecs < 60) {
        toast.info(t('timeTools.minOneMinuteHint'));
        resetTimerState('focus');
        return;
      }
      await onSaveSession({
        studentId,
        orgId,
        toolType: STUDY_TOOL_TYPES.POMODORO,
        plannedMinutes: activeFocusMinutes,
        actualSeconds: actualSecs,
        distractionCount,
        subjectId: contextVal.subjectId || null,
        topicId: contextVal.topicId || null,
        dailyTaskId: contextVal.dailyTaskId || null,
        startedAtIso: sessionStartIso ?? new Date().toISOString(),
        endedAtIso: new Date().toISOString(),
      });
      const nextCount = completedFocusCount + 1;
      setCompletedFocusCount(nextCount);
      resetTimerState(nextCount % 4 === 0 ? 'long_break' : 'short_break');
    },
    [
      activeFocusMinutes,
      completedFocusCount,
      contextVal.dailyTaskId,
      contextVal.subjectId,
      contextVal.topicId,
      distractionCount,
      onSaveSession,
      orgId,
      resetTimerState,
      sessionStartIso,
      studentId,
      t,
    ]
  );

  useEffect(() => {
    if (!isRunning || startedAtMs === null) return;
    const interval = window.setInterval(() => {
      const totalMs = accumulatedMs + (Date.now() - startedAtMs);
      const secs = Math.floor(totalMs / 1000);
      setElapsedSeconds(secs);

      if (secs >= targetSeconds && !completionHandledRef.current) {
        completionHandledRef.current = true;
        setIsRunning(false);
        setStartedAtMs(null);
        setAccumulatedMs(targetSeconds * 1000);
        audioRef.current.playSessionCompleteChime(0.85);

        if (phase === 'focus') {
          void finalizeFocusBlock(targetSeconds);
        } else {
          toast.success(t('timeTools.breakCompletedToast'));
          resetTimerState('focus');
        }
      }
    }, 250);

    return () => window.clearInterval(interval);
  }, [
    accumulatedMs,
    finalizeFocusBlock,
    isRunning,
    phase,
    resetTimerState,
    startedAtMs,
    t,
    targetSeconds,
  ]);

  const handleStart = async () => {
    await audioRef.current.resumeIfSuspended();
    completionHandledRef.current = false;
    if (!sessionStartIso) setSessionStartIso(new Date().toISOString());
    setStartedAtMs(Date.now());
    setIsRunning(true);
  };

  const handlePause = () => {
    if (startedAtMs !== null) {
      const nextAccum = accumulatedMs + (Date.now() - startedAtMs);
      setAccumulatedMs(nextAccum);
      setElapsedSeconds(Math.floor(nextAccum / 1000));
    }
    setStartedAtMs(null);
    setIsRunning(false);
  };

  const handleCompleteEarly = async () => {
    const totalMs =
      accumulatedMs + (isRunning && startedAtMs ? Date.now() - startedAtMs : 0);
    handlePause();
    await finalizeFocusBlock(Math.floor(totalMs / 1000));
  };

  return (
    <Card padding="lg" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {phase === 'focus' ? (
            <Timer className="h-5 w-5 text-[var(--accent-primary)]" />
          ) : (
            <Coffee className="h-5 w-5 text-[var(--status-success)]" />
          )}
          <div>
            <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
              {phase === 'focus'
                ? t('timeTools.pomodoroFocusPhase')
                : phase === 'long_break'
                  ? t('timeTools.pomodoroLongBreakPhase')
                  : t('timeTools.pomodoroShortBreakPhase')}
            </h2>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('timeTools.completedRoundsLabel', {
                count: formatNumber(completedFocusCount),
              })}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Badge tone={phase === 'focus' ? 'accent' : 'success'}>
            {phase === 'focus'
              ? t('timeTools.phaseFocusBadge')
              : t('timeTools.phaseBreakBadge')}
          </Badge>
          {phase === 'focus' && (
            <Badge tone={distractionCount > 0 ? 'warning' : 'neutral'}>
              {t('timeTools.distractionsBadge', {
                count: formatNumber(distractionCount),
              })}
            </Badge>
          )}
        </div>
      </div>

      <PomodoroPresetControls
        preset={preset}
        onPresetChange={(next) => {
          setPreset(next);
          resetTimerState('focus');
        }}
        customFocusMin={customFocusMin}
        onCustomFocusMinChange={setCustomFocusMin}
        customBreakMin={customBreakMin}
        onCustomBreakMinChange={setCustomBreakMin}
        disabled={isRunning || elapsedSeconds > 0}
      />

      <div className="rounded-[var(--radius-xl)] bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] p-6 text-center space-y-4">
        <p className="text-[length:clamp(2.5rem,6vw,4.25rem)] font-bold font-mono tabular-nums tracking-tight text-[var(--text-primary)]">
          {formatDurationClock(remainingSeconds)}
        </p>
        <progress
          value={progressPct}
          max={100}
          aria-label={t('timeTools.pomodoroProgressAria')}
          className="w-full max-w-md mx-auto h-2.5 overflow-hidden rounded-[var(--radius-full)] accent-[var(--accent-primary)]"
        />

        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
          {!isRunning ? (
            <Button
              variant="primary"
              size="lg"
              leftIcon={<Play className="h-4 w-4" />}
              disabled={isSubmitting}
              onClick={() => void handleStart()}
            >
              {elapsedSeconds > 0
                ? t('timeTools.resumeBtn')
                : t('timeTools.startBtn')}
            </Button>
          ) : (
            <Button
              variant="outline"
              size="lg"
              leftIcon={<Pause className="h-4 w-4" />}
              onClick={handlePause}
            >
              {t('timeTools.pauseBtn')}
            </Button>
          )}

          {phase === 'focus' && (
            <Button
              variant="ghost"
              size="md"
              leftIcon={
                <AlertTriangle className="h-4 w-4 text-[var(--status-warning)]" />
              }
              disabled={!isRunning}
              onClick={() => setDistractionCount((prev) => prev + 1)}
            >
              {t('timeTools.distractionBtn')}
            </Button>
          )}

          {phase === 'focus' && elapsedSeconds >= 60 && (
            <Button
              variant="secondary"
              size="md"
              isSubmitting={isSubmitting}
              leftIcon={<CheckCircle2 className="h-4 w-4" />}
              onClick={() => void handleCompleteEarly()}
            >
              {t('timeTools.completeEarlyAndSaveBtn')}
            </Button>
          )}

          <Button
            variant="ghost"
            size="md"
            leftIcon={<RotateCcw className="h-4 w-4" />}
            disabled={isSubmitting || (elapsedSeconds === 0 && !isRunning)}
            onClick={() => resetTimerState(phase)}
          >
            {t('timeTools.resetBtn')}
          </Button>
        </div>
      </div>

      <StudyContextSelectors
        value={contextVal}
        onChange={setContextVal}
        subjects={subjects}
        todayTasks={todayTasks}
        preferredLevelHint={preferredLevelHint}
        disabled={isSubmitting}
      />
    </Card>
  );
}
