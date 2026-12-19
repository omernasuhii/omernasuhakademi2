// FILE: src/pages/student/personality/AssessmentResponseDrawer.tsx
import { useEffect, useState } from 'react';
import { Award, MessageSquareText } from 'lucide-react';
import { AiInsightCard } from '@/components/ai/AiInsightCard';
import { Badge, Button, Card, Drawer, toast } from '@/components/ui';
import {
  aiInsightsService,
  type InsightProviderMode,
} from '@/lib/services/ai-insights.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  AssessmentResponseDoc,
  AssessmentTemplateDoc,
} from '@/lib/types/domains/academic';

export interface AssessmentResponseDrawerProps {
  open: boolean;
  response: AssessmentResponseDoc | null;
  template: AssessmentTemplateDoc | null;
  onClose: () => void;
  onInsightGenerated?: (responseId: string, aiInsight: string) => void;
  onNavigate?: (path: string) => void;
}

export function AssessmentResponseDrawer({
  open,
  response,
  template,
  onClose,
  onInsightGenerated,
  onNavigate,
}: AssessmentResponseDrawerProps) {
  const { t, formatDate, formatNumber } = useI18nStore();
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiProviderMode, setAiProviderMode] =
    useState<InsightProviderMode | null>(null);

  useEffect(() => {
    setAiProviderMode(null);
  }, [response?.id, open]);

  const handleGenerateInsight = async (forceRegenerate: boolean) => {
    if (!response || isGeneratingAi) return;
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

  const dimensionEntries = response
    ? Object.entries(response.dimensionScores ?? {}).sort((a, b) => b[1] - a[1])
    : [];
  const maxDimensionScore =
    dimensionEntries.length > 0
      ? Math.max(...dimensionEntries.map(([, val]) => val), 1)
      : 1;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={template?.title ?? response?.templateId ?? ''}
      description={
        response?.completedAt?.toDate
          ? t('studentPersonality.completedAtDesc', {
              date: formatDate(response.completedAt.toDate()),
            })
          : undefined
      }
      widthClassName="max-w-xl"
      footer={
        <div className="flex justify-end">
          <Button variant="ghost" onClick={onClose}>
            {t('common.close')}
          </Button>
        </div>
      }
    >
      {response && (
        <div className="space-y-4">
          <Card variant="glass" padding="md" className="space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 text-[length:var(--text-xs)] font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
                <Award className="h-4 w-4" />
                {t('studentPersonality.resultSummaryLabel')}
              </span>
              {response.totalScore !== null && (
                <Badge tone="accent" size="sm">
                  {t('studentPersonality.totalScoreValue', {
                    score: formatNumber(response.totalScore),
                  })}
                </Badge>
              )}
            </div>
            <p className="text-[length:var(--text-lg)] font-bold text-[var(--text-primary)]">
              {response.resultLabel ?? '—'}
            </p>
            {template && (
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t(`adminAssessments.category_${template.category}`)} • v
                {formatNumber(response.templateVersion)}
              </p>
            )}
          </Card>

          {dimensionEntries.length > 0 && (
            <Card padding="md" className="space-y-3">
              <h4 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {t('studentPersonality.dimensionBreakdownTitle')}
              </h4>
              <div className="space-y-2.5">
                {dimensionEntries.map(([dimKey, score]) => {
                  const pct = Math.min(
                    100,
                    Math.max(0, Math.round((score / maxDimensionScore) * 100))
                  );
                  return (
                    <div key={dimKey} className="space-y-1">
                      <div className="flex items-center justify-between text-[length:var(--text-xs)]">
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
                        aria-label={dimKey}
                        className="w-full h-2 overflow-hidden rounded-[var(--radius-full)] accent-[var(--accent-primary)]"
                      />
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          <Card padding="md" className="space-y-2">
            <div className="flex items-center gap-2 text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
              <MessageSquareText className="h-4 w-4 text-[var(--accent-primary)]" />
              <span>{t('studentPersonality.coachEvaluationTitle')}</span>
            </div>
            {response.coachEvaluation ? (
              <p className="text-[length:var(--text-sm)] text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                {response.coachEvaluation}
              </p>
            ) : (
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('studentPersonality.coachEvaluationPending')}
              </p>
            )}
          </Card>

          <AiInsightCard
            title={t('studentPersonality.aiInsightTitle')}
            content={response.aiInsight}
            canGenerate={true}
            isGenerating={isGeneratingAi}
            providerMode={aiProviderMode}
            onGenerate={handleGenerateInsight}
            quotaLinkPath="/ogrenci/abonelikler"
            onNavigate={onNavigate}
            emptyDescription={t('aiInsights.assessmentEmptyDescription')}
          />
        </div>
      )}
    </Drawer>
  );
}
