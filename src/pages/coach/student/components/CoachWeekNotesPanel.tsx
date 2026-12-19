// FILE: src/pages/coach/student/components/CoachWeekNotesPanel.tsx
import React from 'react';
import { Button, Card, Textarea } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface CoachWeekNotesPanelProps {
  coachNoteDraft: string;
  onCoachNoteChange: (value: string) => void;
  onSaveCoachNote: () => void;
  isSavingNote: boolean;
  isFrozen: boolean;
  studentNote: string | null;
}

export const CoachWeekNotesPanel: React.FC<CoachWeekNotesPanelProps> = ({
  coachNoteDraft,
  onCoachNoteChange,
  onSaveCoachNote,
  isSavingNote,
  isFrozen,
  studentNote,
}) => {
  const { t } = useI18nStore();

  return (
    <div className="space-y-4">
      <Card className="p-4 space-y-3">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          {t('coachWeeklyProgram.coachDailyNoteTitle')}
        </h3>
        <Textarea
          label={t('coachWeeklyProgram.coachDailyNoteLabel')}
          rows={4}
          disabled={isFrozen}
          value={coachNoteDraft}
          onChange={(e) => onCoachNoteChange(e.target.value)}
          placeholder={t('coachWeeklyProgram.coachDailyNotePlaceholder')}
        />
        <div className="flex justify-end">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={isFrozen}
            isSubmitting={isSavingNote}
            onClick={onSaveCoachNote}
          >
            {t('common.save')}
          </Button>
        </div>
      </Card>

      <Card className="p-4 space-y-2">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          {t('coachWeeklyProgram.studentFeedbackNoteTitle')}
        </h3>
        <p className="text-xs text-[var(--text-muted)] rounded-[var(--radius-md)] bg-[var(--bg-canvas)] p-3">
          {studentNote || t('coachWeeklyProgram.noStudentFeedbackEmpty')}
        </p>
      </Card>
    </div>
  );
};
