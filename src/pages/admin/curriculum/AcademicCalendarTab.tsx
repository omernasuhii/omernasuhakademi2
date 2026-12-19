// FILE: src/pages/admin/curriculum/AcademicCalendarTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { CalendarDays, Edit2, Plus } from 'lucide-react';
import {
  Badge,
  Button,
  type ColumnDef,
  DataTable,
  FormField,
  Input,
  Modal,
  Select,
  SkeletonLoader,
  Textarea,
  toast,
} from '@/components/ui';
import { AppError, curriculumService } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { ROLE_IDS } from '@/lib/types/constants';
import type { AcademicCalendarDoc } from '@/lib/types/domains/engagement';
import {
  CALENDAR_TARGET_AUDIENCES,
  getCalendarCategoryLabel,
  getCalendarCategoryOptions,
  getCalendarCategoryTone,
} from './curriculum-ui-helpers';

export interface AcademicCalendarTabProps {
  canManage: boolean;
}

interface CalendarFormState {
  id: string;
  title: string;
  description: string;
  category: string;
  startDate: string;
  endDate: string;
  targetAudience: string[];
  isEditing: boolean;
}

const EMPTY_FORM: CalendarFormState = {
  id: '',
  title: '',
  description: '',
  category: 'osym',
  startDate: '',
  endDate: '',
  targetAudience: [ROLE_IDS.STUDENT, ROLE_IDS.COACH],
  isEditing: false,
};

export function AcademicCalendarTab({ canManage }: AcademicCalendarTabProps) {
  const { t } = useI18nStore();
  const [events, setEvents] = useState<AcademicCalendarDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [cursor, setCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [fromDateFilter, setFromDateFilter] = useState<string>('');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<CalendarFormState>(EMPTY_FORM);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const filterCategoryOptions = useMemo(
    () => getCalendarCategoryOptions(t, true),
    [t]
  );
  const modalCategoryOptions = useMemo(
    () => getCalendarCategoryOptions(t, false),
    [t]
  );

  const fetchEvents = useCallback(
    async (nextCursor: QueryDocumentSnapshot<DocumentData> | null, append: boolean) => {
      if (append) {
        setIsLoadingMore(true);
      } else {
        setLoading(true);
      }

      try {
        const res = await curriculumService.listCalendarEvents({
          orgId: null,
          category: categoryFilter,
          fromDate: fromDateFilter || undefined,
          cursor: nextCursor,
          limit: 25,
        });
        setEvents((prev) => (append ? [...prev, ...res.items] : res.items));
        setCursor(res.lastCursor);
        setHasMore(res.hasMore);
      } catch (err) {
        toast.error(
          err instanceof AppError ? err.message : t('errors.unknown_error')
        );
      } finally {
        setLoading(false);
        setIsLoadingMore(false);
      }
    },
    [categoryFilter, fromDateFilter, t]
  );

  useEffect(() => {
    void fetchEvents(null, false);
  }, [fetchEvents]);

  const openCreateModal = () => {
    const todayIso = new Date().toISOString().slice(0, 10);
    setForm({
      ...EMPTY_FORM,
      startDate: todayIso,
      endDate: todayIso,
    });
    setModalOpen(true);
  };

  const openEditModal = (ev: AcademicCalendarDoc) => {
    setForm({
      id: ev.id,
      title: ev.title,
      description: ev.description ?? '',
      category: ev.category,
      startDate: ev.startDate,
      endDate: ev.endDate,
      targetAudience: [...ev.targetAudience],
      isEditing: true,
    });
    setModalOpen(true);
  };

  const toggleAudience = (roleId: string) => {
    setForm((prev) => {
      const exists = prev.targetAudience.includes(roleId);
      const next = exists
        ? prev.targetAudience.filter((r) => r !== roleId)
        : [...prev.targetAudience, roleId];
      return { ...prev, targetAudience: next };
    });
  };

  const handleSave = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      if (form.isEditing && form.id) {
        await curriculumService.updateCalendarEvent(form.id, {
          title: form.title,
          description: form.description || null,
          category: form.category,
          targetAudience: form.targetAudience,
          startDate: form.startDate,
          endDate: form.endDate,
        });
      } else {
        await curriculumService.createCalendarEvent({
          orgId: null,
          title: form.title,
          description: form.description || null,
          category: form.category,
          targetAudience: form.targetAudience,
          startDate: form.startDate,
          endDate: form.endDate,
        });
      }
      toast.success(t('adminCurriculum.calendarSavedToast'));
      setModalOpen(false);
      await fetchEvents(null, false);
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const columns: ColumnDef<AcademicCalendarDoc>[] = [
    {
      key: 'startDate',
      label: t('adminCurriculum.colDateRange'),
      sortable: true,
      render: (row) => (
        <div className="inline-flex items-center gap-2 tabular-nums text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
          <CalendarDays
            className="h-4 w-4 text-[var(--text-muted)] shrink-0"
            aria-hidden="true"
          />
          <span>
            {row.startDate === row.endDate
              ? row.startDate
              : `${row.startDate} → ${row.endDate}`}
          </span>
        </div>
      ),
    },
    {
      key: 'title',
      label: t('adminCurriculum.colEventTitle'),
      sortable: true,
      render: (row) => (
        <div className="min-w-0">
          <div className="font-semibold text-[var(--text-primary)]">
            {row.title}
          </div>
          {row.description && (
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5 line-clamp-1">
              {row.description}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'category',
      label: t('adminCurriculum.colEventCategory'),
      sortable: true,
      render: (row) => (
        <Badge tone={getCalendarCategoryTone(row.category)} size="sm">
          {getCalendarCategoryLabel(row.category, t)}
        </Badge>
      ),
    },
    {
      key: 'targetAudience',
      label: t('adminCurriculum.colTargetAudience'),
      render: (row) => (
        <div className="flex flex-wrap gap-1">
          {row.targetAudience.map((aud) => (
            <Badge key={aud} tone="neutral" size="sm">
              {aud}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <Button
          variant="outline"
          size="sm"
          disabled={!canManage}
          leftIcon={<Edit2 className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={() => openEditModal(row)}
        >
          {t('common.edit')}
        </Button>
      ),
    },
  ];

  if (loading) {
    return <SkeletonLoader variant="table" count={5} />;
  }

  return (
    <div className="space-y-4">
      <DataTable
        columns={columns}
        data={events}
        getRowKey={(row) => row.id}
        hasMore={hasMore}
        isLoadingMore={isLoadingMore}
        onLoadMore={() => void fetchEvents(cursor, true)}
        emptyTitle={t('adminCurriculum.calendarEmptyTitle')}
        emptyDescription={t('adminCurriculum.calendarEmptyDesc')}
        emptyActionLabel={
          canManage ? t('adminCurriculum.newCalendarEventCta') : undefined
        }
        onEmptyAction={canManage ? openCreateModal : undefined}
        toolbar={
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-56">
                <Select
                  label={t('adminCurriculum.fieldEventCategoryLabel')}
                  options={filterCategoryOptions}
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                />
              </div>
              <div className="w-48">
                <Input
                  type="date"
                  label={t('adminCurriculum.filterFromDateLabel')}
                  value={fromDateFilter}
                  onChange={(e) => setFromDateFilter(e.target.value)}
                />
              </div>
            </div>
            {canManage && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                onClick={openCreateModal}
              >
                {t('adminCurriculum.newCalendarEventCta')}
              </Button>
            )}
          </div>
        }
      />

      <Modal
        open={modalOpen}
        onClose={() => {
          if (!isSubmitting) setModalOpen(false);
        }}
        title={
          form.isEditing
            ? t('adminCurriculum.editCalendarEventTitle')
            : t('adminCurriculum.createCalendarEventTitle')
        }
        size="md"
        footer={
          <>
            <Button
              variant="outline"
              disabled={isSubmitting}
              onClick={() => setModalOpen(false)}
            >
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
            label={t('adminCurriculum.fieldEventTitleLabel')}
            placeholder={t('adminCurriculum.fieldEventTitlePlaceholder')}
            required
            value={form.title}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, title: e.target.value }))
            }
          />

          <Select
            label={t('adminCurriculum.fieldEventCategoryLabel')}
            options={modalCategoryOptions}
            value={form.category}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, category: e.target.value }))
            }
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              type="date"
              required
              label={t('adminCurriculum.fieldStartDateLabel')}
              value={form.startDate}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, startDate: e.target.value }))
              }
            />
            <Input
              type="date"
              required
              label={t('adminCurriculum.fieldEndDateLabel')}
              value={form.endDate}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, endDate: e.target.value }))
              }
            />
          </div>

          <Textarea
            label={t('adminCurriculum.fieldDescriptionLabel')}
            rows={2}
            value={form.description}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, description: e.target.value }))
            }
          />

          <FormField label={t('adminCurriculum.fieldTargetAudienceLabel')}>
            <div className="flex flex-wrap gap-2">
              {CALENDAR_TARGET_AUDIENCES.map((roleId) => {
                const selected = form.targetAudience.includes(roleId);
                return (
                  <Button
                    key={roleId}
                    type="button"
                    size="sm"
                    variant={selected ? 'primary' : 'outline'}
                    onClick={() => toggleAudience(roleId)}
                  >
                    {roleId}
                  </Button>
                );
              })}
            </div>
          </FormField>
        </div>
      </Modal>
    </div>
  );
}
