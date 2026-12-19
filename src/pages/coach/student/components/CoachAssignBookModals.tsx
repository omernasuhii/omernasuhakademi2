// FILE: src/pages/coach/student/components/CoachAssignBookModals.tsx
import React, { useEffect, useState } from 'react';
import { Button, Input, Modal, Select } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CurriculumSubjectDoc } from '@/lib/types/domains/academic';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';

export interface CoachAssignBookModalsProps {
  isCatalogModalOpen: boolean;
  onCloseCatalogModal: () => void;
  isManualModalOpen: boolean;
  onCloseManualModal: () => void;
  catalogResources: readonly ResourceCatalogDoc[];
  subjects: readonly CurriculumSubjectDoc[];
  isAssigning: boolean;
  onAssignCatalog: (resource: ResourceCatalogDoc) => Promise<void>;
  onAssignCustom: (params: {
    customTitle: string;
    subjectId: string | null;
  }) => Promise<void>;
}

export const CoachAssignBookModals: React.FC<CoachAssignBookModalsProps> = ({
  isCatalogModalOpen,
  onCloseCatalogModal,
  isManualModalOpen,
  onCloseManualModal,
  catalogResources,
  subjects,
  isAssigning,
  onAssignCatalog,
  onAssignCustom,
}) => {
  const { t } = useI18nStore();

  const [selectedCatalogId, setSelectedCatalogId] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [customSubjectId, setCustomSubjectId] = useState('');

  useEffect(() => {
    if (isCatalogModalOpen) {
      setSelectedCatalogId(catalogResources[0]?.id ?? '');
    }
  }, [isCatalogModalOpen, catalogResources]);

  useEffect(() => {
    if (isManualModalOpen) {
      setCustomTitle('');
      setCustomSubjectId('');
    }
  }, [isManualModalOpen]);

  const handleCatalogSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = catalogResources.find((r) => r.id === selectedCatalogId);
    if (!res) return;
    await onAssignCatalog(res);
  };

  const handleCustomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customTitle.trim()) return;
    await onAssignCustom({
      customTitle: customTitle.trim(),
      subjectId: customSubjectId || null,
    });
  };

  return (
    <>
      <Modal
        open={isCatalogModalOpen}
        onClose={onCloseCatalogModal}
        title={t('coachStudentBooks.assignFromCatalogModalTitle')}
      >
        <form onSubmit={handleCatalogSubmit} className="space-y-4">
          <Select
            label={t('coachStudentBooks.selectCatalogResourceLabel')}
            value={selectedCatalogId}
            onChange={(e) => setSelectedCatalogId(e.target.value)}
            options={
              catalogResources.length === 0
                ? [{ value: '', label: t('academic.optionalNone') }]
                : catalogResources.map((r) => ({
                    value: r.id,
                    label: r.title,
                  }))
            }
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={onCloseCatalogModal}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              isSubmitting={isAssigning}
              disabled={!selectedCatalogId}
            >
              {t('coachStudentBooks.assignSubmitBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={isManualModalOpen}
        onClose={onCloseManualModal}
        title={t('coachStudentBooks.assignManualModalTitle')}
      >
        <form onSubmit={handleCustomSubmit} className="space-y-4">
          <Input
            label={t('studentCoaching.bookTitleLabel')}
            required
            value={customTitle}
            onChange={(e) => setCustomTitle(e.target.value)}
            placeholder="Ör: Apotemi Problemler Fasikülü"
          />
          <Select
            label={t('academic.subjectLabel')}
            value={customSubjectId}
            onChange={(e) => setCustomSubjectId(e.target.value)}
            options={[
              { value: '', label: t('academic.optionalNone') },
              ...subjects.map((s) => ({ value: s.id, label: s.name })),
            ]}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={onCloseManualModal}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              isSubmitting={isAssigning}
              disabled={!customTitle.trim()}
            >
              {t('coachStudentBooks.assignSubmitBtn')}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
};
