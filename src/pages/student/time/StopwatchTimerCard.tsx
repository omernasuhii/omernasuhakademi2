// FILE: src/pages/student/time/StopwatchTimerCard.tsx
import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Flag,
  Pause,
  Play,
  RotateCcw,
  Watch,
} from 'lucide-react';
import { Badge, Button, Card, toast } from '@/components/ui';
import type {
  RecordStudySessionInput,
  StudySessionLapEntry,
} from '@/lib/services/study-sessions.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { STUDY_TOOL_TYPES } from '@/lib/types/constants';
import type {
  CurriculumSubjectDoc,
  DailyProgramTask,
} from '@/lib/types/domains/academic';
import { formatDurationClock } from '@/lib/utils/study-time';
import {
  StudyContextSelectors,
  type StudyContextValue,
} from './StudyContextSelectors';

export interface StopwatchTimerCardProps {
  studentId: string;
  orgId: string | null;
  subjects: readonly CurriculumSubjectDoc[];
  todayTasks: readonly DailyProgramTask[];
  preferredLevelHint?: string | null;
  isSubmitting: boolean;
  onSaveSession: (input: RecordStudySessionInput) => Promise<void>;
  onRunningChange?: (running: boolean) => void;
}

export function StopwatchTimerCard({
  studentId,
  orgId,
  subjects,
  todayTasks,
  preferredLevelHint,
  isSubmitting,
  onSaveSession,
  onRunningChange,
}: StopwatchTimerCardProps) {
  const { t, formatNumber } = useI18nStore();
  const [isRunning, setIsRunning] = useState(false);
  const [startedAtMs, setStartedAtMs] = useState<number | null>(null);
  const [accumulatedMs, setAccumulatedMs] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [sessionStartIso, setSessionStartIso] = useState<string | null>(null);
  const [distractionCount, setDistractionCount] = useState(0);
  const [laps, setLaps] = useState<StudySessionLapEntry[]>([]);
  const [contextVal, setContextVal] = useState<StudyContextValue>({
    subjectId: '',
    topicId: '',
    dailyTaskId: '',
  });

  useEffect(() => {
    onRunningChange?.(isRunning);
  }, [isRunning, onRunningChange]);

  useEffect(() => {
    if (!isRunning && elapsedSeconds === 0) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isRunning, elapsedSeconds]);

  useEffect(() => {
    if (!isRunning || startedAtMs === null) return;
    const interval = window.setInterval(() => {
      const totalMs = accumulatedMs + (Date.now() - startedAtMs);
      setElapsedSeconds(Math.floor(totalMs / 1000));
    }, 250);
    return () => window.clearInterval(interval);
  }, [accumulatedMs, isRunning, startedAtMs]);

  const handleStart = () => {
    if (!sessionStartIso) {
      setSessionStartIso(new Date().toISOString());
    }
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

  const handleReset = () => {
    setIsRunning(false);
    setStartedAtMs(null);
    setAccumulatedMs(0);
    setElapsedSeconds(0);
    setSessionStartIso(null);
    setDistractionCount(0);
    setLaps([]);
  };

  const handleAddLap = () => {
    const currentTotal =
      startedAtMs !== null
        ? Math.floor((accumulatedMs + (Date.now() - startedAtMs)) / 1000)
        : elapsedSeconds;
    const prevTotal = laps.length > 0 ? laps[0].totalSeconds : 0;
    const lapEntry: StudySessionLapEntry = {
      lapNumber: laps.length + 1,
      lapSeconds: Math.max(0, currentTotal - prevTotal),
      totalSeconds: currentTotal,
      recordedAtIso: new Date().toISOString(),
    };
    setLaps((prev) => [lapEntry, ...prev].slice(0, 50));
  };

  const handleSave = async () => {
    const finalSecs =
      startedAtMs !== null
        ? Math.floor((accumulatedMs + (Date.now() - startedAtMs)) / 1000)
        : elapsedSeconds;
    if (finalSecs < 60) {
      toast.info(t('timeTools.minOneMinuteHint'));
      return;
    }
    handlePause();
    await onSaveSession({
      studentId,
      orgId,
      toolType: STUDY_TOOL_TYPES.STOPWATCH,
      plannedMinutes: 0,
      actualSeconds: finalSecs,
      distractionCount,
      subjectId: contextVal.subjectId || null,
      topicId: contextVal.topicId || null,
      dailyTaskId: contextVal.dailyTaskId || null,
      startedAtIso: sessionStartIso ?? new Date().toISOString(),
      endedAtIso: new Date().toISOString(),
      laps: [...laps].reverse(),
    });
    handleReset();
  };

  return (
    <Card padding="lg" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Watch className="h-5 w-5 text-[var(--accent-primary)]" />
          <div>
            <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
              {t('timeTools.stopwatchTitle')}
            </h2>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('timeTools.stopwatchSubtitle')}
            </p>
          </div>
        </div>

        <Badge tone={distractionCount > 0 ? 'warning' : 'neutral'}>
          {t('timeTools.distractionsBadge', {
            count: formatNumber(distractionCount),
          })}
        </Badge>
      </div>

      <div className="rounded-[var(--radius-xl)] bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] p-6 text-center space-y-4">
        <p className="text-[length:clamp(2.5rem,6vw,4.25rem)] font-bold font-mono tabular-nums tracking-tight text-[var(--text-primary)]">
          {formatDurationClock(elapsedSeconds)}
        </p>

        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {!isRunning ? (
            <Button
              variant="primary"
              size="lg"
              leftIcon={<Play className="h-4 w-4" />}
              disabled={isSubmitting}
              onClick={handleStart}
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

          <Button
            variant="ghost"
            size="md"
            leftIcon={<Flag className="h-4 w-4" />}
            disabled={!isRunning}
            onClick={handleAddLap}
          >
            {t('timeTools.addLapBtn')}
          </Button>

          <Button
            variant="ghost"
            size="md"
            leftIcon={<AlertTriangle className="h-4 w-4 text-[var(--status-warning)]" />}
            disabled={!isRunning}
            onClick={() => setDistractionCount((prev) => prev + 1)}
          >
            {t('timeTools.distractionBtn')}
          </Button>

          <Button
            variant="secondary"
            size="md"
            isSubmitting={isSubmitting}
            disabled={elapsedSeconds < 60}
            leftIcon={<CheckCircle2 className="h-4 w-4" />}
            onClick={() => void handleSave()}
          >
            {t('timeTools.saveSessionBtn')}
          </Button>

          <Button
            variant="ghost"
            size="md"
            leftIcon={<RotateCcw className="h-4 w-4" />}
            disabled={isSubmitting || (elapsedSeconds === 0 && !isRunning)}
            onClick={handleReset}
          >
            {t('timeTools.resetBtn')}
          </Button>
        </div>
      </div>

      {laps.length > 0 && (
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 max-h-44 overflow-y-auto space-y-1.5">
          <p className="text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)] uppercase tracking-wide">
            {t('timeTools.lapsListTitle')}
          </p>
          {laps.map((lap) => (
            <div
              key={lap.lapNumber}
              className="flex items-center justify-between text-[length:var(--text-xs)] py-1 border-b border-[var(--border-subtle)] last:border-b-0"
            >
              <span className="font-medium text-[var(--text-primary)]">
                #{formatNumber(lap.lapNumber)}
              </span>
              <span className="font-mono tabular-nums text-[var(--accent-primary)]">
                +{formatDurationClock(lap.lapSeconds)}
              </span>
              <span className="font-mono tabular-nums text-[var(--text-muted)]">
                {formatDurationClock(lap.totalSeconds)}
              </span>
            </div>
          ))}
        </div>
      )}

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
