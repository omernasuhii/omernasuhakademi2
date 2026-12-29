// FILE: src/pages/admin/curriculum/TopicFormModal.tsx
import { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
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
import type { CurriculumTopicDoc } from '@/lib/types/domains/academic';
import { TOPIC_DISTRIBUTION_YEARS } from './curriculum-ui-helpers';

export interface TopicFormModalProps {
  open: boolean;
  onClose: () => void;
  levelId: string;
  subjectId: string;
  topic: CurriculumTopicDoc | null;
  defaultSortOrder: number;
  onSaved: () => Promise<void>;
}

const IMPORTANCE_OPTIONS = [
  { value: '1', label: '1' },
  { value: '2', label: '2' },
  { value: '3', label: '3' },
  { value: '4', label: '4' },
  { value: '5', label: '5' },
];

export function TopicFormModal({
  open,
  onClose,
  levelId,
  subjectId,
  topic,
  defaultSortOrder,
  onSaved,
}: TopicFormModalProps) {
  const { t } = useI18nStore();
  const { taxonomy } = useTaxonomyStore();
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [importanceWeight, setImportanceWeight] = useState('3');
  const [examWeight, setExamWeight] = useState('');
  const [learningOutcomeCode, setLearningOutcomeCode] = useState('');
  const [curriculumVersion, setCurriculumVersion] = useState('2018_classic');
  const [sortOrder, setSortOrder] = useState('10');
  const [isActive, setIsActive] = useState(true);
  const [subtopics, setSubtopics] = useState<string[]>([]);
  const [outcomes, setOutcomes] = useState<string[]>([]);
  const [newSubtopic, setNewSubtopic] = useState('');
  const [newOutcome, setNewOutcome] = useState('');
  const [yearlyDist, setYearlyDist] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isEditing = Boolean(topic);

  useEffect(() => {
    if (!open) return;
    if (topic) {
      setId(topic.id);
      setName(topic.name);
      setImportanceWeight(String(topic.importanceWeight ?? 3));
      setExamWeight(
        topic.examWeight !== null && topic.examWeight !== undefined
          ? String(topic.examWeight)
          : ''
      );
      setLearningOutcomeCode(topic.learningOutcomeCode ?? '');
      setCurriculumVersion(topic.curriculumVersion ?? '2018_classic');
      setSortOrder(String(topic.sortOrder));
      setIsActive(topic.isActive);
      setSubtopics(
        (Array.isArray(topic.subtopics) ? topic.subtopics : [])
          .map((item) =>
            typeof item === 'string'
              ? item
              : item && typeof item === 'object' && 'title' in item
                ? String((item as { title?: unknown }).title ?? '')
                : ''
          )
          .filter((item) => item.trim().length > 0)
      );
      setOutcomes(Array.isArray(topic.outcomes) ? [...topic.outcomes] : []);
      const dist: Record<string, string> = {};
      const rawDist = topic.yearlyQuestionDistribution ?? {};
      for (const year of TOPIC_DISTRIBUTION_YEARS) {
        const val = rawDist[year];
        dist[year] = typeof val === 'number' ? String(val) : '';
      }
      setYearlyDist(dist);
    } else {
      setId('');
      setName('');
      setImportanceWeight('3');
      setExamWeight('');
      setLearningOutcomeCode('');
      setCurriculumVersion(taxonomy.curriculumVersions[0]?.code ?? '2018_classic');
      setSortOrder(String(defaultSortOrder));
      setIsActive(true);
      setSubtopics([]);
      setOutcomes([]);
      setYearlyDist({});
    }
    setNewSubtopic('');
    setNewOutcome('');
  }, [open, topic, defaultSortOrder, taxonomy.curriculumVersions]);

  const handleAddSubtopic = () => {
    const clean = newSubtopic.trim();
    if (!clean || subtopics.includes(clean)) return;
    setSubtopics((prev) => [...prev, clean]);
    setNewSubtopic('');
  };

  const handleAddOutcome = () => {
    const clean = newOutcome.trim();
    if (!clean || outcomes.includes(clean)) return;
    setOutcomes((prev) => [...prev, clean]);
    setNewOutcome('');
  };

  const handleSave = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const numericDist: Record<string, number> = {};
      for (const year of TOPIC_DISTRIBUTION_YEARS) {
        const raw = (yearlyDist[year] ?? '').trim();
        if (raw !== '') {
          const parsed = Number(raw);
          if (Number.isFinite(parsed) && parsed >= 0) {
            numericDist[year] = Math.round(parsed);
          }
        }
      }

      await curriculumService.upsertTopic({
        id: id.trim() || undefined,
        levelId,
        subjectId,
        name,
        subtopics,
        outcomes,
        yearlyQuestionDistribution: numericDist,
        importanceWeight: Number(importanceWeight) || 3,
        examWeight: examWeight.trim() ? Number(examWeight) : null,
        learningOutcomeCode: learningOutcomeCode.trim() || null,
        curriculumVersion,
        sortOrder: Number(sortOrder) || 0,
        isActive,
      });
      toast.success(t('adminCurriculum.topicSavedToast'));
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
          ? t('adminCurriculum.editTopicTitle')
          : t('adminCurriculum.createTopicTitle')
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
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label={t('adminCurriculum.fieldTopicNameLabel')}
            placeholder={t('adminCurriculum.fieldTopicNamePlaceholder')}
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            label={t('adminCurriculum.fieldTopicSlugLabel')}
            placeholder={t('adminCurriculum.fieldTopicSlugPlaceholder')}
            disabled={isEditing}
            value={id}
            onChange={(e) => setId(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <Select
            label={t('taxonomyAdmin.fieldCurriculumVersionLabel')}
            options={taxonomy.curriculumVersions.map((v) => ({
              value: v.code,
              label: v.label,
            }))}
            value={curriculumVersion}
            onChange={(e) => setCurriculumVersion(e.target.value)}
          />
          <Select
            label={t('adminCurriculum.fieldImportanceWeightLabel')}
            options={IMPORTANCE_OPTIONS}
            value={importanceWeight}
            onChange={(e) => setImportanceWeight(e.target.value)}
          />
          <Input
            type="number"
            min={0}
            step="0.5"
            label={t('taxonomyAdmin.fieldExamWeightLabel')}
            placeholder="Örn: 2.5"
            value={examWeight}
            onChange={(e) => setExamWeight(e.target.value)}
          />
          <Input
            type="number"
            min={0}
            label={t('adminCurriculum.fieldSortOrderLabel')}
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value)}
          />
        </div>

        <Input
          label={t('taxonomyAdmin.fieldLearningOutcomeCodeLabel')}
          placeholder="Örn: MAT.9.1.2"
          value={learningOutcomeCode}
          onChange={(e) => setLearningOutcomeCode(e.target.value)}
        />

        <FormField label={t('adminCurriculum.fieldSubtopicsLabel')}>
          <div className="space-y-2">
            <div className="flex gap-2">
              <Input
                placeholder={t('adminCurriculum.fieldSubtopicsPlaceholder')}
                value={newSubtopic}
                onChange={(e) => setNewSubtopic(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddSubtopic();
                  }
                }}
              />
              <Button
                type="button"
                variant="outline"
                leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                onClick={handleAddSubtopic}
              >
                {t('adminCurriculum.addListItemCta')}
              </Button>
            </div>
            {subtopics.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {subtopics.map((item) => (
                  <span
                    key={item}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-full)] bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] text-[length:var(--text-xs)] text-[var(--text-primary)]"
                  >
                    <span>{item}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setSubtopics((prev) => prev.filter((x) => x !== item))
                      }
                      aria-label={t('common.remove')}
                      className="text-[var(--text-muted)] hover:text-[var(--status-danger)] cursor-pointer"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </FormField>

        <FormField label={t('adminCurriculum.fieldOutcomesLabel')}>
          <div className="space-y-2">
            <div className="flex gap-2">
              <Input
                placeholder={t('adminCurriculum.fieldOutcomesPlaceholder')}
                value={newOutcome}
                onChange={(e) => setNewOutcome(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddOutcome();
                  }
                }}
              />
              <Button
                type="button"
                variant="outline"
                leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                onClick={handleAddOutcome}
              >
                {t('adminCurriculum.addListItemCta')}
              </Button>
            </div>
            {outcomes.length > 0 && (
              <ul className="space-y-1.5">
                {outcomes.map((item) => (
                  <li
                    key={item}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] text-[length:var(--text-xs)] text-[var(--text-primary)]"
                  >
                    <span>{item}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setOutcomes((prev) => prev.filter((x) => x !== item))
                      }
                      aria-label={t('common.remove')}
                      className="text-[var(--text-muted)] hover:text-[var(--status-danger)] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </FormField>

        <FormField label={t('adminCurriculum.fieldYearlyDistLabel')}>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {TOPIC_DISTRIBUTION_YEARS.map((year) => (
              <Input
                key={year}
                type="number"
                min={0}
                label={year}
                value={yearlyDist[year] ?? ''}
                onChange={(e) =>
                  setYearlyDist((prev) => ({
                    ...prev,
                    [year]: e.target.value,
                  }))
                }
              />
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
