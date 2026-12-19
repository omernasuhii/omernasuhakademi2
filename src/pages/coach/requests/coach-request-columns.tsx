// FILE: src/pages/coach/requests/coach-request-columns.tsx
import { CheckCircle2, MessageSquare, XCircle } from 'lucide-react';
import { Badge, Button, type ColumnDef } from '@/components/ui';
import { LINK_ACCESS_STATUSES } from '@/lib/types/constants';
import type { ConversationDoc } from '@/lib/types/domains/engagement';
import type { StudentProviderLinkDoc } from '@/lib/types/domains/identity';
import type { FirestoreTimestamp } from '@/lib/types/primitives';

export interface BuildCoachRequestColumnsParams {
  activeUid: string;
  convMap: Map<string, ConversationDoc>;
  t: (key: string, params?: Record<string, string | number>) => string;
  formatDateTime: (value: FirestoreTimestamp | Date | number | string | null | undefined) => string;
  onOpenChat: (row: StudentProviderLinkDoc) => void;
  onOpenApprove: (row: StudentProviderLinkDoc) => void;
  onOpenReject: (row: StudentProviderLinkDoc) => void;
  onOpenStudentWallet: (studentId: string) => void;
}

export function buildCoachRequestColumns({
  activeUid,
  convMap,
  t,
  formatDateTime,
  onOpenChat,
  onOpenApprove,
  onOpenReject,
  onOpenStudentWallet,
}: BuildCoachRequestColumnsParams): ColumnDef<StudentProviderLinkDoc>[] {
  return [
    {
      key: 'studentSnapshot',
      label: t('coachRequests.colStudent'),
      render: (row) => (
        <div>
          <div className="font-semibold text-[var(--text-primary)]">
            {row.studentSnapshot?.fullName || row.studentId}
          </div>
          <div className="text-xs text-[var(--text-muted)]">
            {row.studentSnapshot?.city || '-'} · {row.providerRole} ·{' '}
            {row.contextType}
          </div>
        </div>
      ),
    },
    {
      key: 'requestMessage',
      label: t('coachRequests.colMessage'),
      render: (row) => (
        <div className="max-w-xs text-xs text-[var(--text-secondary)] line-clamp-2">
          {row.requestMessage || t('coachRequests.noRequestMessage')}
        </div>
      ),
    },
    {
      key: 'accessStatus',
      label: t('coachRequests.colStatus'),
      render: (row) => {
        const tone =
          row.accessStatus === LINK_ACCESS_STATUSES.ACTIVE
            ? 'success'
            : row.accessStatus === LINK_ACCESS_STATUSES.PENDING_APPROVAL
              ? 'warning'
              : row.accessStatus === LINK_ACCESS_STATUSES.REJECTED
                ? 'danger'
                : 'neutral';
        return <Badge tone={tone}>{row.accessStatus}</Badge>;
      },
    },
    {
      key: 'updatedAt',
      label: t('coachRequests.colDate'),
      render: (row) => (
        <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
          {formatDateTime(row.updatedAt)}
        </span>
      ),
    },
    {
      key: 'actions',
      label: t('coachRequests.colActions'),
      align: 'right',
      render: (row) => {
        const conv = convMap.get(`discovery_${row.id}`);
        const unread = conv?.unreadCounts?.[activeUid] ?? 0;
        const isPending =
          row.accessStatus === LINK_ACCESS_STATUSES.PENDING_APPROVAL;

        return (
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => onOpenChat(row)}
            >
              <MessageSquare className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
              {t('coachRequests.preChatCta')}
              {unread > 0 ? ` (${unread})` : ''}
            </Button>

            {isPending && (
              <>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => onOpenApprove(row)}
                >
                  <CheckCircle2 className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                  {t('coachRequests.approve28dCta')}
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => onOpenReject(row)}
                >
                  <XCircle className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                  {t('coachRequests.rejectCta')}
                </Button>
              </>
            )}

            {row.accessStatus === LINK_ACCESS_STATUSES.ACTIVE && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onOpenStudentWallet(row.studentId)}
              >
                {t('coachRequests.openStudentWalletCta')}
              </Button>
            )}
          </div>
        );
      },
    },
  ];
}
