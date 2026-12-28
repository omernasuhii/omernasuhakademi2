// FILE: src/pages/library/LibraryReservationsOpsView.tsx
import React, { useCallback, useEffect, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  CheckCircle2,
  LogOut,
  Plus,
  Search,
  UserX,
  XCircle,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  DataStateBoundary,
  DataTable,
  Input,
  Modal,
  UserSelectField,
  type ColumnDef,
} from '@/components/ui';
import { useUserNamesMap } from '@/lib/hooks/useUserNamesMap';
import { useLibraryContext } from '@/components/library/LibraryContextGuard';
import {
  callCancelLibraryDeskReservation,
  callCreateLibraryDeskReservation,
  callUpdateLibraryReservationStatus,
  type LibraryReservationTargetStatus,
} from '@/lib/services/functions-client.service';
import { libraryAdminService } from '@/lib/services/library-admin.service';
import { resolveUserLabel } from '@/lib/services/user-directory.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { toast } from '@/lib/stores/toast.store';
import type {
  LibraryReservationDoc,
  LibrarySeatDoc,
} from '@/lib/types/domains/library';
import { getTodayIsoDate } from '@/lib/utils/library-layout';

function getReservationStatusBadge(
  status: string,
  t: (k: string) => string
): { label: string; tone: 'info' | 'success' | 'neutral' | 'warning' | 'danger' } {
  switch (status) {
    case 'confirmed':
      return { label: t('libraryAdmin.reservations.statusConfirmed'), tone: 'info' };
    case 'checked_in':
      return { label: t('libraryAdmin.reservations.statusCheckedIn'), tone: 'success' };
    case 'completed':
      return { label: t('libraryAdmin.reservations.statusCompleted'), tone: 'neutral' };
    case 'no_show':
      return { label: t('libraryAdmin.reservations.statusNoShow'), tone: 'warning' };
    case 'cancelled':
      return { label: t('libraryAdmin.reservations.statusCancelled'), tone: 'danger' };
    default:
      return { label: status, tone: 'neutral' };
  }
}

export const LibraryReservationsOpsView: React.FC = () => {
  const { t } = useI18nStore();
  const { orgId, refreshOrganization } = useLibraryContext();

  const [dateFilter, setDateFilter] = useState<string>(getTodayIsoDate());
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [items, setItems] = useState<LibraryReservationDoc[]>([]);
  const [desks, setDesks] = useState<LibrarySeatDoc[]>([]);
  const [cursor, setCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const [cancelTarget, setCancelTarget] =
    useState<LibraryReservationDoc | null>(null);
  const [manualModalOpen, setManualModalOpen] = useState<boolean>(false);
  const [manualSeatId, setManualSeatId] = useState<string>('');
  const [manualStudentId, setManualStudentId] = useState<string>('');
  const [manualDate, setManualDate] = useState<string>(getTodayIsoDate());
  const [manualStart, setManualStart] = useState<string>('08:30');
  const [manualEnd, setManualEnd] = useState<string>('13:00');

  const seatCodeById = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const d of desks) {
      map.set(d.id, `${d.seatCode} (${d.zoneName})`);
    }
    return map;
  }, [desks]);

  const studentNamesMap = useUserNamesMap(
    items.map((item) => item.studentId),
    { orgId }
  );

  const loadReservations = useCallback(
    async (append = false, nextCursor?: QueryDocumentSnapshot<DocumentData> | null) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }
      try {
        const [page, deskList] = await Promise.all([
          libraryAdminService.listLibraryReservationsPaginated(orgId, {
            reservationDate: dateFilter || undefined,
            status: statusFilter,
            search: searchQuery,
            cursor: append ? nextCursor ?? null : null,
            limit: 30,
          }),
          append ? Promise.resolve(desks) : libraryAdminService.listLibraryDesks(orgId),
        ]);
        setItems((prev) => (append ? [...prev, ...page.items] : page.items));
        setCursor(page.lastCursor);
        setHasMore(page.hasMore);
        if (!append) {
          setDesks(deskList);
          if (!manualSeatId && deskList.length > 0) {
            setManualSeatId(deskList[0].id);
          }
        }
      } catch (err) {
        if (!append) setError(err);
        else toast.error(err instanceof Error ? err.message : t('common.error'));
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [dateFilter, desks, manualSeatId, orgId, searchQuery, statusFilter, t]
  );

  useEffect(() => {
    void loadReservations(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, dateFilter, statusFilter]);

  const handleStatusChange = async (
    row: LibraryReservationDoc,
    nextStatus: LibraryReservationTargetStatus
  ): Promise<void> => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await callUpdateLibraryReservationStatus({
        reservationId: row.id,
        nextStatus,
      });
      toast.success(t('libraryAdmin.reservations.statusUpdatedToast'));
      await Promise.all([loadReservations(false), refreshOrganization()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmCancel = async (): Promise<void> => {
    if (!cancelTarget || submitting) return;
    setSubmitting(true);
    try {
      await callCancelLibraryDeskReservation({
        reservationId: cancelTarget.id,
        reason: 'Kütüphane yöneticisi tarafından iptal edildi',
      });
      toast.success(t('libraryAdmin.reservations.cancelledToast'));
      setCancelTarget(null);
      await Promise.all([loadReservations(false), refreshOrganization()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleManualBooking = async (): Promise<void> => {
    if (submitting || !manualSeatId || !manualStudentId.trim()) return;
    setSubmitting(true);
    try {
      const created = await callCreateLibraryDeskReservation({
        orgId,
        seatId: manualSeatId,
        studentId: manualStudentId.trim(),
        reservationDate: manualDate,
        startTime: manualStart,
        endTime: manualEnd,
      });
      toast.success(
        t('libraryAdmin.reservations.manualCreatedToast', {
          code: created.qrToken,
        })
      );
      setManualModalOpen(false);
      setManualStudentId('');
      await Promise.all([loadReservations(false), refreshOrganization()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  const columns: ColumnDef<LibraryReservationDoc>[] = [
    {
      key: 'qrToken',
      label: t('libraryAdmin.reservations.colCode'),
      render: (row) => (
        <span className="font-mono text-xs font-bold text-[var(--accent-primary)]">
          {row.qrToken}
        </span>
      ),
    },
    {
      key: 'seat',
      label: t('libraryAdmin.reservations.colDesk'),
      render: (row) => seatCodeById.get(row.seatId) ?? row.seatId,
    },
    {
      key: 'slot',
      label: t('libraryAdmin.reservations.colDateTime'),
      render: (row) => (
        <span className="font-mono text-xs">
          {row.reservationDate} · {row.startTime}–{row.endTime}
        </span>
      ),
    },
    {
      key: 'studentId',
      label: t('libraryAdmin.reservations.colStudent'),
      render: (row) => (
        <span className="text-xs font-medium text-[var(--text-primary)]">
          {resolveUserLabel(row.studentId, studentNamesMap, 'Öğrenci')}
        </span>
      ),
    },
    {
      key: 'status',
      label: t('common.status'),
      render: (row) => {
        const meta = getReservationStatusBadge(row.status, t);
        return <Badge tone={meta.tone}>{meta.label}</Badge>;
      },
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <div className="flex flex-wrap justify-end gap-1.5">
          {row.status === 'confirmed' && (
            <>
              <Button
                size="sm"
                variant="primary"
                disabled={submitting}
                onClick={() => void handleStatusChange(row, 'checked_in')}
                leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
              >
                {t('libraryAdmin.reservations.checkInCta')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={submitting}
                onClick={() => void handleStatusChange(row, 'no_show')}
                leftIcon={<UserX className="h-3.5 w-3.5" />}
              >
                {t('libraryAdmin.reservations.noShowCta')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={submitting}
                onClick={() => setCancelTarget(row)}
                leftIcon={<XCircle className="h-3.5 w-3.5" />}
              >
                {t('common.cancel')}
              </Button>
            </>
          )}
          {row.status === 'checked_in' && (
            <Button
              size="sm"
              variant="outline"
              disabled={submitting}
              onClick={() => void handleStatusChange(row, 'completed')}
              leftIcon={<LogOut className="h-3.5 w-3.5" />}
            >
              {t('libraryAdmin.reservations.checkOutCta')}
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:flex-1">
            <Input
              type="date"
              label={t('libraryAdmin.reservations.filterDate')}
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
            />
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-primary)]">
                {t('common.status')}
              </label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
              >
                <option value="all">{t('libraryAdmin.reservations.filterAll')}</option>
                <option value="confirmed">{t('libraryAdmin.reservations.statusConfirmed')}</option>
                <option value="checked_in">{t('libraryAdmin.reservations.statusCheckedIn')}</option>
                <option value="completed">{t('libraryAdmin.reservations.statusCompleted')}</option>
                <option value="no_show">{t('libraryAdmin.reservations.statusNoShow')}</option>
                <option value="cancelled">{t('libraryAdmin.reservations.statusCancelled')}</option>
              </select>
            </div>
            <Input
              label={t('libraryAdmin.reservations.filterSearch')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="RES-XXXX-XXXX"
              rightAddon={<Search className="h-4 w-4 text-[var(--text-muted)]" />}
            />
          </div>

          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => void loadReservations(false)}
            >
              {t('common.filter')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => setManualModalOpen(true)}
              leftIcon={<Plus className="h-4 w-4" />}
            >
              {t('libraryAdmin.reservations.manualBookingCta')}
            </Button>
          </div>
        </div>
      </Card>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={false}
        onRetry={() => void loadReservations(false)}
      >
        <DataTable
          columns={columns}
          data={items}
          getRowKey={(row) => row.id}
          hasMore={hasMore}
          isLoadingMore={loadingMore}
          onLoadMore={() => void loadReservations(true, cursor)}
          emptyTitle={t('libraryAdmin.reservations.emptyTitle')}
          emptyDescription={t('libraryAdmin.reservations.emptyDesc')}
        />
      </DataStateBoundary>

      <Modal
        open={manualModalOpen}
        onClose={() => !submitting && setManualModalOpen(false)}
        title={t('libraryAdmin.reservations.manualModalTitle')}
        description={t('libraryAdmin.reservations.manualModalDesc')}
        footer={
          <>
            <Button
              variant="outline"
              disabled={submitting}
              onClick={() => setManualModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              isSubmitting={submitting}
              disabled={!manualSeatId || !manualStudentId.trim()}
              onClick={() => void handleManualBooking()}
            >
              {t('common.confirm')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-primary)]">
              {t('libraryAdmin.reservations.colDesk')}
            </label>
            <select
              value={manualSeatId}
              onChange={(e) => setManualSeatId(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
            >
              {desks
                .filter((d) => d.isActive && d.currentStatus !== 'maintenance')
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.seatCode} — {d.zoneName}
                  </option>
                ))}
            </select>
          </div>
          <UserSelectField
            label={t('libraryAdmin.reservations.manualStudentUidLabel')}
            value={manualStudentId}
            onChange={setManualStudentId}
            orgId={orgId}
            roleFilter="student"
            placeholder="Öğrenci seçin..."
            required
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input
              type="date"
              label={t('libraryAdmin.reservations.filterDate')}
              value={manualDate}
              onChange={(e) => setManualDate(e.target.value)}
            />
            <Input
              type="time"
              label={t('libraryAdmin.shifts.startTimeLabel')}
              value={manualStart}
              onChange={(e) => setManualStart(e.target.value)}
            />
            <Input
              type="time"
              label={t('libraryAdmin.shifts.endTimeLabel')}
              value={manualEnd}
              onChange={(e) => setManualEnd(e.target.value)}
            />
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={() => void handleConfirmCancel()}
        isSubmitting={submitting}
        tone="danger"
        title={t('libraryAdmin.reservations.cancelConfirmTitle')}
        description={t('libraryAdmin.reservations.cancelConfirmDesc', {
          code: cancelTarget?.qrToken ?? '',
        })}
      />
    </div>
  );
};
