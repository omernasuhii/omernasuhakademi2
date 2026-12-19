// FILE: src/pages/admin/logs/AuditLogsTab.tsx
import { useCallback, useEffect, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Eye, FileSearch } from 'lucide-react';
import {
  Badge,
  Button,
  DataStateBoundary,
  DataTable,
  Input,
  Select,
  type ColumnDef,
} from '@/components/ui';
import { auditErrorTrashService } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { AuditLogDoc } from '@/lib/types/domains/system';
import { AuditDetailDrawer } from './LogsDetailDrawers';

function formatTs(ts: AuditLogDoc['createdAt'] | null | undefined): string {
  if (!ts || typeof ts.toDate !== 'function') return '—';
  return ts.toDate().toLocaleString('tr-TR', {
    dateStyle: 'short',
    timeStyle: 'medium',
  });
}

export function AuditLogsTab() {
  const { t } = useI18nStore();
  const [items, setItems] = useState<AuditLogDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown | null>(null);
  const [cursor, setCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(
    null
  );
  const [hasMore, setHasMore] = useState(false);
  const [targetCollection, setTargetCollection] = useState('all');
  const [actionType, setActionType] = useState('all');
  const [performedBy, setPerformedBy] = useState('');
  const [selectedLog, setSelectedLog] = useState<AuditLogDoc | null>(null);

  const loadLogs = useCallback(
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
        const res = await auditErrorTrashService.listAuditLogs({
          targetCollection,
          actionType,
          performedBy,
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
    [targetCollection, actionType, performedBy]
  );

  useEffect(() => {
    void loadLogs(null, false);
  }, [loadLogs]);

  const columns: ColumnDef<AuditLogDoc>[] = [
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
      key: 'actionType',
      label: t('adminLogs.colActionType'),
      render: (row) => (
        <Badge
          tone={
            row.actionType === 'restore'
              ? 'success'
              : row.actionType === 'soft_delete'
                ? 'warning'
                : 'accent'
          }
          size="sm"
        >
          {row.actionType}
        </Badge>
      ),
    },
    {
      key: 'targetCollection',
      label: t('adminLogs.colTargetRecord'),
      render: (row) => (
        <div>
          <div className="text-[length:var(--text-sm)] font-mono font-medium text-[var(--text-primary)]">
            {row.targetCollection}
          </div>
          <div className="text-[length:var(--text-xs)] font-mono text-[var(--text-muted)] truncate max-w-xs">
            {row.targetDocId}
          </div>
        </div>
      ),
    },
    {
      key: 'performedBy',
      label: t('adminLogs.colActor'),
      render: (row) => (
        <span className="text-[length:var(--text-xs)] font-mono text-[var(--text-secondary)]">
          {row.performedBy}
        </span>
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setSelectedLog(row)}
          leftIcon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          {t('adminLogs.inspectDiffCta')}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <Select
          label={t('adminLogs.colCollection')}
          value={targetCollection}
          onChange={(e) => setTargetCollection(e.target.value)}
          options={[
            { value: 'all', label: t('adminLogs.filterAllCollections') },
            { value: 'users', label: 'users' },
            { value: 'organizations', label: 'organizations' },
            { value: 'memberships', label: 'memberships' },
            { value: 'rbac_roles', label: 'rbac_roles' },
            { value: 'system_settings', label: 'system_settings' },
            { value: 'resources_catalog', label: 'resources_catalog' },
            { value: 'assessment_templates', label: 'assessment_templates' },
            { value: 'i18n_translations', label: 'i18n_translations' },
            { value: 'marketing_assets', label: 'marketing_assets' },
            { value: 'announcements', label: 'announcements' },
          ]}
        />
        <Select
          label={t('adminLogs.colActionType')}
          value={actionType}
          onChange={(e) => setActionType(e.target.value)}
          options={[
            { value: 'all', label: t('adminLogs.filterAllActions') },
            { value: 'create', label: 'create' },
            { value: 'update', label: 'update' },
            { value: 'soft_delete', label: 'soft_delete' },
            { value: 'restore', label: 'restore' },
            { value: 'role_change', label: 'role_change' },
            { value: 'setting_change', label: 'setting_change' },
          ]}
        />
        <Input
          label={t('adminLogs.colActor')}
          placeholder={t('adminLogs.actorFilterPlaceholder')}
          value={performedBy}
          onChange={(e) => setPerformedBy(e.target.value)}
        />
      </div>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={items.length === 0}
        emptyIcon={<FileSearch className="h-8 w-8" aria-hidden="true" />}
        emptyTitle={t('adminLogs.auditEmptyTitle')}
        emptyDescription={t('adminLogs.auditEmptyDesc')}
        onRetry={() => void loadLogs(null, false)}
      >
        <DataTable<AuditLogDoc>
          columns={columns}
          data={items}
          getRowKey={(row) => row.id}
          hasMore={hasMore}
          isLoadingMore={loadingMore}
          onLoadMore={() => {
            if (cursor) void loadLogs(cursor, true);
          }}
        />
      </DataStateBoundary>

      <AuditDetailDrawer
        log={selectedLog}
        onClose={() => setSelectedLog(null)}
      />
    </div>
  );
}
