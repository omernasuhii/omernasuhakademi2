// FILE: src/pages/coach/events/CoachEventFormModal.tsx
import { useEffect, useState } from 'react';
import { Button, CitySelect, Input, Modal, Select, Switch, Textarea, toast } from '@/components/ui';
import {
  eventsService,
  type AcademyEventStatus,
} from '@/lib/services/events.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { AcademyEventDoc } from '@/lib/types/domains/engagement';

export interface CoachEventFormModalProps {
  open: boolean;
  onClose: () => void;
  editingEvent: AcademyEventDoc | null;
  organizerId: string;
  orgId: string | null;
  defaultCity?: string | null;
  onSaved: () => void | Promise<void>;
}

function toDatetimeLocalValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function CoachEventFormModal({
  open,
  onClose,
  editingEvent,
  organizerId,
  orgId,
  defaultCity,
  onSaved,
}: CoachEventFormModalProps) {
  const { t } = useI18nStore();

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('seminar');
  const [isOnline, setIsOnline] = useState(true);
  const [city, setCity] = useState('');
  const [locationText, setLocationText] = useState('');
  const [meetingUrl, setMeetingUrl] = useState('');
  const [startsAtStr, setStartsAtStr] = useState('');
  const [endsAtStr, setEndsAtStr] = useState('');
  const [capacityStr, setCapacityStr] = useState('50');
  const [ticketPriceStr, setTicketPriceStr] = useState('0');
  const [status, setStatus] = useState<AcademyEventStatus>('published');
  const [description, setDescription] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingEvent) {
      setTitle(editingEvent.title);
      setCategory(editingEvent.category || 'seminar');
      setIsOnline(Boolean(editingEvent.isOnline));
      setCity(editingEvent.city ?? '');
      setLocationText(editingEvent.locationText ?? '');
      setMeetingUrl(editingEvent.meetingUrl ?? '');
      const sDate =
        typeof editingEvent.startsAt?.toDate === 'function'
          ? editingEvent.startsAt.toDate()
          : new Date();
      const eDate =
        typeof editingEvent.endsAt?.toDate === 'function'
          ? editingEvent.endsAt.toDate()
          : new Date(sDate.getTime() + 60 * 60 * 1000);
      setStartsAtStr(toDatetimeLocalValue(sDate));
      setEndsAtStr(toDatetimeLocalValue(eDate));
      setCapacityStr(
        editingEvent.capacity !== null && editingEvent.capacity !== undefined
          ? String(editingEvent.capacity)
          : ''
      );
      setTicketPriceStr(String(editingEvent.ticketPrice ?? 0));
      setStatus((editingEvent.status as AcademyEventStatus) || 'published');
      setDescription(editingEvent.description ?? '');
    } else {
      const startDefault = new Date(Date.now() + 24 * 60 * 60 * 1000);
      startDefault.setHours(18, 0, 0, 0);
      const endDefault = new Date(startDefault.getTime() + 90 * 60 * 1000);
      setTitle('');
      setCategory('seminar');
      setIsOnline(true);
      setCity(defaultCity ?? '');
      setLocationText('');
      setMeetingUrl('');
      setStartsAtStr(toDatetimeLocalValue(startDefault));
      setEndsAtStr(toDatetimeLocalValue(endDefault));
      setCapacityStr('50');
      setTicketPriceStr('0');
      setStatus('published');
      setDescription('');
    }
  }, [open, editingEvent, defaultCity]);

  const handleSave = async (): Promise<void> => {
    setIsSubmitting(true);
    try {
      const parsedCap = capacityStr.trim() ? Number(capacityStr) : null;
      await eventsService.upsertAcademyEvent({
        id: editingEvent?.id,
        orgId: editingEvent ? editingEvent.orgId : orgId,
        organizerId,
        city: isOnline ? null : city.trim() || null,
        title,
        description: description.trim() || null,
        category,
        targetAudience: ['student'],
        isOnline,
        locationText: isOnline ? null : locationText.trim() || null,
        meetingUrl: isOnline ? meetingUrl.trim() || null : null,
        bannerUrl: editingEvent?.bannerUrl ?? null,
        startsAtDate: new Date(startsAtStr),
        endsAtDate: new Date(endsAtStr),
        capacity: parsedCap !== null && Number.isFinite(parsedCap) ? parsedCap : null,
        ticketPrice: Number(ticketPriceStr) || 0,
        status,
      });
      toast.success(t('events.savedSuccessToast'));
      await onSaved();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('events.saveError'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      size="lg"
      title={
        editingEvent ? t('events.editModalTitle') : t('events.createModalTitle')
      }
      footer={
        <>
          <Button variant="outline" disabled={isSubmitting} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            isSubmitting={isSubmitting}
            onClick={() => void handleSave()}
          >
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Input
          label={t('events.fieldTitle')}
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t('events.fieldTitlePlaceholder')}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <Select
            label={t('events.filterCategoryLabel')}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            options={['seminar', 'camp', 'workshop', 'webinar'].map((c) => ({
              value: c,
              label: t(`events.category_${c}`),
            }))}
          />
          <Select
            label={t('common.status')}
            value={status}
            onChange={(e) => setStatus(e.target.value as AcademyEventStatus)}
            options={['draft', 'published', 'cancelled', 'completed'].map((s) => ({
              value: s,
              label: t(`events.status_${s}`),
            }))}
          />
        </div>

        <Switch
          checked={isOnline}
          onChange={setIsOnline}
          label={t('events.fieldIsOnline')}
        />

        {isOnline ? (
          <Input
            label={t('events.fieldMeetingUrl')}
            placeholder="https://meet.google.com/..."
            value={meetingUrl}
            onChange={(e) => setMeetingUrl(e.target.value)}
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <CitySelect
              label={t('events.filterCityLabel')}
              value={city}
              onChange={(e) => setCity(e.target.value)}
            />
            <Input
              label={t('events.fieldLocationText')}
              value={locationText}
              onChange={(e) => setLocationText(e.target.value)}
            />
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <Input
            type="datetime-local"
            label={t('events.fieldStartsAt')}
            required
            value={startsAtStr}
            onChange={(e) => setStartsAtStr(e.target.value)}
          />
          <Input
            type="datetime-local"
            label={t('events.fieldEndsAt')}
            required
            value={endsAtStr}
            onChange={(e) => setEndsAtStr(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <Input
            type="number"
            min={1}
            max={10000}
            label={t('events.fieldCapacity')}
            value={capacityStr}
            onChange={(e) => setCapacityStr(e.target.value)}
          />
          <Input
            type="number"
            min={0}
            label={t('events.fieldTicketPrice')}
            value={ticketPriceStr}
            onChange={(e) => setTicketPriceStr(e.target.value)}
          />
        </div>

        <Textarea
          label={t('events.fieldDescription')}
          rows={3}
          maxLength={2000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
    </Modal>
  );
}
