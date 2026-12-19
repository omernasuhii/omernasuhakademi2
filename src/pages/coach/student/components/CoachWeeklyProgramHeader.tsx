// FILE: src/pages/coach/student/components/CoachWeeklyProgramHeader.tsx
import React from 'react';
import { Copy, Lock, Send } from 'lucide-react';
import { Button, Card, ConfirmModal } from '@/components/ui';
import { TaskFormModal } from '@/components/academic';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { EnrichedStudentBook } from '@/lib/services/student-books.service';
import type {
  CurriculumSubjectDoc,
  CurriculumTaskTypeDoc,
  CurriculumTopicDoc,
  DailyProgramTask,
} from '@/lib/types/domains/academic';

export interface CoachWeeklyProgramHeaderProps {
  studentId: string;
  isFrozen: boolean;
  onGoToWallet: () => void;
  onOpenCopyConfirm: () => void;
  onOpenPublishConfirm: () => void;
}

export const CoachWeeklyProgramHeader: React.FC<
  CoachWeeklyProgramHeaderProps
> = ({
  isFrozen,
  onGoToWallet,
  onOpenCopyConfirm,
  onOpenPublishConfirm,
}) => {
  const { t } = useI18nStore();

  return (
    <>
      {isFrozen && (
        <Card className="p-4 border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
            <Lock className="h-4 w-4 text-[var(--status-warning)] shrink-0" />
            <span>{t('coachWeeklyProgram.frozenReadonlyBannerText')}</span>
          </div>
          <Button type="button" variant="primary" size="sm" onClick={onGoToWallet}>
            {t('coachWeeklyProgram.goToStudentWalletCta')}
          </Button>
        </Card>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[var(--text-primary)]">
            {t('coachWeeklyProgram.pageTitle')}
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            {t('coachWeeklyProgram.pageSubtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={isFrozen}
            onClick={onOpenCopyConfirm}
          >
            <Copy className="h-4 w-4 mr-1.5" />
            {t('coachWeeklyProgram.copyPreviousWeekBtn')}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={isFrozen}
            onClick={onOpenPublishConfirm}
          >
            <Send className="h-4 w-4 mr-1.5" />
            {t('coachWeeklyProgram.publishWeekBtn')}
          </Button>
        </div>
      </div>
    </>
  );
};

export interface CoachWeeklyProgramDialogsProps {
  isTaskModalOpen: boolean;
  onCloseTaskModal: () => void;
  onSaveTask: (taskDraft: {
    id?: string;
    type: string;
    subjectId: string | null;
    topicId: string | null;
    resourceId: string | null;
    targetCount: number;
  }) => Promise<void>;
  editingTask: DailyProgramTask | null;
  selectedDateKey: string;
  subjects: CurriculumSubjectDoc[];
  topicsBySubject: Record<string, CurriculumTopicDoc[]>;
  onLoadTopicsForSubject: (subjectId: string) => Promise<void>;
  taskTypes: CurriculumTaskTypeDoc[];
  studentBooks: EnrichedStudentBook[];
  isPublishConfirmOpen: boolean;
  onClosePublishConfirm: () => void;
  onPublishWeek: () => Promise<void>;
  isPublishing: boolean;
  isCopyConfirmOpen: boolean;
  onCloseCopyConfirm: () => void;
  onCopyPreviousWeek: () => Promise<void>;
  isCopying: boolean;
}

export const CoachWeeklyProgramDialogs: React.FC<
  CoachWeeklyProgramDialogsProps
> = ({
  isTaskModalOpen,
  onCloseTaskModal,
  onSaveTask,
  editingTask,
  selectedDateKey,
  subjects,
  topicsBySubject,
  onLoadTopicsForSubject,
  taskTypes,
  studentBooks,
  isPublishConfirmOpen,
  onClosePublishConfirm,
  onPublishWeek,
  isPublishing,
  isCopyConfirmOpen,
  onCloseCopyConfirm,
  onCopyPreviousWeek,
  isCopying,
}) => {
  const { t } = useI18nStore();

  return (
    <>
      <TaskFormModal
        open={isTaskModalOpen}
        onClose={onCloseTaskModal}
        onSave={onSaveTask}
        initialTask={editingTask}
        dateKey={selectedDateKey}
        subjects={subjects}
        topicsBySubject={topicsBySubject}
        onLoadTopicsForSubject={onLoadTopicsForSubject}
        taskTypes={taskTypes}
        studentBooks={studentBooks}
        mode="coach"
      />

      <ConfirmModal
        open={isPublishConfirmOpen}
        onClose={onClosePublishConfirm}
        onConfirm={onPublishWeek}
        isSubmitting={isPublishing}
        title={t('coachWeeklyProgram.publishConfirmTitle')}
        description={t('coachWeeklyProgram.publishConfirmDesc')}
        confirmLabel={t('coachWeeklyProgram.publishWeekBtn')}
        tone="primary"
      />

      <ConfirmModal
        open={isCopyConfirmOpen}
        onClose={onCloseCopyConfirm}
        onConfirm={onCopyPreviousWeek}
        isSubmitting={isCopying}
        title={t('coachWeeklyProgram.copyPrevWeekConfirmTitle')}
        description={t('coachWeeklyProgram.copyPrevWeekConfirmDesc')}
        confirmLabel={t('coachWeeklyProgram.copyPreviousWeekBtn')}
        tone="primary"
      />
    </>
  );
};
