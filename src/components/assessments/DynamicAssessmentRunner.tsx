// FILE: src/components/assessments/DynamicAssessmentRunner.tsx
import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { Badge, Button, Card, EmptyState } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { AssessmentTemplateDoc } from '@/lib/types/domains/academic';
import {
  type AssessmentEvaluationResult,
  evaluateAssessment,
  isMultiChoiceQuestionType,
  isOpenEndedQuestionType,
  validateAssessmentAnswers,
} from '@/lib/utils/assessment-scoring';
import { AssessmentResultPanel } from './AssessmentResultPanel';
import { QuestionInputRenderer } from './QuestionInputRenderer';

export type DynamicAssessmentTemplateInput = Pick<
  AssessmentTemplateDoc,
  'title' | 'description' | 'scoringMode' | 'questions' | 'resultRules' | 'aiPromptTemplate'
>;

export interface DynamicAssessmentRunnerProps {
  template: DynamicAssessmentTemplateInput;
  mode: 'preview' | 'live';
  dimensionLabels?: Record<string, string>;
  isSubmitting?: boolean;
  onComplete?: (
    evaluation: AssessmentEvaluationResult,
    answers: Record<string, unknown>
  ) => Promise<void> | void;
}

function isQuestionAnswered(questionType: string, raw: unknown): boolean {
  if (isMultiChoiceQuestionType(questionType)) {
    return Array.isArray(raw) && raw.length > 0;
  }
  if (isOpenEndedQuestionType(questionType)) {
    return typeof raw === 'string' && raw.trim().length > 0;
  }
  return raw !== undefined && raw !== null && String(raw).trim() !== '';
}

export function DynamicAssessmentRunner({
  template,
  mode,
  dimensionLabels = {},
  isSubmitting = false,
  onComplete,
}: DynamicAssessmentRunnerProps) {
  const { t, formatNumber } = useI18nStore();
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [missingIds, setMissingIds] = useState<string[]>([]);
  const [evaluation, setEvaluation] =
    useState<AssessmentEvaluationResult | null>(null);

  const orderedQuestions = useMemo(
    () => [...template.questions].sort((a, b) => a.order - b.order),
    [template.questions]
  );

  // Reset runner if structural question list changes in preview
  useEffect(() => {
    setEvaluation(null);
    setMissingIds([]);
  }, [orderedQuestions.length, template.scoringMode]);

  const answeredCount = useMemo(
    () =>
      orderedQuestions.filter((q) =>
        isQuestionAnswered(q.questionType, answers[q.id])
      ).length,
    [orderedQuestions, answers]
  );

  const progressPercent =
    orderedQuestions.length > 0
      ? Math.round((answeredCount / orderedQuestions.length) * 100)
      : 0;

  const missingSet = useMemo(() => new Set(missingIds), [missingIds]);

  const handleAnswerChange = (questionId: string, nextVal: unknown) => {
    setAnswers((prev) => ({ ...prev, [questionId]: nextVal }));
    if (missingSet.has(questionId)) {
      setMissingIds((prev) => prev.filter((id) => id !== questionId));
    }
  };

  const handleSubmit = async () => {
    const validation = validateAssessmentAnswers(
      { questions: orderedQuestions },
      answers
    );

    if (!validation.valid) {
      setMissingIds(validation.missingQuestionIds);
      const firstMissing = validation.missingQuestionIds[0];
      if (firstMissing) {
        const el = document.getElementById(`assessment-q-${firstMissing}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return;
    }

    const result = evaluateAssessment(template, answers);
    setEvaluation(result);
    if (onComplete) {
      await onComplete(result, answers);
    }
  };

  const handleResetPreview = () => {
    setAnswers({});
    setMissingIds([]);
    setEvaluation(null);
  };

  if (orderedQuestions.length === 0) {
    return (
      <EmptyState
        title={t('assessmentRunner.noQuestionsTitle')}
        description={t('assessmentRunner.noQuestionsDesc')}
      />
    );
  }

  if (evaluation) {
    return (
      <AssessmentResultPanel
        evaluation={evaluation}
        mode={mode}
        dimensionLabels={dimensionLabels}
        onReset={mode === 'preview' ? handleResetPreview : undefined}
      />
    );
  }

  return (
    <div className="space-y-4">
      <Card padding="md">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div>
            <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
              {template.title || t('assessmentRunner.untitledPreview')}
            </h3>
            {template.description && (
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {template.description}
              </p>
            )}
          </div>
          <Badge tone={answeredCount === orderedQuestions.length ? 'success' : 'neutral'}>
            {t('assessmentRunner.progressCount', {
              answered: formatNumber(answeredCount),
              total: formatNumber(orderedQuestions.length),
            })}
          </Badge>
        </div>
        <progress
          value={progressPercent}
          max={100}
          aria-label={t('assessmentRunner.progressBarLabel')}
          className="w-full h-2 overflow-hidden rounded-[var(--radius-full)] accent-[var(--accent-primary)]"
        />
      </Card>

      {missingIds.length > 0 && (
        <div
          role="alert"
          className="flex items-center gap-2 px-3.5 py-2.5 rounded-[var(--radius-md)] border border-[var(--status-danger)] bg-[var(--status-danger-soft)] text-[var(--status-danger)] text-[length:var(--text-xs)] font-medium"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {t('assessmentRunner.missingQuestionsAlert', {
              count: formatNumber(missingIds.length),
            })}
          </span>
        </div>
      )}

      <div className="space-y-3">
        {orderedQuestions.map((question, index) => {
          const isMissing = missingSet.has(question.id);
          return (
            <div
              key={question.id}
              id={`assessment-q-${question.id}`}
              className={`rounded-[var(--radius-lg)] border p-4 bg-[var(--bg-surface)] transition-colors ${
                isMissing
                  ? 'border-[var(--status-danger)]'
                  : 'border-[var(--border-subtle)]'
              }`}
            >
              <div className="flex items-start justify-between gap-3 mb-3">
                <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                  <span className="font-bold text-[var(--accent-primary)] mr-1.5">
                    {index + 1}.
                  </span>
                  {question.text || t('assessmentRunner.emptyQuestionText')}
                </p>
                {question.dimensionKey && mode === 'preview' && (
                  <Badge tone="neutral" size="sm">
                    {dimensionLabels[question.dimensionKey] ??
                      question.dimensionKey}
                  </Badge>
                )}
              </div>

              <QuestionInputRenderer
                question={question}
                value={answers[question.id]}
                onChange={(val) => handleAnswerChange(question.id, val)}
                disabled={isSubmitting}
              />

              {isMissing && (
                <p className="mt-2 text-[length:var(--text-xs)] text-[var(--status-danger)]">
                  {t('assessmentRunner.requiredFieldHint')}
                </p>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-end gap-3 pt-2">
        {mode === 'preview' && answeredCount > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleResetPreview}
            disabled={isSubmitting}
          >
            {t('assessmentRunner.clearAnswersCta')}
          </Button>
        )}
        <Button
          variant="primary"
          isSubmitting={isSubmitting}
          leftIcon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
          onClick={() => void handleSubmit()}
        >
          {t('assessmentRunner.calculateResultCta')}
        </Button>
      </div>
    </div>
  );
}
