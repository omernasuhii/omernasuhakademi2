// FILE: src/pages/coach/CoachRequestsPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { UserPlus, Wallet } from 'lucide-react';
import {
  Button,
  Card,
  DataStateBoundary,
  DataTable,
  Select,
  toast,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  coachFinanceService,
  type CoachSystemWalletBundle,
} from '@/lib/services/coach-finance.service';
import { discoveryService } from '@/lib/services/discovery.service';
import { callRespondToProviderLink } from '@/lib/services/functions-client.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  LINK_ACCESS_STATUSES,
  PREPAID_TIER_CODES,
  type LinkAccessStatus,
  type PrepaidTierCode,
} from '@/lib/types/constants';
import type { ConversationDoc } from '@/lib/types/domains/engagement';
import type { StudentProviderLinkDoc } from '@/lib/types/domains/identity';
import { buildCoachRequestColumns } from './requests/coach-request-columns';
import { CoachRequestDecisionModals } from './requests/CoachRequestDecisionModals';
import { CoachRequestsKpiBar } from './requests/CoachRequestsKpiBar';
import { PreChatDrawer } from './requests/PreChatDrawer';

type StatusFilter = LinkAccessStatus | 'all';

export default function CoachRequestsPage({
  page,
  onNavigate,
}: PageComponentProps) {
  const { t, formatCurrency, formatDateTime } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const activeUid = firebaseUser?.uid ?? profile?.uid ?? 'demo-coach-01';

  const [statusFilter, setStatusFilter] = useState<StatusFilter>(
    LINK_ACCESS_STATUSES.PENDING_APPROVAL
  );
  const [requests, setRequests] = useState<StudentProviderLinkDoc[]>([]);
  const [cursor, setCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [convMap, setConvMap] = useState<Map<string, ConversationDoc>>(new Map());
  const [walletBundle, setWalletBundle] = useState<CoachSystemWalletBundle | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const [chatLink, setChatLink] = useState<StudentProviderLinkDoc | null>(null);
  const [approveTarget, setApproveTarget] =
    useState<StudentProviderLinkDoc | null>(null);
  const [approveTier, setApproveTier] = useState<PrepaidTierCode>(
    PREPAID_TIER_CODES.BRONZE
  );
  const [rejectTarget, setRejectTarget] = useState<StudentProviderLinkDoc | null>(
    null
  );
  const [rejectReason, setRejectReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadData = useCallback(
    async (filter: StatusFilter = statusFilter) => {
      setLoading(true);
      setError(null);
      try {
        const [reqRes, convs, wBundle] = await Promise.all([
          discoveryService.listCoachIncomingRequestsPaginated(activeUid, filter, 20),
          discoveryService.listCoachConversationsMap(activeUid),
          coachFinanceService.getCoachSystemWalletSummary(activeUid),
        ]);
        setRequests(reqRes.items);
        setCursor(reqRes.lastCursor);
        setHasMore(reqRes.hasMore);
        setConvMap(convs);
        setWalletBundle(wBundle);
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
      }
    },
    [activeUid, statusFilter]
  );

  useEffect(() => {
    void loadData(statusFilter);
  }, [loadData, statusFilter]);

  const handleLoadMore = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const next = await discoveryService.listCoachIncomingRequestsPaginated(
        activeUid,
        statusFilter,
        20,
        cursor
      );
      setRequests((prev) => [...prev, ...next.items]);
      setCursor(next.lastCursor);
      setHasMore(next.hasMore);
    } finally {
      setLoadingMore(false);
    }
  };

  const cashBalance = walletBundle?.wallet.cashBalance ?? 0;
  const bonusBalance = walletBundle?.wallet.bonusBalance ?? 0;
  const totalAvailable = cashBalance + bonusBalance;
  const tierPrices = walletBundle?.financialConfig.prepaidTiers ?? {
    bronze: 250,
    silver: 450,
    gold: 750,
  };
  const selectedFee =
    approveTarget?.billingModel === 'prepaid_28d_per_student'
      ? tierPrices[approveTier] ?? walletBundle?.financialConfig.coachPrepaid28dPerStudent ?? 250
      : 0;
  const insufficientBalance =
    Boolean(approveTarget) &&
    approveTarget?.billingModel === 'prepaid_28d_per_student' &&
    totalAvailable < selectedFee;

  const handleApproveConfirm = async () => {
    if (!approveTarget) return;
    setIsSubmitting(true);
    try {
      const res = await callRespondToProviderLink({
        linkId: approveTarget.id,
        decision: 'approve',
        tierCode: approveTier,
      });
      toast.success(
        t('coachRequests.approvedSuccessToast', {
          amount: formatCurrency(res.deductionAmount),
        })
      );
      setApproveTarget(null);
      await loadData(statusFilter);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRejectConfirm = async () => {
    if (!rejectTarget) return;
    setIsSubmitting(true);
    try {
      await callRespondToProviderLink({
        linkId: rejectTarget.id,
        decision: 'reject',
        rejectionReason: rejectReason.trim(),
      });
      toast.success(t('coachRequests.rejectedSuccessToast'));
      setRejectTarget(null);
      setRejectReason('');
      await loadData(statusFilter);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const pendingCount = useMemo(
    () =>
      requests.filter(
        (r) => r.accessStatus === LINK_ACCESS_STATUSES.PENDING_APPROVAL
      ).length,
    [requests]
  );

  const columns = useMemo(
    () =>
      buildCoachRequestColumns({
        activeUid,
        convMap,
        t,
        formatDateTime,
        onOpenChat: setChatLink,
        onOpenApprove: (row) => {
          setApproveTier(PREPAID_TIER_CODES.BRONZE);
          setApproveTarget(row);
        },
        onOpenReject: (row) => {
          setRejectReason('');
          setRejectTarget(row);
        },
        onOpenStudentWallet: (studentId) =>
          onNavigate(`/koc/ogrenciler/${studentId}/cuzdan`),
      }),
    [activeUid, convMap, t, formatDateTime, onNavigate]
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>{t(page.titleKey)}</span>
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {t('coachRequests.pageSubtitle')}
          </p>
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => onNavigate('/koc/cuzdan-kazanc')}
        >
          <Wallet className="h-4 w-4 mr-1.5" aria-hidden="true" />
          {t('coachRequests.goToWalletCta')}
        </Button>
      </header>

      <CoachRequestsKpiBar
        pendingCount={pendingCount}
        totalAvailable={totalAvailable}
        cashBalance={cashBalance}
        bonusBalance={bonusBalance}
        activationFee28d={
          walletBundle?.financialConfig.coachPrepaid28dPerStudent ?? 250
        }
      />

      <Card className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <Select
          label={t('coachRequests.filterStatusLabel')}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
          options={[
            {
              value: LINK_ACCESS_STATUSES.PENDING_APPROVAL,
              label: t('coachRequests.filterPending'),
            },
            { value: LINK_ACCESS_STATUSES.ACTIVE, label: t('coachRequests.filterActive') },
            {
              value: LINK_ACCESS_STATUSES.GRACE_PERIOD,
              label: t('coachRequests.filterGrace'),
            },
            {
              value: LINK_ACCESS_STATUSES.REJECTED,
              label: t('coachRequests.filterRejected'),
            },
            { value: 'all', label: t('coachRequests.filterAll') },
          ]}
        />
      </Card>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={requests.length === 0}
        emptyTitle={t('coachRequests.emptyTitle')}
        emptyDescription={t('coachRequests.emptyDesc')}
        onRetry={() => void loadData(statusFilter)}
      >
        <DataTable
          data={requests}
          columns={columns}
          getRowKey={(row) => row.id}
        />
        {hasMore && (
          <div className="mt-4 flex justify-center">
            <Button
              variant="outline"
              size="sm"
              isSubmitting={loadingMore}
              onClick={() => void handleLoadMore()}
            >
              {t('coachRequests.loadMoreCta')}
            </Button>
          </div>
        )}
      </DataStateBoundary>

      <PreChatDrawer
        open={Boolean(chatLink)}
        onClose={() => setChatLink(null)}
        link={chatLink}
        coachUid={activeUid}
      />

      <CoachRequestDecisionModals
        approveTarget={approveTarget}
        onCloseApprove={() => setApproveTarget(null)}
        approveTier={approveTier}
        onApproveTierChange={setApproveTier}
        tierPrices={tierPrices}
        totalAvailable={totalAvailable}
        selectedFee={selectedFee}
        insufficientBalance={insufficientBalance}
        isSubmitting={isSubmitting}
        onConfirmApprove={() => void handleApproveConfirm()}
        onGoToWallet={() => {
          setApproveTarget(null);
          onNavigate('/koc/cuzdan-kazanc');
        }}
        rejectTarget={rejectTarget}
        onCloseReject={() => setRejectTarget(null)}
        rejectReason={rejectReason}
        onRejectReasonChange={setRejectReason}
        onConfirmReject={() => void handleRejectConfirm()}
      />
    </div>
  );
}
