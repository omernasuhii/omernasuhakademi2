// FILE: src/pages/admin/logs/LogsDetailDrawers.tsx
import { Badge, Drawer } from '@/components/ui';
import { useUserNamesMap } from '@/lib/hooks/useUserNamesMap';
import { resolveUserLabel } from '@/lib/services/user-directory.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { AuditLogDoc, ErrorLogDoc } from '@/lib/types/domains/system';
import {
  formatAuditActionLabel,
  formatCollectionLabel,
  formatStatusLabel,
} from '@/lib/utils/display-labels';

interface AuditDetailDrawerProps {
  log: AuditLogDoc | null;
  onClose: () => void;
}

export function AuditDetailDrawer({ log, onClose }: AuditDetailDrawerProps) {
  const { t } = useI18nStore();
  const actorNamesMap = useUserNamesMap([log?.performedBy]);

  return (
    <Drawer
      open={Boolean(log)}
      onClose={onClose}
      title={t('adminLogs.auditDrawerTitle')}
      description={log ? `${formatCollectionLabel(log.targetCollection)} · ${log.targetDocId}` : undefined}
      widthClassName="max-w-xl"
    >
      {log && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)]">
            <div>
              <div className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('adminLogs.colActor')}
              </div>
              <div className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] break-all">
                {resolveUserLabel(log.performedBy, actorNamesMap)}
              </div>
            </div>
            <div>
              <div className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('adminLogs.colActionType')}
              </div>
              <Badge tone="accent" size="sm">
                {formatAuditActionLabel(log.actionType)}
              </Badge>
            </div>
            <div>
              <div className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('adminLogs.colCollection')}
              </div>
              <div className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                {formatCollectionLabel(log.targetCollection)}
              </div>
            </div>
            <div>
              <div className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('adminLogs.colDocId')}
              </div>
              <div className="text-[length:var(--text-sm)] font-mono text-[var(--text-primary)] break-all">
                {log.targetDocId}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
              {t('adminLogs.changesDiffTitle')}
            </h3>
            <pre className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-[length:var(--text-xs)] font-mono text-[var(--text-secondary)] overflow-x-auto whitespace-pre-wrap break-words max-h-[420px]">
              {JSON.stringify(log.changesDiff ?? {}, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </Drawer>
  );
}

interface ErrorDetailDrawerProps {
  errorLog: ErrorLogDoc | null;
  onClose: () => void;
}

export function ErrorDetailDrawer({ errorLog, onClose }: ErrorDetailDrawerProps) {
  const { t } = useI18nStore();
  const userNamesMap = useUserNamesMap([errorLog?.userId]);

  return (
    <Drawer
      open={Boolean(errorLog)}
      onClose={onClose}
      title={t('adminLogs.errorDrawerTitle')}
      description={errorLog?.errorCode ?? errorLog?.source ?? undefined}
      widthClassName="max-w-xl"
    >
      {errorLog && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              tone={errorLog.severity === 'critical' ? 'danger' : 'warning'}
              size="sm"
            >
              {formatStatusLabel(errorLog.severity)}
            </Badge>
            <Badge tone="neutral" size="sm">
              {formatStatusLabel(errorLog.status)}
            </Badge>
            <Badge tone="info" size="sm">
              {errorLog.source}
            </Badge>
          </div>

          <div className="p-3 rounded-[var(--radius-md)] bg-[var(--status-danger-soft)] border border-[var(--status-danger)]/30">
            <div className="text-[length:var(--text-xs)] font-semibold text-[var(--status-danger)]">
              {errorLog.errorCode || t('adminLogs.noErrorCode')}
            </div>
            <p className="mt-1 text-[length:var(--text-sm)] text-[var(--text-primary)] break-words">
              {errorLog.errorMessage}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-[length:var(--text-xs)]">
            <div className="p-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)]">
              <span className="text-[var(--text-muted)] block">
                {t('adminLogs.colUser')}
              </span>
              <span className="font-medium text-[var(--text-primary)] break-all">
                {resolveUserLabel(errorLog.userId ?? 'anonymous', userNamesMap)}
              </span>
            </div>
            <div className="p-2.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)]">
              <span className="text-[var(--text-muted)] block">
                {t('adminLogs.colRoute')}
              </span>
              <span className="font-mono text-[var(--text-primary)] break-all">
                {errorLog.routePath ?? '—'}
              </span>
            </div>
          </div>

          {errorLog.errorStack && (
            <div className="space-y-1.5">
              <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {t('adminLogs.stackTraceTitle')}
              </h3>
              <pre className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-[length:var(--text-xs)] font-mono text-[var(--text-secondary)] overflow-x-auto whitespace-pre-wrap break-words max-h-60">
                {errorLog.errorStack}
              </pre>
            </div>
          )}

          <div className="space-y-1.5">
            <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
              {t('adminLogs.metadataTitle')}
            </h3>
            <pre className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-[length:var(--text-xs)] font-mono text-[var(--text-secondary)] overflow-x-auto whitespace-pre-wrap break-words max-h-60">
              {JSON.stringify(errorLog.metadata ?? {}, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </Drawer>
  );
}
