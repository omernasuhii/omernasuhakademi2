// FILE: src/components/assessments/AssessmentResultPanel.tsx
import { useState } from 'react';
import {
  Award,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { AssessmentEvaluationResult } from '@/lib/utils/assessment-scoring';

export interface AssessmentResultPanelProps {
  evaluation: AssessmentEvaluationResult;
  mode: 'preview' | 'live';
  dimensionLabels?: Record<string, string>;
  onReset?: () => void;
}

export function AssessmentResultPanel({
  evaluation,
  mode,
  dimensionLabels = {},
  onReset,
}: AssessmentResultPanelProps) {
  const { t, formatNumber } = useI18nStore();
  const [promptOpen, setPromptOpen] = useState(true);
  const dimensionEntries = Object.entries(evaluation.dimensionScores);

  return (
    <div className="space-y-4">
      <Card variant="glass" padding="md">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 text-[length:var(--text-xs)] font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
              <Award className="h-4 w-4" aria-hidden="true" />
              <span>{t('assessmentRunner.resultHeaderLabel')}</span>
            </div>
            <h3 className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)]">
              {evaluation.resultLabel}
            </h3>
            {evaluation.matchedRule?.interpretation && (
              <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
                {evaluation.matchedRule.interpretation}
              </p>
            )}
            {evaluation.matchedRule?.recommendedAction && (
              <div className="pt-2 text-[length:var(--text-xs)] text-[var(--text-primary)] bg-[var(--bg-surface-muted)] rounded-[var(--radius-md)] px-3 py-2 border border-[var(--border-subtle)]">
                <span className="font-semibold">
                  {t('assessmentRunner.recommendationLabel')}:{' '}
                </span>
                {evaluation.matchedRule.recommendedAction}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {evaluation.totalScore !== null && (
              <Badge tone="accent" size="md">
                {t('assessmentRunner.totalScoreBadge', {
                  score: formatNumber(evaluation.totalScore),
                })}
              </Badge>
            )}
            {evaluation.dominantDimension && (
              <Badge tone="success" size="md">
                {t('assessmentRunner.dominantBadge', {
                  dimension:
                    dimensionLabels[evaluation.dominantDimension] ??
                    evaluation.dominantDimension,
                })}
              </Badge>
            )}
          </div>
        </div>
      </Card>

      {dimensionEntries.length > 0 && (
        <Card padding="md">
          <h4 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] mb-3">
            {t('assessmentRunner.dimensionBreakdownTitle')}
          </h4>
          <div className="space-y-3">
            {dimensionEntries.map(([dimKey, score]) => {
              const pct = evaluation.normalizedDimensionScores[dimKey] ?? 0;
              const label = dimensionLabels[dimKey] ?? dimKey;
              return (
                <div key={dimKey} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[length:var(--text-xs)]">
                    <span className="font-medium text-[var(--text-primary)]">
                      {label}
                      {evaluation.dominantDimension === dimKey && (
                        <span className="ml-2 text-[var(--status-success)] font-semibold">
                          ★
                        </span>
                      )}
                    </span>
                    <span className="tabular-nums text-[var(--text-secondary)]">
                      {formatNumber(score)} ({formatNumber(pct)}%)
                    </span>
                  </div>
                  <progress
                    value={pct}
                    max={100}
                    aria-label={label}
                    className="w-full h-2.5 overflow-hidden rounded-[var(--radius-full)] accent-[var(--accent-primary)]"
                  />
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {mode === 'preview' && (
        <Card padding="md">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setPromptOpen((prev) => !prev)}
              className="flex items-center gap-2 text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] cursor-pointer"
            >
              <Sparkles
                className="h-4 w-4 text-[var(--accent-primary)]"
                aria-hidden="true"
              />
              <span>{t('assessmentRunner.aiPromptPreviewTitle')}</span>
              {promptOpen ? (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            {onReset && (
              <Button
                variant="outline"
                size="sm"
                leftIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={onReset}
              >
                {t('assessmentRunner.resetPreviewCta')}
              </Button>
            )}
          </div>
          {promptOpen && (
            <pre className="mt-3 p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] text-[length:var(--text-xs)] text-[var(--text-secondary)] whitespace-pre-wrap break-words font-mono">
              {evaluation.renderedAiPrompt}
            </pre>
          )}
        </Card>
      )}
    </div>
  );
}
