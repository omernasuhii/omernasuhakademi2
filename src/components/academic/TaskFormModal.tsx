// FILE: src/components/academic/TaskFormModal.tsx
import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Badge, Button, Input, Modal, Select } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useTaxonomyStore } from '@/lib/stores/taxonomyStore';
import type {
  AcademicTaskType,
  AcademicTaskTypeInputMode,
  CurriculumSubjectDoc,
  CurriculumTaskTypeDoc,
  CurriculumTopicDoc,
  DailyProgramTask,
} from '@/lib/types/domains/academic';
import type { EnrichedStudentBook } from '@/lib/services/student-books.service';

export interface TaskFormModalProps {
  open: boolean;
  onClose: () => void;
  onSave: (taskDraft: {
    id?: string;
    type: string;
    metricType?: string;
    taskTypeCode?: string;
    inputMode?: AcademicTaskTypeInputMode;
    unitLabel?: string;
    subjectId: string | null;
    topicId: string | null;
    resourceId: string | null;
    targetCount: number;
  }) => Promise<void>;
  initialTask?: DailyProgramTask | null;
  dateKey: string;
  subjects: readonly CurriculumSubjectDoc[];
  topicsBySubject: Record<string, readonly CurriculumTopicDoc[]>;
  onLoadTopicsForSubject?: (subjectId: string) => Promise<void>;
  taskTypes: readonly CurriculumTaskTypeDoc[];
  studentBooks: readonly EnrichedStudentBook[];
  mode: 'coach' | 'student_self';
}

function mergeAvailableTaskTypes(
  taxonomyTaskTypes: readonly AcademicTaskType[],
  legacyTaskTypes: readonly CurriculumTaskTypeDoc[]
): AcademicTaskType[] {
  const byCode = new Map<string, AcademicTaskType>();
  for (const item of taxonomyTaskTypes) {
    if (!item.isActive) continue;
    byCode.set(item.code.toLowerCase(), item);
  }
  for (const legacy of legacyTaskTypes) {
    if (!legacy.isActive) continue;
    const key = (legacy.code || legacy.id).toLowerCase();
    if (!byCode.has(key)) {
      byCode.set(key, {
        id: legacy.id,
        code: legacy.code || legacy.id,
        label: legacy.name,
        unitLabel: legacy.unitLabel ?? String(legacy.metricType || 'birim'),
        inputMode: legacy.inputMode === 'boolean' ? 'boolean' : 'numeric',
        supportsFocusTimer: legacy.supportsFocusTimer !== false,
        minTarget: legacy.minTarget ?? 1,
        maxTarget: legacy.maxTarget ?? 500,
        defaultTarget: legacy.defaultTarget ?? 30,
        iconKey: legacy.iconKey ?? 'CheckSquare',
        orderIndex: legacy.sortOrder,
        isActive: legacy.isActive,
      });
    }
  }
  return Array.from(byCode.values()).sort((a, b) => a.orderIndex - b.orderIndex);
}

export const TaskFormModal: React.FC<TaskFormModalProps> = ({
  open,
  onClose,
  onSave,
  initialTask,
  dateKey,
  subjects,
  topicsBySubject,
  onLoadTopicsForSubject,
  taskTypes,
  studentBooks,
  mode,
}) => {
  const { t } = useI18nStore();
  const { activeTaskTypes } = useTaxonomyStore();

  const mergedTaskTypes = useMemo(
    () => mergeAvailableTaskTypes(activeTaskTypes, taskTypes),
    [activeTaskTypes, taskTypes]
  );

  const [taskTitle, setTaskTitle] = useState('');
  const [selectedTypeCode, setSelectedTypeCode] = useState<string>('');
  const [subjectId, setSubjectId] = useState<string>('');
  const [topicId, setTopicId] = useState<string>('');
  const [resourceId, setResourceId] = useState<string>('');
  const [targetCountStr, setTargetCountStr] = useState<string>('40');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const selectedTaskType = useMemo(
    () =>
      mergedTaskTypes.find(
        (tt) => tt.code === selectedTypeCode || tt.id === selectedTypeCode
      ) ?? null,
    [mergedTaskTypes, selectedTypeCode]
  );

  const isBooleanTask = selectedTaskType?.inputMode === 'boolean';

  useEffect(() => {
    if (!open) return;
    setValidationError(null);
    if (initialTask) {
      setTaskTitle(initialTask.type);
      const matched = mergedTaskTypes.find(
        (tt) =>
          tt.code === initialTask.taskTypeCode ||
          tt.code === initialTask.metricType ||
          tt.label === initialTask.type
      );
      setSelectedTypeCode(matched?.code ?? initialTask.taskTypeCode ?? '');
      setSubjectId(initialTask.subjectId ?? '');
      setTopicId(initialTask.topicId ?? '');
      setResourceId(initialTask.resourceId ?? '');
      setTargetCountStr(String(initialTask.targetCount || matched?.defaultTarget || 30));
    } else {
      const defaultType = mergedTaskTypes[0];
      setTaskTitle(defaultType?.label ?? '');
      setSelectedTypeCode(defaultType?.code ?? '');
      setSubjectId('');
      setTopicId('');
      setResourceId('');
      setTargetCountStr(String(defaultType?.defaultTarget ?? 40));
    }
  }, [open, initialTask, mergedTaskTypes]);

  useEffect(() => {
    if (subjectId && onLoadTopicsForSubject && !topicsBySubject[subjectId]) {
      void onLoadTopicsForSubject(subjectId);
    }
  }, [subjectId, onLoadTopicsForSubject, topicsBySubject]);

  const handlePresetChange = (nextCode: string) => {
    setSelectedTypeCode(nextCode);
    const found = mergedTaskTypes.find(
      (tt) => tt.code === nextCode || tt.id === nextCode
    );
    if (found) {
      if (!taskTitle.trim() || mergedTaskTypes.some((tt) => tt.label === taskTitle.trim())) {
        setTaskTitle(found.label);
      }
      setTargetCountStr(
        String(found.inputMode === 'boolean' ? 1 : found.defaultTarget)
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = taskTitle.trim();
    if (!trimmed) {
      setValidationError(t('academic.taskTitleRequiredError'));
      return;
    }

    const minVal = selectedTaskType?.minTarget ?? 1;
    const maxVal = selectedTaskType?.maxTarget ?? 5000;
    const parsedTarget = isBooleanTask
      ? 1
      : Math.max(
          minVal,
          Math.min(maxVal, Math.round(Number(targetCountStr) || minVal))
        );

    setIsSubmitting(true);
    setValidationError(null);
    try {
      await onSave({
        id: initialTask?.id,
        type: trimmed,
        metricType: selectedTaskType?.code ?? initialTask?.metricType,
        taskTypeCode: selectedTaskType?.code ?? initialTask?.taskTypeCode,
        inputMode: selectedTaskType?.inputMode ?? 'numeric',
        unitLabel: selectedTaskType?.unitLabel,
        subjectId: subjectId || null,
        topicId: topicId || null,
        resourceId: resourceId || null,
        targetCount: parsedTarget,
      });
      onClose();
    } catch (err) {
      setValidationError(
        err instanceof Error ? err.message : t('academic.taskSaveFailedError')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const availableTopics = subjectId ? (topicsBySubject[subjectId] ?? []) : [];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        initialTask
          ? t('academic.editTaskModalTitle')
          : mode === 'student_self'
            ? t('academic.addStudentSelfTaskModalTitle')
            : t('academic.addCoachTaskModalTitle')
      }
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-[var(--radius-md)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-muted)] flex items-center justify-between">
          <span>{t('academic.taskTargetDateLabel')}</span>
          <span className="font-mono font-semibold text-[var(--text-primary)]">
            {dateKey}
          </span>
        </div>

        <Input
          label={t('academic.taskTitleLabel')}
          required
          value={taskTitle}
          onChange={(e) => setTaskTitle(e.target.value)}
          placeholder={t('academic.taskTitlePlaceholder')}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select
            label={t('academic.taskTypeLabel')}
            value={selectedTypeCode}
            onChange={(e) => handlePresetChange(e.target.value)}
            options={[
              { value: '', label: t('academic.optionalNone') },
              ...mergedTaskTypes.map((tt) => ({
                value: tt.code,
                label:
                  tt.inputMode === 'boolean'
                    ? `${tt.label} (${t('taxonomyAdmin.inputModeBooleanShort')})`
                    : `${tt.label} (${tt.unitLabel})`,
              })),
            ]}
          />

          <Select
            label={t('academic.subjectLabel')}
            value={subjectId}
            onChange={(e) => {
              setSubjectId(e.target.value);
              setTopicId('');
            }}
            options={[
              { value: '', label: t('academic.optionalNone') },
              ...subjects.map((sub) => ({ value: sub.id, label: sub.name })),
            ]}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select
            label={t('academic.topicLabel')}
            value={topicId}
            onChange={(e) => setTopicId(e.target.value)}
            disabled={!subjectId}
            options={[
              { value: '', label: t('academic.optionalNone') },
              ...availableTopics.map((tp) => ({ value: tp.id, label: tp.name })),
            ]}
          />

          <Select
            label={t('academic.bookResourceLabel')}
            value={resourceId}
            onChange={(e) => setResourceId(e.target.value)}
            options={[
              { value: '', label: t('academic.optionalNone') },
              ...studentBooks.map((item) => ({
                value: item.book.resourceId,
                label: item.title,
              })),
            ]}
          />
        </div>

        {isBooleanTask ? (
          <div className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-[var(--status-success)] shrink-0" />
              {t('taxonomyAdmin.booleanTaskTargetHint')}
            </span>
            <Badge tone="success" size="sm">
              {t('taxonomyAdmin.inputModeBooleanShort')}
            </Badge>
          </div>
        ) : (
          <Input
            label={
              selectedTaskType?.unitLabel
                ? `${t('academic.targetCountLabel')} (${selectedTaskType.unitLabel})`
                : t('academic.targetCountLabel')
            }
            type="number"
            min={selectedTaskType?.minTarget ?? 1}
            max={selectedTaskType?.maxTarget ?? 5000}
            value={targetCountStr}
            onChange={(e) => setTargetCountStr(e.target.value)}
            placeholder={String(selectedTaskType?.defaultTarget ?? 40)}
          />
        )}

        {validationError && (
          <p
            role="alert"
            className="text-xs font-medium text-[var(--status-danger)]"
          >
            {validationError}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            disabled={isSubmitting}
          >
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" isSubmitting={isSubmitting}>
            {initialTask ? t('common.save') : t('academic.addTaskSubmitBtn')}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
