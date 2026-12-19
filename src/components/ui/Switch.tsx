// FILE: src/components/ui/Switch.tsx
import { useId } from 'react';

export interface SwitchProps {
  id?: string;
  checked: boolean;
  onChange: (nextChecked: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
  className?: string;
}

export function Switch({
  id,
  checked,
  onChange,
  label,
  description,
  disabled = false,
  className = '',
}: SwitchProps) {
  const generatedId = useId();
  const switchId = id ?? generatedId;
  const descId = description ? `${switchId}-desc` : undefined;

  return (
    <div
      className={`flex items-start justify-between gap-3 ${
        disabled ? 'opacity-60' : ''
      } ${className}`}
    >
      {(label || description) && (
        <div className="flex flex-col gap-0.5 min-w-0">
          {label && (
            <label
              htmlFor={switchId}
              className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] cursor-pointer select-none"
            >
              {label}
            </label>
          )}
          {description && (
            <p
              id={descId}
              className="text-[length:var(--text-xs)] text-[var(--text-secondary)] leading-relaxed"
            >
              {description}
            </p>
          )}
        </div>
      )}

      <button
        id={switchId}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={descId}
        disabled={disabled}
        onClick={() => {
          if (!disabled) {
            onChange(!checked);
          }
        }}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-[var(--radius-full)] border transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed ${
          checked
            ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)]'
            : 'bg-[var(--bg-surface-muted)] border-[var(--border-strong)]'
        }`}
      >
        <span
          aria-hidden="true"
          className={`inline-block h-4 w-4 transform rounded-[var(--radius-full)] bg-[var(--bg-surface)] shadow-[var(--shadow-sm)] transition-transform duration-150 ${
            checked ? 'translate-x-5' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}
