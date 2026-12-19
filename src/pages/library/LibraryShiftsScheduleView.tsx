// FILE: src/pages/library/LibraryShiftsScheduleView.tsx
import React, { useCallback, useEffect, useState } from 'react';
import { CalendarOff, Clock, Plus, X } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  DataTable,
  Input,
  Modal,
  Switch,
  type ColumnDef,
} from '@/components/ui';
import { useLibraryContext } from '@/components/library/LibraryContextGuard';
import { libraryAdminService } from '@/lib/services/library-admin.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { toast } from '@/lib/stores/toast.store';
import type { ServiceDoc } from '@/lib/types/domains/engagement';
import type { ISODateString, TimeHHMM } from '@/lib/types/primitives';
import {
  formatMinutesToDurationLabel,
  parseShiftWindowFromService,
} from '@/lib/utils/library-layout';

export const LibraryShiftsScheduleView: React.FC = () => {
  const { t } = useI18nStore();
  const { orgId } = useLibraryContext();

  const [shifts, setShifts] = useState<ServiceDoc[]>([]);
  const [blockedDates, setBlockedDates] = useState<ISODateString[]>([]);
  const [newBlockedDate, setNewBlockedDate] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [editingShift, setEditingShift] = useState<ServiceDoc | null>(null);
  const [title, setTitle] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [startTime, setStartTime] = useState<string>('08:30');
  const [endTime, setEndTime] = useState<string>('13:00');
  const [basePrice, setBasePrice] = useState<string>('0');
  const [isActive, setIsActive] = useState<boolean>(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [shiftList, scheduleDoc] = await Promise.all([
        libraryAdminService.listLibraryShifts(orgId),
        libraryAdminService.getLibrarySchedule(orgId),
      ]);
      setShifts(shiftList);
      setBlockedDates(scheduleDoc?.blockedDates ?? []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreateModal = (): void => {
    setEditingShift(null);
    setTitle('');
    setDescription('');
    setStartTime('08:30');
    setEndTime('13:00');
    setBasePrice('0');
    setIsActive(true);
    setModalOpen(true);
  };

  const openEditModal = (shift: ServiceDoc): void => {
    const range = parseShiftWindowFromService(shift);
    setEditingShift(shift);
    setTitle(shift.title);
    setDescription(shift.description ?? '');
    setStartTime(range?.startTime ?? '08:30');
    setEndTime(range?.endTime ?? '13:00');
    setBasePrice(String(shift.basePrice ?? 0));
    setIsActive(shift.isActive);
    setModalOpen(true);
  };

  const handleSaveShift = async (): Promise<void> => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await libraryAdminService.upsertLibraryShift(orgId, {
        id: editingShift?.id,
        title,
        description,
        startTime: startTime as TimeHHMM,
        endTime: endTime as TimeHHMM,
        basePrice: Number(basePrice) || 0,
        isActive,
      });
      toast.success(t('libraryAdmin.shifts.savedToast'));
      setModalOpen(false);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleShift = async (shift: ServiceDoc): Promise<void> => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await libraryAdminService.toggleLibraryShiftActive(
        orgId,
        shift.id,
        !shift.isActive
      );
      toast.success(t('libraryAdmin.shifts.toggledToast'));
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddBlockedDate = async (): Promise<void> => {
    const clean = newBlockedDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean) || submitting) return;
    if (blockedDates.includes(clean)) {
      toast.warning(t('libraryAdmin.shifts.dateAlreadyBlocked'));
      return;
    }
    setSubmitting(true);
    try {
      const next = [...blockedDates, clean].sort();
      await libraryAdminService.saveLibrarySchedule(orgId, next);
      setBlockedDates(next);
      setNewBlockedDate('');
      toast.success(t('libraryAdmin.shifts.blockedSavedToast'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveBlockedDate = async (dateIso: string): Promise<void> => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const next = blockedDates.filter((d) => d !== dateIso);
      await libraryAdminService.saveLibrarySchedule(orgId, next);
      setBlockedDates(next);
      toast.success(t('libraryAdmin.shifts.blockedRemovedToast'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  const columns: ColumnDef<ServiceDoc>[] = [
    {
      key: 'title',
      label: t('libraryAdmin.shifts.colTitle'),
      render: (row) => (
        <div>
          <div className="font-medium text-[var(--text-primary)]">
            {row.title}
          </div>
          {row.description && (
            <div className="text-xs text-[var(--text-muted)]">
              {row.description}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'window',
      label: t('libraryAdmin.shifts.colWindow'),
      render: (row) => {
        const range = parseShiftWindowFromService(row);
        return (
          <span className="font-mono text-xs text-[var(--text-primary)]">
            {range ? `${range.startTime} – ${range.endTime}` : '—'} (
            {formatMinutesToDurationLabel(row.durationMinutes)})
          </span>
        );
      },
    },
    {
      key: 'price',
      label: t('libraryAdmin.shifts.colFee'),
      render: (row) => (
        <Badge tone={row.basePrice > 0 ? 'info' : 'success'}>
          {row.basePrice > 0
            ? `${row.basePrice} ₺`
            : t('libraryAdmin.map.freeLabel')}
        </Badge>
      ),
    },
    {
      key: 'status',
      label: t('common.status'),
      render: (row) => (
        <Badge tone={row.isActive ? 'success' : 'neutral'}>
          {row.isActive ? t('common.active') : t('common.passive')}
        </Badge>
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <div className="flex justify-end gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => openEditModal(row)}
          >
            {t('common.edit')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={submitting}
            onClick={() => void handleToggleShift(row)}
          >
            {row.isActive ? t('common.passive') : t('common.active')}
          </Button>
        </div>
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
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="inline-flex items-center gap-1.5 text-base font-semibold text-[var(--text-primary)]">
              <Clock className="h-4 w-4 text-[var(--accent-primary)]" />
              {t('libraryAdmin.shifts.title')}
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              {t('libraryAdmin.shifts.subtitle')}
            </p>
          </div>
          <Button
            size="sm"
            variant="primary"
            onClick={openCreateModal}
            leftIcon={<Plus className="h-4 w-4" />}
          >
            {t('libraryAdmin.shifts.addShiftCta')}
          </Button>
        </div>

        <DataTable
          columns={columns}
          data={shifts}
          getRowKey={(row) => row.id}
          emptyTitle={t('libraryAdmin.shifts.emptyTitle')}
          emptyDescription={t('libraryAdmin.shifts.emptyDesc')}
          emptyActionLabel={t('libraryAdmin.shifts.addShiftCta')}
          onEmptyAction={openCreateModal}
        />

        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="mb-3">
            <h4 className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
              <CalendarOff className="h-4 w-4 text-[var(--status-warning)]" />
              {t('libraryAdmin.shifts.blockedDatesTitle')}
            </h4>
            <p className="text-xs text-[var(--text-muted)]">
              {t('libraryAdmin.shifts.blockedDatesDesc')}
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <div className="w-56">
              <Input
                type="date"
                label={t('libraryAdmin.shifts.blockedDateInputLabel')}
                value={newBlockedDate}
                onChange={(e) => setNewBlockedDate(e.target.value)}
              />
            </div>
            <Button
              size="sm"
              variant="outline"
              isSubmitting={submitting}
              disabled={!newBlockedDate}
              onClick={() => void handleAddBlockedDate()}
            >
              {t('libraryAdmin.shifts.addBlockedDateCta')}
            </Button>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {blockedDates.length === 0 ? (
              <span className="text-xs text-[var(--text-muted)]">
                {t('libraryAdmin.shifts.noBlockedDates')}
              </span>
            ) : (
              blockedDates.map((d) => (
                <span
                  key={d}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-2.5 py-1 font-mono text-xs text-[var(--text-primary)]"
                >
                  {d}
                  <button
                    type="button"
                    aria-label={`${d} tarihini kaldır`}
                    onClick={() => void handleRemoveBlockedDate(d)}
                    className="rounded p-0.5 hover:bg-[var(--bg-surface)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))
            )}
          </div>
        </Card>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => !submitting && setModalOpen(false)}
        title={
          editingShift
            ? t('libraryAdmin.shifts.editModalTitle')
            : t('libraryAdmin.shifts.createModalTitle')
        }
        footer={
          <>
            <Button
              variant="outline"
              disabled={submitting}
              onClick={() => setModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              isSubmitting={submitting}
              onClick={() => void handleSaveShift()}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label={t('libraryAdmin.shifts.colTitle')}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Sabah Seansı"
          />
          <Input
            label={t('libraryAdmin.shifts.descriptionLabel')}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Sessiz odak sabah oturumu"
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input
              type="time"
              label={t('libraryAdmin.shifts.startTimeLabel')}
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
            />
            <Input
              type="time"
              label={t('libraryAdmin.shifts.endTimeLabel')}
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
            />
            <Input
              type="number"
              label={t('libraryAdmin.shifts.colFee')}
              value={basePrice}
              onChange={(e) => setBasePrice(e.target.value)}
            />
          </div>
          <Switch
            checked={isActive}
            onChange={(checked) => setIsActive(checked)}
            label={t('libraryAdmin.shifts.activeSwitchLabel')}
          />
        </div>
      </Modal>
    </DataStateBoundary>
  );
};
