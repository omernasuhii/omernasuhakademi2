// FILE: src/components/ui/Select.tsx
import {
  forwardRef,
  useId,
  type SelectHTMLAttributes,
} from 'react';
import { ChevronDown } from 'lucide-react';
import { FormField } from './FormField';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'children'> {
  label?: string;
  hint?: string;
  error?: string | null;
  placeholder?: string;
  options: readonly SelectOption[];
  containerClassName?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  function Select(
    {
      id,
      label,
      required,
      hint,
      error,
      placeholder,
      options,
      containerClassName = '',
      className = '',
      ...rest
    },
    ref
  ) {
    const generatedId = useId();
    const selectId = id ?? generatedId;
    const describedBy = error
      ? `${selectId}-error`
      : hint
        ? `${selectId}-hint`
        : undefined;

    const selectElement = (
      <div className="relative flex items-center">
        <select
          ref={ref}
          id={selectId}
          required={required}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          className={`w-full min-h-[42px] pl-3.5 pr-9 py-2 rounded-[var(--radius-md)] bg-[var(--bg-surface)] text-[length:var(--text-sm)] text-[var(--text-primary)] border appearance-none transition-colors duration-150 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
            error
              ? 'border-[var(--status-danger)] focus:border-[var(--status-danger)]'
              : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)] focus:border-[var(--border-focus)]'
          } ${className}`}
          {...rest}
        >
          {placeholder !== undefined && (
            <option value="" disabled={Boolean(required)}>
              {placeholder}
            </option>
          )}
          {options.map((option) => (
            <option
              key={option.value}
              value={option.value}
              disabled={option.disabled}
            >
              {option.label}
            </option>
          ))}
        </select>
        <span className="pointer-events-none absolute right-3 text-[var(--text-muted)] flex items-center">
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>
    );

    if (label || hint || error) {
      return (
        <FormField
          id={selectId}
          label={label}
          required={required}
          hint={hint}
          error={error}
          className={containerClassName}
        >
          {selectElement}
        </FormField>
      );
    }

    return selectElement;
  }
);
