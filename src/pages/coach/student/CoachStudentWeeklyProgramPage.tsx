// FILE: src/pages/coach/student/CoachStudentWeeklyProgramPage.tsx
import React, { useState } from 'react';
import { DataStateBoundary, LockedState } from '@/components/ui';
import { CoachStudentContextBar } from '@/components/coaching/CoachStudentContextBar';
import { WeekNavigator } from '@/components/academic';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  formatIsoDateKey,
  getMondayOfWeek,
  shiftWeekMonday,
} from '@/lib/services/daily-program.service';
import type { DailyProgramTask } from '@/lib/types/domains/academic';
import { CoachDraftTasksPanel } from './components/CoachDraftTasksPanel';
import { CoachWeekNotesPanel } from './components/CoachWeekNotesPanel';
import {
  CoachWeeklyProgramDialogs,
  CoachWeeklyProgramHeader,
} from './components/CoachWeeklyProgramHeader';
import { useCoachWeeklyProgram } from './hooks/useCoachWeeklyProgram';

export const CoachStudentWeeklyProgramPage: React.FC<PageComponentProps> = ({
  params,
  onNavigate,
}) => {
  const { t } = useI18nStore();
  const studentId = params.studentId ?? '';
  const state = useCoachWeeklyProgram(studentId);

  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<DailyProgramTask | null>(null);
  const [isPublishConfirmOpen, setIsPublishConfirmOpen] = useState(false);
  const [isCopyConfirmOpen, setIsCopyConfirmOpen] = useState(false);

  const studentFullName = state.bundle?.student
    ? `${state.bundle.student.firstName} ${state.bundle.student.lastName}`.trim()
    : state.bundle?.access.primaryLink?.studentSnapshot?.fullName ?? studentId;

  return (
    <DataStateBoundary
      loading={state.isLoading}
      error={state.loadError}
      onRetry={state.loadEditorData}
      isEmpty={!state.bundle}
    >
      {state.bundle && !state.bundle.access.allowed ? (
        <LockedState
          decision={{ allowed: false, reason: 'role_denied' }}
          title={t('coachStudent360.accessDeniedTitle')}
          actionLabel={t('coachStudent360.backToPortfolio')}
          onAction={() => onNavigate('/koc/ogrencilerim')}
        />
      ) : state.bundle ? (
        <div className="space-y-6">
          <CoachStudentContextBar
            studentId={studentId}
            studentName={studentFullName}
            studentAvatarUrl={state.bundle.student?.avatarUrl ?? null}
            link={state.bundle.access.primaryLink}
            currentRoutePattern="/koc/ogrenciler/:studentId/haftalik-program"
            onNavigate={onNavigate}
          />

          <CoachWeeklyProgramHeader
            studentId={studentId}
            isFrozen={state.isFrozen}
            onGoToWallet={() => onNavigate(`/koc/ogrenciler/${studentId}/cuzdan`)}
            onOpenCopyConfirm={() => setIsCopyConfirmOpen(true)}
            onOpenPublishConfirm={() => setIsPublishConfirmOpen(true)}
          />

          <WeekNavigator
            mondayDateKey={state.mondayKey}
            weekDateKeys={state.weekDateKeys}
            selectedDateKey={state.selectedDateKey}
            onSelectDateKey={state.setSelectedDateKey}
            onPrevWeek={() => {
              const prev = shiftWeekMonday(state.mondayKey, -1);
              state.setMondayKey(prev);
              state.setSelectedDateKey(prev);
            }}
            onNextWeek={() => {
              const next = shiftWeekMonday(state.mondayKey, 1);
              state.setMondayKey(next);
              state.setSelectedDateKey(next);
            }}
            onResetCurrentWeek={() => {
              const cur = getMondayOfWeek(new Date());
              state.setMondayKey(cur);
              state.setSelectedDateKey(formatIsoDateKey(new Date()));
            }}
            dayTaskCounts={state.dayTaskCounts}
          />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <CoachDraftTasksPanel
              selectedDateKey={state.selectedDateKey}
              activeDayDoc={state.activeDayDoc}
              activeDraftTasks={state.activeDraftTasks}
              subjects={state.subjects}
              isFrozen={state.isFrozen}
              onAddClick={() => {
                setEditingTask(null);
                setIsTaskModalOpen(true);
              }}
              onEditClick={(task) => {
                setEditingTask(task);
                setIsTaskModalOpen(true);
              }}
              onRemoveClick={(taskId) => void state.handleRemoveDraftTask(taskId)}
            />

            <CoachWeekNotesPanel
              coachNoteDraft={state.coachNoteDraft}
              onCoachNoteChange={state.setCoachNoteDraft}
              onSaveCoachNote={() => void state.handleSaveCoachNote()}
              isSavingNote={state.isSavingNote}
              isFrozen={state.isFrozen}
              studentNote={state.activeDayDoc?.studentNote ?? null}
            />
          </div>

          <CoachWeeklyProgramDialogs
            isTaskModalOpen={isTaskModalOpen}
            onCloseTaskModal={() => setIsTaskModalOpen(false)}
            onSaveTask={state.handleSaveTaskInDraft}
            editingTask={editingTask}
            selectedDateKey={state.selectedDateKey}
            subjects={state.subjects}
            topicsBySubject={state.topicsBySubject}
            onLoadTopicsForSubject={state.handleLoadTopicsForSubject}
            taskTypes={state.taskTypes}
            studentBooks={state.studentBooks}
            isPublishConfirmOpen={isPublishConfirmOpen}
            onClosePublishConfirm={() => setIsPublishConfirmOpen(false)}
            onPublishWeek={async () => {
              if (await state.handlePublishWeek()) setIsPublishConfirmOpen(false);
            }}
            isPublishing={state.isPublishing}
            isCopyConfirmOpen={isCopyConfirmOpen}
            onCloseCopyConfirm={() => setIsCopyConfirmOpen(false)}
            onCopyPreviousWeek={async () => {
              if (await state.handleCopyPreviousWeek()) setIsCopyConfirmOpen(false);
            }}
            isCopying={state.isCopying}
          />
        </div>
      ) : null}
    </DataStateBoundary>
  );
};

export default CoachStudentWeeklyProgramPage;
