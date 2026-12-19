// FILE: src/components/ui/FormField.tsx
import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { AlertCircle } from 'lucide-react';

export interface FormFieldProps {
  id?: string;
  label?: string;
  required?: boolean;
  hint?: string;
  error?: string | null;
  className?: string;
  children: ReactNode;
}

export function FormField({
  id,
  label,
  required = false,
  hint,
  error,
  className = '',
  children,
}: FormFieldProps) {
  const hintId = id ? `${id}-hint` : undefined;
  const errorId = id ? `${id}-error` : undefined;

  return (
    <div className={`space-y-1.5 ${className}`}>
      {label && (
        <label
          htmlFor={id}
          className="block text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]"
        >
          <span>{label}</span>
          {required && (
            <span
              className="ml-1 text-[var(--status-danger)]"
              aria-hidden="true"
            >
              *
            </span>
          )}
        </label>
      )}
      {children}
      {hint && !error && (
        <p
          id={hintId}
          className="text-[length:var(--text-xs)] text-[var(--text-muted)]"
        >
          {hint}
        </p>
      )}
      {error && (
        <p
          id={errorId}
          role="alert"
          className="flex items-center gap-1.5 text-[length:var(--text-xs)] text-[var(--status-danger)] pt-0.5"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string | null;
  leftAddon?: ReactNode;
  rightAddon?: ReactNode;
  containerClassName?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    id,
    label,
    required,
    hint,
    error,
    leftAddon,
    rightAddon,
    containerClassName = '',
    className = '',
    ...rest
  },
  ref
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const describedBy = error
    ? `${inputId}-error`
    : hint
      ? `${inputId}-hint`
      : undefined;

  const inputElement = (
    <div className="relative flex items-center">
      {leftAddon && (
        <span className="pointer-events-none absolute left-3.5 text-[var(--text-muted)] flex items-center">
          {leftAddon}
        </span>
      )}
      <input
        ref={ref}
        id={inputId}
        required={required}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        className={`w-full min-h-[42px] py-2 rounded-[var(--radius-md)] bg-[var(--bg-surface)] text-[length:var(--text-sm)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] border transition-colors duration-150 ${
          leftAddon ? 'pl-10' : 'pl-3.5'
        } ${rightAddon ? 'pr-10' : 'pr-3.5'} ${
          error
            ? 'border-[var(--status-danger)] focus:border-[var(--status-danger)]'
            : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)] focus:border-[var(--border-focus)]'
        } ${className}`}
        {...rest}
      />
      {rightAddon && (
        <span className="absolute right-2.5 text-[var(--text-muted)] flex items-center">
          {rightAddon}
        </span>
      )}
    </div>
  );

  if (label || hint || error) {
    return (
      <FormField
        id={inputId}
        label={label}
        required={required}
        hint={hint}
        error={error}
        className={containerClassName}
      >
        {inputElement}
      </FormField>
    );
  }

  return inputElement;
});
