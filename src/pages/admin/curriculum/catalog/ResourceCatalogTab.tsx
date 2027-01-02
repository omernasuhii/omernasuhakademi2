// FILE: src/pages/admin/curriculum/catalog/ResourceCatalogTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Plus } from 'lucide-react';
import {
  Button,
  ConfirmModal,
  DataTable,
  type SelectOption,
  SkeletonLoader,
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
import type { ResourceType } from '@/lib/types/constants';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
} from '@/lib/types/domains/academic';
import type { OrganizationDoc } from '@/lib/types/domains/identity';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';
import {
  CatalogFiltersBar,
  type CatalogSubtabKey,
} from './CatalogFiltersBar';
import { buildCatalogColumns } from './catalog-columns';
import {
  BOOK_RESOURCE_TYPES,
  getDifficultyOptions,
  getResourceTypeOptions,
  getVerificationStatusOptions,
} from './catalog-ui-helpers';
import { ResourceFormModal } from './ResourceFormModal';
import { ResourceVerificationDrawer } from './ResourceVerificationDrawer';

export interface ResourceCatalogTabProps {
  levels: readonly CurriculumLevelDoc[];
  subjects: readonly CurriculumSubjectDoc[];
  pendingCount: number;
  canManage: boolean;
  onCatalogMutated: () => Promise<void>;
}

export function ResourceCatalogTab({
  levels,
  subjects,
  pendingCount,
  canManage,
  onCatalogMutated,
}: ResourceCatalogTabProps) {
  const { t, formatNumber } = useI18nStore();
  const [subtab, setSubtab] = useState<CatalogSubtabKey>('all');
  const [searchText, setSearchText] = useState('');
  const [typeFilter, setTypeFilter] = useState<ResourceType | 'all'>('all');
  const [levelFilter, setLevelFilter] = useState<string>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<
    CatalogVerificationStatus | 'all'
  >('all');
  const [difficultyFilter, setDifficultyFilter] = useState<
    CatalogDifficulty | 'all'
  >('all');

  const [items, setItems] = useState<ResourceCatalogDoc[]>([]);
  const [publishers, setPublishers] = useState<OrganizationDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [cursor, setCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingResource, setEditingResource] =
    useState<ResourceCatalogDoc | null>(null);
  const [drawerResource, setDrawerResource] =
    useState<ResourceCatalogDoc | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ResourceCatalogDoc | null>(
    null
  );
  const [isDeleting, setIsDeleting] = useState(false);

  const levelMap = useMemo(
    () => new Map(levels.map((l) => [l.id, l])),
    [levels]
  );
  const subjectMap = useMemo(
    () => new Map(subjects.map((s) => [s.id, s])),
    [subjects]
  );

  useEffect(() => {
    void (async () => {
      try {
        const list = await resourcesCatalogService.listActivePublishers(100);
        setPublishers(list);
      } catch {
        setPublishers([]);
      }
    })();
  }, []);

  const fetchCatalog = useCallback(
    async (
      nextCursor: QueryDocumentSnapshot<DocumentData> | null,
      append: boolean
    ) => {
      if (append) {
        setIsLoadingMore(true);
      } else {
        setLoading(true);
      }

      try {
        const effectiveStatus: CatalogVerificationStatus | 'all' =
          subtab === 'pending' ? 'pending' : statusFilter;

        const res = await resourcesCatalogService.listResourcesPaginated({
          includeResourceTypes: BOOK_RESOURCE_TYPES,
          resourceType: typeFilter,
          levelId: levelFilter,
          subjectId: subjectFilter,
          verificationStatus: effectiveStatus,
          difficulty: difficultyFilter,
          search: searchText,
          cursor: nextCursor,
          limit: 25,
        });

        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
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
    [
      subtab,
      typeFilter,
      levelFilter,
      subjectFilter,
      statusFilter,
      difficultyFilter,
      searchText,
      t,
    ]
  );

  useEffect(() => {
    void fetchCatalog(null, false);
  }, [fetchCatalog]);

  const handleAfterMutation = async () => {
    await Promise.all([fetchCatalog(null, false), onCatalogMutated()]);
  };

  const handleSoftDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      await resourcesCatalogService.softDeleteResource(deleteTarget.id);
      toast.success(t('adminCatalog.deletedToast'));
      setDeleteTarget(null);
      await handleAfterMutation();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const subtabItems = useMemo<TabItem<CatalogSubtabKey>[]>(
    () => [
      { key: 'all', label: t('adminCatalog.subtabAll') },
      {
        key: 'pending',
        label: t('adminCatalog.subtabPending'),
        badgeCount: pendingCount,
      },
    ],
    [t, pendingCount]
  );

  const typeOptions = useMemo(() => getResourceTypeOptions(t, true, true), [t]);
  const statusOptions = useMemo(
    () => getVerificationStatusOptions(t, true),
    [t]
  );
  const difficultyOptions = useMemo(() => getDifficultyOptions(t, true), [t]);

  const levelOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: t('adminCatalog.filterAllLevels') },
      ...levels.map((lvl) => ({
        value: lvl.id,
        label: `${lvl.shortName} — ${lvl.name}`,
      })),
    ],
    [levels, t]
  );

  const subjectOptions = useMemo<SelectOption[]>(() => {
    const filtered =
      levelFilter !== 'all'
        ? subjects.filter((s) => s.levelIds.includes(levelFilter))
        : subjects;
    return [
      { value: 'all', label: t('adminCatalog.filterAllSubjects') },
      ...filtered.map((s) => ({ value: s.id, label: s.name })),
    ];
  }, [subjects, levelFilter, t]);

  const columns = useMemo(
    () =>
      buildCatalogColumns({
        t,
        formatNumber,
        levelMap,
        subjectMap,
        canManage,
        onInspect: setDrawerResource,
        onEdit: (row) => {
          setEditingResource(row);
          setFormModalOpen(true);
        },
        onDelete: setDeleteTarget,
      }),
    [t, formatNumber, levelMap, subjectMap, canManage]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs items={subtabItems} activeKey={subtab} onChange={setSubtab} />
        {canManage && (
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
            onClick={() => {
              setEditingResource(null);
              setFormModalOpen(true);
            }}
          >
            {t('adminCatalog.newResourceCta')}
          </Button>
        )}
      </div>

      <CatalogFiltersBar
        subtab={subtab}
        searchText={searchText}
        onSearchTextChange={setSearchText}
        typeFilter={typeFilter}
        onTypeFilterChange={setTypeFilter}
        levelFilter={levelFilter}
        onLevelFilterChange={setLevelFilter}
        subjectFilter={subjectFilter}
        onSubjectFilterChange={setSubjectFilter}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        difficultyFilter={difficultyFilter}
        onDifficultyFilterChange={setDifficultyFilter}
        typeOptions={typeOptions}
        levelOptions={levelOptions}
        subjectOptions={subjectOptions}
        statusOptions={statusOptions}
        difficultyOptions={difficultyOptions}
      />

      {loading ? (
        <SkeletonLoader variant="table" count={5} />
      ) : (
        <DataTable
          columns={columns}
          data={items}
          getRowKey={(row) => row.id}
          hasMore={hasMore}
          isLoadingMore={isLoadingMore}
          onLoadMore={() => void fetchCatalog(cursor, true)}
          emptyTitle={
            subtab === 'pending'
              ? t('adminCatalog.emptyPendingTitle')
              : t('adminCatalog.emptyAllTitle')
          }
          emptyDescription={
            subtab === 'pending'
              ? t('adminCatalog.emptyPendingDesc')
              : t('adminCatalog.emptyAllDesc')
          }
          emptyActionLabel={
            canManage && subtab === 'all'
              ? t('adminCatalog.newResourceCta')
              : undefined
          }
          onEmptyAction={
            canManage && subtab === 'all'
              ? () => {
                  setEditingResource(null);
                  setFormModalOpen(true);
                }
              : undefined
          }
        />
      )}

      <ResourceFormModal
        open={formModalOpen}
        onClose={() => setFormModalOpen(false)}
        resource={editingResource}
        levels={levels}
        subjects={subjects}
        publishers={publishers}
        onSaved={handleAfterMutation}
      />

      <ResourceVerificationDrawer
        resource={drawerResource}
        onClose={() => setDrawerResource(null)}
        levels={levels}
        subjects={subjects}
        publishers={publishers}
        canManage={canManage}
        onStatusChanged={handleAfterMutation}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!isDeleting) setDeleteTarget(null);
        }}
        onConfirm={handleSoftDelete}
        tone="danger"
        isSubmitting={isDeleting}
        title={t('adminCatalog.confirmDeleteTitle')}
        description={t('adminCatalog.confirmDeleteDesc', {
          title: deleteTarget?.title ?? '',
        })}
      />
    </div>
  );
}
