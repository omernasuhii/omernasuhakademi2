// FILE: src/pages/admin/curriculum/SubjectFormModal.tsx
import { useEffect, useMemo, useState } from 'react';
import {
  Button,
  FormField,
  Input,
  Modal,
  Select,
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
import {
  COLOR_TOKEN_VALUES,
  getColorSelectOptions,
} from './curriculum-ui-helpers';

export interface SubjectFormModalProps {
  open: boolean;
  onClose: () => void;
  subject: CurriculumSubjectDoc | null;
  levels: readonly CurriculumLevelDoc[];
  taskTypes: readonly CurriculumTaskTypeDoc[];
  defaultSortOrder: number;
  defaultLevelIds: string[];
  onSaved: () => Promise<void>;
}

export function SubjectFormModal({
  open,
  onClose,
  subject,
  levels,
  taskTypes,
  defaultSortOrder,
  defaultLevelIds,
  onSaved,
}: SubjectFormModalProps) {
  const { t } = useI18nStore();
  const { taxonomy } = useTaxonomyStore();
  const colorOptions = useMemo(() => getColorSelectOptions(t), [t]);
  const levelMap = useMemo(() => new Map(levels.map((l) => [l.id, l])), [levels]);

  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(COLOR_TOKEN_VALUES[0]);
  const [sortOrder, setSortOrder] = useState('10');
  const [levelIds, setLevelIds] = useState<string[]>([]);
  const [taskTypeIds, setTaskTypeIds] = useState<string[]>([]);
  const [branchCodesByLevel, setBranchCodesByLevel] = useState<
    Record<string, string[]>
  >({});
  const [applicableGradeIds, setApplicableGradeIds] = useState<string[]>([]);
  const [applicableTrackIds, setApplicableTrackIds] = useState<string[]>([]);
  const [curriculumVersion, setCurriculumVersion] = useState('2018_classic');
  const [isActive, setIsActive] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isEditing = Boolean(subject);

  useEffect(() => {
    if (!open) return;
    if (subject) {
      setId(subject.id);
      setName(subject.name);
      setColor(subject.color ?? COLOR_TOKEN_VALUES[0]);
      setSortOrder(String(subject.sortOrder));
      setLevelIds([...subject.levelIds]);
      setTaskTypeIds([...subject.taskTypeIds]);
      setBranchCodesByLevel({ ...subject.branchCodesByLevel });
      setApplicableGradeIds([...(subject.applicableGradeIds ?? [])]);
      setApplicableTrackIds([...(subject.applicableTrackIds ?? [])]);
      setCurriculumVersion(subject.curriculumVersion ?? '2018_classic');
      setIsActive(subject.isActive);
    } else {
      setId('');
      setName('');
      setColor(COLOR_TOKEN_VALUES[0]);
      setSortOrder(String(defaultSortOrder));
      setLevelIds(defaultLevelIds);
      setTaskTypeIds(taskTypes.filter((tt) => tt.isActive).map((tt) => tt.id));
      setBranchCodesByLevel({});
      setApplicableGradeIds([]);
      setApplicableTrackIds([]);
      setCurriculumVersion(taxonomy.curriculumVersions[0]?.code ?? '2018_classic');
      setIsActive(true);
    }
  }, [
    open,
    subject,
    defaultSortOrder,
    defaultLevelIds,
    taskTypes,
    taxonomy.curriculumVersions,
  ]);

  const versionOptions = useMemo(
    () =>
      taxonomy.curriculumVersions.map((v) => ({
        value: v.code,
        label: v.label,
      })),
    [taxonomy.curriculumVersions]
  );

  const toggleItem = (
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    val: string
  ) => {
    setter((prev) =>
      prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]
    );
  };

  const toggleBranchCode = (lvlId: string, code: string) => {
    setBranchCodesByLevel((prev) => {
      const current = prev[lvlId] ?? [];
      const next = current.includes(code)
        ? current.filter((c) => c !== code)
        : [...current, code];
      return { ...prev, [lvlId]: next };
    });
  };

  const handleSave = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      await curriculumService.upsertSubject({
        id: id.trim() || undefined,
        name,
        color: color || COLOR_TOKEN_VALUES[0],
        sortOrder: Number(sortOrder) || 0,
        levelIds,
        taskTypeIds,
        branchCodesByLevel,
        applicableGradeIds,
        applicableTrackIds,
        curriculumVersion,
        isActive,
      });
      toast.success(t('adminCurriculum.subjectSavedToast'));
      onClose();
      await onSaved();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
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
      title={
        isEditing
          ? t('adminCurriculum.editSubjectTitle')
          : t('adminCurriculum.createSubjectTitle')
      }
      size="lg"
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
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Input
            label={t('adminCurriculum.fieldSubjectNameLabel')}
            placeholder={t('adminCurriculum.fieldSubjectNamePlaceholder')}
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            label={t('adminCurriculum.fieldSubjectSlugLabel')}
            placeholder={t('adminCurriculum.fieldSubjectSlugPlaceholder')}
            disabled={isEditing}
            value={id}
            onChange={(e) => setId(e.target.value)}
          />
          <Select
            label={t('taxonomyAdmin.fieldCurriculumVersionLabel')}
            options={versionOptions}
            value={curriculumVersion}
            onChange={(e) => setCurriculumVersion(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Select
            label={t('adminCurriculum.fieldColorTokenLabel')}
            options={colorOptions}
            value={color}
            onChange={(e) => setColor(e.target.value)}
          />
          <Input
            type="number"
            min={0}
            label={t('adminCurriculum.fieldSortOrderLabel')}
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value)}
          />
        </div>

        <FormField
          label={t('adminCurriculum.fieldConnectedLevelsLabel')}
          required
        >
          <div className="flex flex-wrap gap-2">
            {levels.map((lvl) => (
              <Button
                key={lvl.id}
                type="button"
                size="sm"
                variant={levelIds.includes(lvl.id) ? 'primary' : 'outline'}
                onClick={() => toggleItem(setLevelIds, lvl.id)}
              >
                {lvl.shortName}
              </Button>
            ))}
          </div>
        </FormField>

        <FormField label={t('taxonomyAdmin.fieldApplicableGradesLabel')}>
          <div className="flex flex-wrap gap-1.5">
            {taxonomy.gradeLevels.map((g) => (
              <Button
                key={g.id}
                type="button"
                size="sm"
                variant={applicableGradeIds.includes(g.id) ? 'primary' : 'outline'}
                onClick={() => toggleItem(setApplicableGradeIds, g.id)}
              >
                {g.label}
              </Button>
            ))}
          </div>
        </FormField>

        <FormField label={t('taxonomyAdmin.fieldApplicableTracksLabel')}>
          <div className="flex flex-wrap gap-1.5">
            {taxonomy.tracks.map((tr) => (
              <Button
                key={tr.id}
                type="button"
                size="sm"
                variant={
                  applicableTrackIds.includes(tr.id) ? 'secondary' : 'outline'
                }
                onClick={() => toggleItem(setApplicableTrackIds, tr.id)}
              >
                {tr.shortLabel || tr.label}
              </Button>
            ))}
          </div>
        </FormField>

        {levelIds.length > 0 && (
          <FormField
            label={t('adminCurriculum.fieldBranchCodesTitle')}
            hint={t('adminCurriculum.fieldBranchCodesHint')}
          >
            <div className="space-y-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-3 bg-[var(--bg-surface-muted)]">
              {levelIds.map((lvlId) => {
                const selectedBranches = branchCodesByLevel[lvlId] ?? [];
                return (
                  <div
                    key={lvlId}
                    className="flex flex-wrap items-center justify-between gap-2"
                  >
                    <span className="text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
                      {levelMap.get(lvlId)?.shortName ?? lvlId}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {taxonomy.tracks.map((tr) => {
                        const active = selectedBranches.includes(tr.code);
                        return (
                          <Button
                            key={tr.id}
                            type="button"
                            size="sm"
                            variant={active ? 'secondary' : 'outline'}
                            onClick={() => toggleBranchCode(lvlId, tr.code)}
                          >
                            {tr.shortLabel || tr.code}
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </FormField>
        )}

        <FormField label={t('adminCurriculum.fieldConnectedTaskTypesLabel')}>
          <div className="flex flex-wrap gap-2">
            {taxonomy.taskTypes.map((tt) => (
              <Button
                key={tt.code}
                type="button"
                size="sm"
                variant={taskTypeIds.includes(tt.code) ? 'primary' : 'outline'}
                onClick={() => toggleItem(setTaskTypeIds, tt.code)}
              >
                {tt.label}
              </Button>
            ))}
          </div>
        </FormField>

        <Switch
          label={t('adminCurriculum.fieldIsActiveLabel')}
          description={t('adminCurriculum.fieldIsActiveDesc')}
          checked={isActive}
          onChange={setIsActive}
        />
      </div>
    </Modal>
  );
}
