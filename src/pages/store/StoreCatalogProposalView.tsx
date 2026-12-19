// FILE: src/pages/store/StoreCatalogProposalView.tsx
import React, { useCallback, useEffect, useState } from 'react';
import { BookPlus, CheckSquare, UploadCloud } from 'lucide-react';
import { useStoreContext } from '@/components/commerce/StoreContextGuard';
import {
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  Input,
  Select,
  SkeletonLoader,
  toast,
  type ColumnDef,
} from '@/components/ui';
import { curriculumService } from '@/lib/services/curriculum.service';
import { resourcesCatalogService } from '@/lib/services/resources-catalog.service';
import { storeAdminService } from '@/lib/services/store-admin.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { RESOURCE_TYPES, type ResourceType } from '@/lib/types/constants';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
  CurriculumTopicDoc,
} from '@/lib/types/domains/academic';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';

export const StoreCatalogProposalView: React.FC = () => {
  const { orgId } = useStoreContext();
  const { t } = useI18nStore();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [proposals, setProposals] = useState<ResourceCatalogDoc[]>([]);
  const [levels, setLevels] = useState<CurriculumLevelDoc[]>([]);
  const [subjects, setSubjects] = useState<CurriculumSubjectDoc[]>([]);
  const [topics, setTopics] = useState<CurriculumTopicDoc[]>([]);

  const [title, setTitle] = useState('');
  const [isbn, setIsbn] = useState('');
  const [isbnError, setIsbnError] = useState<string | null>(null);
  const [resourceType, setResourceType] = useState<ResourceType>(
    RESOURCE_TYPES.QUESTION_BANK
  );
  const [levelId, setLevelId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [difficulty, setDifficulty] = useState<
    'easy' | 'medium' | 'hard' | 'mixed'
  >('mixed');
  const [topicCounts, setTopicCounts] = useState<Record<string, number>>({});
  const [coverUrl, setCoverUrl] = useState('');
  const [uploadingCover, setUploadingCover] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [pList, lList, sList] = await Promise.all([
        storeAdminService.listStoreCatalogProposals(orgId),
        curriculumService.listLevels({ activeOnly: true }),
        curriculumService.listSubjects({ activeOnly: true }),
      ]);
      setProposals(pList);
      setLevels(lList);
      setSubjects(sList);
      if (!levelId && lList[0]?.id) setLevelId(lList[0].id);
      if (!subjectId && sList[0]?.id) setSubjectId(sList[0].id);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('storeAdmin.catalog.loadError')
      );
    } finally {
      setLoading(false);
    }
  }, [orgId, levelId, subjectId, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!levelId || !subjectId) {
      setTopics([]);
      return;
    }
    let active = true;
    void curriculumService
      .listTopicsPaginated({
        levelId,
        subjectId,
        activeOnly: true,
        limit: 80,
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
  }, [levelId, subjectId]);

  const handleCheckIsbn = async () => {
    if (!isbn.trim()) {
      setIsbnError(null);
      return;
    }
    try {
      const check = await resourcesCatalogService.checkIsbnDuplicate(isbn);
      if (!check.isValidFormat) {
        setIsbnError(t('publisher.drafts.isbnInvalidFormat'));
      } else if (check.hasDuplicate && check.conflictingResource) {
        setIsbnError(
          t('publisher.drafts.isbnDuplicate', {
            title: check.conflictingResource.title,
          })
        );
      } else {
        setIsbnError(null);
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
      const res = await storeAdminService.uploadStoreMedia(
        orgId,
        file,
        'product'
      );
      setCoverUrl(res.publicUrl);
      toast.success(t('publisher.drafts.coverUploadedToast'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setUploadingCover(false);
    }
  };

  const toggleTopic = (topicId: string) => {
    setTopicCounts((prev) => {
      if (prev[topicId] !== undefined) {
        const next = { ...prev };
        delete next[topicId];
        return next;
      }
      return { ...prev, [topicId]: 20 };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const coveredTopicIds = Object.keys(topicCounts);
      await storeAdminService.submitStoreCatalogProposal(orgId, {
        title,
        isbn: isbn || null,
        resourceType,
        levelId: levelId || null,
        subjectId: subjectId || null,
        difficulty,
        coveredTopicIds,
        topicQuestionCounts: topicCounts,
        coverImageUrl: coverUrl || null,
      });
      toast.success(t('storeAdmin.catalog.submittedToast'));
      setTitle('');
      setIsbn('');
      setTopicCounts({});
      setCoverUrl('');
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <SkeletonLoader variant="card" count={3} />;
  if (error) {
    return (
      <ErrorState
        error={error}
        title={t('storeAdmin.catalog.loadErrorTitle')}
        onRetry={() => void loadData()}
      />
    );
  }

  const columns: ColumnDef<ResourceCatalogDoc>[] = [
    {
      key: 'title',
      label: t('publisher.drafts.colCatalogTitle'),
      render: (row) => (
        <div>
          <div className="font-medium text-[var(--text-primary)]">
            {row.title}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            {row.isbn ? `ISBN: ${row.isbn}` : row.resourceType}
          </div>
        </div>
      ),
    },
    {
      key: 'coveredTopicIds',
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

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
      <Card className="p-5 border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-3">
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="flex items-center gap-2">
            <BookPlus className="h-5 w-5 text-[var(--accent-primary)]" aria-hidden="true" />
            <div>
              <h3 className="text-base font-semibold text-[var(--text-primary)]">
                {t('storeAdmin.catalog.formTitle')}
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                {t('storeAdmin.catalog.formDesc')}
              </p>
            </div>
          </div>

          <Input
            label={t('publisher.drafts.catalogTitleLabel')}
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />

          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Input
                label={t('publisher.drafts.isbnLabel')}
                value={isbn}
                onChange={(e) => {
                  setIsbn(e.target.value);
                  setIsbnError(null);
                }}
                error={isbnError}
                placeholder="9786051234567"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleCheckIsbn()}
            >
              {t('publisher.drafts.checkIsbnCta')}
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label={t('publisher.drafts.resourceTypeLabel')}
              value={resourceType}
              onChange={(e) => setResourceType(e.target.value as ResourceType)}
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
              ]}
            />
            <Select
              label={t('publisher.studio.difficultyLabel')}
              value={difficulty}
              onChange={(e) =>
                setDifficulty(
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

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label={t('publisher.studio.levelLabel')}
              value={levelId}
              onChange={(e) => setLevelId(e.target.value)}
              options={levels.map((l) => ({
                value: l.id,
                label: l.shortName || l.name,
              }))}
            />
            <Select
              label={t('publisher.studio.subjectLabel')}
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              options={subjects.map((s) => ({ value: s.id, label: s.name }))}
            />
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--text-primary)]">
              {t('storeAdmin.catalog.topicMatrixLabel')}
            </div>
            <div className="max-h-48 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] divide-y divide-[var(--border-subtle)]">
              {topics.length === 0 ? (
                <div className="p-3 text-xs text-[var(--text-muted)]">
                  {t('storeAdmin.catalog.noTopicsHint')}
                </div>
              ) : (
                topics.map((tp) => {
                  const selected = topicCounts[tp.id] !== undefined;
                  return (
                    <div
                      key={tp.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => toggleTopic(tp.id)}
                        className="flex items-center gap-2 text-left min-w-0 flex-1"
                      >
                        <CheckSquare
                          className={`h-4 w-4 shrink-0 ${
                            selected
                              ? 'text-[var(--accent-primary)]'
                              : 'text-[var(--text-muted)]'
                          }`}
                        />
                        <span className="truncate text-[var(--text-primary)]">
                          {tp.name}
                        </span>
                      </button>
                      {selected && (
                        <input
                          type="number"
                          min="0"
                          aria-label={tp.name}
                          value={topicCounts[tp.id]}
                          onChange={(e) =>
                            setTopicCounts((prev) => ({
                              ...prev,
                              [tp.id]: Math.max(0, Number(e.target.value) || 0),
                            }))
                          }
                          className="w-20 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-right font-mono tabular-nums text-xs text-[var(--text-primary)]"
                        />
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-[var(--text-primary)]">
                {t('publisher.drafts.coverLabel')}
              </div>
              <div className="text-xs text-[var(--text-muted)] truncate">
                {coverUrl || t('publisher.drafts.coverHint')}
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

          <div className="flex justify-end">
            <Button type="submit" variant="primary" loading={submitting}>
              {t('publisher.drafts.sendProposalCta')}
            </Button>
          </div>
        </form>
      </Card>

      <Card className="p-5 border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-2">
        <div className="mb-4">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            {t('storeAdmin.catalog.myProposalsTitle')}
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            {t('storeAdmin.catalog.myProposalsDesc')}
          </p>
        </div>
        {proposals.length > 0 ? (
          <DataTable
            columns={columns}
            data={proposals}
            getRowKey={(row) => row.id}
          />
        ) : (
          <EmptyState
            title={t('publisher.drafts.emptyProposalsTitle')}
            description={t('publisher.drafts.emptyProposalsDesc')}
          />
        )}
      </Card>
    </div>
  );
};
