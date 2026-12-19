// FILE: src/pages/tutor/TutorServicesTab.tsx
import { useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  Input,
  Modal,
  Select,
  Switch,
  Textarea,
  toast,
} from '@/components/ui';
import { privateTutorService } from '@/lib/services/private-tutor.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CurriculumSubjectDoc } from '@/lib/types/domains/academic';
import type { ServiceDoc } from '@/lib/types/domains/engagement';

export interface TutorServicesTabProps {
  uid: string;
  services: ServiceDoc[];
  subjects: readonly CurriculumSubjectDoc[];
  onReload: () => Promise<void>;
}

export function TutorServicesTab({
  uid,
  services,
  subjects,
  onReload,
}: TutorServicesTabProps) {
  const { t, formatCurrency, formatNumber } = useI18nStore();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ServiceDoc | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [bufferMinutes, setBufferMinutes] = useState(10);
  const [basePrice, setBasePrice] = useState(750);
  const [isOnlineAvailable, setIsOnlineAvailable] = useState(true);
  const [isActive, setIsActive] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const openModal = (svc: ServiceDoc | null) => {
    setEditing(svc);
    setTitle(svc?.title ?? '');
    setDescription(svc?.description ?? '');
    setSubjectId(svc?.subjectId ?? '');
    setDurationMinutes(svc?.durationMinutes ?? 60);
    setBufferMinutes(svc?.bufferMinutes ?? 10);
    setBasePrice(svc?.basePrice ?? 750);
    setIsOnlineAvailable(svc?.isOnlineAvailable ?? true);
    setIsActive(svc?.isActive ?? true);
    setModalOpen(true);
  };

  const handleSave = async () => {
    setIsSubmitting(true);
    try {
      await privateTutorService.upsertTutorService(uid, {
        id: editing?.id,
        title,
        description: description || null,
        serviceType: 'private_lesson',
        subjectId: subjectId || null,
        durationMinutes,
        bufferMinutes,
        basePrice,
        isOnlineAvailable,
        maxParticipants: 1,
        cancellationPolicy: null,
        isActive,
      });
      toast.success(t('privateTutor.serviceSavedToast'));
      setModalOpen(false);
      await onReload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            {t('privateTutor.servicesHeading')}
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            {t('privateTutor.servicesSubtitle')}
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={() => openModal(null)}>
          <Plus className="h-4 w-4 mr-1" />
          {t('privateTutor.newServiceCta')}
        </Button>
      </div>

      {services.length === 0 ? (
        <Card className="p-6 text-center text-xs text-[var(--text-muted)]">
          {t('privateTutor.emptyServicesMsg')}
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {services.map((svc) => (
            <Card key={svc.id} className="p-4 flex flex-col justify-between gap-3">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {svc.title}
                  </span>
                  <Badge tone={svc.isActive ? 'success' : 'neutral'}>
                    {svc.isActive ? t('common.active') : t('common.passive')}
                  </Badge>
                </div>
                {svc.description && (
                  <p className="mt-1 text-xs text-[var(--text-muted)] line-clamp-2">
                    {svc.description}
                  </p>
                )}
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)] text-xs">
                <span className="font-mono font-semibold tabular-nums text-[var(--accent-primary)]">
                  {formatCurrency(svc.basePrice)} · {formatNumber(svc.durationMinutes)}{' '}
                  dk
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => openModal(svc)}
                >
                  <Pencil className="h-3.5 w-3.5 mr-1" />
                  {t('common.edit')}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => {
          if (!isSubmitting) setModalOpen(false);
        }}
        title={
          editing
            ? t('privateTutor.editServiceModalTitle')
            : t('privateTutor.newServiceModalTitle')
        }
      >
        <div className="space-y-4">
          <Input
            label={t('privateTutor.serviceTitleLabel')}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Textarea
            label={t('privateTutor.serviceDescLabel')}
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label={t('privateTutor.subjectLabel')}
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              options={[
                { value: '', label: t('privateTutor.selectSubjectOption') },
                ...subjects.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
            <Input
              label={t('privateTutor.servicePriceLabel')}
              type="number"
              min={0}
              value={basePrice}
              onChange={(e) => setBasePrice(Number(e.target.value))}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label={t('privateTutor.durationMinLabel')}
              type="number"
              min={15}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
            />
            <Input
              label={t('privateTutor.bufferMinLabel')}
              type="number"
              min={0}
              value={bufferMinutes}
              onChange={(e) => setBufferMinutes(Number(e.target.value))}
            />
          </div>
          <div className="flex flex-wrap gap-6">
            <Switch
              checked={isOnlineAvailable}
              onChange={(nextChecked) => setIsOnlineAvailable(nextChecked)}
              label={t('privateTutor.onlineAvailableSwitch')}
            />
            <Switch
              checked={isActive}
              onChange={(nextChecked) => setIsActive(nextChecked)}
              label={t('common.active')}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              isSubmitting={isSubmitting}
              onClick={() => void handleSave()}
            >
              {t('common.save')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
