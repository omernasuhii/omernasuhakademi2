// FILE: src/pages/coach/student/components/CoachDraftTasksPanel.tsx
import React from 'react';
import { CheckCircle2, Edit3, Plus, Trash2 } from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  CurriculumSubjectDoc,
  DailyProgramDoc,
  DailyProgramTask,
} from '@/lib/types/domains/academic';

export interface CoachDraftTasksPanelProps {
  selectedDateKey: string;
  activeDayDoc: DailyProgramDoc | null;
  activeDraftTasks: readonly DailyProgramTask[];
  subjects: readonly CurriculumSubjectDoc[];
  isFrozen: boolean;
  onAddClick: () => void;
  onEditClick: (task: DailyProgramTask) => void;
  onRemoveClick: (taskId: string) => void;
}

export const CoachDraftTasksPanel: React.FC<CoachDraftTasksPanelProps> = ({
  selectedDateKey,
  activeDayDoc,
  activeDraftTasks,
  subjects,
  isFrozen,
  onAddClick,
  onEditClick,
  onRemoveClick,
}) => {
  const { t } = useI18nStore();

  return (
    <Card className="lg:col-span-2 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            {selectedDateKey} • {t('coachWeeklyProgram.draftTasksTitle')}
          </h3>
          <Badge tone={activeDayDoc?.isPublished ? 'success' : 'warning'}>
            {activeDayDoc?.isPublished
              ? t('coachWeeklyProgram.statusPublishedBadge')
              : t('coachWeeklyProgram.statusDraftBadge')}
          </Badge>
        </div>
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={isFrozen}
          onClick={onAddClick}
        >
          <Plus className="h-4 w-4 mr-1" />
          {t('coachWeeklyProgram.addDraftTaskBtn')}
        </Button>
      </div>

      {activeDraftTasks.length === 0 ? (
        <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] p-8 text-center text-xs text-[var(--text-muted)]">
          {t('coachWeeklyProgram.emptyDraftTasksText')}
        </div>
      ) : (
        <div className="space-y-2">
          {activeDraftTasks.map((task) => {
            const publishedCounterpart = activeDayDoc?.tasks.find(
              (pt) => pt.id === task.id
            );
            const isCompletedByStudent = Boolean(publishedCounterpart?.isDone);
            const subName = task.subjectId
              ? subjects.find((s) => s.id === task.subjectId)?.name
              : null;

            return (
              <div
                key={task.id}
                className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 p-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isCompletedByStudent && (
                      <CheckCircle2 className="h-4 w-4 text-[var(--status-success)] shrink-0" />
                    )}
                    <span className="text-sm font-semibold text-[var(--text-primary)]">
                      {task.type}
                    </span>
                    {subName && <Badge tone="neutral">{subName}</Badge>}
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)] font-mono tabular-nums">
                    {t('academic.targetShort')}: {task.targetCount}
                    {publishedCounterpart
                      ? ` • ${t('studentCoaching.completedLabel')}: ${publishedCounterpart.completedCount}`
                      : ''}
                  </p>
                </div>

                {!isFrozen && (
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => onEditClick(task)}
                      aria-label={t('common.edit')}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => onRemoveClick(task.id)}
                      aria-label={t('common.delete')}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-[var(--status-danger)]" />
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
};
