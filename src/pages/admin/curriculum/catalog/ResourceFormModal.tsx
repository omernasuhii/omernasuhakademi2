// FILE: src/pages/admin/curriculum/catalog/ResourceFormModal.tsx
import { useEffect, useMemo, useState } from 'react';
import {
  Button,
  Modal,
  type SelectOption,
  Tabs,
  type TabItem,
  toast,
} from '@/components/ui';
import {
  AppError,
  type CatalogDifficulty,
  type CatalogVerificationStatus,
  resourcesCatalogService,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { RESOURCE_TYPES, type ResourceType } from '@/lib/types/constants';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
} from '@/lib/types/domains/academic';
import type { OrganizationDoc } from '@/lib/types/domains/identity';
import type {
  CatalogVideoItem,
  ResourceCatalogDoc,
} from '@/lib/types/domains/library';
import { ResourceGeneralFields } from './ResourceGeneralFields';
import { TopicQuestionMatrix } from './TopicQuestionMatrix';
import { VideoPlaylistEditor } from './VideoPlaylistEditor';
import {
  getDifficultyOptions,
  getResourceTypeOptions,
  getVerificationStatusOptions,
} from './catalog-ui-helpers';

type FormStepKey = 'general' | 'matrix' | 'videos';

export interface ResourceFormModalProps {
  open: boolean;
  onClose: () => void;
  resource: ResourceCatalogDoc | null;
  levels: readonly CurriculumLevelDoc[];
  subjects: readonly CurriculumSubjectDoc[];
  publishers: readonly OrganizationDoc[];
  onSaved: () => Promise<void>;
}

export function ResourceFormModal({
  open,
  onClose,
  resource,
  levels,
  subjects,
  publishers,
  onSaved,
}: ResourceFormModalProps) {
  const { t } = useI18nStore();
  const [step, setStep] = useState<FormStepKey>('general');
  const [title, setTitle] = useState('');
  const [isbn, setIsbn] = useState('');
  const [isbnStatusMsg, setIsbnStatusMsg] = useState<string | null>(null);
  const [isbnHasError, setIsbnHasError] = useState(false);

  const [resourceType, setResourceType] = useState<ResourceType>(
    RESOURCE_TYPES.QUESTION_BANK
  );
  const [publisherOrgId, setPublisherOrgId] = useState('');
  const [levelId, setLevelId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [difficulty, setDifficulty] = useState<CatalogDifficulty>('medium');
  const [verificationStatus, setVerificationStatus] =
    useState<CatalogVerificationStatus>('verified');
  const [isDefault, setIsDefault] = useState(false);
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [digitalFileUrl, setDigitalFileUrl] = useState('');
  const [coveredTopicIds, setCoveredTopicIds] = useState<string[]>([]);
  const [topicQuestionCounts, setTopicQuestionCounts] = useState<
    Record<string, number>
  >({});
  const [videos, setVideos] = useState<CatalogVideoItem[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isEditing = Boolean(resource);

  useEffect(() => {
    if (!open) return;
    setStep('general');
    setIsbnStatusMsg(null);
    setIsbnHasError(false);

    if (resource) {
      setTitle(resource.title);
      setIsbn(resource.isbn ?? '');
      setResourceType(resource.resourceType);
      setPublisherOrgId(resource.publisherOrgId ?? '');
      setLevelId(resource.levelId ?? '');
      setSubjectId(resource.subjectId ?? '');
      setDifficulty((resource.difficulty as CatalogDifficulty) ?? 'medium');
      setVerificationStatus(
        (resource.verificationStatus as CatalogVerificationStatus) ?? 'verified'
      );
      setIsDefault(resource.isDefault);
      setCoverImageUrl(resource.coverImageUrl ?? '');
      setDigitalFileUrl(resource.digitalFileUrl ?? '');
      setCoveredTopicIds([...resource.coveredTopicIds]);
      setTopicQuestionCounts({ ...resource.topicQuestionCounts });
      setVideos([...resource.videos]);
    } else {
      setTitle('');
      setIsbn('');
      setResourceType(RESOURCE_TYPES.QUESTION_BANK);
      setPublisherOrgId('');
      setLevelId(levels[0]?.id ?? '');
      setSubjectId('');
      setDifficulty('medium');
      setVerificationStatus('verified');
      setIsDefault(false);
      setCoverImageUrl('');
      setDigitalFileUrl('');
      setCoveredTopicIds([]);
      setTopicQuestionCounts({});
      setVideos([]);
    }
  }, [open, resource, levels]);

  useEffect(() => {
    if (!open) return;
    const trimmed = isbn.trim();
    if (!trimmed) {
      setIsbnStatusMsg(null);
      setIsbnHasError(false);
      return;
    }

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await resourcesCatalogService.checkIsbnDuplicate(
            trimmed,
            resource?.id
          );
          if (!res.isValidFormat) {
            setIsbnStatusMsg(t('adminCatalog.isbnInvalidFormat'));
            setIsbnHasError(true);
          } else if (res.hasDuplicate && res.conflictingResource) {
            setIsbnStatusMsg(
              t('adminCatalog.isbnDuplicateWarning', {
                title: res.conflictingResource.title,
              })
            );
            setIsbnHasError(true);
          } else {
            setIsbnStatusMsg(t('adminCatalog.isbnAvailableHint'));
            setIsbnHasError(false);
          }
        } catch {
          setIsbnStatusMsg(null);
          setIsbnHasError(false);
        }
      })();
    }, 400);

    return () => window.clearTimeout(timer);
  }, [isbn, open, resource?.id, t]);

  const stepTabs = useMemo<TabItem<FormStepKey>[]>(
    () => [
      { key: 'general', label: t('adminCatalog.stepGeneralMedia') },
      {
        key: 'matrix',
        label: t('adminCatalog.stepTopicMatrix'),
        badgeCount: coveredTopicIds.length,
      },
      {
        key: 'videos',
        label: t('adminCatalog.stepVideoList'),
        badgeCount: videos.length,
      },
    ],
    [t, coveredTopicIds.length, videos.length]
  );

  const resourceTypeOptions = useMemo(
    () => getResourceTypeOptions(t, false, true),
    [t]
  );
  const difficultyOptions = useMemo(() => getDifficultyOptions(t), [t]);
  const verificationOptions = useMemo(
    () => getVerificationStatusOptions(t),
    [t]
  );

  const publisherOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: t('adminCatalog.independentPublisherLabel') },
      ...publishers.map((org) => ({
        value: org.id,
        label: org.name,
      })),
    ],
    [publishers, t]
  );

  const levelOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: '—' },
      ...levels.map((lvl) => ({
        value: lvl.id,
        label: `${lvl.shortName} — ${lvl.name}`,
      })),
    ],
    [levels]
  );

  const subjectOptions = useMemo<SelectOption[]>(() => {
    const filtered = levelId
      ? subjects.filter((s) => s.levelIds.includes(levelId))
      : subjects;
    return [
      { value: '', label: '—' },
      ...filtered.map((s) => ({
        value: s.id,
        label: s.name,
      })),
    ];
  }, [subjects, levelId]);

  const showPdfUploader =
    resourceType === RESOURCE_TYPES.EBOOK_PDF ||
    resourceType === RESOURCE_TYPES.PAST_EXAM ||
    Boolean(digitalFileUrl);

  const handleSave = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      await resourcesCatalogService.upsertResource({
        id: resource?.id,
        publisherOrgId: publisherOrgId || null,
        isbn: isbn || null,
        title,
        resourceType,
        levelId: levelId || null,
        subjectId: subjectId || null,
        difficulty,
        coveredTopicIds,
        topicQuestionCounts,
        videos,
        digitalFileUrl: digitalFileUrl || null,
        coverImageUrl: coverImageUrl || null,
        verificationStatus,
        isDefault,
      });
      toast.success(t('adminCatalog.savedToast'));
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
      title={
        isEditing
          ? t('adminCatalog.editModalTitle')
          : t('adminCatalog.createModalTitle')
      }
      description={t('adminCatalog.formModalDesc')}
      size="xl"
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
      <div className="space-y-5">
        <Tabs items={stepTabs} activeKey={step} onChange={setStep} />

        {step === 'general' && (
          <ResourceGeneralFields
            title={title}
            onTitleChange={setTitle}
            isbn={isbn}
            onIsbnChange={setIsbn}
            isbnHasError={isbnHasError}
            isbnStatusMsg={isbnStatusMsg}
            resourceType={resourceType}
            onResourceTypeChange={setResourceType}
            publisherOrgId={publisherOrgId}
            onPublisherOrgIdChange={setPublisherOrgId}
            difficulty={difficulty}
            onDifficultyChange={setDifficulty}
            levelId={levelId}
            onLevelIdChange={setLevelId}
            subjectId={subjectId}
            onSubjectIdChange={setSubjectId}
            verificationStatus={verificationStatus}
            onVerificationStatusChange={setVerificationStatus}
            coverImageUrl={coverImageUrl}
            onCoverImageUrlChange={setCoverImageUrl}
            digitalFileUrl={digitalFileUrl}
            onDigitalFileUrlChange={setDigitalFileUrl}
            showPdfUploader={showPdfUploader}
            isDefault={isDefault}
            onIsDefaultChange={setIsDefault}
            resourceTypeOptions={resourceTypeOptions}
            publisherOptions={publisherOptions}
            difficultyOptions={difficultyOptions}
            levelOptions={levelOptions}
            subjectOptions={subjectOptions}
            verificationOptions={verificationOptions}
          />
        )}

        {step === 'matrix' && (
          <TopicQuestionMatrix
            levelId={levelId}
            subjectId={subjectId}
            coveredTopicIds={coveredTopicIds}
            topicQuestionCounts={topicQuestionCounts}
            onChange={(nextIds, nextCounts) => {
              setCoveredTopicIds(nextIds);
              setTopicQuestionCounts(nextCounts);
            }}
          />
        )}

        {step === 'videos' && (
          <VideoPlaylistEditor
            levelId={levelId}
            subjectId={subjectId}
            videos={videos}
            onChange={setVideos}
          />
        )}
      </div>
    </Modal>
  );
}
