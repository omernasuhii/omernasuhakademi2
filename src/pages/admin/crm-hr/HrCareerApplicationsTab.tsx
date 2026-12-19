// FILE: src/pages/admin/crm-hr/HrCareerApplicationsTab.tsx
import { useCallback, useEffect, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { RefreshCw } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  DataTable,
  Input,
  Select,
  toast,
  type BadgeTone,
  type ColumnDef,
} from '@/components/ui';
import { crmHrService } from '@/lib/services/crm-hr.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { HrApplicationDoc } from '@/lib/types/domains/ai-crm-media';
import { CareerApplicationDetailDrawer } from './CareerApplicationDetailDrawer';

export interface HrCareerApplicationsTabProps {
  onApplicationsLoaded?: (apps: HrApplicationDoc[]) => void;
}

function hrStatusTone(status: string): BadgeTone {
  switch (status) {
    case 'approved':
      return 'success';
    case 'rejected':
      return 'danger';
    case 'interview':
      return 'info';
    case 'reviewing':
      return 'warning';
    default:
      return 'neutral';
  }
}

export function HrCareerApplicationsTab({
  onApplicationsLoaded,
}: HrCareerApplicationsTabProps) {
  const { t, formatDateTime } = useI18nStore();

  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');

  const [items, setItems] = useState<HrApplicationDoc[]>([]);
  const [cursor, setCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const [selectedApp, setSelectedApp] = useState<HrApplicationDoc | null>(null);

  const loadApplications = useCallback(
    async (
      append = false,
      nextCursor: QueryDocumentSnapshot<DocumentData> | null = null
    ) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await crmHrService.listCareerApplicationsPaginated({
          applicationType: roleFilter,
          status: statusFilter,
          search,
          limit: 50,
          cursor: nextCursor,
        });
        setItems((prev) => {
          const nextList = append ? [...prev, ...res.items] : res.items;
          onApplicationsLoaded?.(nextList);
          return nextList;
        });
        setCursor(res.lastCursor);
        setHasMore(res.hasMore);
      } catch (err) {
        if (append) {
          toast.error(err instanceof Error ? err.message : t('common.error'));
        } else {
          setError(err);
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [onApplicationsLoaded, roleFilter, search, statusFilter, t]
  );

  useEffect(() => {
    void loadApplications(false, null);
  }, [loadApplications]);

  const roleOptions = [
    { value: 'all', label: t('common.all') },
    { value: 'coach', label: t('adminHr.role.coach') },
    { value: 'private_tutor', label: t('adminHr.role.private_tutor') },
    { value: 'content_editor', label: t('adminHr.role.content_editor') },
    { value: 'turnstile_desk', label: t('adminHr.role.turnstile_desk') },
    { value: 'hq_admin', label: t('adminHr.role.hq_admin') },
  ];

  const statusOptions = [
    { value: 'all', label: t('common.all') },
    { value: 'submitted', label: t('adminHr.status.submitted') },
    { value: 'reviewing', label: t('adminHr.status.reviewing') },
    { value: 'interview', label: t('adminHr.status.interview') },
    { value: 'approved', label: t('adminHr.status.approved') },
    { value: 'rejected', label: t('adminHr.status.rejected') },
    { value: 'archived', label: t('adminHr.status.archived') },
  ];

  const columns: ColumnDef<HrApplicationDoc>[] = [
    {
      key: 'applicant',
      label: t('adminHr.colApplicant'),
      render: (row) => (
        <div className="min-w-0">
          <p className="font-medium text-[var(--text-primary)] truncate">
            {`${row.firstName} ${row.lastName}`.trim()}
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate">
            {row.email} • {row.city ?? '-'}
          </p>
        </div>
      ),
    },
    {
      key: 'role',
      label: t('adminHr.colRole'),
      render: (row) => (
        <div className="min-w-0">
          <Badge tone="info">
            {t(`adminHr.role.${row.applicationType}`)}
          </Badge>
          {row.subjects && row.subjects.length > 0 && (
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate mt-1">
              {row.subjects.join(', ')}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'experience',
      label: t('adminHr.colExperience'),
      align: 'right',
      render: (row) => (
        <span className="tabular-nums text-[var(--text-primary)]">
          {t('adminHr.experienceBadge', { years: row.experienceYears ?? 0 })}
        </span>
      ),
    },
    {
      key: 'status',
      label: t('adminHr.colStatus'),
      render: (row) => (
        <Badge tone={hrStatusTone(row.status)}>
          {t(`adminHr.status.${row.status}`)}
        </Badge>
      ),
    },
    {
      key: 'createdAt',
      label: t('adminHr.colDate'),
      render: (row) => (
        <span className="text-[length:var(--text-xs)] text-[var(--text-muted)] whitespace-nowrap">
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
          size="sm"
          variant="secondary"
          onClick={(e) => {
            e.stopPropagation();
            setSelectedApp(row);
          }}
        >
          {t('common.inspect')}
        </Button>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Card padding="md">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1 min-w-[260px]">
            <Input
              id="hr-search"
              label={t('common.search')}
              placeholder={t('adminHr.searchPlaceholder')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Select
              id="hr-role-filter"
              label={t('adminHr.colRole')}
              options={roleOptions}
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
            />
            <Select
              id="hr-status-filter"
              label={t('adminHr.colStatus')}
              options={statusOptions}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            />
          </div>

          <Button
            type="button"
            size="sm"
            variant="ghost"
            leftIcon={<RefreshCw className="h-4 w-4" />}
            onClick={() => void loadApplications(false, null)}
          >
            {t('common.refresh')}
          </Button>
        </div>
      </Card>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={!loading && !error && items.length === 0}
        onRetry={() => void loadApplications(false, null)}
        emptyTitle={t('adminHr.emptyTitle')}
        emptyDescription={t('adminHr.emptyDesc')}
      >
        <DataTable
          columns={columns}
          data={items}
          getRowKey={(row) => row.id}
          onRowClick={(row) => setSelectedApp(row)}
          hasMore={hasMore}
          isLoadingMore={loadingMore}
          onLoadMore={() => void loadApplications(true, cursor)}
          ariaLabel={t('adminHr.pageTitle')}
        />
      </DataStateBoundary>

      <CareerApplicationDetailDrawer
        application={selectedApp}
        open={Boolean(selectedApp)}
        onClose={() => setSelectedApp(null)}
        onStatusUpdated={() => void loadApplications(false, null)}
      />
    </div>
  );
}
