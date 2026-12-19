// FILE: src/pages/admin/AdminAuditErrorLogsPage.tsx
import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  FileSearch,
  MessageSquare,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { Card, Tabs } from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  auditErrorTrashService,
  type LogsAndTrashMetrics,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { AuditLogsTab } from './logs/AuditLogsTab';
import { CommunicationLogsTab } from './logs/CommunicationLogsTab';
import { ErrorLogsTab } from './logs/ErrorLogsTab';
import { SoftDeleteTrashTab } from './logs/SoftDeleteTrashTab';

type LogsTabKey = 'audit' | 'errors' | 'comms' | 'trash';

export default function AdminAuditErrorLogsPage({ page }: PageComponentProps) {
  const { t } = useI18nStore();
  const [activeTab, setActiveTab] = useState<LogsTabKey>('audit');
  const [metrics, setMetrics] = useState<LogsAndTrashMetrics>({
    criticalErrorsLast24h: 0,
    openErrorsCount: 0,
    softDeletedDocsRecoverableCount: 0,
  });

  const loadMetrics = useCallback(async () => {
    try {
      const m = await auditErrorTrashService.getMetrics();
      setMetrics(m);
    } catch {
      // Tab boundaries display explicit errors if needed
    }
  }, []);

  useEffect(() => {
    void loadMetrics();
  }, [loadMetrics]);

  return (
    <div className="w-full space-y-6">
      <header className="space-y-1">
        <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
          {page.title}
        </h1>
        {page.ragSummary && (
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            {page.ragSummary}
          </p>
        )}
      </header>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {t('adminLogs.kpiCritical24h')}
              </span>
              <div className="text-[length:var(--text-2xl)] font-bold text-[var(--status-danger)]">
                {metrics.criticalErrorsLast24h}
              </div>
            </div>
            <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-danger-soft)] text-[var(--status-danger)] flex items-center justify-center shrink-0">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {t('adminLogs.kpiOpenErrors')}
              </span>
              <div className="text-[length:var(--text-2xl)] font-bold text-[var(--status-warning)]">
                {metrics.openErrorsCount}
              </div>
            </div>
            <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-warning-soft)] text-[var(--status-warning)] flex items-center justify-center shrink-0">
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {t('adminLogs.kpiTrashRecoverable')}
              </span>
              <div className="text-[length:var(--text-2xl)] font-bold text-[var(--accent-primary)]">
                {metrics.softDeletedDocsRecoverableCount}
              </div>
            </div>
            <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
              <Trash2 className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
        </Card>
      </div>

      <Tabs<LogsTabKey>
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          {
            key: 'audit',
            label: t('adminLogs.tabAudit'),
            icon: <FileSearch className="h-4 w-4" aria-hidden="true" />,
          },
          {
            key: 'errors',
            label: t('adminLogs.tabErrors'),
            icon: <ShieldAlert className="h-4 w-4" aria-hidden="true" />,
            badgeCount: metrics.openErrorsCount,
          },
          {
            key: 'comms',
            label: t('adminLogs.tabComms'),
            icon: <MessageSquare className="h-4 w-4" aria-hidden="true" />,
          },
          {
            key: 'trash',
            label: t('adminLogs.tabTrash'),
            icon: <Trash2 className="h-4 w-4" aria-hidden="true" />,
            badgeCount: metrics.softDeletedDocsRecoverableCount,
          },
        ]}
      />

      <Card>
        {activeTab === 'audit' && <AuditLogsTab />}
        {activeTab === 'errors' && <ErrorLogsTab onDataChanged={loadMetrics} />}
        {activeTab === 'comms' && <CommunicationLogsTab />}
        {activeTab === 'trash' && <SoftDeleteTrashTab onDataChanged={loadMetrics} />}
      </Card>
    </div>
  );
}
