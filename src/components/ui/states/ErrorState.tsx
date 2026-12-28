// FILE: src/components/ui/states/ErrorState.tsx
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { AppError, normalizeError } from '@/lib/services/error.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface ErrorStateProps {
  error: AppError | unknown;
  title?: string;
  retryLabel?: string;
  onRetry?: () => void;
  className?: string;
}

export function ErrorState({
  error,
  title,
  retryLabel,
  onRetry,
  className = '',
}: ErrorStateProps) {
  const { t } = useI18nStore();
  const normalized =
    error instanceof AppError ? error : normalizeError(error);

  const resolvedTitle = title ?? t('states.errorTitle');
  const translatedMessage = t(normalized.i18nKey);
  const directStringMessage =
    typeof error === 'string' &&
    error.trim().length > 0 &&
    normalized.code === 'UNKNOWN_ERROR'
      ? error.trim()
      : null;
  const resolvedDescription =
    directStringMessage ??
    (translatedMessage !== normalized.i18nKey
      ? translatedMessage
      : normalized.userMessage || t('states.errorDescription'));
  const resolvedRetryLabel = retryLabel ?? t('states.errorRetryCta');

  return (
    <section
      role="alert"
      aria-live="assertive"
      className={`rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--status-danger)] p-[var(--space-7)] flex flex-col items-center justify-center text-center gap-[var(--space-4)] ${className}`}
    >
      <div className="h-12 w-12 rounded-[var(--radius-lg)] bg-[var(--status-danger-soft)] text-[var(--status-danger)] flex items-center justify-center shrink-0">
        <AlertTriangle className="h-6 w-6" aria-hidden="true" />
      </div>

      <div className="max-w-md flex flex-col gap-[var(--space-1)]">
        <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
          {resolvedTitle}
        </h3>
        <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
          {resolvedDescription}
        </p>
      </div>

      {onRetry && (
        <div className="pt-1">
          <Button
            variant="secondary"
            size="md"
            leftIcon={<RefreshCw className="h-4 w-4" />}
            onClick={onRetry}
          >
            {resolvedRetryLabel}
          </Button>
        </div>
      )}
    </section>
  );
}
