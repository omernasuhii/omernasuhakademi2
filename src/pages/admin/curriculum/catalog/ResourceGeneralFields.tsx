// FILE: src/pages/admin/curriculum/catalog/ResourceGeneralFields.tsx
import { Input, Select, type SelectOption, Switch } from '@/components/ui';
import type {
  CatalogDifficulty,
  CatalogVerificationStatus,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { ResourceType } from '@/lib/types/constants';
import { CatalogMediaUploader } from './CatalogMediaUploader';

export interface ResourceGeneralFieldsProps {
  title: string;
  onTitleChange: (value: string) => void;
  isbn: string;
  onIsbnChange: (value: string) => void;
  isbnHasError: boolean;
  isbnStatusMsg: string | null;
  resourceType: ResourceType;
  onResourceTypeChange: (value: ResourceType) => void;
  publisherOrgId: string;
  onPublisherOrgIdChange: (value: string) => void;
  difficulty: CatalogDifficulty;
  onDifficultyChange: (value: CatalogDifficulty) => void;
  levelId: string;
  onLevelIdChange: (value: string) => void;
  subjectId: string;
  onSubjectIdChange: (value: string) => void;
  verificationStatus: CatalogVerificationStatus;
  onVerificationStatusChange: (value: CatalogVerificationStatus) => void;
  coverImageUrl: string;
  onCoverImageUrlChange: (value: string) => void;
  digitalFileUrl: string;
  onDigitalFileUrlChange: (value: string) => void;
  showPdfUploader: boolean;
  isDefault: boolean;
  onIsDefaultChange: (checked: boolean) => void;
  resourceTypeOptions: SelectOption[];
  publisherOptions: SelectOption[];
  difficultyOptions: SelectOption[];
  levelOptions: SelectOption[];
  subjectOptions: SelectOption[];
  verificationOptions: SelectOption[];
}

export function ResourceGeneralFields({
  title,
  onTitleChange,
  isbn,
  onIsbnChange,
  isbnHasError,
  isbnStatusMsg,
  resourceType,
  onResourceTypeChange,
  publisherOrgId,
  onPublisherOrgIdChange,
  difficulty,
  onDifficultyChange,
  levelId,
  onLevelIdChange,
  subjectId,
  onSubjectIdChange,
  verificationStatus,
  onVerificationStatusChange,
  coverImageUrl,
  onCoverImageUrlChange,
  digitalFileUrl,
  onDigitalFileUrlChange,
  showPdfUploader,
  isDefault,
  onIsDefaultChange,
  resourceTypeOptions,
  publisherOptions,
  difficultyOptions,
  levelOptions,
  subjectOptions,
  verificationOptions,
}: ResourceGeneralFieldsProps) {
  const { t } = useI18nStore();

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input
          label={t('adminCatalog.fieldTitleLabel')}
          placeholder={t('adminCatalog.fieldTitlePlaceholder')}
          required
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
        />
        <Input
          label={t('adminCatalog.fieldIsbnLabel')}
          placeholder={t('adminCatalog.fieldIsbnPlaceholder')}
          value={isbn}
          error={isbnHasError ? isbnStatusMsg : null}
          hint={!isbnHasError ? isbnStatusMsg ?? undefined : undefined}
          onChange={(e) => onIsbnChange(e.target.value)}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Select
          label={t('adminCatalog.fieldResourceTypeLabel')}
          options={resourceTypeOptions}
          value={resourceType}
          onChange={(e) => onResourceTypeChange(e.target.value as ResourceType)}
        />
        <Select
          label={t('adminCatalog.fieldPublisherLabel')}
          options={publisherOptions}
          value={publisherOrgId}
          onChange={(e) => onPublisherOrgIdChange(e.target.value)}
        />
        <Select
          label={t('adminCatalog.fieldDifficultyLabel')}
          options={difficultyOptions}
          value={difficulty}
          onChange={(e) =>
            onDifficultyChange(e.target.value as CatalogDifficulty)
          }
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Select
          label={t('adminCatalog.fieldLevelLabel')}
          options={levelOptions}
          value={levelId}
          onChange={(e) => {
            onLevelIdChange(e.target.value);
            onSubjectIdChange('');
          }}
        />
        <Select
          label={t('adminCatalog.fieldSubjectLabel')}
          options={subjectOptions}
          value={subjectId}
          onChange={(e) => onSubjectIdChange(e.target.value)}
        />
        <Select
          label={t('adminCatalog.fieldVerificationStatusLabel')}
          options={verificationOptions}
          value={verificationStatus}
          onChange={(e) =>
            onVerificationStatusChange(
              e.target.value as CatalogVerificationStatus
            )
          }
        />
      </div>

      <CatalogMediaUploader
        coverImageUrl={coverImageUrl}
        onCoverImageUrlChange={onCoverImageUrlChange}
        digitalFileUrl={digitalFileUrl}
        onDigitalFileUrlChange={onDigitalFileUrlChange}
        showPdfUploader={showPdfUploader}
        orgId={publisherOrgId || null}
      />

      <Switch
        label={t('adminCatalog.fieldIsDefaultLabel')}
        description={t('adminCatalog.fieldIsDefaultDesc')}
        checked={isDefault}
        onChange={onIsDefaultChange}
      />
    </div>
  );
}
