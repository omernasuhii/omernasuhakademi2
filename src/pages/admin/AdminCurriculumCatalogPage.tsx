// FILE: src/pages/admin/AdminCurriculumCatalogPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  CalendarDays,
  GitBranch,
  GraduationCap,
  Layers,
  ListChecks,
  RefreshCw,
  Shapes,
  Tags,
  UploadCloud,
} from 'lucide-react';
import {
  Button,
  Card,
  DataStateBoundary,
  toast,
} from '@/components/ui';
import {
  ResponsiveTabs,
  type ResponsiveTabItem,
} from '@/components/ui/ResponsiveTabs';
import { CatalogBulkImportTab } from '@/components/admin/catalog/CatalogBulkImportTab';
import type { PageComponentProps } from '@/lib/config/page-registry';
import type { AggregatedCommitResult } from '@/lib/services/catalog-import-orchestrator.service';
import {
  CATALOG_IMPORT_DOMAINS,
  type CatalogImportDomain,
} from '@/lib/utils/legacy-data-normalizer';
import {
  AppError,
  curriculumService,
  type CurriculumOverviewMetrics,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useRbacStore } from '@/lib/stores/rbac.store';
import { taxonomyStore, useTaxonomyStore } from '@/lib/stores/taxonomyStore';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
  CurriculumTaskTypeDoc,
} from '@/lib/types/domains/academic';
import { AcademicCalendarTab } from './curriculum/AcademicCalendarTab';
import { GradeLevelsTab } from './curriculum/GradeLevelsTab';
import { LevelsTab } from './curriculum/LevelsTab';
import { SubjectsTab } from './curriculum/SubjectsTab';
import { TaskTypesTab } from './curriculum/TaskTypesTab';
import { TopicsTab } from './curriculum/TopicsTab';
import { TracksBranchesTab } from './curriculum/TracksBranchesTab';
import { ResourceCatalogTab } from './curriculum/catalog/ResourceCatalogTab';

type CurriculumTabKey =
  | 'grade_levels'
  | 'tracks'
  | 'levels'
  | 'subjects'
  | 'topics'
  | 'task_types'
  | 'calendar'
  | 'catalog'
  | 'bulk_import';

const INITIAL_METRICS: CurriculumOverviewMetrics = {
  totalLevelsCount: 0,
  totalSubjectsCount: 0,
  totalTopicsCount: 0,
  pendingCatalogVerificationCount: 0,
};

export default function AdminCurriculumCatalogPage({
  page,
}: PageComponentProps) {
  const { t, formatNumber } = useI18nStore();
  const { checkAccess, can } = useRbacStore();
  const { taxonomy } = useTaxonomyStore();

  const accessDecision = useMemo(
    () =>
      checkAccess({
        routePath: page.routePath,
        panelKey: page.panelKey,
        requiredPermissions: page.requiredPermissions,
      }),
    [checkAccess, page.panelKey, page.requiredPermissions, page.routePath]
  );

  const canManage = can('admin.curriculum.manage') || can('*');

  const allowedBulkImportDomains = useMemo<readonly CatalogImportDomain[]>(() => {
    if (can('*') || can('hq.*')) {
      return CATALOG_IMPORT_DOMAINS;
    }
    const domains: CatalogImportDomain[] = [];
    if (can('curriculum.manage') || can('admin.curriculum.manage')) {
      domains.push('curriculum', 'rag');
    }
    if (can('catalog.approve') || can('admin.catalog.approve')) {
      domains.push('youtube', 'tercih');
    }
    return domains;
  }, [can]);

  const [activeTab, setActiveTab] = useState<CurriculumTabKey>('grade_levels');
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<AppError | unknown | null>(null);

  const [metrics, setMetrics] =
    useState<CurriculumOverviewMetrics>(INITIAL_METRICS);
  const [levels, setLevels] = useState<CurriculumLevelDoc[]>([]);
  const [subjects, setSubjects] = useState<CurriculumSubjectDoc[]>([]);
  const [taskTypes, setTaskTypes] = useState<CurriculumTaskTypeDoc[]>([]);

  const refreshMetrics = useCallback(async () => {
    try {
      const nextMetrics =
        await curriculumService.getCurriculumOverviewMetrics();
      setMetrics(nextMetrics);
    } catch {
      // KPI yenileme hatası ana liste akışını bloke etmez
    }
  }, []);

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextMetrics, nextLevels, nextSubjects, nextTaskTypes] =
        await Promise.all([
          curriculumService.getCurriculumOverviewMetrics(),
          curriculumService.listLevels(),
          curriculumService.listSubjects(),
          curriculumService.listTaskTypes(),
          taxonomyStore.refreshTaxonomy(),
        ]);
      setMetrics(nextMetrics);
      setLevels(nextLevels);
      setSubjects(nextSubjects);
      setTaskTypes(nextTaskTypes);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (accessDecision.allowed) {
      void loadBootstrap();
    } else {
      setLoading(false);
    }
  }, [accessDecision.allowed, loadBootstrap]);

  const handleManualRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await loadBootstrap();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setRefreshing(false);
    }
  };

  const handleLevelsChanged = useCallback(async () => {
    const [nextLevels, nextMetrics] = await Promise.all([
      curriculumService.listLevels(),
      curriculumService.getCurriculumOverviewMetrics(),
    ]);
    setLevels(nextLevels);
    setMetrics(nextMetrics);
  }, []);

  const handleSubjectsChanged = useCallback(async () => {
    const [nextSubjects, nextMetrics] = await Promise.all([
      curriculumService.listSubjects(),
      curriculumService.getCurriculumOverviewMetrics(),
    ]);
    setSubjects(nextSubjects);
    setMetrics(nextMetrics);
  }, []);

  const handleTaskTypesChanged = useCallback(async () => {
    const nextTaskTypes = await curriculumService.listTaskTypes();
    setTaskTypes(nextTaskTypes);
  }, []);

  const handleBulkImportCommitted = useCallback(
    (result: AggregatedCommitResult) => {
      if (result.committed) {
        void loadBootstrap();
      }
    },
    [loadBootstrap]
  );

  const tabItems = useMemo<ResponsiveTabItem<CurriculumTabKey>[]>(() => {
    const baseTabs: ResponsiveTabItem<CurriculumTabKey>[] = [
      {
        id: 'grade_levels',
        label: t('taxonomyAdmin.tabGradeLevels'),
        icon: <GraduationCap className="h-4 w-4" aria-hidden="true" />,
        badge: taxonomy.gradeLevels.length,
      },
      {
        id: 'tracks',
        label: t('taxonomyAdmin.tabTracks'),
        icon: <GitBranch className="h-4 w-4" aria-hidden="true" />,
        badge: taxonomy.tracks.length,
      },
      {
        id: 'levels',
        label: t('adminCurriculum.tabLevels'),
        icon: <Layers className="h-4 w-4" aria-hidden="true" />,
        badge: levels.length,
      },
      {
        id: 'subjects',
        label: t('adminCurriculum.tabSubjects'),
        icon: <BookOpen className="h-4 w-4" aria-hidden="true" />,
        badge: subjects.length,
      },
      {
        id: 'topics',
        label: t('adminCurriculum.tabTopics'),
        icon: <ListChecks className="h-4 w-4" aria-hidden="true" />,
        badge: metrics.totalTopicsCount,
      },
      {
        id: 'task_types',
        label: t('adminCurriculum.tabTaskTypes'),
        icon: <Tags className="h-4 w-4" aria-hidden="true" />,
        badge: taxonomy.taskTypes.length,
      },
      {
        id: 'calendar',
        label: t('adminCurriculum.tabCalendar'),
        icon: <CalendarDays className="h-4 w-4" aria-hidden="true" />,
      },
      {
        id: 'catalog',
        label: t('adminCurriculum.tabCatalog'),
        icon: <BookMarked className="h-4 w-4" aria-hidden="true" />,
        badge: metrics.pendingCatalogVerificationCount,
      },
    ];
    if (allowedBulkImportDomains.length > 0) {
      baseTabs.push({
        id: 'bulk_import',
        label: t('catalogImport.tabBulkImport'),
        icon: <UploadCloud className="h-4 w-4" aria-hidden="true" />,
      });
    }
    return baseTabs;
  }, [
    t,
    taxonomy.gradeLevels.length,
    taxonomy.tracks.length,
    taxonomy.taskTypes.length,
    levels.length,
    subjects.length,
    metrics.totalTopicsCount,
    metrics.pendingCatalogVerificationCount,
    allowedBulkImportDomains.length,
  ]);

  return (
    <div className="w-full space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h1 className="text-[length:var(--text-2xl)] font-bold tracking-tight text-[var(--text-primary)]">
            {t('adminCurriculum.pageTitle')}
          </h1>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            {t('adminCurriculum.pageSubtitle')}
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          isSubmitting={refreshing}
          leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          onClick={() => void handleManualRefresh()}
        >
          {t('common.refresh')}
        </Button>
      </header>

      <DataStateBoundary
        loading={loading}
        error={error}
        accessDecision={accessDecision}
        skeletonVariant="kpi"
        onRetry={() => void loadBootstrap()}
      >
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card variant="glass" padding="md">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  {t('adminCurriculum.kpiLevelsLabel')}
                </p>
                <p className="mt-1 text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
                  {formatNumber(metrics.totalLevelsCount)}
                </p>
              </div>
              <span className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center">
                <Layers className="h-5 w-5" aria-hidden="true" />
              </span>
            </div>
          </Card>

          <Card variant="glass" padding="md">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  {t('adminCurriculum.kpiSubjectsLabel')}
                </p>
                <p className="mt-1 text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
                  {formatNumber(metrics.totalSubjectsCount)}
                </p>
              </div>
              <span className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-info-soft)] text-[var(--status-info)] flex items-center justify-center">
                <BookOpen className="h-5 w-5" aria-hidden="true" />
              </span>
            </div>
          </Card>

          <Card variant="glass" padding="md">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  {t('adminCurriculum.kpiTopicsLabel')}
                </p>
                <p className="mt-1 text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
                  {formatNumber(metrics.totalTopicsCount)}
                </p>
              </div>
              <span className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-success-soft)] text-[var(--status-success)] flex items-center justify-center">
                <Shapes className="h-5 w-5" aria-hidden="true" />
              </span>
            </div>
          </Card>

          <Card variant="glass" padding="md">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  {t('adminCurriculum.kpiPendingCatalogLabel')}
                </p>
                <p className="mt-1 text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
                  {formatNumber(metrics.pendingCatalogVerificationCount)}
                </p>
              </div>
              <span className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-warning-soft)] text-[var(--status-warning)] flex items-center justify-center">
                <BookMarked className="h-5 w-5" aria-hidden="true" />
              </span>
            </div>
          </Card>
        </section>

        <ResponsiveTabs
          tabs={tabItems}
          activeTab={activeTab}
          onChange={setActiveTab}
          ariaLabel={t('adminCurriculum.pageTitle')}
          variant="underline"
          mobileMode="scroll"
          idPrefix="admin-curriculum"
        />

        {activeTab === 'grade_levels' && (
          <GradeLevelsTab levels={levels} canManage={canManage} />
        )}

        {activeTab === 'tracks' && (
          <TracksBranchesTab canManage={canManage} />
        )}

        {activeTab === 'levels' && (
          <LevelsTab
            levels={levels}
            subjects={subjects}
            canManage={canManage}
            onLevelsChanged={handleLevelsChanged}
          />
        )}

        {activeTab === 'subjects' && (
          <SubjectsTab
            levels={levels}
            subjects={subjects}
            taskTypes={taskTypes}
            canManage={canManage}
            onSubjectsChanged={handleSubjectsChanged}
          />
        )}

        {activeTab === 'topics' && (
          <TopicsTab
            levels={levels}
            subjects={subjects}
            canManage={canManage}
            onMetricsRefresh={refreshMetrics}
          />
        )}

        {activeTab === 'task_types' && (
          <TaskTypesTab
            taskTypes={taskTypes}
            canManage={canManage}
            onTaskTypesChanged={handleTaskTypesChanged}
          />
        )}

        {activeTab === 'calendar' && (
          <AcademicCalendarTab canManage={canManage} />
        )}

        {activeTab === 'catalog' && (
          <ResourceCatalogTab
            levels={levels}
            subjects={subjects}
            pendingCount={metrics.pendingCatalogVerificationCount}
            canManage={canManage}
            onCatalogMutated={refreshMetrics}
          />
        )}

        {activeTab === 'bulk_import' && allowedBulkImportDomains.length > 0 && (
          <CatalogBulkImportTab
            allowedDomains={allowedBulkImportDomains}
            onImportCommitted={handleBulkImportCommitted}
          />
        )}
      </DataStateBoundary>
    </div>
  );
}
