// FILE: src/pages/parent/communication/ParentMeetingBookingPanel.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarPlus,
  ExternalLink,
  MapPin,
  UserCheck,
  Video,
  XCircle,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  DataStateBoundary,
  DataTable,
  EmptyState,
  Select,
  type ColumnDef,
} from '@/components/ui';
import type { AppointmentStatus } from '@/lib/services/appointments.service';
import {
  parentCommunicationService,
  type ChildActiveCoachSummary,
} from '@/lib/services/parent-communication.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { toastStore } from '@/lib/stores/toast.store';
import type { AppointmentDoc } from '@/lib/types/domains/engagement';
import type { FamilyLinkDoc } from '@/lib/types/domains/identity';
import type { PaginatedResult } from '@/lib/types/primitives';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { ParentMeetingRequestModal } from './ParentMeetingRequestModal';

export interface ParentMeetingBookingPanelProps {
  familyLink: FamilyLinkDoc;
  studentName: string;
  coachSummary: ChildActiveCoachSummary | null;
}

function getStatusBadgeTone(
  status: string
): 'warning' | 'success' | 'info' | 'danger' | 'neutral' {
  switch (status) {
    case 'pending':
      return 'warning';
    case 'confirmed':
      return 'success';
    case 'completed':
      return 'info';
    case 'cancelled':
    case 'no_show':
      return 'danger';
    default:
      return 'neutral';
  }
}

export const ParentMeetingBookingPanel: React.FC<
  ParentMeetingBookingPanelProps
> = ({ familyLink, studentName, coachSummary }) => {
  const { t } = useI18nStore();

  const [statusFilter, setStatusFilter] = useState<AppointmentStatus | 'all'>(
    'all'
  );
  const [page, setPage] = useState<PaginatedResult<
    AppointmentDoc,
    QueryDocumentSnapshot<DocumentData>
  > | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<unknown>(null);

  const [requestModalOpen, setRequestModalOpen] = useState<boolean>(false);
  const [cancelTarget, setCancelTarget] = useState<AppointmentDoc | null>(null);
  const [cancelling, setCancelling] = useState<boolean>(false);

  const loadAppointments = useCallback(async () => {
    if (!coachSummary) {
      setPage(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data =
        await parentCommunicationService.listParentCoachAppointmentsPaginated(
          familyLink,
          coachSummary.coachId,
          { status: statusFilter, limit: 25 }
        );
      setPage(data);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [familyLink, coachSummary, statusFilter]);

  useEffect(() => {
    void loadAppointments();
  }, [loadAppointments]);

  const handleLoadMore = async (): Promise<void> => {
    if (!coachSummary || !page?.lastCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const next =
        await parentCommunicationService.listParentCoachAppointmentsPaginated(
          familyLink,
          coachSummary.coachId,
          {
            status: statusFilter,
            cursor: page.lastCursor,
            limit: 25,
          }
        );
      setPage((prev) =>
        prev
          ? {
              ...next,
              items: [...prev.items, ...next.items],
            }
          : next
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const handleConfirmCancel = async (): Promise<void> => {
    if (!cancelTarget || cancelling) return;
    setCancelling(true);
    try {
      await parentCommunicationService.cancelParentMeetingAppointment(
        familyLink,
        cancelTarget,
        t('parentCommunication.cancelledByParentReason')
      );
      toastStore.success(t('parentCommunication.meetingCancelSuccess'));
      setCancelTarget(null);
      await loadAppointments();
    } catch (err) {
      toastStore.error(
        err instanceof Error
          ? err.message
          : t('parentCommunication.meetingCancelError')
      );
    } finally {
      setCancelling(false);
    }
  };

  const serviceTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const svc of coachSummary?.services ?? []) {
      map.set(svc.id, svc.title);
    }
    return map;
  }, [coachSummary?.services]);

  const columns = useMemo<ColumnDef<AppointmentDoc>[]>(
    () => [
      {
        key: 'datetime',
        label: t('parentCommunication.colDateTime'),
        render: (row) => (
          <div className="space-y-0.5">
            <p className="font-mono text-[length:var(--text-xs)] font-semibold tabular-nums text-[var(--text-primary)]">
              {row.appointmentDate}
            </p>
            <p className="font-mono text-[length:var(--text-xs)] tabular-nums text-[var(--text-muted)]">
              {row.startTime} – {row.endTime}
            </p>
          </div>
        ),
      },
      {
        key: 'service',
        label: t('parentCommunication.colService'),
        render: (row) => (
          <div className="space-y-0.5">
            <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
              {serviceTitleMap.get(row.serviceId) ??
                t('parentCommunication.defaultMeetingServiceLabel')}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {row.requesterId === familyLink.parentUserId
                ? t('parentCommunication.requestedByParentTag')
                : t('parentCommunication.studentOrCoachSessionTag')}
            </p>
          </div>
        ),
      },
      {
        key: 'mode',
        label: t('parentCommunication.colMode'),
        render: (row) => (
          <Badge tone={row.isOnline ? 'info' : 'neutral'}>
            <span className="inline-flex items-center gap-1">
              {row.isOnline ? (
                <Video className="h-3 w-3" aria-hidden="true" />
              ) : (
                <MapPin className="h-3 w-3" aria-hidden="true" />
              )}
              {row.isOnline
                ? t('parentCommunication.modeOnline')
                : t('parentCommunication.modeInPerson')}
            </span>
          </Badge>
        ),
      },
      {
        key: 'status',
        label: t('parentCommunication.colStatus'),
        render: (row) => (
          <Badge tone={getStatusBadgeTone(row.status)} dot>
            {t(`parentCommunication.status_${row.status}`)}
          </Badge>
        ),
      },
      {
        key: 'actions',
        label: t('parentCommunication.colActions'),
        align: 'right',
        render: (row) => {
          const canJoin =
            row.isOnline &&
            Boolean(row.meetingUrl) &&
            row.status === 'confirmed';
          const canCancel =
            row.requesterId === familyLink.parentUserId &&
            (row.status === 'pending' || row.status === 'confirmed');
          return (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {canJoin && row.meetingUrl && (
                <a
                  href={row.meetingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] text-[var(--text-on-accent)] text-[length:var(--text-xs)] font-medium hover:bg-[var(--accent-primary-hover)] transition-colors"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('parentCommunication.joinMeetingCta')}</span>
                </a>
              )}
              {canCancel && (
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<XCircle className="h-3.5 w-3.5" aria-hidden="true" />}
                  onClick={() => setCancelTarget(row)}
                >
                  {t('parentCommunication.cancelMeetingCta')}
                </Button>
              )}
            </div>
          );
        },
      },
    ],
    [familyLink.parentUserId, serviceTitleMap, t]
  );

  if (!coachSummary) {
    return (
      <Card className="p-6">
        <EmptyState
          icon={<UserCheck className="h-6 w-6" aria-hidden="true" />}
          title={t('parentCommunication.noActiveCoachTitle')}
          description={t('parentCommunication.noActiveCoachDesc', {
            studentName,
          })}
        />
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
              {t('parentCommunication.meetingsTableTitle')}
            </h3>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              {t('parentCommunication.meetingsTableSubtitle', {
                coachName: coachSummary.fullName,
              })}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="w-44">
              <Select
                aria-label={t('parentCommunication.filterStatusAria')}
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as AppointmentStatus | 'all')
                }
                options={[
                  {
                    value: 'all',
                    label: t('parentCommunication.filterStatusAll'),
                  },
                  {
                    value: 'pending',
                    label: t('parentCommunication.status_pending'),
                  },
                  {
                    value: 'confirmed',
                    label: t('parentCommunication.status_confirmed'),
                  },
                  {
                    value: 'completed',
                    label: t('parentCommunication.status_completed'),
                  },
                  {
                    value: 'cancelled',
                    label: t('parentCommunication.status_cancelled'),
                  },
                ]}
              />
            </div>

            <Button
              variant="primary"
              size="sm"
              disabled={!coachSummary.canCommunicate}
              leftIcon={<CalendarPlus className="h-4 w-4" aria-hidden="true" />}
              onClick={() => setRequestModalOpen(true)}
            >
              {t('parentCommunication.requestMeetingCta')}
            </Button>
          </div>
        </div>

        <DataStateBoundary
          loading={loading}
          error={error}
          isEmpty={false}
          onRetry={() => void loadAppointments()}
        >
          {page && (
            <DataTable
              columns={columns}
              data={page.items}
              getRowKey={(row) => row.id}
              ariaLabel={t('parentCommunication.meetingsTableAria')}
              emptyTitle={t('parentCommunication.emptyMeetingsTitle')}
              emptyDescription={t('parentCommunication.emptyMeetingsDesc')}
              hasMore={page.hasMore}
              isLoadingMore={loadingMore}
              onLoadMore={() => void handleLoadMore()}
            />
          )}
        </DataStateBoundary>
      </Card>

      <ParentMeetingRequestModal
        open={requestModalOpen}
        onClose={() => setRequestModalOpen(false)}
        familyLink={familyLink}
        coachSummary={coachSummary}
        onCreated={loadAppointments}
      />

      <ConfirmModal
        open={cancelTarget !== null}
        onClose={() => setCancelTarget(null)}
        onConfirm={handleConfirmCancel}
        title={t('parentCommunication.cancelConfirmTitle')}
        description={t('parentCommunication.cancelConfirmDesc', {
          date: cancelTarget?.appointmentDate ?? '',
          time: cancelTarget
            ? `${cancelTarget.startTime}–${cancelTarget.endTime}`
            : '',
        })}
        confirmLabel={t('parentCommunication.cancelConfirmAction')}
        tone="danger"
        isSubmitting={cancelling}
      />
    </div>
  );
};
