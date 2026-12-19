// FILE: src/components/ui/Drawer.tsx
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useI18nStore } from '@/lib/stores/i18n.store';

export type DrawerSide = 'left' | 'right';

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  side?: DrawerSide;
  title?: string;
  description?: string;
  widthClassName?: string;
  footer?: ReactNode;
  children: ReactNode;
}

export function Drawer({
  open,
  onClose,
  side = 'right',
  title,
  description,
  widthClassName = 'max-w-md',
  footer,
  children,
}: DrawerProps) {
  const { t } = useI18nStore();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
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
      panelRef.current &&
      !panelRef.current.contains(document.activeElement)
    ) {
      panelRef.current.focus();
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
      className="fixed inset-0 z-[var(--z-drawer)] flex bg-[var(--bg-overlay)] backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`glass-panel h-full w-full ${widthClassName} flex flex-col outline-none ${
          side === 'right'
            ? 'ml-auto border-l border-[var(--border-subtle)]'
            : 'mr-auto border-r border-[var(--border-subtle)]'
        }`}
      >
        <header className="px-[var(--space-5)] py-[var(--space-4)] border-b border-[var(--border-subtle)] flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            {title && (
              <h2
                id={titleId}
                className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)] truncate"
              >
                {title}
              </h2>
            )}
            {description && (
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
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

        <div className="p-[var(--space-5)] overflow-y-auto flex-1">
          {children}
        </div>

        {footer && (
          <footer className="px-[var(--space-5)] py-[var(--space-3)] border-t border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}
