// FILE: src/pages/admin/AdminAiRagPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Clock,
  Cpu,
  Database,
  Layers,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  LockedState,
  SkeletonLoader,
  Tabs,
  type TabItem,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  aiRagAdminService,
  type AiRagAdminMetrics,
} from '@/lib/services/ai-rag-admin.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useRbacStore } from '@/lib/stores/rbac.store';
import { AiModelsPolicyTab } from './ai-rag/AiModelsPolicyTab';
import { AiSyncQueueTab } from './ai-rag/AiSyncQueueTab';
import { AiUsageAnalyticsTab } from './ai-rag/AiUsageAnalyticsTab';
import { RagKnowledgeBaseTab } from './ai-rag/RagKnowledgeBaseTab';

type AdminAiRagTabKey = 'models' | 'rag_kb' | 'sync_queue' | 'analytics';

export function AdminAiRagPage({ page, onNavigate }: PageComponentProps) {
  const { t } = useI18nStore();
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

  const canManageAi =
    accessDecision.allowed &&
    (can('admin.ai.manage') || can('admin.system.manage') || can('*'));

  const [activeTab, setActiveTab] = useState<AdminAiRagTabKey>('rag_kb');
  const [metrics, setMetrics] = useState<AiRagAdminMetrics | null>(null);
  const [isLoadingMetrics, setIsLoadingMetrics] = useState(true);
  const [metricsError, setMetricsError] = useState<unknown>(null);

  const loadMetrics = useCallback(async () => {
    if (!canManageAi) {
      setIsLoadingMetrics(false);
      return;
    }
    setIsLoadingMetrics(true);
    setMetricsError(null);
    try {
      const next = await aiRagAdminService.getAiRagAdminMetrics();
      setMetrics(next);
    } catch (err) {
      setMetricsError(err);
    } finally {
      setIsLoadingMetrics(false);
    }
  }, [canManageAi]);

  useEffect(() => {
    void loadMetrics();
  }, [loadMetrics]);

  if (!canManageAi) {
    return (
      <LockedState
        decision={
          accessDecision.allowed
            ? {
                allowed: false,
                reason: 'role_denied',
                lockedFeatureKey: 'admin.ai.manage',
              }
            : accessDecision
        }
        title={t('adminAiRag.lockedTitle')}
      />
    );
  }

  const tabs: readonly TabItem<AdminAiRagTabKey>[] = [
    {
      key: 'rag_kb',
      label: t('adminAiRag.tabRagKb'),
      icon: <Database className="h-4 w-4" />,
      badgeCount: metrics?.indexedChunkCount,
    },
    {
      key: 'sync_queue',
      label: t('adminAiRag.tabSyncQueue'),
      icon: <Layers className="h-4 w-4" />,
      badgeCount: metrics
        ? metrics.pendingQueueCount + metrics.failedQueueCount
        : undefined,
    },
    {
      key: 'analytics',
      label: t('adminAiRag.tabAnalytics'),
      icon: <Activity className="h-4 w-4" />,
    },
    {
      key: 'models',
      label: t('adminAiRag.tabModels'),
      icon: <ShieldCheck className="h-4 w-4" />,
    },
  ];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
              {t('adminAiRag.pageTitle')}
            </h1>
            <Badge
              tone="success"
              icon={<ShieldCheck className="h-3.5 w-3.5" />}
            >
              {t('adminAiRag.zeroTrustServerBadge')}
            </Badge>
          </div>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] max-w-3xl">
            {t('adminAiRag.pageSubtitle')}
          </p>
        </div>

        <Button
          variant="secondary"
          leftIcon={<RefreshCw className="h-4 w-4" />}
          loading={isLoadingMetrics}
          onClick={() => void loadMetrics()}
        >
          {t('common.refresh')}
        </Button>
      </header>

      {isLoadingMetrics && !metrics ? (
        <SkeletonLoader variant="card" count={4} />
      ) : metricsError ? (
        <ErrorState error={metricsError} onRetry={() => void loadMetrics()} />
      ) : (
        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <Card padding="sm">
            <div className="flex items-center justify-between">
              <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                {t('adminAiRag.kpiIndexedChunks')}
              </span>
              <Database className="h-4 w-4 text-[var(--accent-primary)]" />
            </div>
            <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] mt-1.5">
              {(metrics?.indexedChunkCount ?? 0).toLocaleString('tr-TR')}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5">
              Aktif indeksli bilgi parçası
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between">
              <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                {t('adminAiRag.kpiPendingQueue')}
              </span>
              <Clock className="h-4 w-4 text-[var(--status-warning)]" />
            </div>
            <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] mt-1.5">
              {(metrics?.pendingQueueCount ?? 0).toLocaleString('tr-TR')}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5">
              İşlem bekleyen kayıt
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between">
              <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                {t('adminAiRag.kpiFailedQueue')}
              </span>
              <AlertTriangle className="h-4 w-4 text-[var(--status-danger)]" />
            </div>
            <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] mt-1.5">
              {(metrics?.failedQueueCount ?? 0).toLocaleString('tr-TR')}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5">
              Yeniden deneme gereken kayıt
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between">
              <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                {t('adminAiRag.kpiTotalCallsTokens')}
              </span>
              <Cpu className="h-4 w-4 text-[var(--status-info)]" />
            </div>
            <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] mt-1.5">
              {(metrics?.totalLoggedCalls ?? 0).toLocaleString('tr-TR')}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5">
              {(metrics?.recentTotalTokens ?? 0).toLocaleString('tr-TR')} son token
            </p>
          </Card>
        </section>
      )}

      <Tabs
        items={tabs}
        activeKey={activeTab}
        onChange={setActiveTab}
        ariaLabel={t('adminAiRag.pageTitle')}
      />

      {activeTab === 'models' && (
        <AiModelsPolicyTab
          onPolicySaved={() => void loadMetrics()}
          onNavigateToAiPrompts={() => onNavigate('/yonetici/yapay-zeka')}
        />
      )}
      {activeTab === 'rag_kb' && (
        <RagKnowledgeBaseTab onReindexEnqueued={() => void loadMetrics()} />
      )}
      {activeTab === 'sync_queue' && (
        <AiSyncQueueTab onQueueProcessed={() => void loadMetrics()} />
      )}
      {activeTab === 'analytics' && <AiUsageAnalyticsTab />}
    </div>
  );
}

export default AdminAiRagPage;
