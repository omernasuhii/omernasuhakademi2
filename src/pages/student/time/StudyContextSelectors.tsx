// FILE: src/pages/student/time/StudyContextSelectors.tsx
import { useEffect, useState } from 'react';
import { Select, type SelectOption } from '@/components/ui';
import { curriculumService } from '@/lib/services/curriculum.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  CurriculumSubjectDoc,
  CurriculumTopicDoc,
  DailyProgramTask,
} from '@/lib/types/domains/academic';

export interface StudyContextValue {
  subjectId: string;
  topicId: string;
  dailyTaskId: string;
}

export interface StudyContextSelectorsProps {
  value: StudyContextValue;
  onChange: (next: StudyContextValue) => void;
  subjects: readonly CurriculumSubjectDoc[];
  todayTasks: readonly DailyProgramTask[];
  preferredLevelHint?: string | null;
  disabled?: boolean;
}

export function StudyContextSelectors({
  value,
  onChange,
  subjects,
  todayTasks,
  preferredLevelHint,
  disabled = false,
}: StudyContextSelectorsProps) {
  const { t } = useI18nStore();
  const [topics, setTopics] = useState<CurriculumTopicDoc[]>([]);
  const [topicsLoading, setTopicsLoading] = useState(false);

  useEffect(() => {
    let active = true;
    const selectedSubject = subjects.find((s) => s.id === value.subjectId);
    if (!value.subjectId || !selectedSubject) {
      setTopics([]);
      return;
    }

    const hintLower = (preferredLevelHint ?? '').toLowerCase();
    const matchedHintLevel = selectedSubject.levelIds.find((lvl) =>
      hintLower.includes(lvl.toLowerCase())
    );
    const resolvedLevelId =
      matchedHintLevel ?? selectedSubject.levelIds[0] ?? 'tyt';

    setTopicsLoading(true);
    curriculumService
      .listTopicsPaginated({
        levelId: resolvedLevelId,
        subjectId: value.subjectId,
        activeOnly: true,
        limit: 50,
      })
      .then((res) => {
        if (active) {
          setTopics(res.items);
        }
      })
      .catch(() => {
        if (active) {
          setTopics([]);
        }
      })
      .finally(() => {
        if (active) {
          setTopicsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [value.subjectId, subjects, preferredLevelHint]);

  const subjectOptions: SelectOption[] = [
    { value: '', label: t('academic.optionalNone') },
    ...subjects.map((sub) => ({ value: sub.id, label: sub.name })),
  ];

  const topicOptions: SelectOption[] = [
    {
      value: '',
      label: topicsLoading
        ? t('common.loading')
        : t('academic.optionalNone'),
    },
    ...topics.map((top) => ({ value: top.id, label: top.name })),
  ];

  const subjectNameMap = new Map(subjects.map((sub) => [sub.id, sub.name]));

  const taskOptions: SelectOption[] = [
    { value: '', label: t('academic.optionalNone') },
    ...todayTasks.map((task) => {
      const subName = task.subjectId
        ? subjectNameMap.get(task.subjectId)
        : undefined;
      return {
        value: task.id,
        label: `${subName ? `${subName} • ` : ''}${task.type} (${task.targetCount})`,
      };
    }),
  ];

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-[var(--border-subtle)]">
      <Select
        label={t('timeTools.subjectField')}
        options={subjectOptions}
        value={value.subjectId}
        disabled={disabled}
        onChange={(e) =>
          onChange({
            ...value,
            subjectId: e.target.value,
            topicId: '',
          })
        }
      />

      <Select
        label={t('timeTools.topicField')}
        options={topicOptions}
        value={value.topicId}
        disabled={disabled || !value.subjectId || topicsLoading}
        onChange={(e) =>
          onChange({
            ...value,
            topicId: e.target.value,
          })
        }
      />

      <Select
        label={t('timeTools.dailyTaskField')}
        options={taskOptions}
        value={value.dailyTaskId}
        disabled={disabled || todayTasks.length === 0}
        onChange={(e) => {
          const nextTaskId = e.target.value;
          const matchedTask = todayTasks.find((tk) => tk.id === nextTaskId);
          onChange({
            dailyTaskId: nextTaskId,
            subjectId: matchedTask?.subjectId ?? value.subjectId,
            topicId: matchedTask?.topicId ?? value.topicId,
          });
        }}
      />
    </div>
  );
}
