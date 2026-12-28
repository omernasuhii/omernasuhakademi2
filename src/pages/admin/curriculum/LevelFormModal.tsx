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
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
  ExamLevelSubjectBlueprint,
  ExamRhythmMode,
} from '@/lib/types/domains/academic';
import {
  buildSyncedSubjectQuestionLimits,
  computeAutoRhythmSeconds,
  computeLevelQuestionSummary,
  sanitizeSubjectBlueprints,
} from '@/lib/utils/exam-blueprint';
import { resolveExamRulesForLevel } from '@/lib/utils/taxonomy-resolver';
import {
  COLOR_TOKEN_VALUES,
  getColorSelectOptions,
} from './curriculum-ui-helpers';
import { LevelSubjectBlueprintEditor } from './LevelSubjectBlueprintEditor';

export interface LevelFormModalProps {
  open: boolean;
  onClose: () => void;
  level: CurriculumLevelDoc | null;
  subjects: readonly CurriculumSubjectDoc[];
  defaultSortOrder: number;
  onSaved: () => Promise<void>;
}

function hydrateBlueprintsFromLevel(
  level: CurriculumLevelDoc,
  subjects: readonly CurriculumSubjectDoc[]
): ExamLevelSubjectBlueprint[] {
  const rules = resolveExamRulesForLevel(level);
  const direct = sanitizeSubjectBlueprints(rules.subjectBlueprints);
  if (direct.length > 0) return direct;

  const limits = rules.subjectQuestionLimits;
  if (limits && typeof limits === 'object') {
    const subjectOrder = new Map<string, number>();
    subjects.forEach((s) => subjectOrder.set(s.id, s.sortOrder));
    const fromLimits = Object.entries(limits)
      .map(([subjectId, rawCount], idx) => ({
        subjectId,
        questionCount: Math.round(Number(rawCount)),
        orderIndex: subjectOrder.get(subjectId) ?? (idx + 1) * 10,
      }))
      .filter((row) => row.questionCount > 0)
      .sort((a, b) => a.orderIndex - b.orderIndex);
    return sanitizeSubjectBlueprints(fromLimits);
  }
  return [];
}

export function LevelFormModal({
  open,
  onClose,
  level,
  subjects,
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
  const [bufferMinutes, setBufferMinutes] = useState('0');
  const [rhythmMode, setRhythmMode] = useState<ExamRhythmMode>('auto');
  const [rhythmSeconds, setRhythmSeconds] = useState('75');
  const [subjectBlueprints, setSubjectBlueprints] = useState<
    ExamLevelSubjectBlueprint[]
  >([]);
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
      setBufferMinutes(String(rules.bufferMinutes ?? 0));
      setRhythmMode(rules.rhythmMode === 'manual' ? 'manual' : 'auto');
      setRhythmSeconds(String(rules.rhythmTickSeconds));
      setSubjectBlueprints(hydrateBlueprintsFromLevel(level, subjects));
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
      setBufferMinutes('0');
      setRhythmMode('auto');
      setRhythmSeconds('75');
      setSubjectBlueprints([]);
      setBlockAlertsStr('30, 15, 5');
      setStartTimeHint('10:15');
      setCurriculumVersion(taxonomy.curriculumVersions[0]?.code ?? '2018_classic');
      setApplicableGradeIds([]);
      setApplicableTrackIds([]);
    }
  }, [open, level, subjects, defaultSortOrder, taxonomy.curriculumVersions]);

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

      const cleanBlueprints = sanitizeSubjectBlueprints(subjectBlueprints);
      const summary = computeLevelQuestionSummary(cleanBlueprints, taxonomy.tracks);
      const syncedLimits = buildSyncedSubjectQuestionLimits(cleanBlueprints);
      const parsedDuration = Math.max(10, Math.round(Number(durationMinutes) || 120));
      const parsedBuffer = Math.max(
        0,
        Math.min(Math.round(Number(bufferMinutes) || 0), Math.max(0, parsedDuration - 1))
      );
      const autoRhythm = computeAutoRhythmSeconds({
        durationMinutes: parsedDuration,
        effectiveQuestionCount: summary.effectiveQuestionsPerStudent,
        bufferMinutes: parsedBuffer,
      });
      const finalRhythm =
        rhythmMode === 'manual'
          ? Math.max(10, Math.round(Number(rhythmSeconds) || autoRhythm.effectivePaceSeconds))
          : summary.effectiveQuestionsPerStudent > 0
            ? autoRhythm.effectivePaceSeconds
            : Math.max(10, Math.round(Number(rhythmSeconds) || 75));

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
          defaultDurationMinutes: parsedDuration,
          bufferMinutes: parsedBuffer,
          rhythmMode,
          rhythmTickSeconds: finalRhythm,
          blockAlertMinutes:
            blockAlertMinutes.length > 0 ? blockAlertMinutes : [30, 15, 5],
          startTimeHint: startTimeHint.trim() || undefined,
          subjectBlueprints: cleanBlueprints,
          subjectQuestionLimits: syncedLimits,
          totalQuestionCount: summary.catalogTotalQuestions,
          effectiveQuestionsPerStudent: summary.effectiveQuestionsPerStudent,
          trackQuestionTotals: summary.trackQuestionTotals,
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
      size="xl"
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

        <LevelSubjectBlueprintEditor
          blueprints={subjectBlueprints}
          onChangeBlueprints={setSubjectBlueprints}
          subjects={subjects}
          tracks={taxonomy.tracks}
          wrongDivisor={wrongDivisor}
          onWrongDivisorChange={setWrongDivisor}
          durationMinutes={durationMinutes}
          onDurationMinutesChange={setDurationMinutes}
          bufferMinutes={bufferMinutes}
          onBufferMinutesChange={setBufferMinutes}
          rhythmMode={rhythmMode}
          onRhythmModeChange={setRhythmMode}
          rhythmSeconds={rhythmSeconds}
          onRhythmSecondsChange={setRhythmSeconds}
          startTimeHint={startTimeHint}
          onStartTimeHintChange={setStartTimeHint}
          blockAlertsStr={blockAlertsStr}
          onBlockAlertsStrChange={setBlockAlertsStr}
        />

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
