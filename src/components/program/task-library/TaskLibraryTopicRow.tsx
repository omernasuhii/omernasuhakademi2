// FILE: src/components/program/task-library/TaskLibraryTopicRow.tsx
import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GripVertical,
  Plus,
  ShoppingBag,
} from 'lucide-react';
import {
  serializeLibraryDragPayload,
  TASK_LIBRARY_DRAG_MIME,
  type DraggableLibraryTaskPayload,
} from './task-library-drag';

export interface TaskLibrarySubtopicItem {
  id: string;
  title: string;
  isCompleted?: boolean;
}

export interface TaskLibraryTopicRowProps {
  title: string;
  subtitle?: string | null;
  unitLabel: 'Soru' | 'dk';
  defaultTargetValue: number;
  isCompleted?: boolean;
  remainingQuestionsHint?: string | null;
  subtopics?: readonly TaskLibrarySubtopicItem[];
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  quickTargetDayLabel: string;
  buildPayload: (targetValue: number, subtopic?: TaskLibrarySubtopicItem | null) => DraggableLibraryTaskPayload;
  onQuickAddToDay: (payload: DraggableLibraryTaskPayload) => void;
  onAddToPool: (payload: DraggableLibraryTaskPayload) => void;
  isInPool?: boolean;
}

export const TaskLibraryTopicRow: React.FC<TaskLibraryTopicRowProps> = ({
  title,
  subtitle,
  unitLabel,
  defaultTargetValue,
  isCompleted = false,
  remainingQuestionsHint,
  subtopics = [],
  isExpanded = false,
  onToggleExpand,
  quickTargetDayLabel,
  buildPayload,
  onQuickAddToDay,
  onAddToPool,
  isInPool = false,
}) => {
  const [targetValue, setTargetValue] = useState<number>(defaultTargetValue);

  useEffect(() => {
    setTargetValue(defaultTargetValue);
  }, [defaultTargetValue]);

  const handleDragStart = (
    e: React.DragEvent<HTMLElement>,
    subtopic?: TaskLibrarySubtopicItem | null
  ) => {
    const payload = buildPayload(targetValue, subtopic);
    const json = serializeLibraryDragPayload(payload);
    e.dataTransfer.setData(TASK_LIBRARY_DRAG_MIME, json);
    e.dataTransfer.setData('text/plain', payload.title);
    e.dataTransfer.effectAllowed = 'copy';
  };

  const hasSubtopics = subtopics.length > 0;

  return (
    <div className="flex flex-col gap-1 min-w-0">
      <div
        draggable
        onDragStart={(e) => handleDragStart(e, null)}
        className={`group flex flex-col gap-1.5 rounded-[var(--radius-md)] border p-2 transition-colors cursor-grab active:cursor-grabbing ${
          isCompleted
            ? 'border-[var(--status-success)]/35 bg-[var(--status-success-soft)]/30'
            : isInPool
              ? 'border-[var(--accent-primary)]/45 bg-[var(--accent-primary-soft)]/35'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
        }`}
      >
        <div className="flex items-start gap-1.5 min-w-0">
          <GripVertical
            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] group-hover:text-[var(--accent-primary)]"
            aria-hidden="true"
          />
          {hasSubtopics && onToggleExpand && (
            <button
              type="button"
              onClick={onToggleExpand}
              aria-expanded={isExpanded}
              aria-label={`${title} alt konularını aç veya kapat`}
              className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
            >
              {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </button>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1 min-w-0">
              {isCompleted && (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--status-success)]" aria-hidden="true" />
              )}
              <p
                className={`truncate text-xs font-semibold leading-snug ${
                  isCompleted ? 'text-[var(--status-success)] line-through decoration-1' : 'text-[var(--text-primary)]'
                }`}
                title={title}
              >
                {title}
              </p>
            </div>
            {(subtitle || remainingQuestionsHint) && (
              <p className="mt-0.5 truncate text-[10px] text-[var(--text-muted)] tabular-nums">
                {[subtitle, remainingQuestionsHint].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-1.5 pl-5">
          <label className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--text-muted)] tabular-nums">
            <span>Hedef:</span>
            <input
              type="number"
              min={unitLabel === 'dk' ? 5 : 1}
              max={unitLabel === 'dk' ? 360 : 500}
              value={targetValue}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n)) {
                  setTargetValue(Math.max(1, Math.min(unitLabel === 'dk' ? 360 : 500, Math.trunc(n))));
                }
              }}
              aria-label={`${title} hedef ${unitLabel}`}
              className="w-12 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--text-primary)] tabular-nums focus:border-[var(--border-focus)] focus:outline-none"
            />
            <span>{unitLabel}</span>
          </label>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onAddToPool(buildPayload(targetValue, null))}
              title="Havuza ekle"
              aria-label={`${title} havuza ekle`}
              className={`inline-flex h-6 items-center gap-1 rounded-[var(--radius-sm)] border px-1.5 text-[10px] font-semibold transition-colors ${
                isInPool
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]'
              }`}
            >
              <ShoppingBag className="h-3 w-3" aria-hidden="true" />
              <span>Havuz</span>
            </button>
            <button
              type="button"
              onClick={() => onQuickAddToDay(buildPayload(targetValue, null))}
              title={`${quickTargetDayLabel} gününe doğrudan ekle`}
              aria-label={`${title} ${quickTargetDayLabel} gününe doğrudan ekle`}
              className="inline-flex h-6 w-6 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--accent-primary)] text-[var(--text-on-accent)] transition-colors hover:bg-[var(--accent-primary-hover)]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {hasSubtopics && isExpanded && (
        <div className="ml-4 flex flex-col gap-1 border-l border-[var(--border-subtle)] pl-2">
          {subtopics.map((st) => (
            <div
              key={st.id}
              draggable
              onDragStart={(e) => handleDragStart(e, st)}
              className={`flex items-center justify-between gap-1.5 rounded-[var(--radius-sm)] border px-2 py-1 text-[11px] cursor-grab active:cursor-grabbing ${
                st.isCompleted
                  ? 'border-[var(--status-success)]/30 bg-[var(--status-success-soft)]/25 text-[var(--status-success)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/60 text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span className="flex items-center gap-1 min-w-0 flex-1">
                <GripVertical className="h-3 w-3 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                <span className={`truncate ${st.isCompleted ? 'line-through' : ''}`} title={st.title}>
                  {st.title}
                </span>
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onAddToPool(buildPayload(targetValue, st))}
                  title="Alt konuyu havuza ekle"
                  aria-label={`${st.title} havuza ekle`}
                  className="inline-flex h-5 w-5 items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                >
                  <ShoppingBag className="h-2.5 w-2.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onQuickAddToDay(buildPayload(targetValue, st))}
                  title={`${st.title} — ${quickTargetDayLabel} gününe ekle`}
                  aria-label={`${st.title} ${quickTargetDayLabel} gününe ekle`}
                  className="inline-flex h-5 w-5 items-center justify-center rounded bg-[var(--accent-primary)] text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)]"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
