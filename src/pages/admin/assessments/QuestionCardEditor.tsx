// FILE: src/pages/admin/assessments/QuestionCardEditor.tsx
import {
  ArrowDown,
  ArrowUp,
  Copy,
  ListChecks,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  Input,
  Select,
  type SelectOption,
  Switch,
} from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  AssessmentQuestion,
  AssessmentQuestionOption,
} from '@/lib/types/domains/academic';
import {
  DEFAULT_LIKERT_5_OPTIONS,
  isOpenEndedQuestionType,
  isScale10QuestionType,
} from '@/lib/utils/assessment-scoring';

export interface QuestionCardEditorProps {
  question: AssessmentQuestion;
  index: number;
  totalCount: number;
  questionTypeOptions: SelectOption[];
  dimensionOptions: SelectOption[];
  onUpdate: (patch: Partial<AssessmentQuestion>) => void;
  onMove: (delta: -1 | 1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

export function QuestionCardEditor({
  question: q,
  index: qIdx,
  totalCount,
  questionTypeOptions,
  dimensionOptions,
  onUpdate,
  onMove,
  onDuplicate,
  onDelete,
}: QuestionCardEditorProps) {
  const { t } = useI18nStore();
  const isOpen = isOpenEndedQuestionType(q.questionType);
  const isScale10 = isScale10QuestionType(q.questionType);

  const handleApplyLikertPreset = () => {
    onUpdate({
      questionType: 'likert_5',
      options: DEFAULT_LIKERT_5_OPTIONS.map((o) => ({ ...o })),
    });
  };

  const updateOption = (
    optIdx: number,
    patch: Partial<AssessmentQuestionOption>
  ) => {
    const opts = [...(q.options ?? [])];
    const current = opts[optIdx];
    if (!current) return;
    opts[optIdx] = { ...current, ...patch };
    onUpdate({ options: opts });
  };

  const addOption = () => {
    const currentOpts = q.options ?? [];
    onUpdate({
      options: [
        ...currentOpts,
        {
          value: currentOpts.length + 1,
          label: `${t('adminAssessments.optionDefaultPrefix')} ${currentOpts.length + 1}`,
          scoreWeight: 1,
        },
      ],
    });
  };

  const removeOption = (optIdx: number) => {
    onUpdate({
      options: (q.options ?? []).filter((_, i) => i !== optIdx),
    });
  };

  return (
    <Card padding="md">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge tone="accent" size="sm">
            #{qIdx + 1}
          </Badge>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              disabled={qIdx === 0}
              aria-label={t('adminAssessments.moveUpAction')}
              onClick={() => onMove(-1)}
            >
              <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={qIdx === totalCount - 1}
              aria-label={t('adminAssessments.moveDownAction')}
              onClick={() => onMove(1)}
            >
              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('adminAssessments.duplicateQuestionAction')}
              onClick={onDuplicate}
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('common.delete')}
              onClick={onDelete}
            >
              <Trash2
                className="h-3.5 w-3.5 text-[var(--status-danger)]"
                aria-hidden="true"
              />
            </Button>
          </div>
        </div>

        <Input
          label={t('adminAssessments.fieldQuestionTextLabel')}
          placeholder={t('adminAssessments.fieldQuestionTextPlaceholder')}
          value={q.text}
          onChange={(e) => onUpdate({ text: e.target.value })}
        />

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <Select
            label={t('adminAssessments.fieldQuestionTypeLabel')}
            options={questionTypeOptions}
            value={q.questionType}
            onChange={(e) => {
              const nextType = e.target.value;
              onUpdate({
                questionType: nextType,
                options:
                  isOpenEndedQuestionType(nextType) ||
                  isScale10QuestionType(nextType)
                    ? []
                    : q.options && q.options.length > 0
                      ? q.options
                      : DEFAULT_LIKERT_5_OPTIONS.map((o) => ({ ...o })),
              });
            }}
          />
          <Select
            label={t('adminAssessments.fieldQuestionDimensionLabel')}
            options={dimensionOptions}
            value={q.dimensionKey ?? ''}
            onChange={(e) =>
              onUpdate({
                dimensionKey: e.target.value || undefined,
              })
            }
          />
          <Switch
            label={t('adminAssessments.fieldReverseScoredLabel')}
            checked={Boolean(q.reverseScored)}
            onChange={(checked) => onUpdate({ reverseScored: checked })}
          />
        </div>

        {!isOpen && !isScale10 && (
          <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]">
                {t('adminAssessments.optionsHeader')}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={
                    <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
                  }
                  onClick={handleApplyLikertPreset}
                >
                  {t('adminAssessments.applyLikert5Cta')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                  onClick={addOption}
                >
                  {t('adminAssessments.addOptionCta')}
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              {(q.options ?? []).map((opt, optIdx) => (
                <div
                  key={`${q.id}_opt_${optIdx}`}
                  className="grid grid-cols-12 gap-2 items-center"
                >
                  <div className="col-span-5">
                    <Input
                      placeholder={t('adminAssessments.optionLabelPlaceholder')}
                      value={opt.label}
                      onChange={(e) =>
                        updateOption(optIdx, { label: e.target.value })
                      }
                    />
                  </div>
                  <div className="col-span-2">
                    <Input
                      type="number"
                      placeholder={t('adminAssessments.optionValuePlaceholder')}
                      value={String(opt.value)}
                      onChange={(e) => {
                        const num = Number(e.target.value);
                        updateOption(optIdx, {
                          value: Number.isFinite(num) ? num : e.target.value,
                        });
                      }}
                    />
                  </div>
                  <div className="col-span-2">
                    <Input
                      type="number"
                      step="0.5"
                      placeholder={t('adminAssessments.optionWeightPlaceholder')}
                      value={String(opt.scoreWeight ?? 1)}
                      onChange={(e) => {
                        const w = Number(e.target.value);
                        updateOption(optIdx, {
                          scoreWeight: Number.isFinite(w) ? w : 1,
                        });
                      }}
                    />
                  </div>
                  <div className="col-span-2">
                    <Select
                      options={dimensionOptions}
                      value={opt.dimensionKey ?? ''}
                      onChange={(e) =>
                        updateOption(optIdx, {
                          dimensionKey: e.target.value || undefined,
                        })
                      }
                    />
                  </div>
                  <div className="col-span-1 flex justify-end">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('common.delete')}
                      onClick={() => removeOption(optIdx)}
                    >
                      <Trash2
                        className="h-3.5 w-3.5 text-[var(--status-danger)]"
                        aria-hidden="true"
                      />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
