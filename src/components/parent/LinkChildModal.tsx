// FILE: src/components/parent/LinkChildModal.tsx
import { useState, type FormEvent } from 'react';
import { Info, UserPlus } from 'lucide-react';
import {
  Button,
  FormField,
  Input,
  Modal,
  Select,
  toast,
} from '@/components/ui';
import { callRequestFamilyLink } from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { parentContextStore } from '@/lib/stores/parentContextStore';
import {
  FAMILY_RELATION_TYPES,
  type FamilyRelationType,
} from '@/lib/types/constants';

export interface LinkChildModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void | Promise<void>;
}

export function LinkChildModal({
  open,
  onClose,
  onSuccess,
}: LinkChildModalProps) {
  const { t } = useI18nStore();
  const [studentIdentifier, setStudentIdentifier] = useState<string>('');
  const [relationType, setRelationType] = useState<FamilyRelationType>(
    FAMILY_RELATION_TYPES.MOTHER
  );
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const handleClose = (): void => {
    if (isSubmitting) return;
    setStudentIdentifier('');
    setRelationType(FAMILY_RELATION_TYPES.MOTHER);
    onClose();
  };

  const handleSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    const cleaned = studentIdentifier.trim();
    if (!cleaned) {
      toast.warning(t('parentCommon.linkChildIdentifierRequired'));
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await callRequestFamilyLink({
        studentIdentifier: cleaned,
        relationType,
      });
      await parentContextStore.refresh();
      parentContextStore.selectChild(result.studentUserId);
      toast.success(
        t('parentCommon.linkChildSuccessToast', {
          name: result.studentFullName,
        })
      );
      setStudentIdentifier('');
      setRelationType(FAMILY_RELATION_TYPES.MOTHER);
      if (onSuccess) {
        await onSuccess();
      }
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.defaultMessage')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={t('parentCommon.linkChildModalTitle')}
      description={t('parentCommon.linkChildModalDesc')}
      size="md"
      closeOnBackdrop={!isSubmitting}
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <FormField
          label={t('parentCommon.studentIdentifierLabel')}
          hint={t('parentCommon.studentIdentifierHint')}
          required
        >
          <Input
            value={studentIdentifier}
            onChange={(e) => setStudentIdentifier(e.target.value)}
            placeholder={t('parentCommon.studentIdentifierPlaceholder')}
            disabled={isSubmitting}
            required
          />
        </FormField>

        <FormField label={t('parentCommon.relationTypeLabel')} required>
          <Select
            value={relationType}
            onChange={(e) =>
              setRelationType(e.target.value as FamilyRelationType)
            }
            disabled={isSubmitting}
            options={[
              {
                value: FAMILY_RELATION_TYPES.MOTHER,
                label: t('parentCommon.relationMother'),
              },
              {
                value: FAMILY_RELATION_TYPES.FATHER,
                label: t('parentCommon.relationFather'),
              },
              {
                value: FAMILY_RELATION_TYPES.GUARDIAN,
                label: t('parentCommon.relationGuardian'),
              },
            ]}
          />
        </FormField>

        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 flex items-start gap-3">
          <Info
            className="h-4 w-4 text-[var(--accent-primary)] shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] leading-relaxed">
            {t('parentCommon.linkChildApprovalNotice')}
          </p>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[var(--border-subtle)]">
          <Button
            type="button"
            variant="outline"
            onClick={handleClose}
            disabled={isSubmitting}
          >
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            isSubmitting={isSubmitting}
            leftIcon={<UserPlus className="h-4 w-4" />}
          >
            {t('parentCommon.sendLinkRequestCta')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
