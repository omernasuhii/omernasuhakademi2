// FILE: src/pages/student/coaching/StudentTaskCard.tsx
import React, { useMemo } from 'react';
import { CheckCircle2, Circle } from 'lucide-react';
import { Badge, Button, Input } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useTaxonomyStore } from '@/lib/stores/taxonomyStore';
import type { DailyProgramTask } from '@/lib/types/domains/academic';
import { resolveTaskTypeMeta } from '@/lib/utils/taxonomy-resolver';

export interface StudentTaskCardProps {
  task: DailyProgramTask;
  subjectName: string | null;
  isToggling: boolean;
  onToggle: (
    task: DailyProgramTask,
    nextDone: boolean,
    completedCount?: number
  ) => void;
}

export const StudentTaskCard: React.FC<StudentTaskCardProps> = ({
  task,
  subjectName,
  isToggling,
  onToggle,
}) => {
  const { t } = useI18nStore();
  const { taxonomy } = useTaxonomyStore();
  const isSelf = task.assignedByRole === 'student';

  const taskMeta = useMemo(
    () =>
      resolveTaskTypeMeta(
        taxonomy.taskTypes,
        task.taskTypeCode ?? task.metricType ?? task.type
      ),
    [taxonomy.taskTypes, task.taskTypeCode, task.metricType, task.type]
  );

  const isBooleanMode =
    task.inputMode === 'boolean' || taskMeta.inputMode === 'boolean';
  const unitLabel = task.unitLabel || (!taskMeta.isFallback ? taskMeta.unitLabel : '');

  return (
    <div
      className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[var(--radius-md)] border p-3 transition-colors ${
        task.isDone
          ? 'border-[var(--status-success)]/40 bg-[var(--status-success)]/5'
          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50'
      }`}
    >
      <div className="flex items-start gap-3">
        <button
          type="button"
          disabled={isToggling}
          onClick={() =>
            onToggle(task, !task.isDone, !task.isDone ? task.targetCount || 1 : 0)
          }
          aria-label={t('studentCoaching.toggleTaskAria')}
          className="mt-0.5 text-[var(--accent-primary)] hover:opacity-80 cursor-pointer"
        >
          {task.isDone ? (
            <CheckCircle2 className="h-5 w-5 text-[var(--status-success)]" />
          ) : (
            <Circle className="h-5 w-5 text-[var(--text-muted)]" />
          )}
        </button>
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`text-sm font-semibold ${
                task.isDone
                  ? 'line-through text-[var(--text-muted)]'
                  : 'text-[var(--text-primary)]'
              }`}
            >
              {task.type}
            </span>
            <Badge tone={isSelf ? 'neutral' : 'accent'}>
              {isSelf
                ? t('studentCoaching.selfTaskBadge')
                : t('studentCoaching.coachTaskBadge')}
            </Badge>
            {subjectName && <Badge tone="neutral">{subjectName}</Badge>}
          </div>
          <p className="mt-1 text-xs text-[var(--text-muted)] font-mono tabular-nums">
            {isBooleanMode
              ? task.isDone
                ? t('taxonomyAdmin.booleanTaskDoneLabel')
                : t('taxonomyAdmin.booleanTaskPendingLabel')
              : `${t('academic.targetShort')}: ${task.completedCount} / ${task.targetCount}${unitLabel ? ` ${unitLabel}` : ''}`}
          </p>
        </div>
      </div>

      {isBooleanMode ? (
        <div className="self-end sm:self-center">
          <Button
            type="button"
            size="sm"
            variant={task.isDone ? 'secondary' : 'outline'}
            disabled={isToggling}
            onClick={() =>
              onToggle(task, !task.isDone, !task.isDone ? 1 : 0)
            }
          >
            {task.isDone
              ? t('taxonomyAdmin.booleanTaskDoneLabel')
              : t('taxonomyAdmin.booleanTaskMarkDoneBtn')}
          </Button>
        </div>
      ) : (
        <div className="w-28 self-end sm:self-center">
          <Input
            aria-label={t('studentCoaching.actualMinutesShort')}
            type="number"
            min={0}
            value={String(task.completedCount ?? 0)}
            onChange={(e) => {
              const val = Math.max(0, Number(e.target.value) || 0);
              onToggle(task, val >= task.targetCount, val);
            }}
          />
        </div>
      )}
    </div>
  );
};
