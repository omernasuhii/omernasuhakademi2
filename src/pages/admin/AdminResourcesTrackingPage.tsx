// FILE: src/pages/admin/AdminResourcesTrackingPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookMarked,
  Clock,
  ListVideo,
  RefreshCw,
  UploadCloud,
  Youtube,
} from 'lucide-react';
import { CatalogBulkImportTab } from '@/components/admin/catalog/CatalogBulkImportTab';
import { Button, Card, DataStateBoundary, toast } from '@/components/ui';
import {
  ResponsiveTabs,
  type ResponsiveTabItem,
} from '@/components/ui/ResponsiveTabs';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  AppError,
  curriculumService,
  resourcesCatalogService,
  type ResourceTrackingMetrics,
} from '@/lib/services';
import type { AggregatedCommitResult } from '@/lib/services/catalog-import-orchestrator.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useRbacStore } from '@/lib/stores/rbac.store';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
} from '@/lib/types/domains/academic';
import type { CatalogImportDomain } from '@/lib/utils/legacy-data-normalizer';
import { ResourceCatalogTab } from './curriculum/catalog/ResourceCatalogTab';
import { YoutubeResourcesTab } from './resources/YoutubeResourcesTab';

type ResourcesTrackingTabKey = 'books' | 'youtube' | 'bulk_import';

const INITIAL_METRICS: ResourceTrackingMetrics = {
  totalBooksCount: 0,
  pendingBooksCount: 0,
  totalYoutubeChannelsCount: 0,
  totalYoutubePlaylistsCount: 0,
  pendingYoutubeCount: 0,
};

const YOUTUBE_IMPORT_DOMAINS: readonly CatalogImportDomain[] = ['youtube'];

function readInitialTabFromUrl(): ResourcesTrackingTabKey {
  if (typeof window === 'undefined') return 'books';
  const param = new URLSearchParams(window.location.search).get('tab');
  if (param === 'youtube') return 'youtube';
  if (param === 'bulk_import') return 'bulk_import';
  return 'books';
}

export default function AdminResourcesTrackingPage({
  page,
}: PageComponentProps) {
  const { t, formatNumber } = useI18nStore();
  const { checkAccess, can } = useRbacStore();

  const accessDecision = useMemo(
    () =>
      checkAccess({
        routePath: page.routePath,
        panelKey: page.panelKey,
        requiredPermissions: page.requiredPermissions,
      }),
    [checkAccess, page.panelKey, page.requiredPermissions, page.routePath]
  );

  const canManage =
    can('catalog.approve') ||
    can('admin.catalog.approve') ||
    can('curriculum.manage') ||
    can('admin.curriculum.manage') ||
    can('*');

  const [activeTab, setActiveTab] = useState<ResourcesTrackingTabKey>(
    readInitialTabFromUrl
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<AppError | unknown | null>(null);

  const [metrics, setMetrics] =
    useState<ResourceTrackingMetrics>(INITIAL_METRICS);
  const [levels, setLevels] = useState<CurriculumLevelDoc[]>([]);
  const [subjects, setSubjects] = useState<CurriculumSubjectDoc[]>([]);

  const refreshMetrics = useCallback(async () => {
    try {
      const next = await resourcesCatalogService.getResourceTrackingMetrics();
      setMetrics(next);
    } catch {
      // Metrik yenilemesi ana listeyi engellemez
    }
  }, []);

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextMetrics, nextLevels, nextSubjects] = await Promise.all([
        resourcesCatalogService.getResourceTrackingMetrics(),
        curriculumService.listLevels(),
        curriculumService.listSubjects(),
      ]);
      setMetrics(nextMetrics);
      setLevels(nextLevels);
      setSubjects(nextSubjects);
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

  const handleBulkImportCommitted = useCallback(
    (result: AggregatedCommitResult) => {
      if (result.committed) {
        void loadBootstrap();
      }
    },
    [loadBootstrap]
  );

  const totalPendingCount =
    metrics.pendingBooksCount + metrics.pendingYoutubeCount;
  const totalYoutubeCount =
    metrics.totalYoutubeChannelsCount + metrics.totalYoutubePlaylistsCount;

  const tabItems = useMemo<ResponsiveTabItem<ResourcesTrackingTabKey>[]>(() => {
    const tabs: ResponsiveTabItem<ResourcesTrackingTabKey>[] = [
      {
        id: 'books',
        label: t('adminCatalog.tabBooksResources'),
        icon: <BookMarked className="h-4 w-4" aria-hidden="true" />,
        badge: metrics.totalBooksCount,
      },
      {
        id: 'youtube',
        label: t('adminCatalog.tabYoutubeResources'),
        icon: <Youtube className="h-4 w-4" aria-hidden="true" />,
        badge: totalYoutubeCount,
      },
    ];
    if (canManage) {
      tabs.push({
        id: 'bulk_import',
        label: t('adminCatalog.tabYoutubeBulkImport'),
        icon: <UploadCloud className="h-4 w-4" aria-hidden="true" />,
      });
    }
    return tabs;
  }, [t, metrics.totalBooksCount, totalYoutubeCount, canManage]);

  return (
    <div className="w-full space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h1 className="text-[length:var(--text-2xl)] font-bold tracking-tight text-[var(--text-primary)]">
            {t('adminCatalog.trackingPageTitle')}
          </h1>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            {t('adminCatalog.trackingPageSubtitle')}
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
                  {t('adminCatalog.kpiBooksLabel')}
                </p>
                <p className="mt-1 text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
                  {formatNumber(metrics.totalBooksCount)}
                </p>
              </div>
              <span className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center">
                <BookMarked className="h-5 w-5" aria-hidden="true" />
              </span>
            </div>
          </Card>

          <Card variant="glass" padding="md">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  {t('adminCatalog.kpiPendingLabel')}
                </p>
                <p className="mt-1 text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
                  {formatNumber(totalPendingCount)}
                </p>
              </div>
              <span className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-warning-soft)] text-[var(--status-warning)] flex items-center justify-center">
                <Clock className="h-5 w-5" aria-hidden="true" />
              </span>
            </div>
          </Card>

          <Card variant="glass" padding="md">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  {t('adminCatalog.kpiYoutubeChannelsLabel')}
                </p>
                <p className="mt-1 text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
                  {formatNumber(metrics.totalYoutubeChannelsCount)}
                </p>
              </div>
              <span className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-danger-soft)] text-[var(--status-danger)] flex items-center justify-center">
                <Youtube className="h-5 w-5" aria-hidden="true" />
              </span>
            </div>
          </Card>

          <Card variant="glass" padding="md">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  {t('adminCatalog.kpiYoutubePlaylistsLabel')}
                </p>
                <p className="mt-1 text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
                  {formatNumber(metrics.totalYoutubePlaylistsCount)}
                </p>
              </div>
              <span className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-info-soft)] text-[var(--status-info)] flex items-center justify-center">
                <ListVideo className="h-5 w-5" aria-hidden="true" />
              </span>
            </div>
          </Card>
        </section>

        <ResponsiveTabs
          tabs={tabItems}
          activeTab={activeTab}
          onChange={setActiveTab}
          ariaLabel={t('adminCatalog.trackingPageTitle')}
          variant="underline"
          mobileMode="scroll"
          idPrefix="admin-resources-tracking"
        />

        {activeTab === 'books' && (
          <ResourceCatalogTab
            levels={levels}
            subjects={subjects}
            pendingCount={metrics.pendingBooksCount}
            canManage={canManage}
            onCatalogMutated={refreshMetrics}
          />
        )}

        {activeTab === 'youtube' && (
          <YoutubeResourcesTab
            levels={levels}
            subjects={subjects}
            channelCount={metrics.totalYoutubeChannelsCount}
            playlistCount={metrics.totalYoutubePlaylistsCount}
            pendingCount={metrics.pendingYoutubeCount}
            canManage={canManage}
            onCatalogMutated={refreshMetrics}
          />
        )}

        {activeTab === 'bulk_import' && canManage && (
          <CatalogBulkImportTab
            allowedDomains={YOUTUBE_IMPORT_DOMAINS}
            onImportCommitted={handleBulkImportCommitted}
          />
        )}
      </DataStateBoundary>
    </div>
  );
}
