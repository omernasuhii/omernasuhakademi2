// FILE: src/pages/parent/reports/ParentAssessmentSummaryDrawer.tsx
import React, { useMemo } from 'react';
import {
  Brain,
  MessageSquareQuote,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Badge, Card, Drawer } from '@/components/ui';
import type { ParentAssessmentSummaryItem } from '@/lib/services/parent-reports-assessments.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { formatDateTimeTr } from '@/lib/utils/date';

export interface ParentAssessmentSummaryDrawerProps {
  open: boolean;
  onClose: () => void;
  item: ParentAssessmentSummaryItem | null;
  studentName: string;
}

function formatDimensionLabel(rawKey: string): string {
  return rawKey
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toLocaleUpperCase('tr-TR'));
}

export const ParentAssessmentSummaryDrawer: React.FC<
  ParentAssessmentSummaryDrawerProps
> = ({ open, onClose, item, studentName }) => {
  const { t, formatNumber } = useI18nStore();

  const dimensionEntries = useMemo(() => {
    if (!item?.dimensionScores) return [];
    const raw = Object.entries(item.dimensionScores)
      .filter(([, score]) => typeof score === 'number' && Number.isFinite(score))
      .map(([key, score]) => ({ key, score }));

    const maxScore = raw.reduce(
      (max, entry) => (entry.score > max ? entry.score : max),
      0
    );
    const scaleMax = maxScore > 100 ? maxScore : Math.max(100, maxScore || 100);

    return raw
      .sort((a, b) => b.score - a.score)
      .map((entry) => ({
        ...entry,
        percent: Math.min(
          100,
          Math.max(0, Math.round((entry.score / scaleMax) * 100))
        ),
      }));
  }, [item]);

  if (!item) {
    return null;
  }

  const completedDateLabel =
    item.completedAt && typeof item.completedAt.toDate === 'function'
      ? formatDateTimeTr(item.completedAt.toDate())
      : '—';

  return (
    <Drawer
      open={open}
      onClose={onClose}
      widthClassName="max-w-2xl"
      title={item.templateTitle}
      description={`${studentName} • ${completedDateLabel}`}
    >
      <div className="space-y-5">
        <Card className="p-4 space-y-3 bg-[var(--bg-surface-elevated)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[var(--text-primary)]">
              <Brain
                className="h-4 w-4 text-[var(--accent-primary)]"
                aria-hidden="true"
              />
              <span className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                {t('parentPersonality.resultSummaryHeading')}
              </span>
            </div>
            <Badge tone="accent">{item.category}</Badge>
          </div>

          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <p className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)]">
              {item.resultLabel?.trim() ||
                t('parentPersonality.noResultLabelFallback')}
            </p>
            {item.totalScore !== null && (
              <Badge tone="info">
                {t('parentPersonality.totalScoreLabel', {
                  score: formatNumber(item.totalScore),
                })}
              </Badge>
            )}
          </div>
        </Card>

        <Card className="p-4 space-y-3">
          <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
            {t('parentPersonality.dimensionScoresHeading')}
          </h3>

          {dimensionEntries.length > 0 ? (
            <div className="space-y-3">
              {dimensionEntries.map((dim) => (
                <div key={dim.key} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[length:var(--text-xs)]">
                    <span className="font-medium text-[var(--text-primary)]">
                      {formatDimensionLabel(dim.key)}
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[var(--accent-primary)]">
                      {formatNumber(dim.score)}
                    </span>
                  </div>
                  <progress
                    value={dim.percent}
                    max={100}
                    aria-label={formatDimensionLabel(dim.key)}
                    className="h-2 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-[var(--bg-surface-hover)] [&::-webkit-progress-value]:bg-[var(--accent-primary)] [&::-moz-progress-bar]:bg-[var(--accent-primary)]"
                  />
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[length:var(--text-sm)] text-[var(--text-muted)]">
              {t('parentPersonality.noDimensionsFallback')}
            </p>
          )}
        </Card>

        <Card className="p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-[var(--text-primary)] font-semibold text-[length:var(--text-sm)]">
            <MessageSquareQuote
              className="h-4 w-4 text-[var(--status-success)]"
              aria-hidden="true"
            />
            <span>{t('parentPersonality.coachEvaluationHeading')}</span>
          </div>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
            {item.coachEvaluation?.trim() ||
              t('parentPersonality.noCoachEvaluationYet')}
          </p>
        </Card>

        <Card className="p-4 space-y-2.5 bg-[var(--bg-surface-elevated)]">
          <div className="flex items-center gap-2 text-[var(--text-primary)] font-semibold text-[length:var(--text-sm)]">
            <Sparkles
              className="h-4 w-4 text-[var(--accent-secondary)]"
              aria-hidden="true"
            />
            <span>{t('parentPersonality.aiInsightHeading')}</span>
          </div>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed break-words">
            {item.aiInsight?.trim() || t('parentPersonality.aiInsightPending')}
          </p>
        </Card>

        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 flex items-start gap-2.5">
          <ShieldCheck
            className="h-4 w-4 text-[var(--status-info)] shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] leading-relaxed">
            {t('parentPersonality.rawAnswersPrivacyNote')}
          </p>
        </div>
      </div>
    </Drawer>
  );
};
