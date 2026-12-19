// FILE: src/components/ui/Tabs.tsx
import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Lock } from 'lucide-react';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { Badge } from './Badge';

export interface TabItem<K extends string = string> {
  key: K;
  label: string;
  icon?: ReactNode;
  badgeCount?: number;
  disabled?: boolean;
  locked?: boolean;
}

export interface TabsProps<K extends string = string> {
  items: readonly TabItem<K>[];
  activeKey: K;
  onChange: (key: K) => void;
  ariaLabel?: string;
  className?: string;
}

export function Tabs<K extends string = string>({
  items,
  activeKey,
  onChange,
  ariaLabel,
  className = '',
}: TabsProps<K>) {
  const { t } = useI18nStore();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number
  ) => {
    const enabledIndices = items
      .map((item, idx) => (item.disabled || item.locked ? -1 : idx))
      .filter((idx) => idx !== -1);

    if (enabledIndices.length === 0) {
      return;
    }

    const pos = enabledIndices.indexOf(currentIndex);
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      const nextIdx =
        enabledIndices[(pos + 1) % enabledIndices.length] ?? currentIndex;
      const nextItem = items[nextIdx];
      if (nextItem) {
        tabRefs.current[nextIdx]?.focus();
        onChange(nextItem.key);
      }
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      const prevIdx =
        enabledIndices[
          (pos - 1 + enabledIndices.length) % enabledIndices.length
        ] ?? currentIndex;
      const prevItem = items[prevIdx];
      if (prevItem) {
        tabRefs.current[prevIdx]?.focus();
        onChange(prevItem.key);
      }
    }
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`flex flex-wrap items-center gap-1.5 p-1 rounded-[var(--radius-lg)] bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] ${className}`}
    >
      {items.map((item, index) => {
        const isActive = item.key === activeKey;
        const isInteractive = !item.disabled && !item.locked;

        return (
          <button
            key={item.key}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-disabled={!isInteractive}
            tabIndex={isActive ? 0 : -1}
            disabled={!isInteractive}
            onKeyDown={(e) => handleKeyDown(e, index)}
            onClick={() => {
              if (isInteractive) {
                onChange(item.key);
              }
            }}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-[var(--radius-md)] inline-flex items-center gap-2 text-[length:var(--text-sm)] font-medium transition-all duration-150 ${
              isActive
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)] border border-[var(--border-subtle)]'
                : isInteractive
                  ? 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]/50 cursor-pointer'
                  : 'text-[var(--text-muted)] opacity-60 cursor-not-allowed'
            }`}
          >
            {item.icon && <span className="shrink-0">{item.icon}</span>}
            <span>{item.label}</span>

            {item.locked && (
              <span
                title={t('ui.lockedTabLabel')}
                className="inline-flex items-center text-[var(--status-warning)]"
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            )}

            {typeof item.badgeCount === 'number' && (
              <Badge
                tone={isActive ? 'accent' : 'neutral'}
                size="sm"
              >
                {item.badgeCount}
              </Badge>
            )}
          </button>
        );
      })}
    </div>
  );
}
