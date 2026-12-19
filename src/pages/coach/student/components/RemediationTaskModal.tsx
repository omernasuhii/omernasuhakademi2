// FILE: src/pages/coach/student/components/RemediationTaskModal.tsx
import React, { useEffect, useState } from 'react';
import { Button, Input, Modal, Textarea, toast } from '@/components/ui';
import { formatIsoDateKey } from '@/lib/services/daily-program.service';
import { examsService } from '@/lib/services/exams.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { TopicMasteryCell } from '@/lib/utils/exam-analytics';

export interface RemediationTaskModalProps {
  open: boolean;
  onClose: () => void;
  cell: TopicMasteryCell | null;
  studentId: string;
  coachId: string;
  orgId: string | null;
  onCreated: () => void;
}

export const RemediationTaskModal: React.FC<RemediationTaskModalProps> = ({
  open,
  onClose,
  cell,
  studentId,
  coachId,
  orgId,
  onCreated,
}) => {
  const { t } = useI18nStore();
  const [programDate, setProgramDate] = useState(() =>
    formatIsoDateKey(new Date())
  );
  const [targetQuestionsStr, setTargetQuestionsStr] = useState('40');
  const [coachNote, setCoachNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open || !cell) return;
    setProgramDate(formatIsoDateKey(new Date()));
    setTargetQuestionsStr(cell.masteryTier === 'critical_gap' ? '50' : '30');
    setCoachNote(
      `${cell.subjectName} — ${cell.topicName}: Deneme analizi telafi çalışması.`
    );
  }, [open, cell]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cell || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await examsService.createDraftRemediationTaskFromTopic(
        studentId,
        coachId,
        orgId,
        {
          subjectId: cell.subjectId,
          topicId: cell.topicId,
          targetQuestions: Number(targetQuestionsStr) || 30,
          programDate,
          coachNote: coachNote.trim() || undefined,
        }
      );
      toast.success(t('deepAnalysis.remediationAddedSuccess'));
      onCreated();
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('deepAnalysis.remediationAddFailed')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title={t('deepAnalysis.remediationModalTitle')}
      description={
        cell ? `${cell.subjectName} · ${cell.topicName}` : undefined
      }
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            form="remediation-task-form"
            loading={isSubmitting}
            disabled={isSubmitting}
          >
            {t('deepAnalysis.addToDraftBtn')}
          </Button>
        </div>
      }
    >
      <form id="remediation-task-form" onSubmit={handleSubmit} className="space-y-4">
        <Input
          label={t('deepAnalysis.remediationDateLabel')}
          type="date"
          value={programDate}
          onChange={(e) => setProgramDate(e.target.value)}
          required
        />
        <Input
          label={t('deepAnalysis.remediationQuestionsLabel')}
          type="number"
          min={10}
          max={500}
          value={targetQuestionsStr}
          onChange={(e) => setTargetQuestionsStr(e.target.value)}
          required
        />
        <Textarea
          label={t('deepAnalysis.remediationNoteLabel')}
          value={coachNote}
          onChange={(e) => setCoachNote(e.target.value)}
          rows={3}
        />
      </form>
    </Modal>
  );
};
