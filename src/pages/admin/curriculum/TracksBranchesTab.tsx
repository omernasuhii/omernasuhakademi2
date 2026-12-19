// FILE: src/pages/admin/curriculum/TracksBranchesTab.tsx
import { useMemo, useState } from 'react';
import { Edit2, Plus } from 'lucide-react';
import {
  Badge,
  Button,
  type ColumnDef,
  DataTable,
  Input,
  Modal,
  Switch,
  Textarea,
  toast,
} from '@/components/ui';
import { AppError, slugifyCurriculumId, taxonomyService } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { taxonomyStore, useTaxonomyStore } from '@/lib/stores/taxonomyStore';
import type { AcademicTrack } from '@/lib/types/domains/academic';

export interface TracksBranchesTabProps {
  canManage: boolean;
}

interface TrackFormState {
  id: string;
  code: string;
  label: string;
  shortLabel: string;
  description: string;
  orderIndex: string;
  isActive: boolean;
  isEditing: boolean;
}

const EMPTY_FORM: TrackFormState = {
  id: '',
  code: '',
  label: '',
  shortLabel: '',
  description: '',
  orderIndex: '10',
  isActive: true,
  isEditing: false,
};

export function TracksBranchesTab({ canManage }: TracksBranchesTabProps) {
  const { t } = useI18nStore();
  const { taxonomy } = useTaxonomyStore();
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<TrackFormState>(EMPTY_FORM);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const sortedTracks = useMemo(
    () => [...taxonomy.tracks].sort((a, b) => a.orderIndex - b.orderIndex),
    [taxonomy.tracks]
  );

  const openCreateModal = () => {
    const nextOrder =
      sortedTracks.length > 0
        ? Math.max(...sortedTracks.map((tr) => tr.orderIndex)) + 10
        : 10;
    setForm({ ...EMPTY_FORM, orderIndex: String(nextOrder) });
    setModalOpen(true);
  };

  const openEditModal = (track: AcademicTrack) => {
    setForm({
      id: track.id,
      code: track.code,
      label: track.label,
      shortLabel: track.shortLabel,
      description: track.description ?? '',
      orderIndex: String(track.orderIndex),
      isActive: track.isActive,
      isEditing: true,
    });
    setModalOpen(true);
  };

  const persistTracks = async (nextTracks: AcademicTrack[]) => {
    const saved = await taxonomyService.saveAcademicTaxonomy({
      ...taxonomy,
      tracks: nextTracks,
    });
    taxonomyStore.setTaxonomySnapshot(saved);
  };

  const handleSave = async () => {
    if (isSubmitting) return;
    const cleanLabel = form.label.trim();
    const cleanShort = form.shortLabel.trim() || cleanLabel.slice(0, 12);
    const cleanCode = (form.code.trim() || slugifyCurriculumId(cleanShort)).toUpperCase();
    const resolvedId = form.isEditing
      ? form.id
      : slugifyCurriculumId(form.id || cleanCode || cleanLabel);

    if (!cleanLabel || !resolvedId) {
      toast.error(t('taxonomyAdmin.trackRequiredError'));
      return;
    }

    const nextItem: AcademicTrack = {
      id: resolvedId,
      code: cleanCode,
      label: cleanLabel,
      shortLabel: cleanShort,
      description: form.description.trim(),
      orderIndex: Math.max(0, Math.round(Number(form.orderIndex) || 0)),
      isActive: form.isActive,
    };

    setIsSubmitting(true);
    try {
      const exists = taxonomy.tracks.some((tr) => tr.id === resolvedId);
      const nextTracks = exists
        ? taxonomy.tracks.map((tr) => (tr.id === resolvedId ? nextItem : tr))
        : [...taxonomy.tracks, nextItem];
      await persistTracks(nextTracks);
      toast.success(t('taxonomyAdmin.trackSavedToast'));
      setModalOpen(false);
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleActive = async (track: AcademicTrack, nextVal: boolean) => {
    if (!canManage || togglingId) return;
    setTogglingId(track.id);
    try {
      const nextTracks = taxonomy.tracks.map((tr) =>
        tr.id === track.id ? { ...tr, isActive: nextVal } : tr
      );
      await persistTracks(nextTracks);
      toast.success(t('taxonomyAdmin.trackToggledToast'));
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setTogglingId(null);
    }
  };

  const columns: ColumnDef<AcademicTrack>[] = [
    {
      key: 'orderIndex',
      label: t('adminCurriculum.colSortOrder'),
      sortable: true,
      widthClassName: 'w-20',
      render: (row) => (
        <span className="tabular-nums font-semibold text-[var(--text-secondary)]">
          {row.orderIndex}
        </span>
      ),
    },
    {
      key: 'label',
      label: t('taxonomyAdmin.colTrackLabel'),
      sortable: true,
      render: (row) => (
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[var(--text-primary)]">
              {row.label}
            </span>
            <Badge tone="accent" size="sm">
              {row.shortLabel}
            </Badge>
          </div>
          {row.description && (
            <p className="mt-0.5 text-[length:var(--text-xs)] text-[var(--text-secondary)] line-clamp-1">
              {row.description}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'code',
      label: t('adminCurriculum.colSlugId'),
      render: (row) => (
        <code className="text-[length:var(--text-xs)] px-2 py-0.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
          {row.id} ({row.code})
        </code>
      ),
    },
    {
      key: 'isActive',
      label: t('common.status'),
      align: 'center',
      render: (row) => (
        <Switch
          checked={row.isActive}
          disabled={!canManage || togglingId === row.id}
          onChange={(nextVal) => void handleToggleActive(row, nextVal)}
        />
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

  return (
    <div className="space-y-4">
      <DataTable
        columns={columns}
        data={sortedTracks}
        getRowKey={(row) => row.id}
        emptyTitle={t('taxonomyAdmin.tracksEmptyTitle')}
        emptyDescription={t('taxonomyAdmin.tracksEmptyDesc')}
        emptyActionLabel={
          canManage ? t('taxonomyAdmin.newTrackCta') : undefined
        }
        onEmptyAction={canManage ? openCreateModal : undefined}
        toolbar={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
              {t('taxonomyAdmin.tracksTabHint')}
            </p>
            {canManage && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                onClick={openCreateModal}
              >
                {t('taxonomyAdmin.newTrackCta')}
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
            ? t('taxonomyAdmin.editTrackTitle')
            : t('taxonomyAdmin.createTrackTitle')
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('taxonomyAdmin.fieldTrackLabel')}
              placeholder="Örn: Sayısal"
              required
              value={form.label}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, label: e.target.value }))
              }
            />
            <Input
              label={t('taxonomyAdmin.fieldTrackShortLabel')}
              placeholder="Örn: SAY"
              required
              value={form.shortLabel}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, shortLabel: e.target.value }))
              }
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('taxonomyAdmin.fieldTrackCode')}
              placeholder="Örn: SAY"
              disabled={form.isEditing}
              value={form.code}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, code: e.target.value }))
              }
            />
            <Input
              type="number"
              min={0}
              label={t('adminCurriculum.fieldSortOrderLabel')}
              value={form.orderIndex}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, orderIndex: e.target.value }))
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

          <Switch
            label={t('adminCurriculum.fieldIsActiveLabel')}
            description={t('adminCurriculum.fieldIsActiveDesc')}
            checked={form.isActive}
            onChange={(checked) =>
              setForm((prev) => ({ ...prev, isActive: checked }))
            }
          />
        </div>
      </Modal>
    </div>
  );
}
