// FILE: src/pages/admin/assessments/ResultRulesBuilder.tsx
import { useMemo } from 'react';
import { AlertTriangle, Plus, Sparkles, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  Input,
  Select,
  type SelectOption,
  Textarea,
} from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { AssessmentResultRule } from '@/lib/types/domains/academic';
import { ALLOWED_AI_PROMPT_PLACEHOLDERS } from '@/lib/utils/assessment-scoring';
import { detectRuleOverlaps } from './assessment-ui-helpers';

export interface ResultRulesBuilderProps {
  rules: AssessmentResultRule[];
  dimensions: string[];
  aiPromptTemplate: string;
  onRulesChange: (next: AssessmentResultRule[]) => void;
  onAiPromptTemplateChange: (next: string) => void;
}

function createEmptyRule(): AssessmentResultRule {
  return {
    id: `rule_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    minScore: 0,
    maxScore: 25,
    label: '',
    interpretation: '',
    recommendedAction: '',
  };
}

export function ResultRulesBuilder({
  rules,
  dimensions,
  aiPromptTemplate,
  onRulesChange,
  onAiPromptTemplateChange,
}: ResultRulesBuilderProps) {
  const { t } = useI18nStore();

  const dimensionOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: t('adminAssessments.ruleGlobalScoreScope') },
      ...dimensions.map((d) => ({ value: d, label: d })),
    ],
    [dimensions, t]
  );

  const overlapIds = useMemo(() => new Set(detectRuleOverlaps(rules)), [rules]);

  const updateRule = (idx: number, patch: Partial<AssessmentResultRule>) => {
    onRulesChange(
      rules.map((r, i) => (i === idx ? { ...r, ...patch } : r))
    );
  };

  const handleInsertPlaceholder = (token: string) => {
    const separator =
      aiPromptTemplate.length > 0 && !aiPromptTemplate.endsWith(' ') && !aiPromptTemplate.endsWith('\n')
        ? ' '
        : '';
    onAiPromptTemplateChange(`${aiPromptTemplate}${separator}${token}`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h4 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
            {t('adminAssessments.rulesTitle')}
          </h4>
          {overlapIds.size > 0 && (
            <Badge tone="warning" size="sm">
              <AlertTriangle className="h-3 w-3 mr-1 inline" aria-hidden="true" />
              {t('adminAssessments.ruleOverlapWarningBadge')}
            </Badge>
          )}
        </div>
        <Button
          variant="primary"
          size="sm"
          leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
          onClick={() => onRulesChange([...rules, createEmptyRule()])}
        >
          {t('adminAssessments.addRuleCta')}
        </Button>
      </div>

      <div className="space-y-3">
        {rules.map((rule, idx) => {
          const hasOverlap = overlapIds.has(rule.id);
          const hasInvalidRange = rule.minScore > rule.maxScore;

          return (
            <Card key={rule.id} padding="md">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge tone="neutral" size="sm">
                      #{idx + 1}
                    </Badge>
                    {hasOverlap && (
                      <Badge tone="warning" size="sm">
                        {t('adminAssessments.ruleOverlapBadge')}
                      </Badge>
                    )}
                    {hasInvalidRange && (
                      <Badge tone="danger" size="sm">
                        {t('adminAssessments.ruleInvalidRangeBadge')}
                      </Badge>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t('common.delete')}
                    onClick={() =>
                      onRulesChange(rules.filter((_, i) => i !== idx))
                    }
                  >
                    <Trash2
                      className="h-3.5 w-3.5 text-[var(--status-danger)]"
                      aria-hidden="true"
                    />
                  </Button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <Input
                    label={t('adminAssessments.fieldRuleLabel')}
                    placeholder={t('adminAssessments.fieldRuleLabelPlaceholder')}
                    value={rule.label}
                    onChange={(e) => updateRule(idx, { label: e.target.value })}
                    containerClassName="sm:col-span-2"
                  />
                  <Select
                    label={t('adminAssessments.fieldRuleDimension')}
                    options={dimensionOptions}
                    value={rule.dimensionKey ?? ''}
                    onChange={(e) =>
                      updateRule(idx, {
                        dimensionKey: e.target.value || undefined,
                      })
                    }
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      type="number"
                      label={t('adminAssessments.fieldMinScore')}
                      value={String(rule.minScore)}
                      onChange={(e) =>
                        updateRule(idx, {
                          minScore: Number(e.target.value) || 0,
                        })
                      }
                    />
                    <Input
                      type="number"
                      label={t('adminAssessments.fieldMaxScore')}
                      value={String(rule.maxScore)}
                      onChange={(e) =>
                        updateRule(idx, {
                          maxScore: Number(e.target.value) || 0,
                        })
                      }
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Textarea
                    rows={2}
                    label={t('adminAssessments.fieldRuleInterpretation')}
                    placeholder={t(
                      'adminAssessments.fieldRuleInterpretationPlaceholder'
                    )}
                    value={rule.interpretation}
                    onChange={(e) =>
                      updateRule(idx, { interpretation: e.target.value })
                    }
                  />
                  <Textarea
                    rows={2}
                    label={t('adminAssessments.fieldRuleRecommendation')}
                    placeholder={t(
                      'adminAssessments.fieldRuleRecommendationPlaceholder'
                    )}
                    value={rule.recommendedAction ?? ''}
                    onChange={(e) =>
                      updateRule(idx, { recommendedAction: e.target.value })
                    }
                  />
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      <Card padding="md" variant="glass">
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles
              className="h-4 w-4 text-[var(--accent-primary)]"
              aria-hidden="true"
            />
            <h4 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
              {t('adminAssessments.aiPromptEditorTitle')}
            </h4>
          </div>
          <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {t('adminAssessments.aiPromptPlaceholderHint')}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {ALLOWED_AI_PROMPT_PLACEHOLDERS.map((token) => (
              <button
                key={token}
                type="button"
                onClick={() => handleInsertPlaceholder(token)}
                className="px-2 py-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[length:var(--text-xs)] font-mono text-[var(--accent-primary)] hover:border-[var(--accent-primary)] cursor-pointer transition-colors"
              >
                + {token}
              </button>
            ))}
          </div>
          <Textarea
            rows={5}
            value={aiPromptTemplate}
            onChange={(e) => onAiPromptTemplateChange(e.target.value)}
            placeholder={t('adminAssessments.aiPromptTextareaPlaceholder')}
          />
        </div>
      </Card>
    </div>
  );
}
