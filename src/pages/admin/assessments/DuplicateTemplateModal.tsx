// FILE: src/pages/admin/assessments/DuplicateTemplateModal.tsx
import { useEffect, useState } from 'react';
import { Button, Input, Modal, toast } from '@/components/ui';
import { AppError, assessmentAdminService } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { AssessmentTemplateDoc } from '@/lib/types/domains/academic';
import { ASSESSMENT_CODE_REGEX } from '@/lib/utils/assessment-scoring';

export interface DuplicateTemplateModalProps {
  source: AssessmentTemplateDoc | null;
  onClose: () => void;
  onDuplicated: () => Promise<void>;
}

export function DuplicateTemplateModal({
  source,
  onClose,
  onDuplicated,
}: DuplicateTemplateModalProps) {
  const { t } = useI18nStore();
  const [newCode, setNewCode] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!source) return;
    setNewCode(`${source.code}_copy`);
    setNewTitle(`${source.title} (${t('adminAssessments.copySuffix')})`);
  }, [source, t]);

  const handleConfirm = async () => {
    if (!source || isSubmitting) return;
    const cleanCode = newCode.trim().toLowerCase();
    if (!ASSESSMENT_CODE_REGEX.test(cleanCode)) {
      toast.error(t('adminAssessments.validationInvalidCode'));
      return;
    }
    if (!newTitle.trim()) {
      toast.error(t('adminAssessments.validationTitleRequired'));
      return;
    }

    setIsSubmitting(true);
    try {
      await assessmentAdminService.duplicateTemplate(
        source.id,
        cleanCode,
        newTitle.trim()
      );
      toast.success(t('adminAssessments.duplicatedToast'));
      onClose();
      await onDuplicated();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={Boolean(source)}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      title={t('adminAssessments.duplicateModalTitle')}
      description={t('adminAssessments.duplicateModalDesc')}
      size="md"
      footer={
        <>
          <Button variant="outline" disabled={isSubmitting} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            isSubmitting={isSubmitting}
            onClick={() => void handleConfirm()}
          >
            {t('adminAssessments.duplicateAction')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Input
          label={t('adminAssessments.fieldCodeLabel')}
          placeholder="vark_learning_style_v2"
          required
          value={newCode}
          onChange={(e) => setNewCode(e.target.value)}
        />
        <Input
          label={t('adminAssessments.fieldTitleLabel')}
          required
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
        />
      </div>
    </Modal>
  );
}
