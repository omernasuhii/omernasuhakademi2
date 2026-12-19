// FILE: src/components/assessments/QuestionInputRenderer.tsx
import { Check } from 'lucide-react';
import { Textarea } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { AssessmentQuestion } from '@/lib/types/domains/academic';
import {
  getEffectiveOptions,
  isMultiChoiceQuestionType,
  isOpenEndedQuestionType,
  isScale10QuestionType,
} from '@/lib/utils/assessment-scoring';

export interface QuestionInputRendererProps {
  question: AssessmentQuestion;
  value: unknown;
  onChange: (nextValue: unknown) => void;
  disabled?: boolean;
}

export function QuestionInputRenderer({
  question,
  value,
  onChange,
  disabled = false,
}: QuestionInputRendererProps) {
  const { t } = useI18nStore();

  if (isOpenEndedQuestionType(question.questionType)) {
    return (
      <Textarea
        rows={3}
        value={typeof value === 'string' ? value : ''}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t('assessmentRunner.openTextPlaceholder')}
        disabled={disabled}
      />
    );
  }

  const options = getEffectiveOptions(question);

  if (
    question.questionType === 'likert_5' ||
    question.questionType === 'likert'
  ) {
    return (
      <div
        className="grid grid-cols-1 sm:grid-cols-5 gap-2"
        role="radiogroup"
        aria-label={question.text}
      >
        {options.map((opt) => {
          const isSelected = String(value ?? '') === String(opt.value);
          return (
            <button
              key={String(opt.value)}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={disabled}
              onClick={() => onChange(opt.value)}
              className={`flex flex-col items-center justify-center text-center gap-1 px-3 py-2.5 rounded-[var(--radius-md)] border transition-colors cursor-pointer disabled:opacity-50 ${
                isSelected
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)] font-semibold'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
              }`}
            >
              <span className="text-[length:var(--text-sm)] font-bold tabular-nums">
                {String(opt.value)}
              </span>
              <span className="text-[length:var(--text-xs)] leading-tight">
                {opt.label}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  if (isScale10QuestionType(question.questionType)) {
    return (
      <div
        className="grid grid-cols-5 sm:grid-cols-10 gap-1.5"
        role="radiogroup"
        aria-label={question.text}
      >
        {options.map((opt) => {
          const isSelected = String(value ?? '') === String(opt.value);
          return (
            <button
              key={String(opt.value)}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={disabled}
              onClick={() => onChange(opt.value)}
              className={`py-2 rounded-[var(--radius-md)] border text-[length:var(--text-sm)] font-semibold tabular-nums transition-colors cursor-pointer disabled:opacity-50 ${
                isSelected
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-inverse)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  }

  if (isMultiChoiceQuestionType(question.questionType)) {
    const selectedSet = new Set(
      Array.isArray(value) ? value.map((item) => String(item)) : []
    );

    const toggleOption = (optVal: string | number) => {
      const key = String(optVal);
      const next = new Set(selectedSet);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      onChange(Array.from(next));
    };

    return (
      <div className="space-y-2" role="group" aria-label={question.text}>
        {options.map((opt) => {
          const checked = selectedSet.has(String(opt.value));
          return (
            <button
              key={String(opt.value)}
              type="button"
              role="checkbox"
              aria-checked={checked}
              disabled={disabled}
              onClick={() => toggleOption(opt.value)}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-[var(--radius-md)] border text-left transition-colors cursor-pointer disabled:opacity-50 ${
                checked
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
              }`}
            >
              <span
                className={`h-4 w-4 shrink-0 rounded-[var(--radius-sm)] border flex items-center justify-center ${
                  checked
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-inverse)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)]'
                }`}
              >
                {checked && <Check className="h-3 w-3" aria-hidden="true" />}
              </span>
              <span className="text-[length:var(--text-sm)]">{opt.label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  // Default: single_choice / multiple_choice
  return (
    <div className="space-y-2" role="radiogroup" aria-label={question.text}>
      {options.map((opt) => {
        const isSelected = String(value ?? '') === String(opt.value);
        return (
          <button
            key={String(opt.value)}
            type="button"
            role="radio"
            aria-checked={isSelected}
            disabled={disabled}
            onClick={() => onChange(opt.value)}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-[var(--radius-md)] border text-left transition-colors cursor-pointer disabled:opacity-50 ${
              isSelected
                ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)] font-medium'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
            }`}
          >
            <span
              className={`h-4 w-4 shrink-0 rounded-[var(--radius-full)] border flex items-center justify-center ${
                isSelected
                  ? 'border-[var(--accent-primary)]'
                  : 'border-[var(--border-strong)]'
              }`}
            >
              {isSelected && (
                <span className="h-2 w-2 rounded-[var(--radius-full)] bg-[var(--accent-primary)]" />
              )}
            </span>
            <span className="text-[length:var(--text-sm)]">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
