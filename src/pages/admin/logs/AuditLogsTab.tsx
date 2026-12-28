// FILE: src/pages/admin/logs/AuditLogsTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Eye, FileSearch } from 'lucide-react';
import {
  Badge,
  Button,
  DataStateBoundary,
  DataTable,
  Select,
  UserSelectField,
  type ColumnDef,
} from '@/components/ui';
import { useUserNamesMap } from '@/lib/hooks/useUserNamesMap';
import { auditErrorTrashService, resolveUserLabel } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { AuditLogDoc } from '@/lib/types/domains/system';
import {
  formatAuditActionLabel,
  formatCollectionLabel,
} from '@/lib/utils/display-labels';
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

  const actorUids = useMemo(() => items.map((r) => r.performedBy), [items]);
  const actorNamesMap = useUserNamesMap(actorUids);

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
          {formatAuditActionLabel(row.actionType)}
        </Badge>
      ),
    },
    {
      key: 'targetCollection',
      label: t('adminLogs.colTargetRecord'),
      render: (row) => (
        <div>
          <div className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
            {formatCollectionLabel(row.targetCollection)}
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
        <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-primary)]">
          {resolveUserLabel(row.performedBy, actorNamesMap)}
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
            { value: 'users', label: formatCollectionLabel('users') },
            { value: 'organizations', label: formatCollectionLabel('organizations') },
            { value: 'memberships', label: formatCollectionLabel('memberships') },
            { value: 'rbac_roles', label: formatCollectionLabel('rbac_roles') },
            { value: 'system_settings', label: formatCollectionLabel('system_settings') },
            { value: 'resources_catalog', label: formatCollectionLabel('resources_catalog') },
            { value: 'assessment_templates', label: formatCollectionLabel('assessment_templates') },
            { value: 'i18n_translations', label: formatCollectionLabel('i18n_translations') },
            { value: 'marketing_assets', label: formatCollectionLabel('marketing_assets') },
            { value: 'announcements', label: formatCollectionLabel('announcements') },
          ]}
        />
        <Select
          label={t('adminLogs.colActionType')}
          value={actionType}
          onChange={(e) => setActionType(e.target.value)}
          options={[
            { value: 'all', label: t('adminLogs.filterAllActions') },
            { value: 'create', label: formatAuditActionLabel('create') },
            { value: 'update', label: formatAuditActionLabel('update') },
            { value: 'soft_delete', label: formatAuditActionLabel('soft_delete') },
            { value: 'restore', label: formatAuditActionLabel('restore') },
            { value: 'role_change', label: formatAuditActionLabel('role_change') },
            { value: 'setting_change', label: formatAuditActionLabel('setting_change') },
          ]}
        />
        <UserSelectField
          label={t('adminLogs.colActor')}
          emptyOptionLabel={t('adminLogs.filterAllActors')}
          showSearchInput={false}
          value={performedBy}
          onChange={setPerformedBy}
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
