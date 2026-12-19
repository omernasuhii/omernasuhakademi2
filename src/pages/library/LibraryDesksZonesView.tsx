// FILE: src/pages/library/LibraryDesksZonesView.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Layers, Plus, Wrench } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  DataStateBoundary,
  DataTable,
  Input,
  Modal,
  type ColumnDef,
} from '@/components/ui';
import { InteractiveDeskMapGrid } from '@/components/library/InteractiveDeskMapGrid';
import { useLibraryContext } from '@/components/library/LibraryContextGuard';
import { libraryAdminService } from '@/lib/services/library-admin.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { toast } from '@/lib/stores/toast.store';
import type { LibrarySeatDoc } from '@/lib/types/domains/library';
import {
  buildDeskAvailabilityMap,
  generateBulkDeskCodes,
  getFeatureShortLabel,
  LIBRARY_SEAT_FEATURE_OPTIONS,
} from '@/lib/utils/library-layout';

export const LibraryDesksZonesView: React.FC = () => {
  const { t } = useI18nStore();
  const { orgId, organization, refreshOrganization } = useLibraryContext();

  const [desks, setDesks] = useState<LibrarySeatDoc[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const [singleModalOpen, setSingleModalOpen] = useState<boolean>(false);
  const [editingDesk, setEditingDesk] = useState<LibrarySeatDoc | null>(null);
  const [seatCode, setSeatCode] = useState<string>('');
  const [zoneName, setZoneName] = useState<string>('Sessiz Salon');
  const [hourlyPrice, setHourlyPrice] = useState<string>('0');
  const [dailyPrice, setDailyPrice] = useState<string>('0');
  const [selectedFeatures, setSelectedFeatures] = useState<string[]>([
    'power_outlet',
    'silent_zone',
  ]);

  const [bulkModalOpen, setBulkModalOpen] = useState<boolean>(false);
  const [bulkZone, setBulkZone] = useState<string>('Sessiz Salon');
  const [bulkPrefix, setBulkPrefix] = useState<string>('S');
  const [bulkStartNum, setBulkStartNum] = useState<string>('1');
  const [bulkCount, setBulkCount] = useState<string>('10');
  const [bulkHourly, setBulkHourly] = useState<string>('0');
  const [bulkDaily, setBulkDaily] = useState<string>('0');
  const [bulkFeatures, setBulkFeatures] = useState<string[]>([
    'power_outlet',
    'silent_zone',
  ]);

  const [maintenanceTarget, setMaintenanceTarget] =
    useState<LibrarySeatDoc | null>(null);

  const loadDesks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await libraryAdminService.listLibraryDesks(orgId);
      setDesks(list);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void loadDesks();
  }, [loadDesks]);

  const availabilityMap = useMemo(
    () => buildDeskAvailabilityMap(desks, []),
    [desks]
  );

  const bulkPreviewCodes = useMemo(
    () =>
      generateBulkDeskCodes(
        bulkPrefix,
        Number(bulkStartNum) || 1,
        Number(bulkCount) || 1
      ),
    [bulkPrefix, bulkStartNum, bulkCount]
  );

  const openCreateModal = (): void => {
    setEditingDesk(null);
    setSeatCode('');
    setZoneName('Sessiz Salon');
    setHourlyPrice('0');
    setDailyPrice('0');
    setSelectedFeatures(['power_outlet', 'silent_zone']);
    setSingleModalOpen(true);
  };

  const openEditModal = (desk: LibrarySeatDoc): void => {
    setEditingDesk(desk);
    setSeatCode(desk.seatCode);
    setZoneName(desk.zoneName);
    setHourlyPrice(String(desk.hourlyPrice ?? 0));
    setDailyPrice(String(desk.dailyPrice ?? 0));
    setSelectedFeatures(desk.features ?? []);
    setSingleModalOpen(true);
  };

  const toggleFeature = (
    list: string[],
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    key: string
  ): void => {
    setter(
      list.includes(key) ? list.filter((k) => k !== key) : [...list, key]
    );
  };

  const handleSaveSingleDesk = async (): Promise<void> => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await libraryAdminService.upsertLibraryDesk(orgId, {
        id: editingDesk?.id,
        city: organization.city,
        district: organization.district,
        zoneName,
        seatCode,
        features: selectedFeatures,
        hourlyPrice: Number(hourlyPrice) || 0,
        dailyPrice: Number(dailyPrice) || 0,
        currentStatus:
          (editingDesk?.currentStatus as 'available' | 'occupied' | 'maintenance') ??
          'available',
        isActive: editingDesk?.isActive ?? true,
      });
      toast.success(t('libraryAdmin.desks.savedToast'));
      setSingleModalOpen(false);
      await Promise.all([loadDesks(), refreshOrganization()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleBulkCreate = async (): Promise<void> => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const result = await libraryAdminService.bulkCreateLibraryDesks(orgId, {
        city: organization.city,
        district: organization.district,
        zoneName: bulkZone,
        prefix: bulkPrefix,
        startNum: Number(bulkStartNum) || 1,
        count: Number(bulkCount) || 1,
        features: bulkFeatures,
        hourlyPrice: Number(bulkHourly) || 0,
        dailyPrice: Number(bulkDaily) || 0,
        maxSeatQuota:
          organization.license?.maxSeats ??
          organization.license?.maxStudents ??
          null,
      });
      toast.success(
        t('libraryAdmin.desks.bulkCreatedToast', {
          count: result.createdCount,
          skipped: result.skippedDuplicateCodes.length,
        })
      );
      if (result.quotaExceededWarning) {
        toast.warning(t('libraryAdmin.desks.quotaWarningToast'));
      }
      setBulkModalOpen(false);
      await Promise.all([loadDesks(), refreshOrganization()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleMaintenance = async (): Promise<void> => {
    if (!maintenanceTarget || submitting) return;
    setSubmitting(true);
    try {
      const nextMaintenance =
        maintenanceTarget.isActive &&
        maintenanceTarget.currentStatus !== 'maintenance';
      await libraryAdminService.toggleDeskMaintenance(
        orgId,
        maintenanceTarget,
        nextMaintenance
      );
      toast.success(
        nextMaintenance
          ? t('libraryAdmin.desks.maintenanceEnabledToast')
          : t('libraryAdmin.desks.maintenanceDisabledToast')
      );
      setMaintenanceTarget(null);
      await Promise.all([loadDesks(), refreshOrganization()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  const columns: ColumnDef<LibrarySeatDoc>[] = [
    {
      key: 'seatCode',
      label: t('libraryAdmin.desks.colCode'),
      sortable: true,
      sortValue: (row) => row.seatCode,
      render: (row) => (
        <span className="font-mono font-semibold text-[var(--text-primary)]">
          {row.seatCode}
        </span>
      ),
    },
    {
      key: 'zoneName',
      label: t('libraryAdmin.desks.colZone'),
      sortable: true,
      sortValue: (row) => row.zoneName,
      render: (row) => row.zoneName,
    },
    {
      key: 'features',
      label: t('libraryAdmin.desks.colFeatures'),
      render: (row) => (
        <div className="flex flex-wrap gap-1">
          {(row.features ?? []).map((f) => (
            <Badge key={f} tone="neutral">
              {getFeatureShortLabel(f)}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      key: 'pricing',
      label: t('libraryAdmin.desks.colPricing'),
      render: (row) => (
        <span className="text-xs text-[var(--text-primary)]">
          {row.hourlyPrice} ₺/sa · {row.dailyPrice} ₺/gün
        </span>
      ),
    },
    {
      key: 'status',
      label: t('common.status'),
      render: (row) => {
        const isMaint = !row.isActive || row.currentStatus === 'maintenance';
        return (
          <Badge tone={isMaint ? 'warning' : 'success'}>
            {isMaint
              ? t('libraryAdmin.map.statusMaintenance')
              : t('libraryAdmin.map.statusAvailable')}
          </Badge>
        );
      },
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => {
        const isMaint = !row.isActive || row.currentStatus === 'maintenance';
        return (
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
              onClick={() => setMaintenanceTarget(row)}
              leftIcon={<Wrench className="h-3.5 w-3.5" />}
            >
              {isMaint
                ? t('libraryAdmin.desks.activateCta')
                : t('libraryAdmin.desks.maintenanceCta')}
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            {t('libraryAdmin.desks.title')}
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            {t('libraryAdmin.desks.subtitle')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setBulkModalOpen(true)}
            leftIcon={<Layers className="h-4 w-4" />}
          >
            {t('libraryAdmin.desks.bulkCreateCta')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={openCreateModal}
            leftIcon={<Plus className="h-4 w-4" />}
          >
            {t('libraryAdmin.desks.addSingleCta')}
          </Button>
        </div>
      </div>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={false}
        onRetry={() => void loadDesks()}
      >
        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <InteractiveDeskMapGrid
            desks={desks}
            availabilityBySeatId={availabilityMap}
            mode="admin"
            onSelectDesk={(desk) => openEditModal(desk)}
          />
        </Card>

        <DataTable
          columns={columns}
          data={desks}
          getRowKey={(row) => row.id}
          emptyTitle={t('libraryAdmin.map.emptyTitle')}
          emptyDescription={t('libraryAdmin.map.emptyDesc')}
          emptyActionLabel={t('libraryAdmin.desks.bulkCreateCta')}
          onEmptyAction={() => setBulkModalOpen(true)}
        />
      </DataStateBoundary>

      <Modal
        open={singleModalOpen}
        onClose={() => !submitting && setSingleModalOpen(false)}
        title={
          editingDesk
            ? t('libraryAdmin.desks.editModalTitle')
            : t('libraryAdmin.desks.createModalTitle')
        }
        footer={
          <>
            <Button
              variant="outline"
              disabled={submitting}
              onClick={() => setSingleModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              isSubmitting={submitting}
              onClick={() => void handleSaveSingleDesk()}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label={t('libraryAdmin.desks.colCode')}
              value={seatCode}
              onChange={(e) => setSeatCode(e.target.value)}
              placeholder="S-01"
            />
            <Input
              label={t('libraryAdmin.desks.colZone')}
              value={zoneName}
              onChange={(e) => setZoneName(e.target.value)}
              placeholder="Sessiz Salon"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label={t('libraryAdmin.desks.hourlyPriceLabel')}
              type="number"
              value={hourlyPrice}
              onChange={(e) => setHourlyPrice(e.target.value)}
            />
            <Input
              label={t('libraryAdmin.desks.dailyPriceLabel')}
              type="number"
              value={dailyPrice}
              onChange={(e) => setDailyPrice(e.target.value)}
            />
          </div>
          <div>
            <span className="mb-2 block text-xs font-medium text-[var(--text-primary)]">
              {t('libraryAdmin.desks.colFeatures')}
            </span>
            <div className="flex flex-wrap gap-2">
              {LIBRARY_SEAT_FEATURE_OPTIONS.map((opt) => {
                const checked = selectedFeatures.includes(opt.key);
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() =>
                      toggleFeature(selectedFeatures, setSelectedFeatures, opt.key)
                    }
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      checked
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/15 text-[var(--accent-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={bulkModalOpen}
        onClose={() => !submitting && setBulkModalOpen(false)}
        title={t('libraryAdmin.desks.bulkModalTitle')}
        description={t('libraryAdmin.desks.bulkModalDesc')}
        footer={
          <>
            <Button
              variant="outline"
              disabled={submitting}
              onClick={() => setBulkModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              isSubmitting={submitting}
              onClick={() => void handleBulkCreate()}
            >
              {t('libraryAdmin.desks.bulkConfirmCta', {
                count: bulkPreviewCodes.length,
              })}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label={t('libraryAdmin.desks.colZone')}
              value={bulkZone}
              onChange={(e) => setBulkZone(e.target.value)}
              placeholder="Sessiz Salon"
            />
            <Input
              label={t('libraryAdmin.desks.bulkPrefixLabel')}
              value={bulkPrefix}
              onChange={(e) => setBulkPrefix(e.target.value)}
              placeholder="S"
            />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Input
              label={t('libraryAdmin.desks.bulkStartLabel')}
              type="number"
              value={bulkStartNum}
              onChange={(e) => setBulkStartNum(e.target.value)}
            />
            <Input
              label={t('libraryAdmin.desks.bulkCountLabel')}
              type="number"
              value={bulkCount}
              onChange={(e) => setBulkCount(e.target.value)}
            />
            <Input
              label={t('libraryAdmin.desks.hourlyPriceLabel')}
              type="number"
              value={bulkHourly}
              onChange={(e) => setBulkHourly(e.target.value)}
            />
            <Input
              label={t('libraryAdmin.desks.dailyPriceLabel')}
              type="number"
              value={bulkDaily}
              onChange={(e) => setBulkDaily(e.target.value)}
            />
          </div>
          <div>
            <span className="mb-2 block text-xs font-medium text-[var(--text-primary)]">
              {t('libraryAdmin.desks.colFeatures')}
            </span>
            <div className="flex flex-wrap gap-2">
              {LIBRARY_SEAT_FEATURE_OPTIONS.map((opt) => {
                const checked = bulkFeatures.includes(opt.key);
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() =>
                      toggleFeature(bulkFeatures, setBulkFeatures, opt.key)
                    }
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      checked
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/15 text-[var(--accent-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
          {bulkPreviewCodes.length > 0 && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs text-[var(--text-muted)]">
              {t('libraryAdmin.desks.bulkPreviewLabel')}:{' '}
              <span className="font-mono font-semibold text-[var(--text-primary)]">
                {bulkPreviewCodes.slice(0, 6).join(', ')}
                {bulkPreviewCodes.length > 6
                  ? ` … ${bulkPreviewCodes[bulkPreviewCodes.length - 1]}`
                  : ''}
              </span>
            </div>
          )}
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(maintenanceTarget)}
        onClose={() => setMaintenanceTarget(null)}
        onConfirm={() => void handleToggleMaintenance()}
        isSubmitting={submitting}
        tone="primary"
        title={t('libraryAdmin.desks.maintenanceConfirmTitle')}
        description={t('libraryAdmin.desks.maintenanceConfirmDesc', {
          code: maintenanceTarget?.seatCode ?? '',
        })}
      />
    </div>
  );
};
