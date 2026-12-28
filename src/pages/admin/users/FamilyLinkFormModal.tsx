// FILE: src/pages/admin/users/FamilyLinkFormModal.tsx
import { useEffect, useMemo, useState } from 'react';
import { Button, Modal, Select, Switch, UserSelectField, toast } from '@/components/ui';
import { AppError, usersAdminService } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  FAMILY_LINK_STATUSES,
  type FamilyLinkStatus,
  FAMILY_RELATION_TYPES,
  type FamilyRelationType,
} from '@/lib/types/constants';
import {
  getFamilyLinkStatusOptions,
  getFamilyRelationOptions,
} from './users-ui-helpers';

export interface FamilyLinkFormModalProps {
  open: boolean;
  onClose: () => void;
  defaultParentUid?: string;
  defaultStudentUid?: string;
  onSaved: () => Promise<void>;
}

export function FamilyLinkFormModal({
  open,
  onClose,
  defaultParentUid = '',
  defaultStudentUid = '',
  onSaved,
}: FamilyLinkFormModalProps) {
  const { t } = useI18nStore();
  const [parentUserId, setParentUserId] = useState(defaultParentUid);
  const [studentUserId, setStudentUserId] = useState(defaultStudentUid);
  const [relationType, setRelationType] = useState<FamilyRelationType>(
    FAMILY_RELATION_TYPES.MOTHER
  );
  const [status, setStatus] = useState<FamilyLinkStatus>(
    FAMILY_LINK_STATUSES.ACTIVE
  );
  const [canViewExams, setCanViewExams] = useState(true);
  const [canViewPrograms, setCanViewPrograms] = useState(true);
  const [canViewPsychologyReports, setCanViewPsychologyReports] =
    useState(false);
  const [canViewTurnstileLogs, setCanViewTurnstileLogs] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setParentUserId(defaultParentUid);
    setStudentUserId(defaultStudentUid);
    setRelationType(FAMILY_RELATION_TYPES.MOTHER);
    setStatus(FAMILY_LINK_STATUSES.ACTIVE);
    setCanViewExams(true);
    setCanViewPrograms(true);
    setCanViewPsychologyReports(false);
    setCanViewTurnstileLogs(true);
  }, [open, defaultParentUid, defaultStudentUid]);

  const relationOptions = useMemo(() => getFamilyRelationOptions(t), [t]);
  const statusOptions = useMemo(() => getFamilyLinkStatusOptions(t), [t]);

  const handleSave = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      await usersAdminService.upsertFamilyLinkAdmin({
        parentUserId: parentUserId.trim(),
        studentUserId: studentUserId.trim(),
        relationType,
        status,
        permissions: {
          canViewExams,
          canViewPrograms,
          canViewPsychologyReports,
          canViewTurnstileLogs,
        },
      });
      toast.success(t('adminUsers.familyLinkSavedToast'));
      onClose();
      await onSaved();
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
      open={open}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      title={t('adminUsers.createFamilyLinkTitle')}
      description={t('adminUsers.createFamilyLinkDesc')}
      size="md"
      footer={
        <>
          <Button variant="outline" disabled={isSubmitting} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            isSubmitting={isSubmitting}
            onClick={() => void handleSave()}
          >
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <UserSelectField
            label={t('adminUsers.fieldParentUidLabel')}
            required
            value={parentUserId}
            onChange={setParentUserId}
          />
          <UserSelectField
            label={t('adminUsers.fieldStudentUidLabel')}
            roleFilter="student"
            required
            value={studentUserId}
            onChange={setStudentUserId}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select
            label={t('adminUsers.fieldRelationTypeLabel')}
            options={relationOptions}
            value={relationType}
            onChange={(e) =>
              setRelationType(e.target.value as FamilyRelationType)
            }
          />
          <Select
            label={t('common.status')}
            options={statusOptions}
            value={status}
            onChange={(e) => setStatus(e.target.value as FamilyLinkStatus)}
          />
        </div>

        <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
          <Switch
            label={t('adminUsers.permViewExams')}
            checked={canViewExams}
            onChange={setCanViewExams}
          />
          <Switch
            label={t('adminUsers.permViewPrograms')}
            checked={canViewPrograms}
            onChange={setCanViewPrograms}
          />
          <Switch
            label={t('adminUsers.permViewTurnstile')}
            checked={canViewTurnstileLogs}
            onChange={setCanViewTurnstileLogs}
          />
          <Switch
            label={t('adminUsers.permViewPsychology')}
            checked={canViewPsychologyReports}
            onChange={setCanViewPsychologyReports}
          />
        </div>
      </div>
    </Modal>
  );
}
