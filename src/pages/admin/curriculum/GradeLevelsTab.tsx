// FILE: src/pages/admin/curriculum/GradeLevelsTab.tsx
import { useMemo, useState } from 'react';
import { Edit2, Plus } from 'lucide-react';
import {
  Badge,
  Button,
  type ColumnDef,
  DataTable,
  FormField,
  Input,
  Modal,
  Select,
  Switch,
  toast,
} from '@/components/ui';
import { AppError, slugifyCurriculumId, taxonomyService } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { taxonomyStore, useTaxonomyStore } from '@/lib/stores/taxonomyStore';
import { ACADEMIC_GRADE_CATEGORIES } from '@/lib/types/constants';
import type {
  AcademicGradeCategory,
  AcademicGradeLevel,
  CurriculumLevelDoc,
} from '@/lib/types/domains/academic';

export interface GradeLevelsTabProps {
  levels: readonly CurriculumLevelDoc[];
  canManage: boolean;
}

interface GradeFormState {
  id: string;
  code: string;
  label: string;
  category: AcademicGradeCategory;
  orderIndex: string;
  allowedTrackIds: string[];
  requiresTrackSelection: boolean;
  defaultExamLevelIds: string[];
  activeCurriculumVersion: string;
  isActive: boolean;
  isEditing: boolean;
}

const EMPTY_FORM: GradeFormState = {
  id: '',
  code: '',
  label: '',
  category: ACADEMIC_GRADE_CATEGORIES.HIGH_SCHOOL,
  orderIndex: '10',
  allowedTrackIds: ['genel'],
  requiresTrackSelection: false,
  defaultExamLevelIds: [],
  activeCurriculumVersion: '2018_classic',
  isActive: true,
  isEditing: false,
};

export function GradeLevelsTab({ levels, canManage }: GradeLevelsTabProps) {
  const { t } = useI18nStore();
  const { taxonomy } = useTaxonomyStore();
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<GradeFormState>(EMPTY_FORM);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const sortedGrades = useMemo(
    () =>
      [...taxonomy.gradeLevels].sort((a, b) => a.orderIndex - b.orderIndex),
    [taxonomy.gradeLevels]
  );

  const trackNameById = useMemo(
    () => new Map(taxonomy.tracks.map((tr) => [tr.id, tr.shortLabel || tr.label])),
    [taxonomy.tracks]
  );

  const levelNameById = useMemo(
    () => new Map(levels.map((lvl) => [lvl.id, lvl.shortName || lvl.name])),
    [levels]
  );

  const categoryOptions = useMemo(
    () => [
      { value: ACADEMIC_GRADE_CATEGORIES.MIDDLE_SCHOOL, label: t('taxonomyAdmin.catMiddleSchool') },
      { value: ACADEMIC_GRADE_CATEGORIES.HIGH_SCHOOL, label: t('taxonomyAdmin.catHighSchool') },
      { value: ACADEMIC_GRADE_CATEGORIES.GRADUATE, label: t('taxonomyAdmin.catGraduate') },
      { value: ACADEMIC_GRADE_CATEGORIES.ADULT_EXAM, label: t('taxonomyAdmin.catAdultExam') },
      { value: ACADEMIC_GRADE_CATEGORIES.CUSTOM, label: t('taxonomyAdmin.catCustom') },
    ],
    [t]
  );

  const versionOptions = useMemo(
    () =>
      taxonomy.curriculumVersions.map((v) => ({
        value: v.code,
        label: v.label,
      })),
    [taxonomy.curriculumVersions]
  );

  const openCreateModal = () => {
    const nextOrder =
      sortedGrades.length > 0
        ? Math.max(...sortedGrades.map((g) => g.orderIndex)) + 10
        : 10;
    setForm({
      ...EMPTY_FORM,
      orderIndex: String(nextOrder),
      activeCurriculumVersion:
        taxonomy.curriculumVersions[0]?.code ?? '2018_classic',
    });
    setModalOpen(true);
  };

  const openEditModal = (grade: AcademicGradeLevel) => {
    setForm({
      id: grade.id,
      code: grade.code,
      label: grade.label,
      category: grade.category,
      orderIndex: String(grade.orderIndex),
      allowedTrackIds: [...grade.allowedTrackIds],
      requiresTrackSelection: grade.requiresTrackSelection,
      defaultExamLevelIds: [...grade.defaultExamLevelIds],
      activeCurriculumVersion: grade.activeCurriculumVersion,
      isActive: grade.isActive,
      isEditing: true,
    });
    setModalOpen(true);
  };

  const toggleSelection = (
    field: 'allowedTrackIds' | 'defaultExamLevelIds',
    value: string
  ) => {
    setForm((prev) => {
      const current = prev[field];
      const next = current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value];
      return { ...prev, [field]: next };
    });
  };

  const persistGrades = async (nextGrades: AcademicGradeLevel[]) => {
    const saved = await taxonomyService.saveAcademicTaxonomy({
      ...taxonomy,
      gradeLevels: nextGrades,
    });
    taxonomyStore.setTaxonomySnapshot(saved);
  };

  const handleSave = async () => {
    if (isSubmitting) return;
    const cleanLabel = form.label.trim();
    const cleanCode = slugifyCurriculumId(form.code || cleanLabel);
    const resolvedId = form.isEditing ? form.id : slugifyCurriculumId(form.id || cleanCode);
    if (!cleanLabel || !resolvedId) {
      toast.error(t('taxonomyAdmin.gradeRequiredError'));
      return;
    }

    const nextItem: AcademicGradeLevel = {
      id: resolvedId,
      code: cleanCode || resolvedId,
      label: cleanLabel,
      category: form.category,
      orderIndex: Math.max(0, Math.round(Number(form.orderIndex) || 0)),
      allowedTrackIds:
        form.allowedTrackIds.length > 0 ? form.allowedTrackIds : ['genel'],
      requiresTrackSelection: form.requiresTrackSelection,
      defaultExamLevelIds: form.defaultExamLevelIds,
      activeCurriculumVersion:
        form.activeCurriculumVersion || '2018_classic',
      isActive: form.isActive,
    };

    setIsSubmitting(true);
    try {
      const exists = taxonomy.gradeLevels.some((g) => g.id === resolvedId);
      const nextGrades = exists
        ? taxonomy.gradeLevels.map((g) => (g.id === resolvedId ? nextItem : g))
        : [...taxonomy.gradeLevels, nextItem];
      await persistGrades(nextGrades);
      toast.success(t('taxonomyAdmin.gradeSavedToast'));
      setModalOpen(false);
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleActive = async (
    grade: AcademicGradeLevel,
    nextVal: boolean
  ) => {
    if (!canManage || togglingId) return;
    setTogglingId(grade.id);
    try {
      const nextGrades = taxonomy.gradeLevels.map((g) =>
        g.id === grade.id ? { ...g, isActive: nextVal } : g
      );
      await persistGrades(nextGrades);
      toast.success(t('taxonomyAdmin.gradeToggledToast'));
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setTogglingId(null);
    }
  };

  const columns: ColumnDef<AcademicGradeLevel>[] = [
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
      label: t('taxonomyAdmin.colGradeLabel'),
      sortable: true,
      render: (row) => (
        <div className="min-w-0">
          <div className="font-semibold text-[var(--text-primary)]">
            {row.label}
          </div>
          <code className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {row.id} • {row.activeCurriculumVersion}
          </code>
        </div>
      ),
    },
    {
      key: 'allowedTrackIds',
      label: t('taxonomyAdmin.colAllowedTracks'),
      render: (row) => (
        <div className="flex flex-wrap gap-1">
          {row.allowedTrackIds.map((trId) => (
            <Badge key={trId} tone="info" size="sm">
              {trackNameById.get(trId) ?? trId}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      key: 'defaultExamLevelIds',
      label: t('taxonomyAdmin.colDefaultExams'),
      render: (row) => (
        <div className="flex flex-wrap gap-1">
          {row.defaultExamLevelIds.length === 0 ? (
            <span className="text-[var(--text-muted)]">—</span>
          ) : (
            row.defaultExamLevelIds.map((lvlId) => (
              <Badge key={lvlId} tone="accent" size="sm">
                {levelNameById.get(lvlId) ?? lvlId}
              </Badge>
            ))
          )}
        </div>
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
        data={sortedGrades}
        getRowKey={(row) => row.id}
        emptyTitle={t('taxonomyAdmin.gradesEmptyTitle')}
        emptyDescription={t('taxonomyAdmin.gradesEmptyDesc')}
        emptyActionLabel={
          canManage ? t('taxonomyAdmin.newGradeCta') : undefined
        }
        onEmptyAction={canManage ? openCreateModal : undefined}
        toolbar={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
              {t('taxonomyAdmin.gradesTabHint')}
            </p>
            {canManage && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                onClick={openCreateModal}
              >
                {t('taxonomyAdmin.newGradeCta')}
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
            ? t('taxonomyAdmin.editGradeTitle')
            : t('taxonomyAdmin.createGradeTitle')
        }
        size="lg"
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
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Input
              label={t('taxonomyAdmin.fieldGradeLabel')}
              placeholder="Örn: 11. Sınıf"
              required
              value={form.label}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, label: e.target.value }))
              }
            />
            <Input
              label={t('taxonomyAdmin.fieldGradeCode')}
              placeholder="Örn: 11_sinif"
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label={t('taxonomyAdmin.fieldCategoryLabel')}
              options={categoryOptions}
              value={form.category}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  category: e.target.value as AcademicGradeCategory,
                }))
              }
            />
            <Select
              label={t('taxonomyAdmin.fieldCurriculumVersionLabel')}
              options={versionOptions}
              value={form.activeCurriculumVersion}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  activeCurriculumVersion: e.target.value,
                }))
              }
            />
          </div>

          <FormField label={t('taxonomyAdmin.fieldAllowedTracksLabel')}>
            <div className="flex flex-wrap gap-2">
              {taxonomy.tracks.map((tr) => {
                const active = form.allowedTrackIds.includes(tr.id);
                return (
                  <Button
                    key={tr.id}
                    type="button"
                    size="sm"
                    variant={active ? 'primary' : 'outline'}
                    onClick={() => toggleSelection('allowedTrackIds', tr.id)}
                  >
                    {tr.shortLabel || tr.label}
                  </Button>
                );
              })}
            </div>
          </FormField>

          <FormField label={t('taxonomyAdmin.fieldDefaultExamLevelsLabel')}>
            <div className="flex flex-wrap gap-2">
              {levels.map((lvl) => {
                const active = form.defaultExamLevelIds.includes(lvl.id);
                return (
                  <Button
                    key={lvl.id}
                    type="button"
                    size="sm"
                    variant={active ? 'primary' : 'outline'}
                    onClick={() =>
                      toggleSelection('defaultExamLevelIds', lvl.id)
                    }
                  >
                    {lvl.shortName || lvl.name}
                  </Button>
                );
              })}
            </div>
          </FormField>

          <Switch
            label={t('taxonomyAdmin.fieldRequiresTrackLabel')}
            description={t('taxonomyAdmin.fieldRequiresTrackDesc')}
            checked={form.requiresTrackSelection}
            onChange={(checked) =>
              setForm((prev) => ({ ...prev, requiresTrackSelection: checked }))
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
