// FILE: src/pages/tutor/TutorStudentsRequestsView.tsx
import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  MessageSquare,
  Users,
  X,
} from 'lucide-react';
import { PreChatDrawer } from '@/pages/coach/requests/PreChatDrawer';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  DataTable,
  Modal,
  Select,
  Textarea,
  toast,
  type ColumnDef,
} from '@/components/ui';
import { callRespondToProviderLink } from '@/lib/services/functions-client.service';
import {
  privateTutorService,
  type TutorStudentPortfolioRow,
} from '@/lib/services/private-tutor.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { formatStatusLabel } from '@/lib/utils/display-labels';
import {
  CONTEXT_TYPES,
  LINK_ACCESS_STATUSES,
  type LinkAccessStatus,
} from '@/lib/types/constants';
import type { StudentProviderLinkDoc } from '@/lib/types/domains/identity';

export interface TutorStudentsRequestsViewProps {
  onNavigate: (routePath: string) => void;
}

type FilterStatus = LinkAccessStatus | 'all';

export function TutorStudentsRequestsView({
  onNavigate,
}: TutorStudentsRequestsViewProps) {
  const { t, formatDateTime, formatNumber } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const tutorUid = firebaseUser?.uid ?? profile?.uid ?? '';

  const [statusFilter, setStatusFilter] = useState<FilterStatus>('all');
  const [rows, setRows] = useState<TutorStudentPortfolioRow[]>([]);
  const [quotaLimit, setQuotaLimit] = useState(10);
  const [activeCount, setActiveCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [chatLink, setChatLink] = useState<StudentProviderLinkDoc | null>(null);
  const [rejectTarget, setRejectTarget] =
    useState<StudentProviderLinkDoc | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [isMutating, setIsMutating] = useState(false);

  const loadData = useCallback(async () => {
    if (!tutorUid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await privateTutorService.listTutorStudentsWithQuestionCounts(
        tutorUid,
        statusFilter,
        40
      );
      setRows(data.rows);
      setQuotaLimit(data.quotaLimit);
      setActiveCount(data.activeCount);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [tutorUid, statusFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleApprove = async (link: StudentProviderLinkDoc) => {
    setIsMutating(true);
    try {
      await callRespondToProviderLink({
        linkId: link.id,
        decision: 'approve',
      });
      toast.success(t('privateTutor.studentApprovedToast'));
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsMutating(false);
    }
  };

  const handleRejectConfirm = async () => {
    if (!rejectTarget) return;
    setIsMutating(true);
    try {
      await callRespondToProviderLink({
        linkId: rejectTarget.id,
        decision: 'reject',
        rejectionReason: rejectReason.trim(),
      });
      toast.success(t('privateTutor.studentRejectedToast'));
      setRejectTarget(null);
      setRejectReason('');
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsMutating(false);
    }
  };

  const columns: ColumnDef<TutorStudentPortfolioRow>[] = [
    {
      key: 'student',
      label: t('privateTutor.colStudent'),
      render: (row) => (
        <div>
          <div className="font-semibold text-[var(--text-primary)]">
            {row.studentName}
          </div>
          {row.link.requestMessage && (
            <div className="text-xs text-[var(--text-muted)] line-clamp-1">
              {row.link.requestMessage}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'context',
      label: t('privateTutor.colChannel'),
      render: (row) => (
        <Badge tone="neutral">
          {row.link.contextType === CONTEXT_TYPES.ORGANIZATION
            ? t('privateTutor.contextOrgBadge')
            : t('privateTutor.contextIndependentBadge')}
        </Badge>
      ),
    },
    {
      key: 'questions',
      label: t('privateTutor.colOpenQuestions'),
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
          {formatNumber(row.openQuestionsCount)}
        </span>
      ),
    },
    {
      key: 'status',
      label: t('privateTutor.colStatus'),
      render: (row) => (
        <Badge
          tone={
            row.link.accessStatus === LINK_ACCESS_STATUSES.ACTIVE
              ? 'success'
              : row.link.accessStatus === LINK_ACCESS_STATUSES.PENDING_APPROVAL
                ? 'warning'
                : 'neutral'
          }
        >
          {formatStatusLabel(row.link.accessStatus)}
        </Badge>
      ),
    },
    {
      key: 'updated',
      label: t('privateTutor.colUpdatedAt'),
      render: (row) => (
        <span className="text-xs text-[var(--text-muted)]">
          {row.link.updatedAt ? formatDateTime(row.link.updatedAt) : '-'}
        </span>
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setChatLink(row.link)}
            title={t('privateTutor.preChatCta')}
          >
            <MessageSquare className="h-3.5 w-3.5" />
          </Button>
          {row.link.accessStatus === LINK_ACCESS_STATUSES.PENDING_APPROVAL ? (
            <>
              <Button
                variant="primary"
                size="sm"
                disabled={isMutating}
                onClick={() => void handleApprove(row.link)}
              >
                <Check className="h-3.5 w-3.5 mr-1" />
                {t('common.approve')}
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={isMutating}
                onClick={() => {
                  setRejectReason('');
                  setRejectTarget(row.link);
                }}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onNavigate('/ogretmen/odev-takibi')}
            >
              {t('privateTutor.assignHomeworkShort')}
            </Button>
          )}
        </div>
      ),
    },
  ];

  const quotaPct =
    quotaLimit > 0 ? Math.min(100, Math.round((activeCount / quotaLimit) * 100)) : 0;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
            <Users className="h-5 w-5 text-[var(--accent-primary)]" />
            <span>{t('privateTutor.studentsTitle')}</span>
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {t('privateTutor.studentsSubtitle')}
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => onNavigate('/ogretmen/kazanc-takibi')}
        >
          {t('privateTutor.manageQuotaPlanCta')}
        </Button>
      </header>

      <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-medium text-[var(--text-muted)]">
            {t('privateTutor.quotaUsageBannerLabel')}
          </div>
          <div className="font-mono text-sm font-bold tabular-nums text-[var(--text-primary)]">
            {formatNumber(activeCount)} / {formatNumber(quotaLimit)} (%{quotaPct})
          </div>
          <progress
            value={quotaPct}
            max={100}
            className="h-1.5 w-56 overflow-hidden rounded-full accent-[var(--accent-primary)]"
          />
        </div>

        <Select
          label={t('privateTutor.filterStatusLabel')}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as FilterStatus)}
          options={[
            { value: 'all', label: t('common.all') },
            {
              value: LINK_ACCESS_STATUSES.PENDING_APPROVAL,
              label: t('coachRequests.filterPending'),
            },
            {
              value: LINK_ACCESS_STATUSES.ACTIVE,
              label: t('coachRequests.filterActive'),
            },
            {
              value: LINK_ACCESS_STATUSES.REJECTED,
              label: t('coachRequests.filterRejected'),
            },
          ]}
        />
      </Card>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={rows.length === 0}
        emptyTitle={t('privateTutor.emptyStudentsTitle')}
        emptyDescription={t('privateTutor.emptyStudentsDesc')}
        onRetry={() => void loadData()}
      >
        <DataTable
          data={rows}
          columns={columns}
          getRowKey={(row) => row.link.id}
        />
      </DataStateBoundary>

      <PreChatDrawer
        open={Boolean(chatLink)}
        onClose={() => setChatLink(null)}
        link={chatLink}
        coachUid={tutorUid}
      />

      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => {
          if (!isMutating) setRejectTarget(null);
        }}
        title={t('privateTutor.rejectModalTitle')}
        description={t('privateTutor.rejectModalDesc')}
      >
        <div className="space-y-4">
          <Textarea
            label={t('privateTutor.rejectReasonLabel')}
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={isMutating}
              onClick={() => setRejectTarget(null)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              size="sm"
              isSubmitting={isMutating}
              onClick={() => void handleRejectConfirm()}
            >
              {t('privateTutor.confirmRejectCta')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
