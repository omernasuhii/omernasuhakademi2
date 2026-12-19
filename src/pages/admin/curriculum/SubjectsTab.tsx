// FILE: src/pages/admin/curriculum/SubjectsTab.tsx
import { useMemo, useState } from 'react';
import { Edit2, Plus } from 'lucide-react';
import {
  Badge,
  Button,
  type ColumnDef,
  DataTable,
  Select,
  type SelectOption,
  Switch,
  toast,
} from '@/components/ui';
import { AppError, curriculumService } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useTaxonomyStore } from '@/lib/stores/taxonomyStore';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
  CurriculumTaskTypeDoc,
} from '@/lib/types/domains/academic';
import { getColorSwatchClass } from './curriculum-ui-helpers';
import { SubjectFormModal } from './SubjectFormModal';

export interface SubjectsTabProps {
  levels: readonly CurriculumLevelDoc[];
  subjects: readonly CurriculumSubjectDoc[];
  taskTypes: readonly CurriculumTaskTypeDoc[];
  canManage: boolean;
  onSubjectsChanged: () => Promise<void>;
}

export function SubjectsTab({
  levels,
  subjects,
  taskTypes,
  canManage,
  onSubjectsChanged,
}: SubjectsTabProps) {
  const { t } = useI18nStore();
  const { taxonomy } = useTaxonomyStore();
  const [levelFilter, setLevelFilter] = useState<string>('all');
  const [trackFilter, setTrackFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] =
    useState<CurriculumSubjectDoc | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const levelMap = useMemo(
    () => new Map(levels.map((l) => [l.id, l])),
    [levels]
  );

  const trackNameById = useMemo(
    () => new Map(taxonomy.tracks.map((tr) => [tr.id, tr.shortLabel || tr.label])),
    [taxonomy.tracks]
  );

  const levelFilterOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: t('adminCurriculum.filterAllLevels') },
      ...levels.map((lvl) => ({
        value: lvl.id,
        label: `${lvl.shortName} — ${lvl.name}`,
      })),
    ],
    [levels, t]
  );

  const trackFilterOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: t('taxonomyAdmin.filterAllTracks') },
      ...taxonomy.tracks.map((tr) => ({
        value: tr.id,
        label: `${tr.label} (${tr.shortLabel})`,
      })),
    ],
    [taxonomy.tracks, t]
  );

  const filteredSubjects = useMemo(() => {
    return subjects.filter((s) => {
      if (levelFilter !== 'all' && !s.levelIds.includes(levelFilter)) {
        return false;
      }
      if (trackFilter !== 'all') {
        const matchedTrack = taxonomy.tracks.find((tr) => tr.id === trackFilter);
        const inApplicable = (s.applicableTrackIds ?? []).includes(trackFilter);
        const inBranchMap = matchedTrack
          ? Object.values(s.branchCodesByLevel ?? {}).some((codes) =>
              codes.includes(matchedTrack.code)
            )
          : false;
        if (!inApplicable && !inBranchMap) {
          return false;
        }
      }
      return true;
    });
  }, [subjects, levelFilter, trackFilter, taxonomy.tracks]);

  const defaultSortOrder =
    subjects.length > 0
      ? Math.max(...subjects.map((s) => s.sortOrder)) + 10
      : 10;

  const defaultLevelIds = useMemo(
    () => (levelFilter !== 'all' ? [levelFilter] : levels[0] ? [levels[0].id] : []),
    [levelFilter, levels]
  );

  const openCreateModal = () => {
    setEditingSubject(null);
    setModalOpen(true);
  };

  const openEditModal = (subject: CurriculumSubjectDoc) => {
    setEditingSubject(subject);
    setModalOpen(true);
  };

  const handleToggleActive = async (
    subject: CurriculumSubjectDoc,
    nextVal: boolean
  ) => {
    if (!canManage || togglingId) return;
    setTogglingId(subject.id);
    try {
      await curriculumService.toggleSubjectActive(subject.id, nextVal);
      toast.success(t('adminCurriculum.subjectToggledToast'));
      await onSubjectsChanged();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setTogglingId(null);
    }
  };

  const columns: ColumnDef<CurriculumSubjectDoc>[] = [
    {
      key: 'sortOrder',
      label: t('adminCurriculum.colSortOrder'),
      sortable: true,
      widthClassName: 'w-20',
      render: (row) => (
        <span className="tabular-nums font-semibold text-[var(--text-secondary)]">
          {row.sortOrder}
        </span>
      ),
    },
    {
      key: 'name',
      label: t('adminCurriculum.colSubjectName'),
      sortable: true,
      render: (row) => (
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className={`h-3 w-3 shrink-0 rounded-[var(--radius-full)] ${getColorSwatchClass(row.color)}`}
          />
          <div className="min-w-0">
            <div className="font-semibold text-[var(--text-primary)]">
              {row.name}
            </div>
            <code className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {row.id}
              {row.curriculumVersion ? ` • ${row.curriculumVersion}` : ''}
            </code>
          </div>
        </div>
      ),
    },
    {
      key: 'levelIds',
      label: t('adminCurriculum.colConnectedLevels'),
      render: (row) => (
        <div className="flex flex-wrap gap-1">
          {row.levelIds.map((lvlId) => (
            <Badge key={lvlId} tone="accent" size="sm">
              {levelMap.get(lvlId)?.shortName ?? lvlId}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      key: 'applicableTrackIds',
      label: t('adminCurriculum.colBranches'),
      render: (row) => {
        const trackIds = row.applicableTrackIds ?? [];
        if (trackIds.length > 0) {
          return (
            <div className="flex flex-wrap gap-1">
              {trackIds.map((trId) => (
                <Badge key={trId} tone="info" size="sm">
                  {trackNameById.get(trId) ?? trId}
                </Badge>
              ))}
            </div>
          );
        }
        const entries = Object.entries(row.branchCodesByLevel).filter(
          ([, codes]) => codes.length > 0
        );
        if (entries.length === 0) {
          return <span className="text-[var(--text-muted)]">—</span>;
        }
        return (
          <div className="flex flex-wrap gap-1">
            {entries.map(([lvlId, codes]) => (
              <Badge key={lvlId} tone="info" size="sm">
                {(levelMap.get(lvlId)?.shortName ?? lvlId) +
                  ': ' +
                  codes.join('/')}
              </Badge>
            ))}
          </div>
        );
      },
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
        data={filteredSubjects}
        getRowKey={(row) => row.id}
        emptyTitle={t('adminCurriculum.subjectsEmptyTitle')}
        emptyDescription={t('adminCurriculum.subjectsEmptyDesc')}
        emptyActionLabel={
          canManage ? t('adminCurriculum.newSubjectCta') : undefined
        }
        onEmptyAction={canManage ? openCreateModal : undefined}
        toolbar={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="w-56">
                <Select
                  options={levelFilterOptions}
                  value={levelFilter}
                  onChange={(e) => setLevelFilter(e.target.value)}
                />
              </div>
              <div className="w-56">
                <Select
                  options={trackFilterOptions}
                  value={trackFilter}
                  onChange={(e) => setTrackFilter(e.target.value)}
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
                {t('adminCurriculum.newSubjectCta')}
              </Button>
            )}
          </div>
        }
      />

      <SubjectFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        subject={editingSubject}
        levels={levels}
        taskTypes={taskTypes}
        defaultSortOrder={defaultSortOrder}
        defaultLevelIds={defaultLevelIds}
        onSaved={onSubjectsChanged}
      />
    </div>
  );
}
