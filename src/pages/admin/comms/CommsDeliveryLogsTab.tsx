// FILE: src/pages/admin/comms/CommsDeliveryLogsTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Eye, RefreshCw } from 'lucide-react';
import {
  Badge,
  type BadgeTone,
  Button,
  Card,
  type ColumnDef,
  DataStateBoundary,
  DataTable,
  Drawer,
  Select,
} from '@/components/ui';
import {
  commsAdminService,
  type CommsChannelKey,
  type CommsEventKey,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CommunicationLogDoc } from '@/lib/types/domains/system';

const PAGE_SIZE = 20;

function getDeliveryTone(status: string): BadgeTone {
  if (status === 'delivered' || status === 'read') return 'success';
  if (
    status === 'sent' ||
    status === 'mock_sent' ||
    status === 'queued_firebase_mail'
  ) {
    return 'info';
  }
  if (status.startsWith('skipped_')) return 'warning';
  if (status === 'failed') return 'danger';
  return 'neutral';
}

function getChannelTone(channel: string): BadgeTone {
  if (channel === 'whatsapp') return 'success';
  if (channel === 'email') return 'info';
  if (channel === 'push') return 'accent';
  return 'neutral';
}

export function CommsDeliveryLogsTab() {
  const { t, formatDateTime } = useI18nStore();

  const [channelFilter, setChannelFilter] = useState<CommsChannelKey | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [eventFilter, setEventFilter] = useState<CommsEventKey | 'all'>('all');

  const [logs, setLogs] = useState<CommunicationLogDoc[]>([]);
  const [cursor, setCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<unknown>(null);

  const [selectedLog, setSelectedLog] = useState<CommunicationLogDoc | null>(null);

  const loadLogs = useCallback(
    async (reset: boolean, nextCursor?: QueryDocumentSnapshot<DocumentData> | null) => {
      if (reset) {
        setLoading(true);
        setError(null);
      } else {
        setLoadingMore(true);
      }

      try {
        const res = await commsAdminService.listCommsDeliveryLogsPaginated({
          channel: channelFilter,
          deliveryStatus: statusFilter,
          eventType: eventFilter,
          limit: PAGE_SIZE,
          cursor: reset ? null : nextCursor ?? null,
        });
        setLogs((prev) => (reset ? res.items : [...prev, ...res.items]));
        setCursor((res.lastCursor as QueryDocumentSnapshot<DocumentData> | null) ?? null);
        setHasMore(res.hasMore);
      } catch (err) {
        if (reset) setError(err);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [channelFilter, statusFilter, eventFilter]
  );

  useEffect(() => {
    void loadLogs(true);
  }, [loadLogs]);

  const columns: ColumnDef<CommunicationLogDoc>[] = useMemo(
    () => [
      {
        key: 'channel',
        label: t('commsAdmin.colChannel'),
        render: (row) => (
          <Badge tone={getChannelTone(row.channel)} size="sm">
            {row.channel}
          </Badge>
        ),
      },
      {
        key: 'templateName',
        label: t('commsAdmin.colEvent'),
        render: (row) => (
          <code className="font-mono text-[length:var(--text-xs)] text-[var(--text-primary)]">
            {row.templateName || '—'}
          </code>
        ),
      },
      {
        key: 'recipient',
        label: t('commsAdmin.colRecipient'),
        render: (row) => (
          <span className="font-mono text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            {row.recipient || '***'}
          </span>
        ),
      },
      {
        key: 'deliveryStatus',
        label: t('commsAdmin.colStatus'),
        render: (row) => (
          <Badge tone={getDeliveryTone(row.deliveryStatus)} size="sm">
            {row.deliveryStatus}
          </Badge>
        ),
      },
      {
        key: 'createdAt',
        label: t('commsAdmin.colCreatedAt'),
        render: (row) => (
          <span className="font-mono text-[length:var(--text-xs)] tabular-nums text-[var(--text-muted)]">
            {formatDateTime(row.createdAt)}
          </span>
        ),
      },
      {
        key: 'actions',
        label: t('common.actions'),
        align: 'right',
        render: (row) => (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            leftIcon={<Eye className="h-3.5 w-3.5" />}
            onClick={() => setSelectedLog(row)}
          >
            {t('commsAdmin.inspectLogCta')}
          </Button>
        ),
      },
    ],
    [formatDateTime, t]
  );

  const summary = (selectedLog?.payloadSummary ?? {}) as Record<string, unknown>;

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <Select
            label={t('commsAdmin.filterChannelLabel')}
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value as CommsChannelKey | 'all')}
            options={[
              { value: 'all', label: t('common.all') },
              { value: 'in_app', label: t('commsAdmin.channelInApp') },
              { value: 'whatsapp', label: 'WhatsApp' },
              { value: 'email', label: t('commsAdmin.channelEmail') },
              { value: 'push', label: 'FCM Push' },
            ]}
          />
          <Select
            label={t('commsAdmin.filterStatusLabel')}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: 'all', label: t('common.all') },
              { value: 'sent', label: 'sent' },
              { value: 'mock_sent', label: 'mock_sent' },
              { value: 'queued_firebase_mail', label: 'queued_firebase_mail' },
              { value: 'delivered', label: 'delivered' },
              { value: 'read', label: 'read' },
              { value: 'skipped_opt_out', label: 'skipped_opt_out' },
              { value: 'skipped_quiet_hours', label: 'skipped_quiet_hours' },
              { value: 'skipped_invalid_phone', label: 'skipped_invalid_phone' },
              { value: 'skipped_kvkk_unverified', label: 'skipped_kvkk_unverified' },
              { value: 'failed', label: 'failed' },
            ]}
          />
          <Select
            label={t('commsAdmin.filterEventLabel')}
            value={eventFilter}
            onChange={(e) => setEventFilter(e.target.value as CommsEventKey | 'all')}
            options={[
              { value: 'all', label: t('common.all') },
              { value: 'wallet_expiring_soon', label: t('commsAdmin.eventWalletExpiring') },
              { value: 'appointment_reminder_1h', label: t('commsAdmin.eventAppointmentReminder') },
              { value: 'weekly_report_shared', label: t('commsAdmin.eventWeeklyReport') },
              { value: 'turnstile_entry_exit', label: t('commsAdmin.eventTurnstile') },
              { value: 'payment_succeeded', label: t('commsAdmin.eventPaymentSucceeded') },
              { value: 'system_announcement', label: t('commsAdmin.eventSystemAnnouncement') },
            ]}
          />
          <div className="flex justify-end">
            <Button
              type="button"
              variant="outline"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={() => void loadLogs(true)}
            >
              {t('common.refresh')}
            </Button>
          </div>
        </div>
      </Card>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={logs.length === 0}
        emptyTitle={t('commsAdmin.emptyLogsTitle')}
        emptyDescription={t('commsAdmin.emptyLogsDesc')}
        onRetry={() => void loadLogs(true)}
      >
        <div className="space-y-3">
          <DataTable columns={columns} data={logs} getRowKey={(r) => r.id} />
          {hasMore && (
            <div className="flex justify-center pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                isSubmitting={loadingMore}
                onClick={() => void loadLogs(false, cursor)}
              >
                {t('common.loadMore')}
              </Button>
            </div>
          )}
        </div>
      </DataStateBoundary>

      <Drawer
        open={selectedLog !== null}
        onClose={() => setSelectedLog(null)}
        title={t('commsAdmin.logDetailDrawerTitle')}
      >
        {selectedLog && (
          <div className="space-y-4 text-[length:var(--text-sm)]">
            <div className="grid grid-cols-2 gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
              <div>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('commsAdmin.colChannel')}
                </p>
                <Badge tone={getChannelTone(selectedLog.channel)} size="sm">
                  {selectedLog.channel}
                </Badge>
              </div>
              <div>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('commsAdmin.colStatus')}
                </p>
                <Badge tone={getDeliveryTone(selectedLog.deliveryStatus)} size="sm">
                  {selectedLog.deliveryStatus}
                </Badge>
              </div>
              <div>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('commsAdmin.colRecipient')}
                </p>
                <code className="font-mono text-[length:var(--text-xs)]">
                  {selectedLog.recipient}
                </code>
              </div>
              <div>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('commsAdmin.deliveryModeLabel')}
                </p>
                <code className="font-mono text-[length:var(--text-xs)]">
                  {String(summary.deliveryMode ?? 'live')}
                </code>
              </div>
            </div>

            <div className="space-y-2 text-[length:var(--text-xs)]">
              <div className="flex justify-between gap-2 border-b border-[var(--border-subtle)] py-1.5">
                <span className="text-[var(--text-muted)]">Log ID</span>
                <code className="font-mono text-[var(--text-primary)]">{selectedLog.id}</code>
              </div>
              <div className="flex justify-between gap-2 border-b border-[var(--border-subtle)] py-1.5">
                <span className="text-[var(--text-muted)]">Dedup Key</span>
                <code className="font-mono text-[var(--text-primary)]">
                  {String(summary.dedupKey ?? '—')}
                </code>
              </div>
              <div className="flex justify-between gap-2 border-b border-[var(--border-subtle)] py-1.5">
                <span className="text-[var(--text-muted)]">Provider Message ID</span>
                <code className="font-mono text-[var(--text-primary)]">
                  {selectedLog.providerMessageId ?? '—'}
                </code>
              </div>
              <div className="flex justify-between gap-2 border-b border-[var(--border-subtle)] py-1.5">
                <span className="text-[var(--text-muted)]">Reference ID</span>
                <code className="font-mono text-[var(--text-primary)]">
                  {String(summary.referenceId ?? '—')}
                </code>
              </div>
            </div>

            {typeof summary.renderedPreview === 'string' && summary.renderedPreview && (
              <div className="space-y-1.5">
                <p className="text-[length:var(--text-xs)] font-semibold text-[var(--text-muted)]">
                  {t('commsAdmin.renderedPreviewLabel')}
                </p>
                <p className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-[length:var(--text-xs)] text-[var(--text-secondary)] whitespace-pre-wrap">
                  {summary.renderedPreview}
                </p>
              </div>
            )}

            {Boolean(
              summary.errorCode || summary.errorMessage || summary.webhookError
            ) && (
              <div className="rounded-[var(--radius-md)] border border-[var(--status-danger)]/40 bg-[var(--status-danger-soft)] p-3 text-[length:var(--text-xs)] space-y-1">
                <p className="font-semibold text-[var(--status-danger)]">
                  {t('commsAdmin.errorDetailLabel')}
                </p>
                <p className="text-[var(--text-primary)]">
                  {String(
                    summary.errorMessage ??
                      summary.webhookError ??
                      summary.errorCode ??
                      ''
                  )}
                </p>
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
