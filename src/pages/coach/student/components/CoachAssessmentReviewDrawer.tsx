// FILE: src/pages/coach/student/components/CoachAssessmentReviewDrawer.tsx
import { useEffect, useMemo, useState } from 'react';
import { Award, CheckCircle2 } from 'lucide-react';
import { AiInsightCard } from '@/components/ai/AiInsightCard';
import { Badge, Button, Card, Drawer, Textarea, toast } from '@/components/ui';
import {
  aiInsightsService,
  type InsightProviderMode,
} from '@/lib/services/ai-insights.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  AssessmentResponseDoc,
  AssessmentTemplateDoc,
} from '@/lib/types/domains/academic';
import { getEffectiveOptions } from '@/lib/utils/assessment-scoring';

export interface CoachAssessmentReviewDrawerProps {
  open: boolean;
  response: AssessmentResponseDoc | null;
  template: AssessmentTemplateDoc | null;
  readOnly?: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onSaveEvaluation: (responseId: string, evaluationText: string) => Promise<void>;
  onInsightGenerated?: (responseId: string, aiInsight: string) => void;
  onNavigate?: (path: string) => void;
}

export function CoachAssessmentReviewDrawer({
  open,
  response,
  template,
  readOnly = false,
  isSubmitting,
  onClose,
  onSaveEvaluation,
  onInsightGenerated,
  onNavigate,
}: CoachAssessmentReviewDrawerProps) {
  const { t, formatDate, formatNumber } = useI18nStore();
  const [noteText, setNoteText] = useState('');
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiProviderMode, setAiProviderMode] =
    useState<InsightProviderMode | null>(null);

  useEffect(() => {
    setNoteText(response?.coachEvaluation ?? '');
    setAiProviderMode(null);
  }, [response]);

  const handleGenerateInsight = async (forceRegenerate: boolean) => {
    if (!response || readOnly || isGeneratingAi) return;
    setIsGeneratingAi(true);
    try {
      const result = await aiInsightsService.requestAssessmentAiInsight(
        response.id,
        { forceRegenerate }
      );
      setAiProviderMode(result.providerMode);
      onInsightGenerated?.(response.id, result.aiInsight);
      toast.success(
        result.cached
          ? t('aiInsights.loadedCachedSuccess')
          : t('aiInsights.assessmentGeneratedSuccess')
      );
    } finally {
      setIsGeneratingAi(false);
    }
  };

  const dimensionEntries = useMemo(
    () =>
      response
        ? Object.entries(response.dimensionScores ?? {}).sort(
            (a, b) => b[1] - a[1]
          )
        : [],
    [response]
  );

  const maxDimensionScore =
    dimensionEntries.length > 0
      ? Math.max(...dimensionEntries.map(([, v]) => v), 1)
      : 1;

  const formattedAnswers = useMemo(() => {
    if (!response) return [];
    const rawAnswers = response.answers ?? {};
    if (template?.questions?.length) {
      return [...template.questions]
        .sort((a, b) => a.order - b.order)
        .map((q) => {
          const val = rawAnswers[q.id];
          const opts = getEffectiveOptions(q);
          let display = '—';
          if (Array.isArray(val)) {
            display = val
              .map(
                (v) =>
                  opts.find((o) => String(o.value) === String(v))?.label ??
                  String(v)
              )
              .join(', ');
          } else if (val !== undefined && val !== null && String(val) !== '') {
            const matched = opts.find((o) => String(o.value) === String(val));
            display = matched ? matched.label : String(val);
          }
          return { id: q.id, questionText: q.text, answerText: display };
        });
    }
    return Object.entries(rawAnswers).map(([key, val]) => ({
      id: key,
      questionText: key,
      answerText: Array.isArray(val) ? val.join(', ') : String(val ?? '—'),
    }));
  }, [response, template]);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={template?.title ?? response?.templateId ?? ''}
      description={
        response?.completedAt?.toDate
          ? t('coachPersonality.completedAtLabel', {
              date: formatDate(response.completedAt.toDate()),
            })
          : undefined
      }
      widthClassName="max-w-2xl"
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            {t('common.close')}
          </Button>
          {response && !readOnly && (
            <Button
              variant="primary"
              isSubmitting={isSubmitting}
              disabled={!noteText.trim()}
              leftIcon={<CheckCircle2 className="h-4 w-4" />}
              onClick={() => void onSaveEvaluation(response.id, noteText)}
            >
              {t('coachPersonality.saveEvaluationBtn')}
            </Button>
          )}
        </div>
      }
    >
      {response && (
        <div className="space-y-4">
          <Card variant="glass" padding="md" className="space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 text-[length:var(--text-xs)] font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
                <Award className="h-4 w-4" />
                {t('coachPersonality.resultSummaryLabel')}
              </span>
              {response.totalScore !== null && (
                <Badge tone="accent" size="sm">
                  {t('coachPersonality.totalScoreBadge', {
                    score: formatNumber(response.totalScore),
                  })}
                </Badge>
              )}
            </div>
            <p className="text-[length:var(--text-lg)] font-bold text-[var(--text-primary)]">
              {response.resultLabel ?? '—'}
            </p>
          </Card>

          {dimensionEntries.length > 0 && (
            <Card padding="md" className="space-y-2.5">
              <h4 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {t('coachPersonality.dimensionsTitle')}
              </h4>
              {dimensionEntries.map(([dimKey, score]) => {
                const pct = Math.min(
                  100,
                  Math.max(0, Math.round((score / maxDimensionScore) * 100))
                );
                return (
                  <div key={dimKey} className="space-y-1">
                    <div className="flex justify-between text-[length:var(--text-xs)]">
                      <span className="font-medium text-[var(--text-primary)]">
                        {dimKey}
                      </span>
                      <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                        {formatNumber(score)}
                      </span>
                    </div>
                    <progress
                      value={pct}
                      max={100}
                      className="w-full h-2 overflow-hidden rounded-[var(--radius-full)] accent-[var(--accent-primary)]"
                    />
                  </div>
                );
              })}
            </Card>
          )}

          <AiInsightCard
            title={t('coachPersonality.aiInsightTitle')}
            content={response.aiInsight}
            canGenerate={!readOnly}
            isGenerating={isGeneratingAi}
            providerMode={aiProviderMode}
            onGenerate={handleGenerateInsight}
            quotaLinkPath="/koc/cuzdan-kazanc"
            onNavigate={onNavigate}
            emptyDescription={t('aiInsights.assessmentEmptyDescription')}
          />

          <Textarea
            label={t('coachPersonality.coachEvaluationField')}
            placeholder={t('coachPersonality.coachEvaluationPlaceholder')}
            rows={4}
            value={noteText}
            disabled={readOnly || isSubmitting}
            onChange={(e) => setNoteText(e.target.value)}
          />

          <Card padding="md" className="space-y-2">
            <h4 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
              {t('coachPersonality.answersDetailTitle')}
            </h4>
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {formattedAnswers.map((item, idx) => (
                <div
                  key={item.id}
                  className="text-[length:var(--text-xs)] pb-2 border-b border-[var(--border-subtle)] last:border-b-0"
                >
                  <p className="font-medium text-[var(--text-primary)]">
                    {idx + 1}. {item.questionText}
                  </p>
                  <p className="text-[var(--text-secondary)] mt-0.5">
                    {item.answerText}
                  </p>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}
    </Drawer>
  );
}
