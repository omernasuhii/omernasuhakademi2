// FILE: src/components/ui/Textarea.tsx
import {
  forwardRef,
  useId,
  type TextareaHTMLAttributes,
} from 'react';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { FormField } from './FormField';

export interface TextareaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string | null;
  showCount?: boolean;
  containerClassName?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  function Textarea(
    {
      id,
      label,
      required,
      hint,
      error,
      maxLength,
      showCount = true,
      value,
      rows = 4,
      containerClassName = '',
      className = '',
      ...rest
    },
    ref
  ) {
    const { t } = useI18nStore();
    const generatedId = useId();
    const textareaId = id ?? generatedId;
    const describedBy = error
      ? `${textareaId}-error`
      : hint
        ? `${textareaId}-hint`
        : undefined;

    const currentLength = typeof value === 'string' ? value.length : 0;

    const textareaElement = (
      <div className="flex flex-col gap-1">
        <textarea
          ref={ref}
          id={textareaId}
          required={required}
          rows={rows}
          maxLength={maxLength}
          value={value}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          className={`w-full min-h-[96px] px-3.5 py-2.5 rounded-[var(--radius-md)] bg-[var(--bg-surface)] text-[length:var(--text-sm)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] border resize-y transition-colors duration-150 ${
            error
              ? 'border-[var(--status-danger)] focus:border-[var(--status-danger)]'
              : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)] focus:border-[var(--border-focus)]'
          } ${className}`}
          {...rest}
        />
        {maxLength !== undefined && showCount && (
          <div className="flex justify-end">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('ui.characterCount', {
                current: currentLength,
                max: maxLength,
              })}
            </span>
          </div>
        )}
      </div>
    );

    if (label || hint || error) {
      return (
        <FormField
          id={textareaId}
          label={label}
          required={required}
          hint={hint}
          error={error}
          className={containerClassName}
        >
          {textareaElement}
        </FormField>
      );
    }

    return textareaElement;
  }
);
