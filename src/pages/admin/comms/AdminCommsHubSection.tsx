// FILE: src/pages/admin/comms/AdminCommsHubSection.tsx
import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  ListChecks,
  MessageCircle,
  Send,
  Sliders,
} from 'lucide-react';
import { Card, DataStateBoundary, Tabs, toast } from '@/components/ui';
import {
  commsAdminService,
  DEFAULT_COMMS_POLICY,
  type CommsOverviewMetrics,
  type CommsPolicyConfig,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { CommsDeliveryLogsTab } from './CommsDeliveryLogsTab';
import { CommsProvidersAutomationTab } from './CommsProvidersAutomationTab';
import { CommsTemplatesTab } from './CommsTemplatesTab';

type CommsSubTab = 'providers' | 'templates' | 'logs';

export function AdminCommsHubSection() {
  const { t, formatNumber } = useI18nStore();

  const [subTab, setSubTab] = useState<CommsSubTab>('providers');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<unknown>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const [policy, setPolicy] = useState<CommsPolicyConfig>(DEFAULT_COMMS_POLICY);
  const [metrics, setMetrics] = useState<CommsOverviewMetrics>({
    totalLogs: 0,
    deliveredOrSentCount: 0,
    whatsappCount: 0,
    failedCount: 0,
    skippedCount: 0,
  });

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [loadedPolicy, loadedMetrics] = await Promise.all([
        commsAdminService.getCommsPolicyConfig(),
        commsAdminService.getCommsOverviewMetrics(),
      ]);
      setPolicy(loadedPolicy);
      setMetrics(loadedMetrics);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleSavePolicy = async (): Promise<void> => {
    setIsSaving(true);
    try {
      await commsAdminService.saveCommsPolicyConfig(policy);
      toast.success(t('commsAdmin.policySavedToast'));
      const refreshedMetrics = await commsAdminService.getCommsOverviewMetrics();
      setMetrics(refreshedMetrics);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setIsSaving(false);
    }
  };

  const refreshMetricsOnly = async (): Promise<void> => {
    try {
      const refreshed = await commsAdminService.getCommsOverviewMetrics();
      setMetrics(refreshed);
    } catch {
      // Hata servis katmanında yakalanır
    }
  };

  return (
    <DataStateBoundary
      loading={loading}
      error={error}
      isEmpty={false}
      skeletonVariant="kpi"
      onRetry={() => void loadOverview()}
    >
      <div className="space-y-6">
        {/* 4 Özet KPI Kartı (getCountFromServer) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card padding="md">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('commsAdmin.kpiTotalLogs')}
                </span>
                <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] tabular-nums">
                  {formatNumber(metrics.totalLogs)}
                </p>
              </div>
              <Send className="h-5 w-5 text-[var(--accent-primary)] shrink-0" />
            </div>
          </Card>

          <Card padding="md">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('commsAdmin.kpiDelivered')}
                </span>
                <p className="text-[length:var(--text-2xl)] font-bold text-[var(--status-success)] tabular-nums">
                  {formatNumber(metrics.deliveredOrSentCount)}
                </p>
              </div>
              <CheckCircle2 className="h-5 w-5 text-[var(--status-success)] shrink-0" />
            </div>
          </Card>

          <Card padding="md">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('commsAdmin.kpiWhatsapp')}
                </span>
                <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] tabular-nums">
                  {formatNumber(metrics.whatsappCount)}
                </p>
              </div>
              <MessageCircle className="h-5 w-5 text-[var(--status-success)] shrink-0" />
            </div>
          </Card>

          <Card padding="md">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('commsAdmin.kpiFailedSkipped')}
                </span>
                <p className="text-[length:var(--text-2xl)] font-bold text-[var(--status-warning)] tabular-nums">
                  {formatNumber(metrics.failedCount)} / {formatNumber(metrics.skippedCount)}
                </p>
              </div>
              <AlertTriangle className="h-5 w-5 text-[var(--status-warning)] shrink-0" />
            </div>
          </Card>
        </div>

        {/* 3 Alt Sekme */}
        <Tabs
          activeKey={subTab}
          onChange={(k) => setSubTab(k as CommsSubTab)}
          items={[
            {
              key: 'providers',
              label: t('commsAdmin.subTabProviders'),
              icon: <Sliders className="h-4 w-4" />,
            },
            {
              key: 'templates',
              label: t('commsAdmin.subTabTemplates'),
              icon: <FileText className="h-4 w-4" />,
            },
            {
              key: 'logs',
              label: t('commsAdmin.subTabLogs'),
              icon: <ListChecks className="h-4 w-4" />,
            },
          ]}
        />

        {subTab === 'providers' && (
          <CommsProvidersAutomationTab
            policy={policy}
            isSaving={isSaving}
            onChangePolicy={setPolicy}
            onSavePolicy={handleSavePolicy}
            onAfterAction={refreshMetricsOnly}
          />
        )}

        {subTab === 'templates' && (
          <CommsTemplatesTab
            policy={policy}
            isSaving={isSaving}
            onChangePolicy={setPolicy}
            onSavePolicy={handleSavePolicy}
          />
        )}

        {subTab === 'logs' && <CommsDeliveryLogsTab />}
      </div>
    </DataStateBoundary>
  );
}
