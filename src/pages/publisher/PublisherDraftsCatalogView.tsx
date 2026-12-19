// FILE: src/pages/publisher/PublisherDraftsCatalogView.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookPlus, CheckSquare, Plus, Send, UploadCloud } from 'lucide-react';
import { usePublisherContext } from '@/components/commerce/PublisherContextGuard';
import {
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  Input,
  Modal,
  Select,
  SkeletonLoader,
  toast,
  type ColumnDef,
} from '@/components/ui';
import { curriculumService } from '@/lib/services/curriculum.service';
import {
  publisherService,
  type DraftTypeOption,
} from '@/lib/services/publisher.service';
import { resourcesCatalogService } from '@/lib/services/resources-catalog.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { RESOURCE_TYPES, type ResourceType } from '@/lib/types/constants';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
} from '@/lib/types/domains/academic';
import type {
  PublisherDraftDoc,
  PublisherQuestionDoc,
} from '@/lib/types/domains/institution-publisher';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';

export const PublisherDraftsCatalogView: React.FC = () => {
  const { orgId } = usePublisherContext();
  const { t } = useI18nStore();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<PublisherDraftDoc[]>([]);
  const [questions, setQuestions] = useState<PublisherQuestionDoc[]>([]);
  const [catalogProposals, setCatalogProposals] = useState<ResourceCatalogDoc[]>([]);
  const [levels, setLevels] = useState<CurriculumLevelDoc[]>([]);
  const [subjects, setSubjects] = useState<CurriculumSubjectDoc[]>([]);

  const [draftModalOpen, setDraftModalOpen] = useState(false);
  const [editingDraftId, setEditingDraftId] = useState<string | undefined>(undefined);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftType, setDraftType] = useState<DraftTypeOption>('question_bank');
  const [draftLevelId, setDraftLevelId] = useState('');
  const [draftSubjectId, setDraftSubjectId] = useState('');
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);
  const [savingDraft, setSavingDraft] = useState(false);

  const [proposalModalOpen, setProposalModalOpen] = useState(false);
  const [proposalDraft, setProposalDraft] = useState<PublisherDraftDoc | null>(null);
  const [proposalTitle, setProposalTitle] = useState('');
  const [proposalIsbn, setProposalIsbn] = useState('');
  const [proposalType, setProposalType] = useState<ResourceType>(
    RESOURCE_TYPES.QUESTION_BANK
  );
  const [proposalDifficulty, setProposalDifficulty] = useState<
    'easy' | 'medium' | 'hard' | 'mixed'
  >('mixed');
  const [proposalCoverUrl, setProposalCoverUrl] = useState('');
  const [isbnConflictMsg, setIsbnConflictMsg] = useState<string | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [submittingProposal, setSubmittingProposal] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dList, qList, cList, lList, sList] = await Promise.all([
        publisherService.listDrafts(orgId),
        publisherService.listQuestions(orgId, { limit: 100 }),
        publisherService.listCatalogProposals(orgId),
        curriculumService.listLevels({ activeOnly: true }),
        curriculumService.listSubjects({ activeOnly: true }),
      ]);
      setDrafts(dList);
      setQuestions(qList);
      setCatalogProposals(cList);
      setLevels(lList);
      setSubjects(sList);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('publisher.drafts.loadError')
      );
    } finally {
      setLoading(false);
    }
  }, [orgId, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const approvedOrReadyQuestions = useMemo(
    () =>
      questions.filter(
        (q) =>
          q.reviewStatus === 'approved' || q.reviewStatus === 'pending_review'
      ),
    [questions]
  );

  const openNewDraft = () => {
    setEditingDraftId(undefined);
    setDraftTitle('');
    setDraftType('question_bank');
    setDraftLevelId(levels[0]?.id ?? '');
    setDraftSubjectId(subjects[0]?.id ?? '');
    setSelectedQuestionIds([]);
    setDraftModalOpen(true);
  };

  const openEditDraft = (d: PublisherDraftDoc) => {
    setEditingDraftId(d.id);
    setDraftTitle(d.title);
    setDraftType(
      d.draftType === 'topic_book' || d.draftType === 'mock_exam'
        ? d.draftType
        : 'question_bank'
    );
    setDraftLevelId(d.levelId ?? '');
    setDraftSubjectId(d.subjectId ?? '');
    setSelectedQuestionIds(d.questionIds ?? []);
    setDraftModalOpen(true);
  };

  const handleSaveDraft = async () => {
    setSavingDraft(true);
    try {
      await publisherService.saveDraft({
        id: editingDraftId,
        publisherOrgId: orgId,
        title: draftTitle,
        draftType,
        levelId: draftLevelId || null,
        subjectId: draftSubjectId || null,
        questionIds: selectedQuestionIds,
      });
      toast.success(t('publisher.drafts.savedToast'));
      setDraftModalOpen(false);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSavingDraft(false);
    }
  };

  const openProposalFromDraft = (d: PublisherDraftDoc) => {
    setProposalDraft(d);
    setProposalTitle(d.title);
    setProposalIsbn('');
    setProposalType(
      d.draftType === 'topic_book'
        ? RESOURCE_TYPES.TOPIC_BOOK
        : d.draftType === 'mock_exam'
          ? RESOURCE_TYPES.MOCK_EXAM
          : RESOURCE_TYPES.QUESTION_BANK
    );
    setProposalDifficulty('mixed');
    setProposalCoverUrl('');
    setIsbnConflictMsg(null);
    setProposalModalOpen(true);
  };

  const openStandaloneProposal = () => {
    setProposalDraft(null);
    setProposalTitle('');
    setProposalIsbn('');
    setProposalType(RESOURCE_TYPES.QUESTION_BANK);
    setProposalDifficulty('mixed');
    setProposalCoverUrl('');
    setIsbnConflictMsg(null);
    setProposalModalOpen(true);
  };

  const handleCheckIsbn = async () => {
    if (!proposalIsbn.trim()) {
      setIsbnConflictMsg(null);
      return;
    }
    try {
      const check = await resourcesCatalogService.checkIsbnDuplicate(
        proposalIsbn
      );
      if (!check.isValidFormat) {
        setIsbnConflictMsg(t('publisher.drafts.isbnInvalidFormat'));
      } else if (check.hasDuplicate && check.conflictingResource) {
        setIsbnConflictMsg(
          t('publisher.drafts.isbnDuplicate', {
            title: check.conflictingResource.title,
          })
        );
      } else {
        setIsbnConflictMsg(null);
        toast.success(t('publisher.drafts.isbnAvailable'));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    }
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingCover(true);
    try {
      const uploaded = await publisherService.uploadCatalogOrQuestionImage(
        orgId,
        file,
        'catalog'
      );
      setProposalCoverUrl(uploaded.publicUrl);
      toast.success(t('publisher.drafts.coverUploadedToast'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setUploadingCover(false);
    }
  };

  const handleSubmitProposal = async () => {
    setSubmittingProposal(true);
    try {
      const topicCounts: Record<string, number> = {};
      if (proposalDraft) {
        const draftQSet = new Set(proposalDraft.questionIds);
        for (const q of questions) {
          if (draftQSet.has(q.id) && q.topicId) {
            topicCounts[q.topicId] = (topicCounts[q.topicId] ?? 0) + 1;
          }
        }
      }
      const coveredTopicIds = Object.keys(topicCounts);

      await publisherService.submitCatalogProposal({
        publisherOrgId: orgId,
        draftId: proposalDraft?.id ?? null,
        isbn: proposalIsbn || null,
        title: proposalTitle,
        resourceType: proposalType,
        levelId: proposalDraft?.levelId ?? (levels[0]?.id || null),
        subjectId: proposalDraft?.subjectId ?? (subjects[0]?.id || null),
        difficulty: proposalDifficulty,
        coveredTopicIds,
        topicQuestionCounts: topicCounts,
        coverImageUrl: proposalCoverUrl || null,
      });

      toast.success(t('publisher.drafts.proposalSubmittedToast'));
      setProposalModalOpen(false);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmittingProposal(false);
    }
  };

  if (loading) return <SkeletonLoader variant="table" count={4} />;
  if (error) {
    return (
      <ErrorState
        error={error}
        title={t('publisher.drafts.loadErrorTitle')}
        onRetry={() => void loadData()}
      />
    );
  }

  const draftColumns: ColumnDef<PublisherDraftDoc>[] = [
    {
      key: 'title',
      label: t('publisher.drafts.colTitle'),
      render: (row) => (
        <div>
          <div className="font-medium text-[var(--text-primary)]">
            {row.title}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            {t(`publisher.drafts.type.${row.draftType}`)}
          </div>
        </div>
      ),
    },
    {
      key: 'questionCount',
      label: t('publisher.drafts.colQuestions'),
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums text-[var(--text-primary)]">
          {row.questionIds.length}
        </span>
      ),
    },
    {
      key: 'status',
      label: t('publisher.drafts.colStatus'),
      render: (row) => (
        <Badge
          tone={
            row.status === 'published'
              ? 'success'
              : row.status === 'submitted_to_catalog'
                ? 'info'
                : 'neutral'
          }
          size="sm"
        >
          {t(`publisher.drafts.status.${row.status}`)}
        </Badge>
      ),
    },
    {
      key: 'actions',
      label: t('publisher.drafts.colActions'),
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => openEditDraft(row)}
          >
            {t('common.edit')}
          </Button>
          {!row.targetResourceId && (
            <Button
              size="sm"
              variant="primary"
              leftIcon={<Send className="h-3.5 w-3.5" />}
              onClick={() => openProposalFromDraft(row)}
            >
              {t('publisher.drafts.submitCatalogCta')}
            </Button>
          )}
        </div>
      ),
    },
  ];

  const catalogColumns: ColumnDef<ResourceCatalogDoc>[] = [
    {
      key: 'title',
      label: t('publisher.drafts.colCatalogTitle'),
      render: (row) => (
        <div>
          <div className="font-medium text-[var(--text-primary)]">
            {row.title}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            {row.isbn ? `ISBN: ${row.isbn}` : t('publisher.drafts.noIsbnLabel')}
          </div>
        </div>
      ),
    },
    {
      key: 'topics',
      label: t('publisher.drafts.colCoveredTopics'),
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums text-[var(--text-primary)]">
          {row.coveredTopicIds.length}
        </span>
      ),
    },
    {
      key: 'verificationStatus',
      label: t('publisher.drafts.colVerification'),
      render: (row) => (
        <Badge
          tone={
            row.verificationStatus === 'verified'
              ? 'success'
              : row.verificationStatus === 'rejected'
                ? 'danger'
                : 'warning'
          }
          size="sm"
        >
          {t(`publisher.catalogStatus.${row.verificationStatus}`)}
        </Badge>
      ),
    },
  ];

  const toggleQuestion = (qId: string) => {
    setSelectedQuestionIds((prev) =>
      prev.includes(qId) ? prev.filter((id) => id !== qId) : [...prev, qId]
    );
  };

  return (
    <div className="space-y-6">
      <Card className="p-5 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h3 className="text-base font-semibold text-[var(--text-primary)]">
              {t('publisher.drafts.title')}
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              {t('publisher.drafts.subtitle')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              leftIcon={<BookPlus className="h-4 w-4" />}
              onClick={openStandaloneProposal}
            >
              {t('publisher.drafts.directCatalogCta')}
            </Button>
            <Button
              variant="primary"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={openNewDraft}
            >
              {t('publisher.drafts.newDraftCta')}
            </Button>
          </div>
        </div>

        <div className="mt-5">
          {drafts.length > 0 ? (
            <DataTable
              columns={draftColumns}
              data={drafts}
              getRowKey={(row) => row.id}
              ariaLabel={t('publisher.drafts.title')}
            />
          ) : (
            <EmptyState
              title={t('publisher.drafts.emptyTitle')}
              description={t('publisher.drafts.emptyDesc')}
              actionLabel={t('publisher.drafts.newDraftCta')}
              onAction={openNewDraft}
            />
          )}
        </div>
      </Card>

      <Card className="p-5 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mb-4">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            {t('publisher.drafts.proposalsTitle')}
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            {t('publisher.drafts.proposalsSubtitle')}
          </p>
        </div>

        {catalogProposals.length > 0 ? (
          <DataTable
            columns={catalogColumns}
            data={catalogProposals}
            getRowKey={(row) => row.id}
            ariaLabel={t('publisher.drafts.proposalsTitle')}
          />
        ) : (
          <EmptyState
            title={t('publisher.drafts.emptyProposalsTitle')}
            description={t('publisher.drafts.emptyProposalsDesc')}
          />
        )}
      </Card>

      <Modal
        open={draftModalOpen}
        onClose={() => !savingDraft && setDraftModalOpen(false)}
        title={
          editingDraftId
            ? t('publisher.drafts.editDraftModalTitle')
            : t('publisher.drafts.newDraftModalTitle')
        }
        size="lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              disabled={savingDraft}
              onClick={() => setDraftModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={savingDraft}
              onClick={() => void handleSaveDraft()}
            >
              {t('common.save')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Input
            label={t('publisher.drafts.draftTitleLabel')}
            required
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            placeholder={t('publisher.drafts.draftTitlePlaceholder')}
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Select
              label={t('publisher.drafts.draftTypeLabel')}
              value={draftType}
              onChange={(e) => setDraftType(e.target.value as DraftTypeOption)}
              options={[
                {
                  value: 'question_bank',
                  label: t('publisher.drafts.type.question_bank'),
                },
                {
                  value: 'topic_book',
                  label: t('publisher.drafts.type.topic_book'),
                },
                {
                  value: 'mock_exam',
                  label: t('publisher.drafts.type.mock_exam'),
                },
              ]}
            />
            <Select
              label={t('publisher.studio.levelLabel')}
              value={draftLevelId}
              onChange={(e) => setDraftLevelId(e.target.value)}
              options={levels.map((l) => ({
                value: l.id,
                label: l.shortName || l.name,
              }))}
              placeholder={t('publisher.studio.selectLevel')}
            />
            <Select
              label={t('publisher.studio.subjectLabel')}
              value={draftSubjectId}
              onChange={(e) => setDraftSubjectId(e.target.value)}
              options={subjects.map((s) => ({ value: s.id, label: s.name }))}
              placeholder={t('publisher.studio.selectSubject')}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-[var(--text-primary)]">
              <span>{t('publisher.drafts.attachQuestionsLabel')}</span>
              <span className="font-mono tabular-nums text-[var(--text-muted)]">
                {selectedQuestionIds.length}
              </span>
            </div>
            <div className="max-h-56 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] divide-y divide-[var(--border-subtle)]">
              {approvedOrReadyQuestions.length === 0 ? (
                <div className="p-4 text-xs text-[var(--text-muted)]">
                  {t('publisher.drafts.noEligibleQuestionsHint')}
                </div>
              ) : (
                approvedOrReadyQuestions.map((q) => {
                  const checked = selectedQuestionIds.includes(q.id);
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => toggleQuestion(q.id)}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-xs hover:bg-[var(--bg-surface)]"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <CheckSquare
                          className={`h-4 w-4 shrink-0 ${
                            checked
                              ? 'text-[var(--accent-primary)]'
                              : 'text-[var(--text-muted)]'
                          }`}
                        />
                        <span className="truncate text-[var(--text-primary)]">
                          {q.questionText || t('publisher.studio.imageOnlyLabel')}
                        </span>
                      </span>
                      <Badge
                        tone={q.reviewStatus === 'approved' ? 'success' : 'warning'}
                        size="sm"
                      >
                        {t(`publisher.reviewStatus.${q.reviewStatus}`)}
                      </Badge>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={proposalModalOpen}
        onClose={() => !submittingProposal && setProposalModalOpen(false)}
        title={t('publisher.drafts.proposalModalTitle')}
        description={t('publisher.drafts.proposalModalDesc')}
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              disabled={submittingProposal}
              onClick={() => setProposalModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={submittingProposal}
              onClick={() => void handleSubmitProposal()}
            >
              {t('publisher.drafts.sendProposalCta')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Input
            label={t('publisher.drafts.catalogTitleLabel')}
            required
            value={proposalTitle}
            onChange={(e) => setProposalTitle(e.target.value)}
          />
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Input
                label={t('publisher.drafts.isbnLabel')}
                value={proposalIsbn}
                onChange={(e) => {
                  setProposalIsbn(e.target.value);
                  setIsbnConflictMsg(null);
                }}
                error={isbnConflictMsg}
                placeholder="9786051234567"
              />
            </div>
            <Button
              variant="outline"
              onClick={() => void handleCheckIsbn()}
            >
              {t('publisher.drafts.checkIsbnCta')}
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label={t('publisher.drafts.resourceTypeLabel')}
              value={proposalType}
              onChange={(e) => setProposalType(e.target.value as ResourceType)}
              options={[
                {
                  value: RESOURCE_TYPES.QUESTION_BANK,
                  label: t('publisher.drafts.type.question_bank'),
                },
                {
                  value: RESOURCE_TYPES.TOPIC_BOOK,
                  label: t('publisher.drafts.type.topic_book'),
                },
                {
                  value: RESOURCE_TYPES.MOCK_EXAM,
                  label: t('publisher.drafts.type.mock_exam'),
                },
                {
                  value: RESOURCE_TYPES.EBOOK_PDF,
                  label: t('publisher.drafts.type.ebook_pdf'),
                },
              ]}
            />
            <Select
              label={t('publisher.studio.difficultyLabel')}
              value={proposalDifficulty}
              onChange={(e) =>
                setProposalDifficulty(
                  e.target.value as 'easy' | 'medium' | 'hard' | 'mixed'
                )
              }
              options={[
                { value: 'mixed', label: t('publisher.difficulty.mixed') },
                { value: 'easy', label: t('publisher.difficulty.easy') },
                { value: 'medium', label: t('publisher.difficulty.medium') },
                { value: 'hard', label: t('publisher.difficulty.hard') },
              ]}
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-[var(--text-primary)]">
                {t('publisher.drafts.coverLabel')}
              </div>
              <div className="text-xs text-[var(--text-muted)] truncate">
                {proposalCoverUrl || t('publisher.drafts.coverHint')}
              </div>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)]">
              <UploadCloud className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {uploadingCover
                  ? t('common.loading')
                  : t('publisher.studio.uploadImageCta')}
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                disabled={uploadingCover}
                onChange={(e) => void handleCoverUpload(e)}
              />
            </label>
          </div>
        </div>
      </Modal>
    </div>
  );
};
