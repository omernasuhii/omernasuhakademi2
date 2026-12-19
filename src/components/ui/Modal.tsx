// FILE: src/components/ui/Modal.tsx
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { Button } from './Button';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  size?: ModalSize;
  closeOnBackdrop?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

export function Modal({
  open,
  onClose,
  title,
  description,
  size = 'md',
  closeOnBackdrop = true,
  footer,
  children,
}: ModalProps) {
  const { t } = useI18nStore();
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    if (
      dialogRef.current &&
      !dialogRef.current.contains(document.activeElement)
    ) {
      dialogRef.current.focus();
    }

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center p-4 bg-[var(--bg-overlay)] backdrop-blur-xs"
      onClick={() => {
        if (closeOnBackdrop) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`glass-panel w-full ${SIZE_CLASSES[size]} rounded-[var(--radius-xl)] overflow-hidden flex flex-col max-h-[90dvh] outline-none`}
      >
        {(title || description) && (
          <header className="px-[var(--space-5)] py-[var(--space-4)] border-b border-[var(--border-subtle)] flex items-start justify-between gap-4">
            <div className="space-y-1 min-w-0">
              {title && (
                <h2
                  id={titleId}
                  className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]"
                >
                  {title}
                </h2>
              )}
              {description && (
                <p
                  id={descId}
                  className="text-[length:var(--text-sm)] text-[var(--text-secondary)]"
                >
                  {description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.close')}
              className="h-8 w-8 shrink-0 rounded-[var(--radius-sm)] inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </header>
        )}

        <div className="p-[var(--space-5)] overflow-y-auto flex-1">
          {children}
        </div>

        {footer && (
          <footer className="px-[var(--space-5)] py-[var(--space-3)] border-t border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] flex items-center justify-end gap-2.5">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}

export interface ConfirmModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  isSubmitting?: boolean;
}

export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone = 'danger',
  isSubmitting = false,
}: ConfirmModalProps) {
  const { t } = useI18nStore();

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!isSubmitting) {
          onClose();
        }
      }}
      size="sm"
      closeOnBackdrop={!isSubmitting}
      footer={
        <>
          <Button
            variant="outline"
            disabled={isSubmitting}
            onClick={onClose}
          >
            {cancelLabel ?? t('common.cancel')}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            isSubmitting={isSubmitting}
            onClick={() => void onConfirm()}
          >
            {confirmLabel ?? t('common.confirm')}
          </Button>
        </>
      }
    >
      <div className="flex items-start gap-3.5">
        <div
          className={`h-10 w-10 shrink-0 rounded-[var(--radius-md)] flex items-center justify-center ${
            tone === 'danger'
              ? 'bg-[var(--status-danger-soft)] text-[var(--status-danger)]'
              : 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
          }`}
        >
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="space-y-1.5 min-w-0">
          <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
            {title}
          </h3>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed">
            {description}
          </p>
        </div>
      </div>
    </Modal>
  );
}
