// FILE: src/pages/admin/users/LinksAuditTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Plus } from 'lucide-react';
import {
  Badge,
  Button,
  type ColumnDef,
  DataStateBoundary,
  DataTable,
  Select,
} from '@/components/ui';
import { useUserNamesMap } from '@/lib/hooks/useUserNamesMap';
import { AppError, resolveUserLabel, usersAdminService } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  ContextType,
  LinkAccessStatus,
  ProviderRole,
} from '@/lib/types/constants';
import type {
  OrganizationDoc,
  StudentProviderLinkDoc,
} from '@/lib/types/domains/identity';
import { formatDateTr } from '@/lib/utils/date';
import { ProviderLinkFormModal } from './ProviderLinkFormModal';
import {
  getContextTypeOptions,
  getLinkAccessStatusOptions,
  getLinkAccessStatusTone,
  getProviderRoleOptions,
} from './users-ui-helpers';

export interface LinksAuditTabProps {
  organizations: readonly OrganizationDoc[];
  onDataChanged: () => Promise<void>;
}

export function LinksAuditTab({
  organizations,
  onDataChanged,
}: LinksAuditTabProps) {
  const { t } = useI18nStore();
  const [roleFilter, setRoleFilter] = useState<ProviderRole | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<LinkAccessStatus | 'all'>(
    'all'
  );
  const [contextFilter, setContextFilter] = useState<ContextType | 'all'>('all');

  const [links, setLinks] = useState<StudentProviderLinkDoc[]>([]);
  const [cursor, setCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const participantUids = useMemo(
    () => links.flatMap((l) => [l.studentId, l.providerId]),
    [links]
  );
  const userNamesMap = useUserNamesMap(participantUids);

  const fetchLinks = useCallback(
    async (
      append = false,
      nextCursor: QueryDocumentSnapshot<DocumentData> | null = null
    ) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await usersAdminService.listAllLinksPaginated({
          providerRole: roleFilter,
          accessStatus: statusFilter,
          contextType: contextFilter,
          cursor: nextCursor,
          limit: 25,
        });
        setLinks((prev) => (append ? [...prev, ...res.items] : res.items));
        setCursor(res.lastCursor);
        setHasMore(res.hasMore);
      } catch (err) {
        setError(
          err instanceof AppError ? err.message : t('errors.unknown_error')
        );
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [roleFilter, statusFilter, contextFilter, t]
  );

  useEffect(() => {
    void fetchLinks(false, null);
  }, [fetchLinks]);

  const roleOptions = useMemo(() => getProviderRoleOptions(t, true), [t]);
  const statusOptions = useMemo(() => getLinkAccessStatusOptions(t, true), [t]);
  const contextOptions = useMemo(() => getContextTypeOptions(t, true), [t]);

  const columns: ColumnDef<StudentProviderLinkDoc>[] = [
    {
      key: 'student',
      label: t('adminUsers.colStudent'),
      render: (l) => (
        <div className="min-w-0">
          <div className="font-medium text-[var(--text-primary)] truncate">
            {l.studentSnapshot?.fullName ||
              resolveUserLabel(l.studentId, userNamesMap, 'Öğrenci')}
          </div>
        </div>
      ),
    },
    {
      key: 'provider',
      label: t('adminUsers.colProvider'),
      render: (l) => (
        <div className="min-w-0">
          <div className="font-medium text-[var(--text-primary)] truncate">
            {l.providerSnapshot?.fullName ||
              resolveUserLabel(l.providerId, userNamesMap, 'Eğitimci')}
          </div>
          <div className="flex items-center gap-1 mt-0.5">
            <Badge tone="accent" size="sm">
              {l.providerRole}
            </Badge>
            <Badge tone="info" size="sm">
              {l.contextType}
            </Badge>
          </div>
        </div>
      ),
    },
    {
      key: 'billingModel',
      label: t('adminUsers.fieldBillingModelLabel'),
      render: (l) => (
        <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          {l.billingModel}
        </span>
      ),
    },
    {
      key: 'accessStatus',
      label: t('common.status'),
      render: (l) => (
        <Badge tone={getLinkAccessStatusTone(l.accessStatus)} size="sm">
          {l.accessStatus}
        </Badge>
      ),
    },
    {
      key: 'currentPeriodEnd',
      label: t('adminUsers.fieldPeriodEndLabel'),
      render: (l) => (
        <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          {l.currentPeriodEnd?.toDate
            ? formatDateTr(l.currentPeriodEnd.toDate())
            : '—'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1 min-w-[260px]">
          <Select
            label={t('adminUsers.fieldProviderRoleLabel')}
            options={roleOptions}
            value={roleFilter}
            onChange={(e) =>
              setRoleFilter(e.target.value as ProviderRole | 'all')
            }
          />
          <Select
            label={t('adminUsers.fieldAccessStatusLabel')}
            options={statusOptions}
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as LinkAccessStatus | 'all')
            }
          />
          <Select
            label={t('adminUsers.fieldContextTypeLabel')}
            options={contextOptions}
            value={contextFilter}
            onChange={(e) =>
              setContextFilter(e.target.value as ContextType | 'all')
            }
          />
        </div>

        <Button
          variant="primary"
          leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
          onClick={() => setCreateOpen(true)}
        >
          {t('adminUsers.addProviderLinkBtn')}
        </Button>
      </div>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={links.length === 0}
        emptyTitle={t('adminUsers.emptyLinksTitle')}
        emptyDescription={t('adminUsers.emptyLinksDesc')}
        onRetry={() => void fetchLinks(false, null)}
      >
        <DataTable
          columns={columns}
          data={links}
          getRowKey={(l) => l.id}
          hasMore={hasMore}
          isLoadingMore={loadingMore}
          onLoadMore={() => void fetchLinks(true, cursor)}
        />
      </DataStateBoundary>

      <ProviderLinkFormModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        organizations={organizations}
        onSaved={async () => {
          await fetchLinks(false, null);
          await onDataChanged();
        }}
      />
    </div>
  );
}
