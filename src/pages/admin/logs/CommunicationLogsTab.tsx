// FILE: src/pages/admin/logs/CommunicationLogsTab.tsx
import { useCallback, useEffect, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { MessageSquare } from 'lucide-react';
import {
  Badge,
  DataStateBoundary,
  DataTable,
  Select,
  type ColumnDef,
} from '@/components/ui';
import { auditErrorTrashService } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CommunicationLogDoc } from '@/lib/types/domains/system';
import { maskEmailAddress, maskPhoneNumber } from '@/lib/utils/masking';

function formatTs(ts: CommunicationLogDoc['createdAt'] | null | undefined): string {
  if (!ts || typeof ts.toDate !== 'function') return '—';
  return ts.toDate().toLocaleString('tr-TR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

function maskRecipientSafely(channel: string, recipient: string): string {
  if (!recipient) return '—';
  if (recipient.includes('@') || channel === 'email') {
    return maskEmailAddress(recipient);
  }
  if (channel === 'whatsapp' || channel === 'sms' || /^\+?\d{7,}$/.test(recipient.replace(/\s+/g, ''))) {
    return maskPhoneNumber(recipient);
  }
  return recipient;
}

export function CommunicationLogsTab() {
  const { t } = useI18nStore();
  const [items, setItems] = useState<CommunicationLogDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown | null>(null);
  const [cursor, setCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(
    null
  );
  const [hasMore, setHasMore] = useState(false);
  const [channel, setChannel] = useState('all');
  const [deliveryStatus, setDeliveryStatus] = useState('all');

  const loadComms = useCallback(
    async (
      nextCursor: QueryDocumentSnapshot<DocumentData> | null,
      append: boolean
    ) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await auditErrorTrashService.listCommunicationLogs({
          channel,
          deliveryStatus,
          cursor: nextCursor,
          limit: 25,
        });
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setCursor(res.lastCursor);
        setHasMore(res.hasMore);
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [channel, deliveryStatus]
  );

  useEffect(() => {
    void loadComms(null, false);
  }, [loadComms]);

  const columns: ColumnDef<CommunicationLogDoc>[] = [
    {
      key: 'createdAt',
      label: t('adminLogs.colTime'),
      render: (row) => (
        <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)] whitespace-nowrap">
          {formatTs(row.createdAt)}
        </span>
      ),
    },
    {
      key: 'channel',
      label: t('adminLogs.colChannel'),
      render: (row) => (
        <Badge tone="info" size="sm">
          {row.channel} · {row.direction}
        </Badge>
      ),
    },
    {
      key: 'recipient',
      label: t('adminLogs.colRecipient'),
      render: (row) => (
        <span className="text-[length:var(--text-sm)] font-mono text-[var(--text-primary)]">
          {maskRecipientSafely(row.channel, row.recipient)}
        </span>
      ),
    },
    {
      key: 'templateName',
      label: t('adminLogs.colTemplate'),
      render: (row) => (
        <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          {row.templateName ?? '—'}
        </span>
      ),
    },
    {
      key: 'deliveryStatus',
      label: t('common.status'),
      render: (row) => (
        <Badge
          tone={
            row.deliveryStatus === 'delivered'
              ? 'success'
              : row.deliveryStatus === 'sent' ||
                  row.deliveryStatus === 'queued_firebase_mail'
                ? 'info'
                : row.deliveryStatus === 'failed'
                  ? 'danger'
                  : 'warning'
          }
          size="sm"
        >
          {row.deliveryStatus}
        </Badge>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-xl">
        <Select
          label={t('adminLogs.colChannel')}
          value={channel}
          onChange={(e) => setChannel(e.target.value)}
          options={[
            { value: 'all', label: t('adminLogs.filterAllChannels') },
            { value: 'whatsapp', label: 'WhatsApp' },
            { value: 'email', label: 'E-Posta' },
            { value: 'sms', label: 'SMS' },
            { value: 'push', label: 'Push' },
          ]}
        />
        <Select
          label={t('common.status')}
          value={deliveryStatus}
          onChange={(e) => setDeliveryStatus(e.target.value)}
          options={[
            { value: 'all', label: t('adminLogs.filterAllDeliveryStatuses') },
            { value: 'delivered', label: 'delivered' },
            { value: 'sent', label: 'sent' },
            { value: 'queued_firebase_mail', label: 'queued_firebase_mail' },
            { value: 'queued', label: 'queued' },
            { value: 'failed', label: 'failed' },
          ]}
        />
      </div>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={items.length === 0}
        emptyIcon={<MessageSquare className="h-8 w-8" aria-hidden="true" />}
        emptyTitle={t('adminLogs.commsEmptyTitle')}
        emptyDescription={t('adminLogs.commsEmptyDesc')}
        onRetry={() => void loadComms(null, false)}
      >
        <DataTable<CommunicationLogDoc>
          columns={columns}
          data={items}
          getRowKey={(row) => row.id}
          hasMore={hasMore}
          isLoadingMore={loadingMore}
          onLoadMore={() => {
            if (cursor) void loadComms(cursor, true);
          }}
        />
      </DataStateBoundary>
    </div>
  );
}
