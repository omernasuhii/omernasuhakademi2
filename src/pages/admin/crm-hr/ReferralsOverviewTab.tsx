// FILE: src/pages/admin/crm-hr/ReferralsOverviewTab.tsx
import { useCallback, useEffect, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { RefreshCw } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  DataTable,
  Select,
  toast,
  type BadgeTone,
  type ColumnDef,
} from '@/components/ui';
import { crmHrService } from '@/lib/services/crm-hr.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { ReferralDoc } from '@/lib/types/domains/commerce';

function referralTone(status: string): BadgeTone {
  switch (status) {
    case 'rewarded':
      return 'success';
    case 'qualified':
      return 'info';
    case 'rejected':
      return 'danger';
    case 'pending':
    default:
      return 'warning';
  }
}

export function ReferralsOverviewTab() {
  const { t, formatCurrency, formatDateTime } = useI18nStore();

  const [statusFilter, setStatusFilter] = useState('all');
  const [items, setItems] = useState<ReferralDoc[]>([]);
  const [cursor, setCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const loadReferrals = useCallback(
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
        const res = await crmHrService.listReferralsPaginated({
          status: statusFilter,
          limit: 25,
          cursor: nextCursor,
        });
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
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
    [statusFilter, t]
  );

  useEffect(() => {
    void loadReferrals(false, null);
  }, [loadReferrals]);

  const statusOptions = [
    { value: 'all', label: t('common.all') },
    { value: 'pending', label: t('adminCrm.refStatusPending') },
    { value: 'qualified', label: t('adminCrm.refStatusQualified') },
    { value: 'rewarded', label: t('adminCrm.refStatusRewarded') },
    { value: 'rejected', label: t('adminCrm.refStatusRejected') },
  ];

  const columns: ColumnDef<ReferralDoc>[] = [
    {
      key: 'code',
      label: t('adminCrm.colReferralCode'),
      render: (row) => (
        <span className="font-mono text-[length:var(--text-sm)] font-semibold text-[var(--accent-primary)]">
          {row.referralCode}
        </span>
      ),
    },
    {
      key: 'participants',
      label: t('adminCrm.colReferralUsers'),
      render: (row) => (
        <div className="min-w-0 text-[length:var(--text-xs)]">
          <p className="text-[var(--text-primary)] truncate">
            {t('adminCrm.referrerPrefix')}: {row.referrerUserId}
          </p>
          <p className="text-[var(--text-muted)] truncate">
            {t('adminCrm.refereePrefix')}: {row.refereeUserId}
          </p>
        </div>
      ),
    },
    {
      key: 'reward',
      label: t('adminCrm.colRewardAmount'),
      align: 'right',
      render: (row) => (
        <span className="font-semibold tabular-nums text-[var(--text-primary)]">
          {formatCurrency(row.rewardAmount ?? 0)}
        </span>
      ),
    },
    {
      key: 'status',
      label: t('adminCrm.colStage'),
      render: (row) => (
        <Badge tone={referralTone(row.status)}>{row.status}</Badge>
      ),
    },
    {
      key: 'createdAt',
      label: t('adminCrm.colDate'),
      render: (row) => (
        <span className="text-[length:var(--text-xs)] text-[var(--text-muted)] whitespace-nowrap">
          {formatDateTime(row.createdAt)}
        </span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Card padding="md">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="w-full sm:w-64">
            <Select
              id="crm-ref-status"
              label={t('adminCrm.colStage')}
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
            onClick={() => void loadReferrals(false, null)}
          >
            {t('common.refresh')}
          </Button>
        </div>
      </Card>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={!loading && !error && items.length === 0}
        onRetry={() => void loadReferrals(false, null)}
        emptyTitle={t('adminCrm.emptyReferralsTitle')}
        emptyDescription={t('adminCrm.emptyReferralsDesc')}
      >
        <DataTable
          columns={columns}
          data={items}
          getRowKey={(row) => row.id}
          hasMore={hasMore}
          isLoadingMore={loadingMore}
          onLoadMore={() => void loadReferrals(true, cursor)}
          ariaLabel={t('adminCrm.tabReferrals')}
        />
      </DataStateBoundary>
    </div>
  );
}
