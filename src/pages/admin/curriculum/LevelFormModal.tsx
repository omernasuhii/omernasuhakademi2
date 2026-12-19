// FILE: src/pages/admin/curriculum/LevelFormModal.tsx
import { useEffect, useMemo, useState } from 'react';
import {
  Button,
  FormField,
  Input,
  Modal,
  Select,
  Switch,
  Textarea,
  toast,
} from '@/components/ui';
import { AppError, curriculumService } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useTaxonomyStore } from '@/lib/stores/taxonomyStore';
import type { CurriculumLevelDoc } from '@/lib/types/domains/academic';
import { resolveExamRulesForLevel } from '@/lib/utils/taxonomy-resolver';
import {
  COLOR_TOKEN_VALUES,
  getColorSelectOptions,
} from './curriculum-ui-helpers';

export interface LevelFormModalProps {
  open: boolean;
  onClose: () => void;
  level: CurriculumLevelDoc | null;
  defaultSortOrder: number;
  onSaved: () => Promise<void>;
}

export function LevelFormModal({
  open,
  onClose,
  level,
  defaultSortOrder,
  onSaved,
}: LevelFormModalProps) {
  const { t } = useI18nStore();
  const { taxonomy } = useTaxonomyStore();
  const colorOptions = useMemo(() => getColorSelectOptions(t), [t]);

  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState<string>(COLOR_TOKEN_VALUES[0]);
  const [sortOrder, setSortOrder] = useState('10');
  const [isActive, setIsActive] = useState(true);
  const [wrongDivisor, setWrongDivisor] = useState('4');
  const [durationMinutes, setDurationMinutes] = useState('120');
  const [rhythmSeconds, setRhythmSeconds] = useState('75');
  const [blockAlertsStr, setBlockAlertsStr] = useState('30, 15, 5');
  const [startTimeHint, setStartTimeHint] = useState('10:15');
  const [curriculumVersion, setCurriculumVersion] = useState('2018_classic');
  const [applicableGradeIds, setApplicableGradeIds] = useState<string[]>([]);
  const [applicableTrackIds, setApplicableTrackIds] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isEditing = Boolean(level);

  useEffect(() => {
    if (!open) return;
    if (level) {
      const rules = resolveExamRulesForLevel(level);
      setId(level.id);
      setName(level.name);
      setShortName(level.shortName);
      setDescription(level.description ?? '');
      setColor(level.color ?? COLOR_TOKEN_VALUES[0]);
      setSortOrder(String(level.sortOrder));
      setIsActive(level.isActive);
      setWrongDivisor(String(rules.wrongToCorrectDivisor));
      setDurationMinutes(String(rules.defaultDurationMinutes));
      setRhythmSeconds(String(rules.rhythmTickSeconds));
      setBlockAlertsStr(
        Array.isArray(rules.blockAlertMinutes)
          ? rules.blockAlertMinutes.join(', ')
          : String(rules.blockAlertMinutes)
      );
      setStartTimeHint(rules.startTimeHint ?? '');
      setCurriculumVersion(level.curriculumVersion ?? '2018_classic');
      setApplicableGradeIds([...(level.applicableGradeIds ?? [])]);
      setApplicableTrackIds([...(level.applicableTrackIds ?? [])]);
    } else {
      setId('');
      setName('');
      setShortName('');
      setDescription('');
      setColor(COLOR_TOKEN_VALUES[0]);
      setSortOrder(String(defaultSortOrder));
      setIsActive(true);
      setWrongDivisor('4');
      setDurationMinutes('120');
      setRhythmSeconds('75');
      setBlockAlertsStr('30, 15, 5');
      setStartTimeHint('10:15');
      setCurriculumVersion(taxonomy.curriculumVersions[0]?.code ?? '2018_classic');
      setApplicableGradeIds([]);
      setApplicableTrackIds([]);
    }
  }, [open, level, defaultSortOrder, taxonomy.curriculumVersions]);

  const versionOptions = useMemo(
    () =>
      taxonomy.curriculumVersions.map((v) => ({
        value: v.code,
        label: v.label,
      })),
    [taxonomy.curriculumVersions]
  );

  const toggleInList = (
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    item: string
  ) => {
    setter((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
  };

  const handleSave = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const blockAlertMinutes = blockAlertsStr
        .split(',')
        .map((s) => Math.round(Number(s.trim())))
        .filter((n) => Number.isFinite(n) && n > 0);

      await curriculumService.upsertLevel({
        id: id.trim() || undefined,
        name,
        shortName,
        description: description || null,
        color: color || COLOR_TOKEN_VALUES[0],
        sortOrder: Number(sortOrder) || 0,
        isActive,
        curriculumVersion,
        applicableGradeIds,
        applicableTrackIds,
        examRules: {
          wrongToCorrectDivisor: Math.max(0, Number(wrongDivisor) || 0),
          defaultDurationMinutes: Math.max(10, Number(durationMinutes) || 120),
          rhythmTickSeconds: Math.max(10, Number(rhythmSeconds) || 75),
          blockAlertMinutes:
            blockAlertMinutes.length > 0 ? blockAlertMinutes : [30, 15, 5],
          startTimeHint: startTimeHint.trim() || undefined,
        },
      });
      toast.success(t('adminCurriculum.levelSavedToast'));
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
          ? t('adminCurriculum.editLevelTitle')
          : t('adminCurriculum.createLevelTitle')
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
            label={t('adminCurriculum.fieldLevelShortNameLabel')}
            placeholder={t('adminCurriculum.fieldLevelShortNamePlaceholder')}
            required
            value={shortName}
            onChange={(e) => setShortName(e.target.value)}
          />
          <Input
            label={t('adminCurriculum.fieldLevelSlugLabel')}
            placeholder={t('adminCurriculum.fieldLevelSlugPlaceholder')}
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

        <Input
          label={t('adminCurriculum.fieldLevelNameLabel')}
          placeholder={t('adminCurriculum.fieldLevelNamePlaceholder')}
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />

        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3.5 space-y-3">
          <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            {t('taxonomyAdmin.examRuleEngineTitle')}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <Input
              type="number"
              min={0}
              max={10}
              label={t('taxonomyAdmin.fieldWrongDivisorLabel')}
              value={wrongDivisor}
              onChange={(e) => setWrongDivisor(e.target.value)}
            />
            <Input
              type="number"
              min={10}
              max={480}
              label={t('taxonomyAdmin.fieldDurationMinutesLabel')}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(e.target.value)}
            />
            <Input
              type="number"
              min={10}
              max={600}
              label={t('taxonomyAdmin.fieldRhythmSecondsLabel')}
              value={rhythmSeconds}
              onChange={(e) => setRhythmSeconds(e.target.value)}
            />
            <Input
              label={t('taxonomyAdmin.fieldStartTimeHintLabel')}
              placeholder="10:15"
              value={startTimeHint}
              onChange={(e) => setStartTimeHint(e.target.value)}
            />
          </div>
          <Input
            label={t('taxonomyAdmin.fieldBlockAlertsLabel')}
            placeholder="30, 15, 5"
            value={blockAlertsStr}
            onChange={(e) => setBlockAlertsStr(e.target.value)}
          />
        </div>

        <FormField label={t('taxonomyAdmin.fieldApplicableGradesLabel')}>
          <div className="flex flex-wrap gap-1.5">
            {taxonomy.gradeLevels.map((g) => (
              <Button
                key={g.id}
                type="button"
                size="sm"
                variant={applicableGradeIds.includes(g.id) ? 'primary' : 'outline'}
                onClick={() => toggleInList(setApplicableGradeIds, g.id)}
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
                variant={applicableTrackIds.includes(tr.id) ? 'secondary' : 'outline'}
                onClick={() => toggleInList(setApplicableTrackIds, tr.id)}
              >
                {tr.shortLabel || tr.label}
              </Button>
            ))}
          </div>
        </FormField>

        <Textarea
          label={t('adminCurriculum.fieldDescriptionLabel')}
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />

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
