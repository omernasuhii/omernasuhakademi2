// FILE: src/components/ui/ToastContainer.tsx
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from 'lucide-react';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useToastStore, type ToastTone } from '@/lib/stores/toast.store';

const TONE_ACCENT_CLASS: Record<ToastTone, string> = {
  success:
    'border-l-4 border-l-[var(--status-success)] text-[var(--text-primary)]',
  error:
    'border-l-4 border-l-[var(--status-danger)] text-[var(--text-primary)]',
  warning:
    'border-l-4 border-l-[var(--status-warning)] text-[var(--text-primary)]',
  info: 'border-l-4 border-l-[var(--status-info)] text-[var(--text-primary)]',
};

function ToastIcon({ tone }: { tone: ToastTone }) {
  switch (tone) {
    case 'success':
      return (
        <CheckCircle2
          className="h-5 w-5 shrink-0 text-[var(--status-success)]"
          aria-hidden="true"
        />
      );
    case 'error':
      return (
        <AlertCircle
          className="h-5 w-5 shrink-0 text-[var(--status-danger)]"
          aria-hidden="true"
        />
      );
    case 'warning':
      return (
        <AlertTriangle
          className="h-5 w-5 shrink-0 text-[var(--status-warning)]"
          aria-hidden="true"
        />
      );
    case 'info':
      return (
        <Info
          className="h-5 w-5 shrink-0 text-[var(--status-info)]"
          aria-hidden="true"
        />
      );
  }
}

export function ToastContainer() {
  const { items, dismiss } = useToastStore();
  const { t } = useI18nStore();

  if (items.length === 0) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 left-4 sm:left-auto sm:w-full sm:max-w-sm flex flex-col gap-2.5 pointer-events-none z-[var(--z-toast)]"
    >
      {items.map((item) => (
        <div
          key={item.id}
          className={`glass-panel pointer-events-auto rounded-[var(--radius-md)] p-3.5 flex items-start gap-3 transition-all duration-200 ${TONE_ACCENT_CLASS[item.tone]}`}
        >
          <ToastIcon tone={item.tone} />
          <div className="flex-1 min-w-0">
            {item.title && (
              <p className="font-semibold text-[length:var(--text-sm)] text-[var(--text-primary)] truncate">
                {item.title}
              </p>
            )}
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] break-words">
              {item.message}
            </p>
          </div>
          <button
            type="button"
            onClick={() => dismiss(item.id)}
            aria-label={t('common.close')}
            className="h-7 w-7 shrink-0 rounded-[var(--radius-sm)] inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
