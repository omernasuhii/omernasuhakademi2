// FILE: src/pages/coach/profile/CoachServicesTab.tsx
import { type FormEvent, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  DataTable,
  type ColumnDef,
  FormField,
  Input,
  Modal,
  Select,
  Switch,
  Textarea,
  toast,
} from '@/components/ui';
import {
  COACH_SERVICE_TYPES,
  coachProfileService,
  type CoachServiceType,
} from '@/lib/services/coach-profile.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { ServiceDoc } from '@/lib/types/domains/engagement';

export interface CoachServicesTabProps {
  uid: string;
  services: ServiceDoc[];
  onReload: () => Promise<void>;
}

export function CoachServicesTab({
  uid,
  services,
  onReload,
}: CoachServicesTabProps) {
  const { t, formatCurrency } = useI18nStore();

  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [editingService, setEditingService] = useState<ServiceDoc | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [title, setTitle] = useState<string>('');
  const [serviceType, setServiceType] =
    useState<CoachServiceType>('coaching_session');
  const [description, setDescription] = useState<string>('');
  const [durationMinutes, setDurationMinutes] = useState<string>('45');
  const [bufferMinutes, setBufferMinutes] = useState<string>('15');
  const [basePrice, setBasePrice] = useState<string>('0');
  const [maxParticipants, setMaxParticipants] = useState<string>('1');
  const [cancellationPolicy, setCancellationPolicy] = useState<string>('');
  const [isOnlineAvailable, setIsOnlineAvailable] = useState<boolean>(true);
  const [isActive, setIsActive] = useState<boolean>(true);

  const openCreateModal = () => {
    setEditingService(null);
    setTitle('');
    setServiceType('coaching_session');
    setDescription('');
    setDurationMinutes('45');
    setBufferMinutes('15');
    setBasePrice('0');
    setMaxParticipants('1');
    setCancellationPolicy('Randevudan 12 saat öncesine kadar ücretsiz iptal.');
    setIsOnlineAvailable(true);
    setIsActive(true);
    setModalOpen(true);
  };

  const openEditModal = (svc: ServiceDoc) => {
    setEditingService(svc);
    setTitle(svc.title);
    setServiceType(
      (COACH_SERVICE_TYPES.includes(svc.serviceType as CoachServiceType)
        ? svc.serviceType
        : 'coaching_session') as CoachServiceType
    );
    setDescription(svc.description ?? '');
    setDurationMinutes(String(svc.durationMinutes));
    setBufferMinutes(String(svc.bufferMinutes));
    setBasePrice(String(svc.basePrice));
    setMaxParticipants(String(svc.maxParticipants));
    setCancellationPolicy(svc.cancellationPolicy ?? '');
    setIsOnlineAvailable(svc.isOnlineAvailable);
    setIsActive(svc.isActive);
    setModalOpen(true);
  };

  const handleSaveService = async (e: FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await coachProfileService.upsertIndependentCoachService(uid, {
        id: editingService?.id,
        title,
        description: description || null,
        serviceType,
        durationMinutes: Number(durationMinutes) || 45,
        bufferMinutes: Number(bufferMinutes) || 0,
        basePrice: Number(basePrice) || 0,
        maxParticipants: Number(maxParticipants) || 1,
        cancellationPolicy: cancellationPolicy || null,
        isOnlineAvailable,
        isActive,
      });
      toast.success(t('coachProfile.serviceSavedToast'));
      setModalOpen(false);
      await onReload();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.defaultMessage')
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleActive = async (svc: ServiceDoc, nextActive: boolean) => {
    setTogglingId(svc.id);
    try {
      await coachProfileService.toggleServiceActive(uid, svc.id, nextActive);
      toast.success(t('coachProfile.serviceToggledToast'));
      await onReload();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.defaultMessage')
      );
    } finally {
      setTogglingId(null);
    }
  };

  const formatServiceTypeLabel = (type: string): string => {
    if (type === 'intro_call') return t('coachProfile.serviceTypeIntroCall');
    if (type === 'parent_meeting')
      return t('coachProfile.serviceTypeParentMeeting');
    return t('coachProfile.serviceTypeCoachingSession');
  };

  const columns: ColumnDef<ServiceDoc>[] = [
    {
      key: 'title',
      label: t('coachProfile.colServiceTitle'),
      render: (row) => (
        <div>
          <div className="font-semibold text-[var(--text-primary)]">
            {row.title}
          </div>
          {row.description && (
            <div className="text-xs text-[var(--text-muted)] line-clamp-1">
              {row.description}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'serviceType',
      label: t('coachProfile.colServiceType'),
      render: (row) => (
        <span className="text-xs text-[var(--text-muted)]">
          {formatServiceTypeLabel(row.serviceType)}
        </span>
      ),
    },
    {
      key: 'durationMinutes',
      label: t('coachProfile.colDurationBuffer'),
      render: (row) => (
        <span className="font-mono text-xs tabular-nums text-[var(--text-primary)]">
          {row.durationMinutes} dk (+{row.bufferMinutes} dk ara)
        </span>
      ),
    },
    {
      key: 'basePrice',
      label: t('coachProfile.colBasePrice'),
      align: 'right',
      render: (row) => (
        <span className="font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
          {formatCurrency(row.basePrice)}
        </span>
      ),
    },
    {
      key: 'isOnlineAvailable',
      label: t('coachProfile.colOnlineMode'),
      render: (row) => (
        <Badge tone={row.isOnlineAvailable ? 'info' : 'neutral'}>
          {row.isOnlineAvailable
            ? t('adminUsers.deliveryOnline')
            : t('adminUsers.deliveryInPerson')}
        </Badge>
      ),
    },
    {
      key: 'isActive',
      label: t('common.status'),
      render: (row) => (
        <Switch
          checked={row.isActive}
          disabled={togglingId === row.id}
          onChange={(checked) => void handleToggleActive(row, checked)}
          label={row.isActive ? t('common.active') : t('common.inactive')}
        />
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <Button variant="ghost" size="sm" onClick={() => openEditModal(row)}>
          {t('common.edit')}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {t('coachProfile.servicesSectionTitle')}
          </h2>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {t('coachProfile.servicesSectionDesc')}
          </p>
        </div>
        <Button onClick={openCreateModal}>
          {t('coachProfile.newServiceCta')}
        </Button>
      </Card>

      {services.length === 0 ? (
        <Card className="p-8 text-center space-y-3">
          <div className="text-sm font-semibold text-[var(--text-primary)]">
            {t('coachProfile.emptyServicesTitle')}
          </div>
          <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
            {t('coachProfile.emptyServicesDesc')}
          </p>
          <div>
            <Button variant="secondary" size="sm" onClick={openCreateModal}>
              {t('coachProfile.newServiceCta')}
            </Button>
          </div>
        </Card>
      ) : (
        <DataTable columns={columns} data={services} getRowKey={(r) => r.id} />
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingService
            ? t('coachProfile.editServiceModalTitle')
            : t('coachProfile.createServiceModalTitle')
        }
        description={t('coachProfile.serviceModalDesc')}
      >
        <form onSubmit={(e) => void handleSaveService(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label={t('coachProfile.fieldServiceTitle')} required>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Örn: Haftalık Strateji & Planlama Görüşmesi"
                required
              />
            </FormField>
            <FormField label={t('coachProfile.fieldServiceType')}>
              <Select
                value={serviceType}
                onChange={(e) =>
                  setServiceType(e.target.value as CoachServiceType)
                }
                options={[
                  {
                    value: 'coaching_session',
                    label: t('coachProfile.serviceTypeCoachingSession'),
                  },
                  {
                    value: 'intro_call',
                    label: t('coachProfile.serviceTypeIntroCall'),
                  },
                  {
                    value: 'parent_meeting',
                    label: t('coachProfile.serviceTypeParentMeeting'),
                  },
                ]}
              />
            </FormField>
          </div>

          <FormField label={t('coachProfile.fieldServiceDesc')}>
            <Textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </FormField>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <FormField label={t('coachProfile.fieldDurationMinutes')} required>
              <Input
                type="number"
                min={10}
                max={240}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                required
              />
            </FormField>
            <FormField label={t('coachProfile.fieldBufferMinutes')}>
              <Input
                type="number"
                min={0}
                max={120}
                value={bufferMinutes}
                onChange={(e) => setBufferMinutes(e.target.value)}
              />
            </FormField>
            <FormField label={t('coachProfile.fieldBasePrice')}>
              <Input
                type="number"
                min={0}
                value={basePrice}
                onChange={(e) => setBasePrice(e.target.value)}
              />
            </FormField>
            <FormField label={t('coachProfile.fieldMaxParticipants')}>
              <Input
                type="number"
                min={1}
                max={50}
                value={maxParticipants}
                onChange={(e) => setMaxParticipants(e.target.value)}
              />
            </FormField>
          </div>

          <FormField label={t('coachProfile.fieldCancellationPolicy')}>
            <Input
              value={cancellationPolicy}
              onChange={(e) => setCancellationPolicy(e.target.value)}
            />
          </FormField>

          <div className="grid grid-cols-1 gap-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 sm:grid-cols-2">
            <Switch
              checked={isOnlineAvailable}
              onChange={setIsOnlineAvailable}
              label={t('coachProfile.switchOnlineAvailable')}
            />
            <Switch
              checked={isActive}
              onChange={setIsActive}
              label={t('coachProfile.switchServiceActive')}
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-[var(--border-subtle)] pt-4">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" isSubmitting={isSaving}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
