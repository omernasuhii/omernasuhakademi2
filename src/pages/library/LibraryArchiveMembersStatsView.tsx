// FILE: src/pages/library/LibraryArchiveMembersStatsView.tsx
import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  BarChart3,
  ExternalLink,
  FileText,
  Users,
} from 'lucide-react';
import {
  Badge,
  Card,
  DataStateBoundary,
  DataTable,
  type ColumnDef,
} from '@/components/ui';
import { useLibraryContext } from '@/components/library/LibraryContextGuard';
import {
  libraryAdminService,
  type LibraryOverviewBundle,
} from '@/lib/services/library-admin.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { MembershipDoc } from '@/lib/types/domains/identity';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';

export type LibraryArchiveMembersStatsMode =
  | 'members'
  | 'digital_archive'
  | 'past_exams'
  | 'stats';

export interface LibraryArchiveMembersStatsViewProps {
  mode: LibraryArchiveMembersStatsMode;
}

export const LibraryArchiveMembersStatsView: React.FC<
  LibraryArchiveMembersStatsViewProps
> = ({ mode }) => {
  const { t } = useI18nStore();
  const { orgId } = useLibraryContext();

  const [members, setMembers] = useState<MembershipDoc[]>([]);
  const [resources, setResources] = useState<ResourceCatalogDoc[]>([]);
  const [overview, setOverview] = useState<LibraryOverviewBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<unknown>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (mode === 'members') {
        const page = await libraryAdminService.listLibraryMembersPaginated(orgId);
        setMembers(page.items);
      } else if (mode === 'digital_archive') {
        const list = await libraryAdminService.listCatalogResources('ebook_pdf');
        setResources(list);
      } else if (mode === 'past_exams') {
        const list = await libraryAdminService.listCatalogResources('past_exam');
        setResources(list);
      } else {
        const bundle = await libraryAdminService.getLibraryOverviewBundle(orgId);
        setOverview(bundle);
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [mode, orgId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const memberColumns: ColumnDef<MembershipDoc>[] = [
    {
      key: 'name',
      label: t('libraryAdmin.members.colMember'),
      render: (row) => (
        <div>
          <div className="font-medium text-[var(--text-primary)]">
            {row.userSnapshot?.fullName || row.userId}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            {row.userSnapshot?.email || row.userId}
          </div>
        </div>
      ),
    },
    {
      key: 'role',
      label: t('libraryAdmin.members.colRole'),
      render: (row) => <Badge tone="info">{row.roleId}</Badge>,
    },
    {
      key: 'status',
      label: t('common.status'),
      render: (row) => (
        <Badge tone={row.status === 'active' ? 'success' : 'warning'}>
          {row.status}
        </Badge>
      ),
    },
  ];

  const archiveColumns: ColumnDef<ResourceCatalogDoc>[] = [
    {
      key: 'title',
      label: t('libraryAdmin.borrows.colBookTitle'),
      render: (row) => (
        <div className="flex items-center gap-2">
          {mode === 'past_exams' ? (
            <Archive className="h-4 w-4 text-[var(--accent-primary)]" />
          ) : (
            <FileText className="h-4 w-4 text-[var(--accent-primary)]" />
          )}
          <span className="font-medium text-[var(--text-primary)]">
            {row.title}
          </span>
        </div>
      ),
    },
    {
      key: 'level',
      label: t('libraryAdmin.borrows.colType'),
      render: (row) => <Badge tone="neutral">{row.levelId || row.resourceType}</Badge>,
    },
    {
      key: 'file',
      label: t('common.actions'),
      align: 'right',
      render: (row) =>
        row.digitalFileUrl ? (
          <a
            href={row.digitalFileUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline"
          >
            {t('libraryAdmin.archive.openPdfCta')}
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">—</span>
        ),
    },
  ];

  return (
    <DataStateBoundary
      loading={loading}
      error={error}
      isEmpty={false}
      onRetry={() => void loadData()}
    >
      {mode === 'members' && (
        <DataTable
          columns={memberColumns}
          data={members}
          getRowKey={(row) => row.id}
          emptyTitle={t('libraryAdmin.members.emptyTitle')}
          emptyDescription={t('libraryAdmin.members.emptyDesc')}
        />
      )}

      {(mode === 'digital_archive' || mode === 'past_exams') && (
        <DataTable
          columns={archiveColumns}
          data={resources}
          getRowKey={(row) => row.id}
          emptyTitle={t('libraryAdmin.archive.emptyTitle')}
          emptyDescription={t('libraryAdmin.archive.emptyDesc')}
        />
      )}

      {mode === 'stats' && overview && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>{t('libraryAdmin.overview.kpiOccupancyRate')}</span>
              <BarChart3 className="h-4 w-4 text-[var(--accent-primary)]" />
            </div>
            <div className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
              %{overview.metrics.occupancyPercent}
            </div>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {overview.metrics.occupied} / {overview.metrics.totalActive}{' '}
              {t('libraryAdmin.map.deskUnit')}
            </p>
          </Card>

          <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>{t('libraryAdmin.overview.kpiTodayReservations')}</span>
              <Users className="h-4 w-4 text-[var(--status-success)]" />
            </div>
            <div className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
              {overview.todayReservations.length}
            </div>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {t('libraryAdmin.overview.kpiTodayBreakdown', {
                checkedIn: overview.todayCheckedInCount,
                confirmed: overview.todayConfirmedCount,
                noShow: overview.todayNoShowCount,
              })}
            </p>
          </Card>

          <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>{t('libraryAdmin.overview.kpiActiveBorrows')}</span>
              <Archive className="h-4 w-4 text-[var(--status-warning)]" />
            </div>
            <div className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
              {overview.activeBorrowsCount}
            </div>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {t('libraryAdmin.overview.kpiOverdueSub', {
                count: overview.overdueBorrowsCount,
              })}
            </p>
          </Card>
        </div>
      )}
    </DataStateBoundary>
  );
};
