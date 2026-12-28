// FILE: src/pages/admin/curriculum/LevelSubjectBlueprintEditor.tsx
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Clock, Gauge, Layers, Plus, Sparkles, Trash2 } from 'lucide-react';
import { Badge, Button, Input, Select } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  AcademicTrack,
  CurriculumSubjectDoc,
  ExamLevelSubjectBlueprint,
  ExamRhythmMode,
} from '@/lib/types/domains/academic';
import {
  computeAutoRhythmSeconds,
  computeLevelQuestionSummary,
} from '@/lib/utils/exam-blueprint';

export interface LevelSubjectBlueprintEditorProps {
  blueprints: readonly ExamLevelSubjectBlueprint[];
  onChangeBlueprints: (next: ExamLevelSubjectBlueprint[]) => void;
  subjects: readonly CurriculumSubjectDoc[];
  tracks: readonly AcademicTrack[];
  wrongDivisor: string;
  onWrongDivisorChange: (value: string) => void;
  durationMinutes: string;
  onDurationMinutesChange: (value: string) => void;
  bufferMinutes: string;
  onBufferMinutesChange: (value: string) => void;
  rhythmMode: ExamRhythmMode;
  onRhythmModeChange: (mode: ExamRhythmMode) => void;
  rhythmSeconds: string;
  onRhythmSecondsChange: (value: string) => void;
  startTimeHint: string;
  onStartTimeHintChange: (value: string) => void;
  blockAlertsStr: string;
  onBlockAlertsStrChange: (value: string) => void;
}

export function LevelSubjectBlueprintEditor({
  blueprints,
  onChangeBlueprints,
  subjects,
  tracks,
  wrongDivisor,
  onWrongDivisorChange,
  durationMinutes,
  onDurationMinutesChange,
  bufferMinutes,
  onBufferMinutesChange,
  rhythmMode,
  onRhythmModeChange,
  rhythmSeconds,
  onRhythmSecondsChange,
  startTimeHint,
  onStartTimeHintChange,
  blockAlertsStr,
  onBlockAlertsStrChange,
}: LevelSubjectBlueprintEditorProps) {
  const { t } = useI18nStore();
  const [selectedSubjectToAdd, setSelectedSubjectToAdd] = useState('');
  const [newQuestionCount, setNewQuestionCount] = useState('20');

  const subjectNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of subjects) {
      map.set(s.id, s.name);
    }
    return map;
  }, [subjects]);

  const activeTracks = useMemo(
    () => tracks.filter((tr) => tr.isActive),
    [tracks]
  );

  const availableSubjectOptions = useMemo(() => {
    const usedIds = new Set(blueprints.map((b) => b.subjectId));
    return subjects
      .filter((s) => s.isActive && !usedIds.has(s.id))
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((s) => ({
        value: s.id,
        label: s.name,
      }));
  }, [subjects, blueprints]);

  const summary = useMemo(
    () => computeLevelQuestionSummary(blueprints, activeTracks),
    [blueprints, activeTracks]
  );

  const parsedDuration = Math.max(0, Number(durationMinutes) || 0);
  const parsedBuffer = Math.max(0, Number(bufferMinutes) || 0);

  const autoRhythm = useMemo(
    () =>
      computeAutoRhythmSeconds({
        durationMinutes: parsedDuration,
        effectiveQuestionCount: summary.effectiveQuestionsPerStudent,
        bufferMinutes: parsedBuffer,
      }),
    [parsedDuration, summary.effectiveQuestionsPerStudent, parsedBuffer]
  );

  const displayedRhythm =
    rhythmMode === 'auto'
      ? autoRhythm.effectivePaceSeconds
      : Math.max(10, Math.round(Number(rhythmSeconds) || autoRhythm.effectivePaceSeconds));

  const trackEntries = useMemo(
    () => Object.entries(summary.trackQuestionTotals),
    [summary.trackQuestionTotals]
  );

  const reindex = (rows: ExamLevelSubjectBlueprint[]): ExamLevelSubjectBlueprint[] =>
    rows.map((row, idx) => ({
      ...row,
      orderIndex: (idx + 1) * 10,
    }));

  const handleAddSubject = () => {
    const targetId = selectedSubjectToAdd || availableSubjectOptions[0]?.value || '';
    if (!targetId) return;
    const parsedCount = Math.min(300, Math.max(1, Math.round(Number(newQuestionCount) || 20)));
    const next = reindex([
      ...blueprints,
      {
        subjectId: targetId,
        questionCount: parsedCount,
        orderIndex: (blueprints.length + 1) * 10,
      },
    ]);
    onChangeBlueprints(next);
    setSelectedSubjectToAdd('');
    setNewQuestionCount('20');
  };

  const handleRemoveRow = (subjectId: string) => {
    onChangeBlueprints(
      reindex(blueprints.filter((row) => row.subjectId !== subjectId))
    );
  };

  const handleMoveRow = (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= blueprints.length) return;
    const copy = [...blueprints];
    const current = copy[index];
    const target = copy[targetIdx];
    if (!current || !target) return;
    copy[index] = target;
    copy[targetIdx] = current;
    onChangeBlueprints(reindex(copy));
  };

  const handleQuestionCountChange = (subjectId: string, rawVal: string) => {
    const parsed = Math.min(300, Math.max(1, Math.round(Number(rawVal) || 1)));
    onChangeBlueprints(
      blueprints.map((row) =>
        row.subjectId === subjectId ? { ...row, questionCount: parsed } : row
      )
    );
  };

  const handleToggleRowTrack = (subjectId: string, trackCode: string) => {
    onChangeBlueprints(
      blueprints.map((row) => {
        if (row.subjectId !== subjectId) return row;
        const current = row.applicableTrackIds ?? [];
        const exists = current.includes(trackCode);
        const nextTracks = exists
          ? current.filter((item) => item !== trackCode)
          : [...current, trackCode];
        return {
          ...row,
          applicableTrackIds: nextTracks.length > 0 ? nextTracks : undefined,
        };
      })
    );
  };

  return (
    <div className="space-y-4">
      {/* Üst Canlı Özet Şeridi (3 Mini KPI) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('examBlueprint.kpiCatalogTotal')}
            </span>
            <Layers className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
          </div>
          <p className="mt-1 text-[length:var(--text-lg)] font-bold tabular-nums text-[var(--text-primary)]">
            {summary.catalogTotalQuestions}{' '}
            <span className="text-[length:var(--text-xs)] font-normal text-[var(--text-muted)]">
              {t('examBlueprint.questionUnit')}
            </span>
          </p>
        </div>

        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('examBlueprint.kpiEffectiveStudent')}
            </span>
            <Clock className="h-4 w-4 text-[var(--status-info)]" aria-hidden="true" />
          </div>
          <p className="mt-1 text-[length:var(--text-lg)] font-bold tabular-nums text-[var(--text-primary)]">
            {summary.effectiveQuestionsPerStudent}{' '}
            <span className="text-[length:var(--text-xs)] font-normal text-[var(--text-muted)]">
              {t('examBlueprint.questionUnit')}
            </span>
          </p>
          {trackEntries.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {trackEntries.map(([code, total]) => (
                <Badge key={code} tone="info" size="sm">
                  {code}: {total}
                </Badge>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('examBlueprint.kpiCalculatedRhythm')}
            </span>
            <Gauge className="h-4 w-4 text-[var(--status-success)]" aria-hidden="true" />
          </div>
          <div className="mt-1 flex items-center gap-2">
            <p className="text-[length:var(--text-lg)] font-bold tabular-nums text-[var(--text-primary)]">
              {displayedRhythm}{' '}
              <span className="text-[length:var(--text-xs)] font-normal text-[var(--text-muted)]">
                {t('examBlueprint.secPerQuestionUnit')}
              </span>
            </p>
            <Badge tone={rhythmMode === 'auto' ? 'accent' : 'warning'} size="sm">
              {rhythmMode === 'auto'
                ? t('examBlueprint.rhythmAutoBadge')
                : t('examBlueprint.rhythmManualBadge')}
            </Badge>
          </div>
        </div>
      </div>

      {/* Ders & Soru Sayısı Matrisi */}
      <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              {t('examBlueprint.matrixSectionTitle')}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('examBlueprint.matrixSectionHint')}
            </p>
          </div>
          <Badge tone="neutral" size="sm">
            {t('examBlueprint.subjectCountBadge', { count: blueprints.length })}
          </Badge>
        </div>

        {blueprints.length === 0 ? (
          <div className="rounded-[var(--radius-sm)] border border-dashed border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-4 text-center text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {t('examBlueprint.matrixEmptyHint')}
          </div>
        ) : (
          <div className="space-y-2">
            {blueprints.map((row, idx) => {
              const label = subjectNameMap.get(row.subjectId) ?? row.subjectId;
              const selectedTracks = row.applicableTrackIds ?? [];
              return (
                <div
                  key={row.subjectId}
                  className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 flex flex-col gap-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <div className="inline-flex items-center gap-0.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={idx === 0}
                          aria-label={t('adminCurriculum.moveUp')}
                          onClick={() => handleMoveRow(idx, -1)}
                        >
                          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={idx === blueprints.length - 1}
                          aria-label={t('adminCurriculum.moveDown')}
                          onClick={() => handleMoveRow(idx, 1)}
                        >
                          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                      <span className="font-semibold text-[length:var(--text-sm)] text-[var(--text-primary)] truncate">
                        {label}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="w-24">
                        <Input
                          type="number"
                          min={1}
                          max={300}
                          aria-label={t('examBlueprint.questionCountAria', { subject: label })}
                          value={String(row.questionCount)}
                          onChange={(e) =>
                            handleQuestionCountChange(row.subjectId, e.target.value)
                          }
                        />
                      </div>
                      <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                        {t('examBlueprint.questionUnit')}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={t('examBlueprint.removeSubjectAria', { subject: label })}
                        onClick={() => handleRemoveRow(row.subjectId)}
                      >
                        <Trash2
                          className="h-3.5 w-3.5 text-[var(--status-danger)]"
                          aria-hidden="true"
                        />
                      </Button>
                    </div>
                  </div>

                  {activeTracks.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--border-subtle)]">
                      <span className="text-[length:var(--text-xs)] text-[var(--text-muted)] mr-1">
                        {t('examBlueprint.trackRestrictionLabel')}:
                      </span>
                      {selectedTracks.length === 0 && (
                        <Badge tone="neutral" size="sm">
                          {t('examBlueprint.allTracksBadge')}
                        </Badge>
                      )}
                      {activeTracks.map((tr) => {
                        const active = selectedTracks.includes(tr.code);
                        return (
                          <Button
                            key={tr.id}
                            type="button"
                            size="sm"
                            variant={active ? 'secondary' : 'outline'}
                            onClick={() => handleToggleRowTrack(row.subjectId, tr.code)}
                          >
                            {tr.shortLabel || tr.code}
                          </Button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Hızlı Ders Ekleme Satırı */}
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_7rem_auto] gap-2 items-end pt-1">
          <Select
            label={t('examBlueprint.addSubjectSelectLabel')}
            placeholder={t('examBlueprint.addSubjectPlaceholder')}
            options={availableSubjectOptions}
            value={selectedSubjectToAdd}
            disabled={availableSubjectOptions.length === 0}
            onChange={(e) => setSelectedSubjectToAdd(e.target.value)}
          />
          <Input
            type="number"
            min={1}
            max={300}
            label={t('examBlueprint.addSubjectCountLabel')}
            value={newQuestionCount}
            onChange={(e) => setNewQuestionCount(e.target.value)}
          />
          <Button
            type="button"
            variant="secondary"
            disabled={availableSubjectOptions.length === 0}
            leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
            onClick={handleAddSubject}
          >
            {t('examBlueprint.addSubjectButton')}
          </Button>
        </div>
      </div>

      {/* Süre, Kontrol Payı & Ritim Kontrol Bloğu */}
      <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            {t('taxonomyAdmin.examRuleEngineTitle')}
          </p>
          <div className="inline-flex rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-0.5 gap-1">
            <Button
              type="button"
              size="sm"
              variant={rhythmMode === 'auto' ? 'primary' : 'ghost'}
              leftIcon={<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => onRhythmModeChange('auto')}
            >
              {t('examBlueprint.rhythmModeAuto')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={rhythmMode === 'manual' ? 'primary' : 'ghost'}
              onClick={() => {
                onRhythmModeChange('manual');
                if (!rhythmSeconds || Number(rhythmSeconds) < 10) {
                  onRhythmSecondsChange(String(autoRhythm.effectivePaceSeconds));
                }
              }}
            >
              {t('examBlueprint.rhythmModeManual')}
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <Input
            type="number"
            min={0}
            max={10}
            label={t('taxonomyAdmin.fieldWrongDivisorLabel')}
            value={wrongDivisor}
            onChange={(e) => onWrongDivisorChange(e.target.value)}
          />
          <Input
            type="number"
            min={10}
            max={480}
            label={t('taxonomyAdmin.fieldDurationMinutesLabel')}
            value={durationMinutes}
            onChange={(e) => onDurationMinutesChange(e.target.value)}
          />
          <Input
            type="number"
            min={0}
            max={120}
            label={t('examBlueprint.fieldBufferMinutesLabel')}
            value={bufferMinutes}
            onChange={(e) => onBufferMinutesChange(e.target.value)}
          />
          <Input
            type="number"
            min={10}
            max={600}
            disabled={rhythmMode === 'auto'}
            label={t('taxonomyAdmin.fieldRhythmSecondsLabel')}
            value={
              rhythmMode === 'auto'
                ? String(autoRhythm.effectivePaceSeconds)
                : rhythmSeconds
            }
            onChange={(e) => onRhythmSecondsChange(e.target.value)}
            hint={
              rhythmMode === 'manual'
                ? t('examBlueprint.autoSuggestionHint', {
                    seconds: autoRhythm.effectivePaceSeconds,
                  })
                : t('examBlueprint.autoRhythmFormulaHint', {
                    netMinutes: autoRhythm.netExamMinutes,
                    questions: summary.effectiveQuestionsPerStudent,
                  })
            }
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label={t('taxonomyAdmin.fieldStartTimeHintLabel')}
            placeholder="10:15"
            value={startTimeHint}
            onChange={(e) => onStartTimeHintChange(e.target.value)}
          />
          <Input
            label={t('taxonomyAdmin.fieldBlockAlertsLabel')}
            placeholder="30, 15, 5"
            value={blockAlertsStr}
            onChange={(e) => onBlockAlertsStrChange(e.target.value)}
          />
        </div>
      </div>
    </div>
  );
}
