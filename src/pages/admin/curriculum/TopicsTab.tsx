// FILE: src/pages/admin/curriculum/TopicsTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Edit2,
  FileSpreadsheet,
  Plus,
  Search,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  type ColumnDef,
  DataTable,
  EmptyState,
  Input,
  Modal,
  Select,
  type SelectOption,
  SkeletonLoader,
  Switch,
  toast,
} from '@/components/ui';
import { AppError, curriculumService } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useTaxonomyStore } from '@/lib/stores/taxonomyStore';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
  CurriculumTopicDoc,
} from '@/lib/types/domains/academic';
import { TopicBulkImportModal } from './TopicBulkImportModal';
import { TopicFormModal } from './TopicFormModal';

export interface TopicsTabProps {
  levels: readonly CurriculumLevelDoc[];
  subjects: readonly CurriculumSubjectDoc[];
  canManage: boolean;
  onMetricsRefresh: () => Promise<void>;
}

export function TopicsTab({
  levels,
  subjects,
  canManage,
  onMetricsRefresh,
}: TopicsTabProps) {
  const { t } = useI18nStore();
  const { taxonomy } = useTaxonomyStore();
  const [selectedLevelId, setSelectedLevelId] = useState<string>('');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [versionFilter, setVersionFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeOnly, setActiveOnly] = useState<boolean>(false);

  const [topics, setTopics] = useState<CurriculumTopicDoc[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [cursor, setCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);

  const [editingTopic, setEditingTopic] = useState<CurriculumTopicDoc | null>(
    null
  );
  const [topicModalOpen, setTopicModalOpen] = useState(false);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [cloneModalOpen, setCloneModalOpen] = useState(false);
  const [cloneSourceVersion, setCloneSourceVersion] = useState('2018_classic');
  const [cloneTargetVersion, setCloneTargetVersion] = useState('2024_maarif');
  const [isCloning, setIsCloning] = useState(false);
  const [reorderingId, setReorderingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const versionFilterOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: t('taxonomyAdmin.filterAllVersions') },
      ...taxonomy.curriculumVersions.map((v) => ({
        value: v.code,
        label: v.label,
      })),
    ],
    [taxonomy.curriculumVersions, t]
  );

  const versionSelectOptions = useMemo<SelectOption[]>(
    () =>
      taxonomy.curriculumVersions.map((v) => ({
        value: v.code,
        label: v.label,
      })),
    [taxonomy.curriculumVersions]
  );

  const levelOptions = useMemo<SelectOption[]>(
    () =>
      levels.map((lvl) => ({
        value: lvl.id,
        label: `${lvl.shortName} — ${lvl.name}`,
      })),
    [levels]
  );

  const filteredSubjects = useMemo(() => {
    if (!selectedLevelId) return [];
    return subjects.filter((subj) => subj.levelIds.includes(selectedLevelId));
  }, [subjects, selectedLevelId]);

  const subjectOptions = useMemo<SelectOption[]>(
    () =>
      filteredSubjects.map((subj) => ({
        value: subj.id,
        label: subj.name,
      })),
    [filteredSubjects]
  );

  useEffect(() => {
    if (selectedLevelId && filteredSubjects.length > 0) {
      const stillValid = filteredSubjects.some(
        (s) => s.id === selectedSubjectId
      );
      if (!stillValid) {
        setSelectedSubjectId(filteredSubjects[0]?.id ?? '');
      }
    } else if (!selectedLevelId) {
      setSelectedSubjectId('');
    }
  }, [selectedLevelId, filteredSubjects, selectedSubjectId]);

  const fetchTopics = useCallback(
    async (
      nextCursor: QueryDocumentSnapshot<DocumentData> | null,
      append: boolean
    ) => {
      if (!selectedLevelId || !selectedSubjectId) {
        setTopics([]);
        setHasMore(false);
        setCursor(null);
        return;
      }

      if (append) {
        setIsLoadingMore(true);
      } else {
        setLoading(true);
      }

      try {
        const res = await curriculumService.listTopicsPaginated({
          levelId: selectedLevelId,
          subjectId: selectedSubjectId,
          activeOnly,
          curriculumVersion: versionFilter,
          search: searchQuery,
          cursor: nextCursor,
          limit: 25,
        });
        setTopics((prev) => (append ? [...prev, ...res.items] : res.items));
        setCursor(res.lastCursor);
        setHasMore(res.hasMore);
      } catch (err) {
        toast.error(
          err instanceof AppError ? err.message : t('errors.unknown_error')
        );
      } finally {
        setLoading(false);
        setIsLoadingMore(false);
      }
    },
    [selectedLevelId, selectedSubjectId, activeOnly, versionFilter, searchQuery, t]
  );

  useEffect(() => {
    void fetchTopics(null, false);
  }, [fetchTopics]);

  const handleToggleActive = async (
    topic: CurriculumTopicDoc,
    nextVal: boolean
  ) => {
    if (!canManage || togglingId) return;
    setTogglingId(topic.id);
    try {
      await curriculumService.toggleTopicActive(topic.id, nextVal);
      toast.success(t('adminCurriculum.topicToggledToast'));
      await fetchTopics(null, false);
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setTogglingId(null);
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (
      !canManage ||
      reorderingId ||
      targetIndex < 0 ||
      targetIndex >= topics.length
    ) {
      return;
    }
    const ordered = topics.map((item) => item.id);
    const currentId = ordered[index];
    const targetId = ordered[targetIndex];
    if (!currentId || !targetId) return;

    ordered[index] = targetId;
    ordered[targetIndex] = currentId;

    setReorderingId(currentId);
    try {
      await curriculumService.reorderTopics(ordered);
      toast.success(t('adminCurriculum.topicOrderSavedToast'));
      await fetchTopics(null, false);
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setReorderingId(null);
    }
  };

  const handleAfterMutation = async () => {
    await Promise.all([fetchTopics(null, false), onMetricsRefresh()]);
  };

  const handleCloneVersion = async () => {
    if (!selectedLevelId || !selectedSubjectId || isCloning) return;
    setIsCloning(true);
    try {
      const res = await curriculumService.cloneTopicsToCurriculumVersion({
        levelId: selectedLevelId,
        subjectId: selectedSubjectId,
        sourceVersion: cloneSourceVersion,
        targetVersion: cloneTargetVersion,
      });
      toast.success(
        t('taxonomyAdmin.cloneVersionSuccessToast', {
          cloned: res.clonedCount,
          skipped: res.skippedCount,
        })
      );
      setCloneModalOpen(false);
      await handleAfterMutation();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsCloning(false);
    }
  };

  const columns: ColumnDef<CurriculumTopicDoc>[] = [
    {
      key: 'sortOrder',
      label: t('adminCurriculum.colSortOrder'),
      sortable: true,
      widthClassName: 'w-28',
      render: (row, idx) => (
        <div className="inline-flex items-center gap-1.5">
          <span className="tabular-nums font-semibold text-[var(--text-secondary)] w-8">
            {row.sortOrder}
          </span>
          {canManage && (
            <div className="inline-flex items-center gap-0.5">
              <Button
                variant="ghost"
                size="sm"
                disabled={idx === 0 || Boolean(reorderingId)}
                aria-label={t('adminCurriculum.moveUp')}
                onClick={() => void handleMove(idx, -1)}
              >
                <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={idx === topics.length - 1 || Boolean(reorderingId)}
                aria-label={t('adminCurriculum.moveDown')}
                onClick={() => void handleMove(idx, 1)}
              >
                <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'name',
      label: t('adminCurriculum.colTopicName'),
      sortable: true,
      render: (row) => (
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-[var(--text-primary)]">
              {row.name}
            </span>
            <Badge tone="neutral" size="sm">
              {row.curriculumVersion || '2018_classic'}
            </Badge>
            {row.learningOutcomeCode && (
              <Badge tone="info" size="sm">
                {row.learningOutcomeCode}
              </Badge>
            )}
          </div>
          <code className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {row.id}
          </code>
        </div>
      ),
    },
    {
      key: 'subtopics',
      label: t('adminCurriculum.colSubtopicsOutcomes'),
      render: (row) => (
        <div className="flex flex-wrap gap-1.5">
          <Badge tone="neutral" size="sm">
            {t('adminCurriculum.subtopicsCountBadge', {
              count: Array.isArray(row.subtopics) ? row.subtopics.length : 0,
            })}
          </Badge>
          <Badge tone="info" size="sm">
            {t('adminCurriculum.outcomesCountBadge', {
              count: Array.isArray(row.outcomes) ? row.outcomes.length : 0,
            })}
          </Badge>
        </div>
      ),
    },
    {
      key: 'importanceWeight',
      label: t('adminCurriculum.colImportance'),
      sortable: true,
      align: 'center',
      render: (row) => (
        <Badge
          tone={(row.importanceWeight ?? 0) >= 4 ? 'warning' : 'accent'}
          size="sm"
        >
          {row.importanceWeight ?? '—'} / 5
        </Badge>
      ),
    },
    {
      key: 'yearlyQuestionDistribution',
      label: t('adminCurriculum.colYearlyDist'),
      render: (row) => {
        const entries = Object.entries(row.yearlyQuestionDistribution).sort(
          ([a], [b]) => a.localeCompare(b)
        );
        if (entries.length === 0) {
          return <span className="text-[var(--text-muted)]">—</span>;
        }
        return (
          <div className="flex flex-wrap gap-1">
            {entries.map(([yr, cnt]) => (
              <Badge key={yr} tone="neutral" size="sm">
                {yr}: {cnt}
              </Badge>
            ))}
          </div>
        );
      },
    },
    {
      key: 'isActive',
      label: t('common.status'),
      align: 'center',
      render: (row) => (
        <Switch
          checked={row.isActive}
          disabled={!canManage || togglingId === row.id}
          onChange={(nextVal) => void handleToggleActive(row, nextVal)}
        />
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <Button
          variant="outline"
          size="sm"
          disabled={!canManage}
          leftIcon={<Edit2 className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={() => {
            setEditingTopic(row);
            setTopicModalOpen(true);
          }}
        >
          {t('common.edit')}
        </Button>
      ),
    },
  ];

  const defaultSortOrder =
    topics.length > 0 ? Math.max(...topics.map((x) => x.sortOrder)) + 10 : 10;

  return (
    <div className="space-y-4">
      <Card padding="md">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 flex-1 min-w-[260px]">
            <Select
              label={t('adminCurriculum.selectLevelLabel')}
              placeholder={t('adminCurriculum.selectLevelLabel')}
              options={levelOptions}
              value={selectedLevelId}
              onChange={(e) => setSelectedLevelId(e.target.value)}
            />
            <Select
              label={t('adminCurriculum.selectSubjectLabel')}
              placeholder={t('adminCurriculum.selectSubjectLabel')}
              disabled={!selectedLevelId}
              options={subjectOptions}
              value={selectedSubjectId}
              onChange={(e) => setSelectedSubjectId(e.target.value)}
            />
            <Select
              label={t('taxonomyAdmin.fieldCurriculumVersionLabel')}
              disabled={!selectedLevelId || !selectedSubjectId}
              options={versionFilterOptions}
              value={versionFilter}
              onChange={(e) => setVersionFilter(e.target.value)}
            />
            <Input
              label={t('common.search')}
              placeholder={t('adminCurriculum.searchTopicPlaceholder')}
              leftAddon={<Search className="h-4 w-4" aria-hidden="true" />}
              disabled={!selectedLevelId || !selectedSubjectId}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Switch
              label={t('adminCurriculum.showActiveOnlyLabel')}
              checked={activeOnly}
              onChange={setActiveOnly}
            />
            {canManage && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!selectedLevelId || !selectedSubjectId}
                  leftIcon={<Copy className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => setCloneModalOpen(true)}
                >
                  {t('taxonomyAdmin.cloneVersionCta')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={
                    <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                  }
                  onClick={() => setBulkModalOpen(true)}
                >
                  {t('adminCurriculum.bulkImportCta')}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!selectedLevelId || !selectedSubjectId}
                  leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => {
                    setEditingTopic(null);
                    setTopicModalOpen(true);
                  }}
                >
                  {t('adminCurriculum.newTopicCta')}
                </Button>
              </>
            )}
          </div>
        </div>
      </Card>

      {!selectedLevelId || !selectedSubjectId ? (
        <Card padding="lg">
          <EmptyState
            title={t('adminCurriculum.topicsSelectPromptTitle')}
            description={t('adminCurriculum.topicsSelectPromptDesc')}
          />
        </Card>
      ) : loading ? (
        <SkeletonLoader variant="table" count={5} />
      ) : (
        <DataTable
          columns={columns}
          data={topics}
          getRowKey={(row) => row.id}
          hasMore={hasMore}
          isLoadingMore={isLoadingMore}
          onLoadMore={() => void fetchTopics(cursor, true)}
          emptyTitle={t('adminCurriculum.topicsEmptyTitle')}
          emptyDescription={t('adminCurriculum.topicsEmptyDesc')}
          emptyActionLabel={
            canManage ? t('adminCurriculum.newTopicCta') : undefined
          }
          onEmptyAction={
            canManage
              ? () => {
                  setEditingTopic(null);
                  setTopicModalOpen(true);
                }
              : undefined
          }
        />
      )}

      {selectedLevelId && selectedSubjectId && (
        <TopicFormModal
          open={topicModalOpen}
          onClose={() => setTopicModalOpen(false)}
          levelId={selectedLevelId}
          subjectId={selectedSubjectId}
          topic={editingTopic}
          defaultSortOrder={defaultSortOrder}
          onSaved={handleAfterMutation}
        />
      )}

      <TopicBulkImportModal
        open={bulkModalOpen}
        onClose={() => setBulkModalOpen(false)}
        levels={levels}
        subjects={subjects}
        onImported={handleAfterMutation}
      />

      <Modal
        open={cloneModalOpen}
        onClose={() => {
          if (!isCloning) setCloneModalOpen(false);
        }}
        title={t('taxonomyAdmin.cloneVersionModalTitle')}
        description={t('taxonomyAdmin.cloneVersionModalDesc')}
        size="md"
        footer={
          <>
            <Button
              variant="outline"
              disabled={isCloning}
              onClick={() => setCloneModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              isSubmitting={isCloning}
              onClick={() => void handleCloneVersion()}
            >
              {t('taxonomyAdmin.cloneVersionConfirmCta')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Select
            label={t('taxonomyAdmin.cloneSourceVersionLabel')}
            options={versionSelectOptions}
            value={cloneSourceVersion}
            onChange={(e) => setCloneSourceVersion(e.target.value)}
          />
          <Select
            label={t('taxonomyAdmin.cloneTargetVersionLabel')}
            options={versionSelectOptions}
            value={cloneTargetVersion}
            onChange={(e) => setCloneTargetVersion(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}
