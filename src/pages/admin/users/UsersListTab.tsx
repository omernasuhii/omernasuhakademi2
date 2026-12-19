// FILE: src/pages/admin/users/UsersListTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Eye, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  CitySelect,
  type ColumnDef,
  ConfirmModal,
  DataStateBoundary,
  DataTable,
  Input,
  Select,
  Switch,
  toast,
} from '@/components/ui';
import { AppError, usersAdminService } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { UserStatus } from '@/lib/types/constants';
import type { OrganizationDoc, UserDoc } from '@/lib/types/domains/identity';
import { getUserStatusOptions, getUserStatusTone } from './users-ui-helpers';

export interface UsersListTabProps {
  organizations: readonly OrganizationDoc[];
  onInspectUser: (user: UserDoc) => void;
  onDataChanged: () => Promise<void>;
  refreshNonce: number;
}

export function UsersListTab({
  organizations,
  onInspectUser,
  onDataChanged,
  refreshNonce,
}: UsersListTabProps) {
  const { t } = useI18nStore();
  const [search, setSearch] = useState('');
  const [city, setCity] = useState('');
  const [statusFilter, setStatusFilter] = useState<UserStatus | 'all'>('all');
  const [isDemoFilter, setIsDemoFilter] = useState<'all' | 'demo' | 'standard'>(
    'all'
  );
  const [includeDeleted, setIncludeDeleted] = useState(false);

  const [users, setUsers] = useState<UserDoc[]>([]);
  const [cursor, setCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [pendingDeleteUser, setPendingDeleteUser] = useState<UserDoc | null>(
    null
  );
  const [pendingRestoreUser, setPendingRestoreUser] = useState<UserDoc | null>(
    null
  );
  const [isMutating, setIsMutating] = useState(false);

  const orgMap = useMemo(
    () => new Map(organizations.map((org) => [org.id, org.name])),
    [organizations]
  );

  const fetchUsers = useCallback(
    async (append = false, nextCursor: QueryDocumentSnapshot<DocumentData> | null = null) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await usersAdminService.listUsersPaginated({
          search,
          city,
          status: statusFilter,
          isDemo: isDemoFilter,
          includeDeleted,
          cursor: nextCursor,
          limit: 25,
        });
        setUsers((prev) => (append ? [...prev, ...res.items] : res.items));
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
    [search, city, statusFilter, isDemoFilter, includeDeleted, t]
  );

  useEffect(() => {
    void fetchUsers(false, null);
  }, [fetchUsers, refreshNonce]);

  const handleConfirmDelete = async () => {
    if (!pendingDeleteUser || isMutating) return;
    setIsMutating(true);
    try {
      await usersAdminService.softDeleteUser(pendingDeleteUser.uid);
      toast.success(t('adminUsers.userSoftDeletedToast'));
      setPendingDeleteUser(null);
      await fetchUsers(false, null);
      await onDataChanged();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestoreUser || isMutating) return;
    setIsMutating(true);
    try {
      await usersAdminService.restoreUser(pendingRestoreUser.uid);
      toast.success(t('adminUsers.userRestoredToast'));
      setPendingRestoreUser(null);
      await fetchUsers(false, null);
      await onDataChanged();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsMutating(false);
    }
  };

  const statusOptions = useMemo(() => getUserStatusOptions(t, true), [t]);
  const demoOptions = useMemo(
    () => [
      { value: 'all', label: t('adminUsers.filterAllAccountTypes') },
      { value: 'standard', label: t('adminUsers.filterStandardAccounts') },
      { value: 'demo', label: t('adminUsers.filterDemoAccounts') },
    ],
    [t]
  );

  const columns: ColumnDef<UserDoc>[] = [
    {
      key: 'fullName',
      label: t('adminUsers.colUser'),
      sortable: true,
      sortValue: (u) => `${u.firstName} ${u.lastName}`,
      render: (u) => (
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${
                u.isOnline
                  ? 'bg-[var(--status-success)]'
                  : 'bg-[var(--border-strong)]'
              }`}
              aria-hidden="true"
            />
            <span className="font-medium text-[var(--text-primary)] truncate">
              {u.firstName} {u.lastName}
            </span>
            {u.isDemo && (
              <Badge tone="warning" size="sm">
                DEMO
              </Badge>
            )}
            {u.isDeleted && (
              <Badge tone="danger" size="sm">
                {t('adminUsers.deletedBadge')}
              </Badge>
            )}
          </div>
          <div className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate">
            {u.email} • @{u.username}
          </div>
        </div>
      ),
    },
    {
      key: 'city',
      label: t('adminUsers.colCity'),
      render: (u) => (
        <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          {u.city}
          {u.district ? ` / ${u.district}` : ''}
        </span>
      ),
    },
    {
      key: 'status',
      label: t('common.status'),
      render: (u) => (
        <Badge tone={getUserStatusTone(u.status)} size="sm">
          {u.status}
        </Badge>
      ),
    },
    {
      key: 'bindings',
      label: t('adminUsers.colActiveBindings'),
      render: (u) => (
        <div className="flex flex-wrap gap-1">
          {u.activeCourseOrgId && (
            <Badge tone="info" size="sm">
              {orgMap.get(u.activeCourseOrgId) ?? u.activeCourseOrgId}
            </Badge>
          )}
          {u.activeCoachId && (
            <Badge tone="accent" size="sm">
              {t('adminUsers.hasActiveCoach')}
            </Badge>
          )}
          {!u.activeCourseOrgId && !u.activeCoachId && (
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              —
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (u) => (
        <div
          className="inline-flex items-center gap-1"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => onInspectUser(u)}
          >
            {t('adminUsers.inspectAction')}
          </Button>
          {u.isDeleted ? (
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('common.restore')}
              onClick={() => setPendingRestoreUser(u)}
            >
              <RotateCcw
                className="h-3.5 w-3.5 text-[var(--status-success)]"
                aria-hidden="true"
              />
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('common.delete')}
              onClick={() => setPendingDeleteUser(u)}
            >
              <Trash2
                className="h-3.5 w-3.5 text-[var(--status-danger)]"
                aria-hidden="true"
              />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
        <Input
          label={t('common.search')}
          placeholder={t('adminUsers.searchUsersPlaceholder')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <CitySelect
          filterMode
          label={t('adminUsers.fieldCityLabel')}
          value={city}
          onChange={(e) => setCity(e.target.value)}
        />
        <Select
          label={t('common.status')}
          options={statusOptions}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as UserStatus | 'all')}
        />
        <Select
          label={t('adminUsers.accountTypeLabel')}
          options={demoOptions}
          value={isDemoFilter}
          onChange={(e) =>
            setIsDemoFilter(e.target.value as 'all' | 'demo' | 'standard')
          }
        />
        <div className="flex items-center justify-between gap-2 pb-1">
          <Switch
            label={t('adminUsers.includeDeletedLabel')}
            checked={includeDeleted}
            onChange={setIncludeDeleted}
          />
          <Button
            size="sm"
            variant="outline"
            onClick={() => void fetchUsers(false, null)}
            aria-label={t('common.refresh')}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={users.length === 0}
        emptyTitle={t('adminUsers.emptyUsersTitle')}
        emptyDescription={t('adminUsers.emptyUsersDesc')}
        onRetry={() => void fetchUsers(false, null)}
      >
        <DataTable
          columns={columns}
          data={users}
          getRowKey={(u) => u.uid}
          onRowClick={onInspectUser}
          hasMore={hasMore}
          isLoadingMore={loadingMore}
          onLoadMore={() => void fetchUsers(true, cursor)}
        />
      </DataStateBoundary>

      <ConfirmModal
        open={Boolean(pendingDeleteUser)}
        onClose={() => setPendingDeleteUser(null)}
        onConfirm={() => void handleConfirmDelete()}
        title={t('adminUsers.softDeleteUserTitle')}
        description={t('adminUsers.softDeleteUserDesc')}
        tone="danger"
        isSubmitting={isMutating}
      />

      <ConfirmModal
        open={Boolean(pendingRestoreUser)}
        onClose={() => setPendingRestoreUser(null)}
        onConfirm={() => void handleConfirmRestore()}
        title={t('adminUsers.restoreUserTitle')}
        description={t('adminUsers.restoreUserDesc')}
        tone="primary"
        isSubmitting={isMutating}
      />
    </div>
  );
}
