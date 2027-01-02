// FILE: src/components/program/WeeklyRoutinesAndWorkloadBar.tsx
import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  CalendarPlus,
  ChevronDown,
  ChevronUp,
  Loader2,
  Plus,
  Repeat,
  Save,
  Trash2,
} from 'lucide-react';
import type { LiveWeeklyProgramBlock } from '@/lib/services/weekly-program.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  DEFAULT_PROGRAM_TASK_TYPES,
  type DynamicProgramTaskTypeConfig,
  type TaskNumericUnit,
} from '@/lib/utils/program-calculations';
import {
  computeDailyTaskTypeWorkload,
  normalizeRoutineUnitLabel,
  type DynamicDailyRoutineItem,
} from '@/lib/utils/program-routines';
import {
  getDayOfWeekFromIsoDate,
  type IstanbulWeekDescriptor,
} from '@/lib/utils/weekly-program-calendar';
import type { ProgramBlockType } from '@/lib/utils/weekly-program-engine';

export interface WeeklyRoutinesAndWorkloadBarProps {
  weekDescriptor: IstanbulWeekDescriptor;
  blocks: readonly LiveWeeklyProgramBlock[];
  availableTaskTypes: readonly DynamicProgramTaskTypeConfig[];
  gradeLabel?: string | null;
  trackLabel?: string | null;
  totalQuestions?: number;
  totalBlocks?: number;
  completionPercent?: number;
  routines: readonly DynamicDailyRoutineItem[];
  canEditRoutines: boolean;
  isSavingRoutines?: boolean;
  onChangeRoutines: (next: DynamicDailyRoutineItem[]) => void;
  onSaveRoutines?: () => Promise<void> | void;
  onApplyRoutinesToWeek?: (selected: readonly DynamicDailyRoutineItem[]) => void;
}

const VALID_BLOCK_TYPES = new Set<string>([
  'study', 'question_practice', 'mock_exam', 'video_lesson', 'book_reading', 'revision', 'private_lesson', 'break',
]);
const INPUT_CLS =
  'h-7 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none';

export const WeeklyRoutinesAndWorkloadBar: React.FC<WeeklyRoutinesAndWorkloadBarProps> = ({
  weekDescriptor,
  blocks,
  availableTaskTypes,
  gradeLabel,
  trackLabel,
  totalQuestions,
  totalBlocks,
  completionPercent,
  routines,
  canEditRoutines,
  isSavingRoutines = false,
  onChangeRoutines,
  onSaveRoutines,
  onApplyRoutinesToWeek,
}) => {
  const { t } = useI18nStore();
  const [isExpanded, setIsExpanded] = useState(true);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newTaskTypeId, setNewTaskTypeId] = useState<string>('question_practice');
  const [newTargetCount, setNewTargetCount] = useState(20);
  const [newMinutes, setNewMinutes] = useState(25);
  const [newUnit, setNewUnit] = useState<TaskNumericUnit>('questions');

  const taskTypeList = useMemo(
    () => (availableTaskTypes.length > 0 ? availableTaskTypes : Object.values(DEFAULT_PROGRAM_TASK_TYPES)).filter((c) => c.id !== 'break'),
    [availableTaskTypes]
  );

  const workload = useMemo(
    () => computeDailyTaskTypeWorkload(blocks, availableTaskTypes),
    [blocks, availableTaskTypes]
  );

  const enabledRoutines = useMemo(() => routines.filter((r) => r.enabled), [routines]);
  const levelBadgeText = [gradeLabel, trackLabel].filter(Boolean).join(' · ') || 'Genel Seviye';

  const handleToggleRoutine = (id: string) => {
    onChangeRoutines(routines.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)));
  };

  const handleUpdateRoutine = (id: string, patch: Partial<DynamicDailyRoutineItem>) => {
    onChangeRoutines(routines.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleRemoveRoutine = (id: string) => {
    onChangeRoutines(routines.filter((r) => r.id !== id));
  };

  const handleAddRoutine = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    const blockType: ProgramBlockType = VALID_BLOCK_TYPES.has(newTaskTypeId)
      ? (newTaskTypeId as ProgramBlockType)
      : 'question_practice';
    onChangeRoutines([
      ...routines,
      {
        id: `rt_custom_${Date.now()}`,
        title,
        taskTypeId: newTaskTypeId,
        blockType,
        subjectTitle: null,
        targetCount: Math.max(0, Math.trunc(newTargetCount)),
        plannedMinutes: Math.max(5, Math.trunc(newMinutes)),
        unit: newUnit,
        enabled: true,
      },
    ]);
    setNewTitle('');
    setIsAddOpen(false);
  };

  return (
    <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-sm)] min-w-0 print:hidden">
      <button
        type="button"
        onClick={() => setIsExpanded((p) => !p)}
        aria-expanded={isExpanded}
        className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-left transition-colors hover:bg-[var(--bg-surface-hover)]/40"
      >
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <Repeat className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            Haftalık Genel Bakış &amp; Günlük Rutinler
          </span>
          <span className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
            {levelBadgeText}
          </span>
          {typeof totalBlocks === 'number' && (
            <span className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-primary)] tabular-nums">
              {totalBlocks} görev{typeof totalQuestions === 'number' && totalQuestions > 0 ? ` · ${totalQuestions} soru` : ''}
            </span>
          )}
          {typeof completionPercent === 'number' && (
            <span
              className={`rounded-[var(--radius-sm)] px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                completionPercent >= 85
                  ? 'bg-[var(--status-success-soft)] text-[var(--status-success)]'
                  : completionPercent >= 50
                    ? 'bg-[var(--status-warning-soft)] text-[var(--status-warning)]'
                    : 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
              }`}
            >
              Tamamlanma: %{Math.round(completionPercent)}
            </span>
          )}
          {workload.taskTypesPresent.length > 0 && (
            <span className="hidden lg:inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] tabular-nums">
              {workload.taskTypesPresent.slice(0, 3).map((tt) => (
                <span key={tt.taskTypeId} className="rounded-[var(--radius-sm)] bg-[var(--bg-surface-elevated)] px-1.5 py-0.5 text-[var(--text-secondary)]">
                  {tt.label}: {tt.totalQuestions > 0 ? `${tt.totalQuestions} soru` : `${tt.totalMinutes} dk`} ({tt.totalBlocks})
                </span>
              ))}
            </span>
          )}
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
          <span>{isExpanded ? 'Gizle' : 'Göster'}</span>
          {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </span>
      </button>

      {isExpanded && (
        <div className="flex flex-col gap-3.5 border-t border-[var(--border-subtle)] px-4 py-3.5 min-w-0">
          {/* 1) Sınıf Seviyesine Göre Dinamik Günlük Rutinler */}
          {canEditRoutines && (
            <div className="flex flex-col gap-2.5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Seviye Rutinleri ({enabledRoutines.length}/{routines.length} aktif)
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsAddOpen((p) => !p)}
                    className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2.5 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>Rutin Ekle</span>
                  </button>
                  {onSaveRoutines && (
                    <button
                      type="button"
                      disabled={isSavingRoutines}
                      onClick={() => void onSaveRoutines()}
                      className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-55"
                    >
                      {isSavingRoutines ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                      <span>Profile Kaydet</span>
                    </button>
                  )}
                  {onApplyRoutinesToWeek && (
                    <button
                      type="button"
                      disabled={enabledRoutines.length === 0}
                      onClick={() => onApplyRoutinesToWeek(enabledRoutines)}
                      className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-2.5 text-[11px] font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
                    >
                      <CalendarPlus className="h-3 w-3" aria-hidden="true" />
                      <span>7 Güne Ekle</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {routines.map((rt) => (
                  <div
                    key={rt.id}
                    className={`flex flex-wrap items-center gap-2 rounded-[var(--radius-md)] border px-2.5 py-1.5 text-xs transition-colors ${
                      rt.enabled
                        ? 'border-[var(--accent-primary)]/45 bg-[var(--accent-primary-soft)]/50'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/50 opacity-70'
                    }`}
                  >
                    <label className="flex items-center gap-1.5 cursor-pointer font-medium text-[var(--text-primary)]">
                      <input
                        type="checkbox"
                        checked={rt.enabled}
                        onChange={() => handleToggleRoutine(rt.id)}
                        className="h-3.5 w-3.5 accent-[var(--accent-primary)]"
                      />
                      <span>{rt.title}</span>
                    </label>
                    <div className="flex items-center gap-1 tabular-nums">
                      <input
                        type="number"
                        min={0}
                        max={300}
                        aria-label={`${rt.title} hedef miktar`}
                        value={rt.unit === 'minutes' ? rt.plannedMinutes : rt.targetCount}
                        onChange={(e) => {
                          const val = Math.max(0, Math.trunc(Number(e.target.value) || 0));
                          if (rt.unit === 'minutes') {
                            handleUpdateRoutine(rt.id, { plannedMinutes: Math.max(5, val) });
                          } else {
                            handleUpdateRoutine(rt.id, { targetCount: val });
                          }
                        }}
                        className="h-6 w-12 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 text-center text-[11px] font-semibold text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none"
                      />
                      <span className="text-[11px] text-[var(--text-muted)]">{normalizeRoutineUnitLabel(rt.unit)}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveRoutine(rt.id)}
                      aria-label={`${rt.title} rutinini sil`}
                      className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--status-danger)]"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>

              {isAddOpen && (
                <form
                  onSubmit={handleAddRoutine}
                  className="grid grid-cols-1 gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/70 p-2.5 sm:grid-cols-12"
                >
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Örn: Günlük Fen Tekrarı"
                    className={`${INPUT_CLS} sm:col-span-4`}
                  />
                  <select value={newTaskTypeId} onChange={(e) => setNewTaskTypeId(e.target.value)} className={`${INPUT_CLS} sm:col-span-3`}>
                    {taskTypeList.map((c) => <option key={c.id} value={c.id}>{c.labelTr}</option>)}
                  </select>
                  <input
                    type="number"
                    min={0}
                    max={300}
                    value={newTargetCount}
                    onChange={(e) => setNewTargetCount(Math.max(0, Number(e.target.value) || 0))}
                    placeholder="Hedef"
                    className={`${INPUT_CLS} tabular-nums sm:col-span-1`}
                  />
                  <select value={newUnit} onChange={(e) => setNewUnit(e.target.value as TaskNumericUnit)} className={`${INPUT_CLS} sm:col-span-1`}>
                    <option value="questions">soru</option>
                    <option value="minutes">dk</option>
                    <option value="pages">sayfa</option>
                    <option value="videos">video</option>
                  </select>
                  <input
                    type="number"
                    min={5}
                    max={180}
                    value={newMinutes}
                    onChange={(e) => setNewMinutes(Math.max(5, Number(e.target.value) || 25))}
                    placeholder="dk"
                    title="Planlanan süre (dk)"
                    className={`${INPUT_CLS} tabular-nums sm:col-span-1`}
                  />
                  <button
                    type="submit"
                    disabled={!newTitle.trim()}
                    className="inline-flex h-7 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-2.5 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50 sm:col-span-2"
                  >
                    Ekle
                  </button>
                </form>
              )}
            </div>
          )}

          {/* 2) Görev Türlerine Göre 7 Günlük Yük Özeti */}
          <div className={`flex flex-col gap-2 min-w-0 ${canEditRoutines ? 'border-t border-[var(--border-subtle)] pt-3' : ''}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <BarChart3 className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Görev Türlerine Göre 7 Günlük Yük Özeti
                </span>
              </div>
              {workload.taskTypesPresent.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)] tabular-nums">
                  {workload.taskTypesPresent.map((tt) => (
                    <span key={tt.taskTypeId} className="font-medium">
                      {tt.label}:{' '}
                      <strong className="text-[var(--text-primary)]">
                        {tt.totalQuestions > 0 ? `${tt.totalQuestions} soru · ` : ''}
                        {tt.totalMinutes} dk
                      </strong>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-7">
              {weekDescriptor.days.map((dayInfo) => {
                const realDow = getDayOfWeekFromIsoDate(dayInfo.dateIso);
                const dayLoad = workload.byDay[dayInfo.dayOfWeek];
                return (
                  <div
                    key={dayInfo.dayOfWeek}
                    className="flex flex-col gap-1 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/55 px-2.5 py-2 min-w-0"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-semibold text-[var(--text-primary)] truncate">
                        {t(`weeklyProgram.daysShort.${realDow}`)}
                      </span>
                      <span className="text-[10px] font-medium text-[var(--text-muted)] tabular-nums">
                        {dayLoad.totalMinutes} dk
                      </span>
                    </div>
                    {dayLoad.byTaskType.length === 0 ? (
                      <span className="text-[10px] text-[var(--text-muted)]">Boş</span>
                    ) : (
                      <div className="flex flex-col gap-0.5">
                        {dayLoad.byTaskType.slice(0, 3).map((cell) => (
                          <div key={cell.taskTypeId} className="flex items-center justify-between gap-1 text-[10px] tabular-nums">
                            <span className="truncate text-[var(--text-secondary)]">{cell.label}</span>
                            <span className="shrink-0 font-semibold text-[var(--text-primary)]">
                              {cell.targetQuestions > 0 ? `${cell.targetQuestions}s` : `${cell.plannedMinutes}dk`}
                            </span>
                          </div>
                        ))}
                        {dayLoad.byTaskType.length > 3 && (
                          <span className="text-[10px] text-[var(--text-muted)]">
                            +{dayLoad.byTaskType.length - 3} tür
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
