// FILE: src/pages/admin/assessments/QuestionsBuilder.tsx
import { useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  Input,
  type SelectOption,
} from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { AssessmentQuestion } from '@/lib/types/domains/academic';
import { DEFAULT_LIKERT_5_OPTIONS } from '@/lib/utils/assessment-scoring';
import { QuestionCardEditor } from './QuestionCardEditor';
import { getQuestionTypeOptions } from './assessment-ui-helpers';

export interface QuestionsBuilderProps {
  questions: AssessmentQuestion[];
  dimensions: string[];
  scoringMode: string;
  onQuestionsChange: (next: AssessmentQuestion[]) => void;
  onDimensionsChange: (next: string[]) => void;
}

function createEmptyQuestion(order: number): AssessmentQuestion {
  return {
    id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    order,
    text: '',
    questionType: 'likert_5',
    options: DEFAULT_LIKERT_5_OPTIONS.map((o) => ({ ...o })),
  };
}

export function QuestionsBuilder({
  questions,
  dimensions,
  scoringMode,
  onQuestionsChange,
  onDimensionsChange,
}: QuestionsBuilderProps) {
  const { t } = useI18nStore();
  const [newDimensionInput, setNewDimensionInput] = useState('');

  const questionTypeOptions = useMemo(() => getQuestionTypeOptions(t), [t]);
  const dimensionOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: t('adminAssessments.noDimensionOption') },
      ...dimensions.map((dim) => ({ value: dim, label: dim })),
    ],
    [dimensions, t]
  );

  const needsDimensions =
    scoringMode === 'weighted_dimensions' ||
    scoringMode === 'dominant_dimension';

  const handleAddDimension = () => {
    const clean = newDimensionInput.trim().toLowerCase().replace(/\s+/g, '_');
    if (!clean || dimensions.includes(clean)) return;
    onDimensionsChange([...dimensions, clean]);
    setNewDimensionInput('');
  };

  const handleRemoveDimension = (dimKey: string) => {
    onDimensionsChange(dimensions.filter((d) => d !== dimKey));
  };

  const updateQuestion = (
    idx: number,
    patch: Partial<AssessmentQuestion>
  ) => {
    onQuestionsChange(
      questions.map((q, i) => (i === idx ? { ...q, ...patch } : q))
    );
  };

  const handleAddQuestion = () => {
    onQuestionsChange([
      ...questions,
      createEmptyQuestion(questions.length + 1),
    ]);
  };

  const handleMoveQuestion = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= questions.length) return;
    const copy = [...questions];
    const [item] = copy.splice(idx, 1);
    if (!item) return;
    copy.splice(target, 0, item);
    onQuestionsChange(copy.map((q, i) => ({ ...q, order: i + 1 })));
  };

  const handleDuplicateQuestion = (idx: number) => {
    const src = questions[idx];
    if (!src) return;
    const cloned: AssessmentQuestion = {
      ...src,
      id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      options: src.options?.map((o) => ({ ...o })),
    };
    const copy = [...questions];
    copy.splice(idx + 1, 0, cloned);
    onQuestionsChange(copy.map((q, i) => ({ ...q, order: i + 1 })));
  };

  const handleDeleteQuestion = (idx: number) => {
    const copy = questions.filter((_, i) => i !== idx);
    onQuestionsChange(copy.map((q, i) => ({ ...q, order: i + 1 })));
  };

  return (
    <div className="space-y-4">
      <Card padding="md">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {t('adminAssessments.dimensionsTitle')}
              </h4>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('adminAssessments.dimensionsDesc')}
              </p>
            </div>
            {needsDimensions && dimensions.length === 0 && (
              <Badge tone="warning" size="sm">
                {t('adminAssessments.dimensionsRequiredBadge')}
              </Badge>
            )}
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <Input
              placeholder={t('adminAssessments.dimensionInputPlaceholder')}
              value={newDimensionInput}
              onChange={(e) => setNewDimensionInput(e.target.value)}
              containerClassName="flex-1 min-w-48"
            />
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={handleAddDimension}
            >
              {t('adminAssessments.addDimensionCta')}
            </Button>
          </div>

          {dimensions.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {dimensions.map((dim) => (
                <span
                  key={dim}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-full)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[length:var(--text-xs)] font-mono text-[var(--text-primary)]"
                >
                  <span>{dim}</span>
                  <button
                    type="button"
                    aria-label={t('common.delete')}
                    onClick={() => handleRemoveDimension(dim)}
                    className="text-[var(--text-muted)] hover:text-[var(--status-danger)] cursor-pointer"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </Card>

      <div className="flex items-center justify-between gap-2">
        <span className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
          {t('adminAssessments.questionsListTitle', {
            count: String(questions.length),
          })}
        </span>
        <Button
          variant="primary"
          size="sm"
          leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
          onClick={handleAddQuestion}
        >
          {t('adminAssessments.addQuestionCta')}
        </Button>
      </div>

      <div className="space-y-3">
        {questions.map((q, qIdx) => (
          <QuestionCardEditor
            key={q.id}
            question={q}
            index={qIdx}
            totalCount={questions.length}
            questionTypeOptions={questionTypeOptions}
            dimensionOptions={dimensionOptions}
            onUpdate={(patch) => updateQuestion(qIdx, patch)}
            onMove={(delta) => handleMoveQuestion(qIdx, delta)}
            onDuplicate={() => handleDuplicateQuestion(qIdx)}
            onDelete={() => handleDeleteQuestion(qIdx)}
          />
        ))}
      </div>
    </div>
  );
}
