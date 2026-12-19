// FILE: src/pages/hq/HqOrganizationsPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  CheckCircle2,
  Edit3,
  Eye,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CitySelect,
  type ColumnDef,
  ConfirmModal,
  DataStateBoundary,
  DataTable,
  Input,
  Select,
  toast,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  AppError,
  organizationsHqService,
  type OrganizationsHqMetrics,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { ORG_STATUSES, type OrgStatus, type OrgType } from '@/lib/types/constants';
import type { OrganizationDoc } from '@/lib/types/domains/identity';
import { HqOrgKpiCards } from './organizations/HqOrgKpiCards';
import { OrgDetailDrawer } from './organizations/OrgDetailDrawer';
import { OrgFormModal } from './organizations/OrgFormModal';
import {
  getOrgStatusOptions,
  getOrgStatusTone,
  getOrgTypeOptions,
  getOrgTypeTone,
} from './organizations/org-ui-helpers';

export default function HqOrganizationsPage({ page }: PageComponentProps) {
  const { t } = useI18nStore();
  const [metrics, setMetrics] = useState<OrganizationsHqMetrics>({
    activeOrgsCount: 0,
    pendingOrgApprovalsCount: 0,
    expiringContracts30d: 0,
    activeOrgsByType: {},
  });

  const [search, setSearch] = useState('');
  const [orgTypeFilter, setOrgTypeFilter] = useState<OrgType | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<OrgStatus | 'all'>('all');
  const [cityFilter, setCityFilter] = useState('');

  const [orgs, setOrgs] = useState<OrganizationDoc[]>([]);
  const [cursor, setCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingOrg, setEditingOrg] = useState<OrganizationDoc | null>(null);
  const [inspectingOrg, setInspectingOrg] = useState<OrganizationDoc | null>(
    null
  );
  const [deletingOrg, setDeletingOrg] = useState<OrganizationDoc | null>(null);
  const [isMutating, setIsMutating] = useState(false);

  const loadMetrics = useCallback(async () => {
    try {
      const m = await organizationsHqService.getOrganizationsHqMetrics();
      setMetrics(m);
    } catch {
      // Non-fatal
    }
  }, []);

  const fetchOrganizations = useCallback(
    async (
      append = false,
      nextCursor: QueryDocumentSnapshot<DocumentData> | null = null
    ) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await organizationsHqService.listOrganizationsPaginated({
          search,
          orgType: orgTypeFilter,
          status: statusFilter,
          city: cityFilter,
          cursor: nextCursor,
          limit: 25,
        });
        setOrgs((prev) => (append ? [...prev, ...res.items] : res.items));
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
    [search, orgTypeFilter, statusFilter, cityFilter, t]
  );

  useEffect(() => {
    void loadMetrics();
  }, [loadMetrics]);

  useEffect(() => {
    void fetchOrganizations(false, null);
  }, [fetchOrganizations]);

  const handleRefreshAll = useCallback(async () => {
    await Promise.all([loadMetrics(), fetchOrganizations(false, null)]);
  }, [loadMetrics, fetchOrganizations]);

  const handleQuickApprove = async (org: OrganizationDoc) => {
    try {
      await organizationsHqService.updateOrganization(org.id, {
        status: ORG_STATUSES.ACTIVE,
      });
      toast.success(t('hqOrganizations.orgApprovedToast'));
      await handleRefreshAll();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingOrg || isMutating) return;
    setIsMutating(true);
    try {
      await organizationsHqService.softDeleteOrganization(deletingOrg.id);
      toast.success(t('hqOrganizations.orgSoftDeletedToast'));
      setDeletingOrg(null);
      await handleRefreshAll();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsMutating(false);
    }
  };

  const typeOptions = useMemo(() => getOrgTypeOptions(t, true), [t]);
  const statusOptions = useMemo(() => getOrgStatusOptions(t, true), [t]);

  const columns: ColumnDef<OrganizationDoc>[] = [
    {
      key: 'name',
      label: t('hqOrganizations.colOrg'),
      sortable: true,
      sortValue: (o) => o.name,
      render: (o) => (
        <div className="min-w-0">
          <div className="font-medium text-[var(--text-primary)] truncate">
            {o.name}
          </div>
          <div className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate">
            /{o.slug} • {o.city}
            {o.district ? ` / ${o.district}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'orgType',
      label: t('hqOrganizations.fieldOrgTypeLabel'),
      render: (o) => (
        <Badge tone={getOrgTypeTone(o.orgType)} size="sm">
          {o.orgType}
        </Badge>
      ),
    },
    {
      key: 'status',
      label: t('common.status'),
      render: (o) => (
        <Badge tone={getOrgStatusTone(o.status)} size="sm">
          {o.status}
        </Badge>
      ),
    },
    {
      key: 'license',
      label: t('hqOrganizations.colQuotas'),
      render: (o) => (
        <div className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          <div>
            {t('hqOrganizations.quotaStudentsShort')}:{' '}
            {o.license?.activeStudentCount ?? 0}/{o.license?.maxStudents ?? 0}
          </div>
          <div className="text-[var(--text-muted)]">
            {t('hqOrganizations.quotaSeatsShort')}: {o.license?.maxSeats ?? 0} •{' '}
            {t('hqOrganizations.quotaProductsShort')}:{' '}
            {o.license?.maxProducts ?? 0}
          </div>
        </div>
      ),
    },
    {
      key: 'flags',
      label: t('hqOrganizations.colFlags'),
      render: (o) => (
        <div className="flex flex-wrap gap-1">
          {o.antiPoachingEnabled && (
            <Badge tone="info" size="sm">
              <ShieldCheck className="h-3 w-3 mr-1" aria-hidden="true" />
              Anti-Poach
            </Badge>
          )}
          {o.isDiscoverable && (
            <Badge tone="success" size="sm">
              {t('hqOrganizations.discoverableShort')}
            </Badge>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (o) => (
        <div
          className="inline-flex items-center gap-1"
          onClick={(e) => e.stopPropagation()}
        >
          {o.status === ORG_STATUSES.PENDING && (
            <Button
              size="sm"
              variant="primary"
              leftIcon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => void handleQuickApprove(o)}
            >
              {t('hqOrganizations.approveAction')}
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => setInspectingOrg(o)}
          >
            {t('hqOrganizations.inspectAction')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={t('common.edit')}
            onClick={() => {
              setEditingOrg(o);
              setFormModalOpen(true);
            }}
          >
            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={t('common.delete')}
            onClick={() => setDeletingOrg(o)}
          >
            <Trash2
              className="h-3.5 w-3.5 text-[var(--status-danger)]"
              aria-hidden="true"
            />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="w-full space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
            {page.title}
          </h1>
          {page.ragSummary && (
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
              {page.ragSummary}
            </p>
          )}
        </div>

        <Button
          variant="primary"
          leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
          onClick={() => {
            setEditingOrg(null);
            setFormModalOpen(true);
          }}
        >
          {t('hqOrganizations.createOrgBtn')}
        </Button>
      </header>

      <HqOrgKpiCards metrics={metrics} />

      <Card className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
          <Input
            label={t('common.search')}
            placeholder={t('hqOrganizations.searchPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select
            label={t('hqOrganizations.fieldOrgTypeLabel')}
            options={typeOptions}
            value={orgTypeFilter}
            onChange={(e) =>
              setOrgTypeFilter(e.target.value as OrgType | 'all')
            }
          />
          <Select
            label={t('common.status')}
            options={statusOptions}
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as OrgStatus | 'all')
            }
          />
          <CitySelect
            filterMode
            label={t('hqOrganizations.fieldCityLabel')}
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
          />
        </div>

        <DataStateBoundary
          loading={loading}
          error={error}
          isEmpty={orgs.length === 0}
          emptyTitle={t('hqOrganizations.emptyTitle')}
          emptyDescription={t('hqOrganizations.emptyDesc')}
          onRetry={() => void fetchOrganizations(false, null)}
        >
          <DataTable
            columns={columns}
            data={orgs}
            getRowKey={(o) => o.id}
            onRowClick={setInspectingOrg}
            hasMore={hasMore}
            isLoadingMore={loadingMore}
            onLoadMore={() => void fetchOrganizations(true, cursor)}
          />
        </DataStateBoundary>
      </Card>

      <OrgFormModal
        open={formModalOpen}
        onClose={() => setFormModalOpen(false)}
        organization={editingOrg}
        onSaved={handleRefreshAll}
      />

      <OrgDetailDrawer
        organization={inspectingOrg}
        onClose={() => setInspectingOrg(null)}
        onOrgUpdated={handleRefreshAll}
      />

      <ConfirmModal
        open={Boolean(deletingOrg)}
        onClose={() => setDeletingOrg(null)}
        onConfirm={() => void handleConfirmDelete()}
        title={t('hqOrganizations.deleteOrgTitle')}
        description={t('hqOrganizations.deleteOrgDesc')}
        tone="danger"
        isSubmitting={isMutating}
      />
    </div>
  );
}
