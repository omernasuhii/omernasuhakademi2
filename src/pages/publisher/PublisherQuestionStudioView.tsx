// FILE: src/pages/publisher/PublisherQuestionStudioView.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ImagePlus, Plus, Send, UploadCloud } from 'lucide-react';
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
  Textarea,
  toast,
  type ColumnDef,
} from '@/components/ui';
import { curriculumService } from '@/lib/services/curriculum.service';
import {
  publisherService,
  type QuestionDifficulty,
  type QuestionReviewStatus,
} from '@/lib/services/publisher.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
  CurriculumTopicDoc,
} from '@/lib/types/domains/academic';
import type {
  PublisherQuestionDoc,
  QuestionOption,
} from '@/lib/types/domains/institution-publisher';
import { formatOrderCurrency } from '@/lib/utils/commerce-calc';

const OPTION_KEYS = ['A', 'B', 'C', 'D', 'E'] as const;

interface QuestionFormState {
  id?: string;
  levelId: string;
  subjectId: string;
  topicId: string;
  difficulty: QuestionDifficulty;
  questionText: string;
  questionImageUrl: string;
  options: Record<(typeof OPTION_KEYS)[number], string>;
  correctAnswer: (typeof OPTION_KEYS)[number];
  solutionText: string;
  solutionVideoUrl: string;
  royaltyAmount: string;
}

function emptyQuestionForm(): QuestionFormState {
  return {
    levelId: '',
    subjectId: '',
    topicId: '',
    difficulty: 'medium',
    questionText: '',
    questionImageUrl: '',
    options: { A: '', B: '', C: '', D: '', E: '' },
    correctAnswer: 'A',
    solutionText: '',
    solutionVideoUrl: '',
    royaltyAmount: '25',
  };
}

export const PublisherQuestionStudioView: React.FC = () => {
  const { orgId } = usePublisherContext();
  const { t } = useI18nStore();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [questions, setQuestions] = useState<PublisherQuestionDoc[]>([]);
  const [levels, setLevels] = useState<CurriculumLevelDoc[]>([]);
  const [subjects, setSubjects] = useState<CurriculumSubjectDoc[]>([]);
  const [topics, setTopics] = useState<CurriculumTopicDoc[]>([]);
  const [statusFilter, setStatusFilter] = useState<QuestionReviewStatus | 'all'>('all');
  const [searchTerm, setSearchTerm] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<QuestionFormState>(emptyQuestionForm);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [qItems, lvlItems, subjItems] = await Promise.all([
        publisherService.listQuestions(orgId, { limit: 80 }),
        curriculumService.listLevels({ activeOnly: true }),
        curriculumService.listSubjects({ activeOnly: true }),
      ]);
      setQuestions(qItems);
      setLevels(lvlItems);
      setSubjects(subjItems);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('publisher.studio.loadError')
      );
    } finally {
      setLoading(false);
    }
  }, [orgId, t]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  useEffect(() => {
    if (!form.levelId || !form.subjectId) {
      setTopics([]);
      return;
    }
    let active = true;
    void curriculumService
      .listTopicsPaginated({
        levelId: form.levelId,
        subjectId: form.subjectId,
        activeOnly: true,
        limit: 100,
      })
      .then((res) => {
        if (active) setTopics(res.items);
      })
      .catch(() => {
        if (active) setTopics([]);
      });
    return () => {
      active = false;
    };
  }, [form.levelId, form.subjectId]);

  const subjectMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const s of subjects) map[s.id] = s.name;
    return map;
  }, [subjects]);

  const levelMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const l of levels) map[l.id] = l.shortName || l.name;
    return map;
  }, [levels]);

  const filteredQuestions = useMemo(() => {
    const qLower = searchTerm.trim().toLowerCase();
    return questions.filter((q) => {
      if (statusFilter !== 'all' && q.reviewStatus !== statusFilter) {
        return false;
      }
      if (!qLower) return true;
      const text = (q.questionText ?? '').toLowerCase();
      const subj = (subjectMap[q.subjectId] ?? q.subjectId).toLowerCase();
      return text.includes(qLower) || subj.includes(qLower);
    });
  }, [questions, statusFilter, searchTerm, subjectMap]);

  const openCreateModal = () => {
    const defaultLevel = levels[0]?.id ?? '';
    const defaultSubj =
      subjects.find((s) => !defaultLevel || s.levelIds.includes(defaultLevel))
        ?.id ??
      subjects[0]?.id ??
      '';
    setForm({
      ...emptyQuestionForm(),
      levelId: defaultLevel,
      subjectId: defaultSubj,
    });
    setModalOpen(true);
  };

  const openEditModal = (q: PublisherQuestionDoc) => {
    const opts: Record<(typeof OPTION_KEYS)[number], string> = {
      A: '',
      B: '',
      C: '',
      D: '',
      E: '',
    };
    for (const item of q.options) {
      if (OPTION_KEYS.includes(item.key as (typeof OPTION_KEYS)[number])) {
        opts[item.key as (typeof OPTION_KEYS)[number]] = item.text;
      }
    }
    setForm({
      id: q.id,
      levelId: q.levelId,
      subjectId: q.subjectId,
      topicId: q.topicId,
      difficulty:
        q.difficulty === 'easy' || q.difficulty === 'hard'
          ? q.difficulty
          : 'medium',
      questionText: q.questionText ?? '',
      questionImageUrl: q.questionImageUrl ?? '',
      options: opts,
      correctAnswer: OPTION_KEYS.includes(
        q.correctAnswer as (typeof OPTION_KEYS)[number]
      )
        ? (q.correctAnswer as (typeof OPTION_KEYS)[number])
        : 'A',
      solutionText: q.solutionText ?? '',
      solutionVideoUrl: q.solutionVideoUrl ?? '',
      royaltyAmount: String(q.royaltyAmount ?? 0),
    });
    setModalOpen(true);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    try {
      const uploaded = await publisherService.uploadCatalogOrQuestionImage(
        orgId,
        file,
        'catalog'
      );
      setForm((prev) => ({ ...prev, questionImageUrl: uploaded.publicUrl }));
      toast.success(t('publisher.studio.imageUploadedToast'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSave = async (submitForReview: boolean) => {
    setSubmitting(true);
    try {
      const optionsPayload: QuestionOption[] = OPTION_KEYS.map((key) => ({
        key,
        text: form.options[key].trim(),
        imageUrl: null,
      })).filter((o) => o.text.length > 0);

      await publisherService.saveQuestion({
        id: form.id,
        publisherOrgId: orgId,
        levelId: form.levelId,
        subjectId: form.subjectId,
        topicId: form.topicId,
        difficulty: form.difficulty,
        questionText: form.questionText,
        questionImageUrl: form.questionImageUrl || null,
        options: optionsPayload,
        correctAnswer: form.correctAnswer,
        solutionText: form.solutionText || null,
        solutionVideoUrl: form.solutionVideoUrl || null,
        royaltyAmount: Number(form.royaltyAmount) || 0,
        reviewStatus: submitForReview ? 'pending_review' : 'draft',
      });

      toast.success(
        submitForReview
          ? t('publisher.studio.submittedReviewToast')
          : t('publisher.studio.savedDraftToast')
      );
      setModalOpen(false);
      await loadInitial();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <SkeletonLoader variant="table" count={4} />;
  if (error) {
    return (
      <ErrorState
        error={error}
        title={t('publisher.studio.loadErrorTitle')}
        onRetry={() => void loadInitial()}
      />
    );
  }

  const columns: ColumnDef<PublisherQuestionDoc>[] = [
    {
      key: 'question',
      label: t('publisher.studio.colQuestion'),
      render: (row) => (
        <div className="max-w-md">
          <div className="font-medium text-[var(--text-primary)] line-clamp-2">
            {row.questionText || t('publisher.studio.imageOnlyLabel')}
          </div>
          <div className="mt-0.5 text-xs text-[var(--text-muted)]">
            {levelMap[row.levelId] ?? row.levelId} ·{' '}
            {subjectMap[row.subjectId] ?? row.subjectId}
          </div>
        </div>
      ),
    },
    {
      key: 'difficulty',
      label: t('publisher.studio.colDifficulty'),
      render: (row) => (
        <Badge
          tone={
            row.difficulty === 'hard'
              ? 'danger'
              : row.difficulty === 'easy'
                ? 'success'
                : 'warning'
          }
          size="sm"
        >
          {t(`publisher.difficulty.${row.difficulty}`)}
        </Badge>
      ),
    },
    {
      key: 'royaltyAmount',
      label: t('publisher.studio.colRoyalty'),
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums text-[var(--text-primary)]">
          {formatOrderCurrency(row.royaltyAmount)}
        </span>
      ),
    },
    {
      key: 'reviewStatus',
      label: t('publisher.studio.colStatus'),
      render: (row) => (
        <Badge
          tone={
            row.reviewStatus === 'approved'
              ? 'success'
              : row.reviewStatus === 'rejected'
                ? 'danger'
                : row.reviewStatus === 'pending_review'
                  ? 'warning'
                  : 'neutral'
          }
          size="sm"
        >
          {t(`publisher.reviewStatus.${row.reviewStatus}`)}
        </Badge>
      ),
    },
    {
      key: 'actions',
      label: t('publisher.studio.colActions'),
      align: 'right',
      render: (row) => (
        <Button
          size="sm"
          variant="outline"
          onClick={() => openEditModal(row)}
        >
          {t('common.edit')}
        </Button>
      ),
    },
  ];

  const availableSubjects = form.levelId
    ? subjects.filter(
        (s) => s.levelIds.length === 0 || s.levelIds.includes(form.levelId)
      )
    : subjects;

  return (
    <div className="space-y-6">
      <Card className="p-5 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h3 className="text-base font-semibold text-[var(--text-primary)]">
              {t('publisher.studio.title')}
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              {t('publisher.studio.subtitle')}
            </p>
          </div>
          <Button
            variant="primary"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={openCreateModal}
          >
            {t('publisher.studio.newQuestionCta')}
          </Button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={t('publisher.studio.searchPlaceholder')}
          />
          <Select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as QuestionReviewStatus | 'all')
            }
            options={[
              { value: 'all', label: t('publisher.studio.filterAllStatuses') },
              { value: 'draft', label: t('publisher.reviewStatus.draft') },
              {
                value: 'pending_review',
                label: t('publisher.reviewStatus.pending_review'),
              },
              {
                value: 'approved',
                label: t('publisher.reviewStatus.approved'),
              },
              {
                value: 'rejected',
                label: t('publisher.reviewStatus.rejected'),
              },
            ]}
          />
        </div>

        <div className="mt-5">
          {filteredQuestions.length > 0 ? (
            <DataTable
              columns={columns}
              data={filteredQuestions}
              getRowKey={(row) => row.id}
              ariaLabel={t('publisher.studio.title')}
            />
          ) : (
            <EmptyState
              title={t('publisher.studio.emptyTitle')}
              description={t('publisher.studio.emptyDesc')}
              actionLabel={t('publisher.studio.newQuestionCta')}
              onAction={openCreateModal}
            />
          )}
        </div>
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => !submitting && setModalOpen(false)}
        title={
          form.id
            ? t('publisher.studio.editModalTitle')
            : t('publisher.studio.createModalTitle')
        }
        size="lg"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              variant="ghost"
              disabled={submitting}
              onClick={() => setModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="outline"
              loading={submitting}
              onClick={() => void handleSave(false)}
            >
              {t('publisher.studio.saveAsDraftCta')}
            </Button>
            <Button
              variant="primary"
              loading={submitting}
              leftIcon={<Send className="h-4 w-4" />}
              onClick={() => void handleSave(true)}
            >
              {t('publisher.studio.submitForReviewCta')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Select
              label={t('publisher.studio.levelLabel')}
              required
              value={form.levelId}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  levelId: e.target.value,
                  topicId: '',
                }))
              }
              options={levels.map((l) => ({
                value: l.id,
                label: l.shortName || l.name,
              }))}
              placeholder={t('publisher.studio.selectLevel')}
            />
            <Select
              label={t('publisher.studio.subjectLabel')}
              required
              value={form.subjectId}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  subjectId: e.target.value,
                  topicId: '',
                }))
              }
              options={availableSubjects.map((s) => ({
                value: s.id,
                label: s.name,
              }))}
              placeholder={t('publisher.studio.selectSubject')}
            />
            <Select
              label={t('publisher.studio.topicLabel')}
              required
              value={form.topicId}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, topicId: e.target.value }))
              }
              options={topics.map((tp) => ({ value: tp.id, label: tp.name }))}
              placeholder={t('publisher.studio.selectTopic')}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Select
              label={t('publisher.studio.difficultyLabel')}
              value={form.difficulty}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  difficulty: e.target.value as QuestionDifficulty,
                }))
              }
              options={[
                { value: 'easy', label: t('publisher.difficulty.easy') },
                { value: 'medium', label: t('publisher.difficulty.medium') },
                { value: 'hard', label: t('publisher.difficulty.hard') },
              ]}
            />
            <Select
              label={t('publisher.studio.correctAnswerLabel')}
              value={form.correctAnswer}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  correctAnswer: e.target.value as (typeof OPTION_KEYS)[number],
                }))
              }
              options={OPTION_KEYS.map((k) => ({ value: k, label: k }))}
            />
            <Input
              label={t('publisher.studio.royaltyLabel')}
              type="number"
              min="0"
              step="1"
              value={form.royaltyAmount}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, royaltyAmount: e.target.value }))
              }
            />
          </div>

          <Textarea
            label={t('publisher.studio.questionTextLabel')}
            rows={4}
            value={form.questionText}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, questionText: e.target.value }))
            }
            placeholder={t('publisher.studio.questionTextPlaceholder')}
          />

          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <ImagePlus className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
            <div className="flex-1 min-w-0">
              <div className="text-xs font-medium text-[var(--text-primary)]">
                {t('publisher.studio.imageUploadTitle')}
              </div>
              <div className="text-xs text-[var(--text-muted)] truncate">
                {form.questionImageUrl || t('publisher.studio.imageUploadHint')}
              </div>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]">
              <UploadCloud className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {uploadingImage
                  ? t('common.loading')
                  : t('publisher.studio.uploadImageCta')}
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                disabled={uploadingImage}
                onChange={(e) => void handleImageUpload(e)}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {OPTION_KEYS.map((key) => (
              <Input
                key={key}
                label={t('publisher.studio.optionLabel', { key })}
                value={form.options[key]}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    options: { ...prev.options, [key]: e.target.value },
                  }))
                }
                placeholder={t('publisher.studio.optionPlaceholder', { key })}
              />
            ))}
          </div>

          <Textarea
            label={t('publisher.studio.solutionTextLabel')}
            rows={3}
            value={form.solutionText}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, solutionText: e.target.value }))
            }
            placeholder={t('publisher.studio.solutionTextPlaceholder')}
          />
        </div>
      </Modal>
    </div>
  );
};
