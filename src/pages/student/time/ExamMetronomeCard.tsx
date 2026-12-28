// FILE: src/pages/student/time/ExamMetronomeCard.tsx
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Gauge,
  Pause,
  Play,
  RotateCcw,
  VolumeX,
} from 'lucide-react';
import { Badge, Button, Card, toast } from '@/components/ui';
import type { RecordStudySessionInput } from '@/lib/services/study-sessions.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { STUDY_TOOL_TYPES } from '@/lib/types/constants';
import type {
  AcademicTrack,
  CurriculumLevelDoc,
} from '@/lib/types/domains/academic';
import {
  createFocusAudioEngine,
  type MetronomeToneType,
} from '@/lib/utils/focus-audio';
import { formatDurationClock } from '@/lib/utils/study-time';
import {
  buildMetronomePresetsFromLevels,
  DEFAULT_EXAM_RULES,
  type DynamicExamMetronomePreset,
} from '@/lib/utils/taxonomy-resolver';
import { ExamMetronomeControls } from './ExamMetronomeControls';

export interface ExamMetronomeCardProps {
  studentId: string;
  orgId: string | null;
  examLevels?: readonly CurriculumLevelDoc[];
  studentTrackId?: string | null;
  tracks?: readonly AcademicTrack[];
  isSubmitting: boolean;
  onSaveSession: (input: RecordStudySessionInput) => Promise<void>;
  onRunningChange?: (running: boolean) => void;
}

export function ExamMetronomeCard({
  studentId,
  orgId,
  examLevels = [],
  studentTrackId = null,
  tracks = [],
  isSubmitting,
  onSaveSession,
  onRunningChange,
}: ExamMetronomeCardProps) {
  const { t, formatNumber } = useI18nStore();

  const dynamicPresets = useMemo<DynamicExamMetronomePreset[]>(
    () => buildMetronomePresetsFromLevels(examLevels, studentTrackId, tracks),
    [examLevels, studentTrackId, tracks]
  );

  const [presetKey, setPresetKey] = useState<string>(
    () => dynamicPresets[0]?.key ?? 'custom'
  );
  const [customMinutes, setCustomMinutes] = useState(
    DEFAULT_EXAM_RULES.defaultDurationMinutes
  );
  const [customPaceSeconds, setCustomPaceSeconds] = useState(
    DEFAULT_EXAM_RULES.rhythmTickSeconds
  );

  const [toneType, setToneType] = useState<MetronomeToneType>('bip');
  const [rhythmVolume, setRhythmVolume] = useState(0.7);
  const [blockVolume, setBlockVolume] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);

  const [isRunning, setIsRunning] = useState(false);
  const [startedAtMs, setStartedAtMs] = useState<number | null>(null);
  const [accumulatedMs, setAccumulatedMs] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [sessionStartIso, setSessionStartIso] = useState<string | null>(null);
  const [blockFlashActive, setBlockFlashActive] = useState(false);

  const audioRef = useRef(createFocusAudioEngine());
  const lastTickQuestionRef = useRef(0);
  const lastBlockRef = useRef(0);
  const completedRef = useRef(false);

  useEffect(() => {
    if (
      presetKey !== 'custom' &&
      dynamicPresets.length > 0 &&
      !dynamicPresets.some((p) => p.key === presetKey)
    ) {
      setPresetKey(dynamicPresets[0]?.key ?? 'custom');
    } else if (presetKey === 'custom' && dynamicPresets.length > 0 && elapsedSeconds === 0 && !isRunning) {
      // İlk yüklemede dinamik kademeler gelince ilk kademeyi öner
      if (customMinutes === DEFAULT_EXAM_RULES.defaultDurationMinutes && customPaceSeconds === DEFAULT_EXAM_RULES.rhythmTickSeconds) {
        setPresetKey(dynamicPresets[0]?.key ?? 'custom');
      }
    }
  }, [dynamicPresets, presetKey, elapsedSeconds, isRunning, customMinutes, customPaceSeconds]);

  const activePreset = useMemo(() => {
    const found =
      presetKey !== 'custom'
        ? dynamicPresets.find((p) => p.key === presetKey)
        : undefined;
    if (found) {
      return found;
    }
    const mins = Math.max(10, Math.min(240, Math.round(customMinutes) || 60));
    const pace = Math.max(
      15,
      Math.min(300, Math.round(customPaceSeconds) || 90)
    );
    return {
      key: 'custom',
      levelId: 'custom',
      label: t('timeTools.customPresetOption'),
      shortName: t('timeTools.customPresetOption'),
      totalMinutes: mins,
      paceSeconds: pace,
      blockMinutes: Array.isArray(DEFAULT_EXAM_RULES.blockAlertMinutes)
        ? (DEFAULT_EXAM_RULES.blockAlertMinutes[0] ?? 20)
        : DEFAULT_EXAM_RULES.blockAlertMinutes,
      totalQuestions: Math.max(1, Math.floor((mins * 60) / pace)),
      startTimeHint: null,
      wrongToCorrectDivisor: DEFAULT_EXAM_RULES.wrongToCorrectDivisor,
    };
  }, [dynamicPresets, presetKey, customMinutes, customPaceSeconds, t]);

  const totalExamSeconds = activePreset.totalMinutes * 60;
  const remainingExamSeconds = Math.max(0, totalExamSeconds - elapsedSeconds);
  const currentQuestion = Math.min(
    activePreset.totalQuestions,
    Math.floor(elapsedSeconds / activePreset.paceSeconds) + 1
  );
  const questionElapsedSecs = elapsedSeconds % activePreset.paceSeconds;
  const questionProgressPct = Math.min(
    100,
    Math.round((questionElapsedSecs / activePreset.paceSeconds) * 100)
  );
  const blockSeconds = activePreset.blockMinutes * 60;
  const currentBlockNumber = Math.floor(elapsedSeconds / blockSeconds) + 1;
  const blockProgressPct = Math.min(
    100,
    Math.round(((elapsedSeconds % blockSeconds) / blockSeconds) * 100)
  );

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

  const resetMetronome = useCallback(() => {
    setIsRunning(false);
    setStartedAtMs(null);
    setAccumulatedMs(0);
    setElapsedSeconds(0);
    setSessionStartIso(null);
    setBlockFlashActive(false);
    lastTickQuestionRef.current = 0;
    lastBlockRef.current = 0;
    completedRef.current = false;
  }, []);

  const finalizeSession = useCallback(
    async (actualSecs: number) => {
      if (actualSecs < 60) {
        toast.info(t('timeTools.minOneMinuteHint'));
        return;
      }
      await onSaveSession({
        studentId,
        orgId,
        toolType: STUDY_TOOL_TYPES.EXAM_METRONOME,
        plannedMinutes: activePreset.totalMinutes,
        actualSeconds: actualSecs,
        distractionCount: 0,
        startedAtIso: sessionStartIso ?? new Date().toISOString(),
        endedAtIso: new Date().toISOString(),
        presetCode: activePreset.key,
      });
      resetMetronome();
    },
    [
      activePreset.key,
      activePreset.totalMinutes,
      onSaveSession,
      orgId,
      resetMetronome,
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

      const blockIndex = Math.floor(secs / blockSeconds);
      if (secs > 0 && blockIndex > lastBlockRef.current) {
        lastBlockRef.current = blockIndex;
        setBlockFlashActive(true);
        window.setTimeout(() => setBlockFlashActive(false), 4500);
        if (!isMuted) audioRef.current.playBlockChime(blockVolume);
      }

      const tickIndex = Math.floor(secs / activePreset.paceSeconds);
      if (secs > 0 && tickIndex > lastTickQuestionRef.current) {
        lastTickQuestionRef.current = tickIndex;
        if (!isMuted) audioRef.current.playMetronomeTick(toneType, rhythmVolume);
      }

      if (secs >= totalExamSeconds && !completedRef.current) {
        completedRef.current = true;
        setIsRunning(false);
        setStartedAtMs(null);
        setAccumulatedMs(totalExamSeconds * 1000);
        if (!isMuted) audioRef.current.playSessionCompleteChime(blockVolume);
        void finalizeSession(totalExamSeconds);
      }
    }, 250);

    return () => window.clearInterval(interval);
  }, [
    accumulatedMs,
    activePreset.paceSeconds,
    blockSeconds,
    blockVolume,
    finalizeSession,
    isMuted,
    isRunning,
    rhythmVolume,
    startedAtMs,
    toneType,
    totalExamSeconds,
  ]);

  const handleStart = async () => {
    await audioRef.current.resumeIfSuspended();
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

  return (
    <Card padding="lg" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Gauge className="h-5 w-5 text-[var(--accent-primary)]" />
          <div>
            <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">{t('timeTools.metronomeTitle')}</h2>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">{t('timeTools.metronomeSubtitle')}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="neutral">
            {t('examBlueprint.metronomeSummaryBadge', {
              questions: formatNumber(activePreset.totalQuestions),
              minutes: formatNumber(activePreset.totalMinutes),
              seconds: formatNumber(activePreset.paceSeconds),
            })}
          </Badge>
          <Badge tone="accent">
            {t('timeTools.questionPaceBadge', {
              current: formatNumber(currentQuestion),
              total: formatNumber(activePreset.totalQuestions),
            })}
          </Badge>
        </div>
      </div>

      {blockFlashActive && (
        <div
          role="status"
          className="flex items-center gap-2.5 px-4 py-3 rounded-[var(--radius-md)] bg-[var(--status-warning-soft)] border border-[var(--status-warning)] text-[var(--status-warning)] text-[length:var(--text-sm)] font-semibold"
        >
          <Bell className="h-4 w-4 shrink-0" />
          <span>{t('timeTools.block20MinAlert')}</span>
        </div>
      )}

      <div className="rounded-[var(--radius-xl)] bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] p-6 space-y-5">
        <div className="text-center space-y-1">
          <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] uppercase tracking-wide">
            {t('timeTools.remainingExamTimeLabel')}
          </p>
          <p className="text-[length:clamp(2.25rem,5.5vw,3.75rem)] font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {formatDurationClock(remainingExamSeconds)}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <div className="flex justify-between text-[length:var(--text-xs)]">
              <span className="font-medium text-[var(--text-primary)]">
                {t('timeTools.questionBarLabel', {
                  num: formatNumber(currentQuestion),
                })}
              </span>
              <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                {questionElapsedSecs}s / {activePreset.paceSeconds}s
              </span>
            </div>
            <progress
              value={questionProgressPct}
              max={100}
              className="w-full h-2.5 overflow-hidden rounded-[var(--radius-full)] accent-[var(--accent-primary)]"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-[length:var(--text-xs)]">
              <span className="font-medium text-[var(--text-primary)]">
                {t('timeTools.block20MinBarLabel', {
                  num: formatNumber(currentBlockNumber),
                })}
              </span>
              <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                {blockProgressPct}%
              </span>
            </div>
            <progress
              value={blockProgressPct}
              max={100}
              className="w-full h-2.5 overflow-hidden rounded-[var(--radius-full)] accent-[var(--status-warning)]"
            />
          </div>
        </div>

        <ExamMetronomeControls
          presetKey={presetKey}
          presetOptions={dynamicPresets}
          onPresetChange={(key) => {
            setPresetKey(key);
            resetMetronome();
          }}
          customMinutes={customMinutes}
          onCustomMinutesChange={setCustomMinutes}
          customPaceSeconds={customPaceSeconds}
          onCustomPaceSecondsChange={setCustomPaceSeconds}
          toneType={toneType}
          onToneTypeChange={setToneType}
          rhythmVolume={rhythmVolume}
          onRhythmVolumeChange={setRhythmVolume}
          blockVolume={blockVolume}
          onBlockVolumeChange={setBlockVolume}
          isMuted={isMuted}
          onMuteChange={setIsMuted}
          lockPresetInputs={isRunning || elapsedSeconds > 0}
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
                : t('timeTools.startExamBtn')}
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
            variant="secondary"
            size="md"
            isSubmitting={isSubmitting}
            disabled={elapsedSeconds < 60}
            leftIcon={<CheckCircle2 className="h-4 w-4" />}
            onClick={() => {
              handlePause();
              void finalizeSession(elapsedSeconds);
            }}
          >
            {t('timeTools.finishAndSaveExamBtn')}
          </Button>

          <Button
            variant="ghost"
            size="md"
            leftIcon={
              isMuted ? (
                <VolumeX className="h-4 w-4" />
              ) : (
                <RotateCcw className="h-4 w-4" />
              )
            }
            disabled={isSubmitting || (elapsedSeconds === 0 && !isRunning)}
            onClick={resetMetronome}
          >
            {t('timeTools.resetBtn')}
          </Button>
        </div>
      </div>
    </Card>
  );
}
