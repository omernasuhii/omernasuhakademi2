// FILE: src/components/ui/ResponsiveTabs.tsx
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Lock } from 'lucide-react';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface ResponsiveTabItem<T extends string = string> {
  id: T;
  label: string;
  icon?: ReactNode;
  badge?: string | number | null;
  disabled?: boolean;
  locked?: boolean;
  tourId?: string;
}

export interface ResponsiveTabsProps<T extends string = string> {
  tabs: readonly ResponsiveTabItem<T>[];
  activeTab: T;
  onChange: (tabId: T) => void;
  ariaLabel: string;
  variant?: 'underline' | 'pills';
  mobileMode?: 'scroll' | 'select';
  size?: 'sm' | 'md';
  className?: string;
  idPrefix?: string;
}

export function ResponsiveTabs<T extends string = string>({
  tabs,
  activeTab,
  onChange,
  ariaLabel,
  variant = 'pills',
  mobileMode = 'scroll',
  size = 'md',
  className = '',
  idPrefix,
}: ResponsiveTabsProps<T>) {
  const { t } = useI18nStore();
  const buttonRefs = useRef<Partial<Record<T, HTMLButtonElement | null>>>({});

  useEffect(() => {
    const activeButton = buttonRefs.current[activeTab];
    if (activeButton && typeof activeButton.scrollIntoView === 'function') {
      activeButton.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'center',
      });
    }
  }, [activeTab]);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    const enabledIndices = tabs
      .map((tab, index) => (tab.disabled === true ? -1 : index))
      .filter((index) => index !== -1);

    if (enabledIndices.length === 0) return;

    let targetIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      const pos = enabledIndices.indexOf(currentIndex);
      targetIndex = enabledIndices[(pos + 1) % enabledIndices.length] ?? null;
    } else if (event.key === 'ArrowLeft') {
      const pos = enabledIndices.indexOf(currentIndex);
      targetIndex = enabledIndices[(pos - 1 + enabledIndices.length) % enabledIndices.length] ?? null;
    } else if (event.key === 'Home') {
      targetIndex = enabledIndices[0] ?? null;
    } else if (event.key === 'End') {
      targetIndex = enabledIndices[enabledIndices.length - 1] ?? null;
    }

    if (targetIndex === null) return;
    event.preventDefault();
    const nextTab = tabs[targetIndex];
    if (!nextTab) return;
    buttonRefs.current[nextTab.id]?.focus();
    onChange(nextTab.id);
  };

  const sizeClass =
    size === 'sm'
      ? 'min-h-[32px] px-2.5 py-1 text-[length:var(--text-xs)]'
      : 'min-h-[38px] px-3.5 py-1.5 text-[length:var(--text-sm)]';

  const containerClass =
    variant === 'underline'
      ? 'flex items-center gap-1 border-b border-[var(--border-subtle)] max-w-full overflow-x-auto [scrollbar-width:none]'
      : 'inline-flex items-center gap-1.5 p-1 rounded-[var(--shell-radius-md,12px)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] max-w-full overflow-x-auto [scrollbar-width:none]';

  const tablistBar = (
    <div
      role="tablist"
      aria-label={ariaLabel}
      aria-orientation="horizontal"
      className={`${containerClass} ${mobileMode === 'select' ? 'hidden sm:inline-flex' : ''} ${className}`}
    >
      {tabs.map((tab, index) => {
        const isActive = tab.id === activeTab;
        const isDisabled = tab.disabled === true;
        const hasBadge = tab.badge !== null && tab.badge !== undefined;

        const stateClass =
          variant === 'underline'
            ? isActive
              ? 'border-b-2 border-[var(--accent-primary)] text-[var(--accent-primary)] font-semibold -mb-px'
              : isDisabled
                ? 'border-b-2 border-transparent text-[var(--text-muted)] opacity-55 cursor-not-allowed'
                : 'border-b-2 border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer'
            : isActive
              ? 'bg-[color-mix(in_srgb,var(--accent-primary)_16%,var(--bg-elevated))] border border-[color-mix(in_srgb,var(--accent-primary)_35%,transparent)] text-[var(--text-primary)] font-semibold shadow-[var(--shadow-sm)]'
              : isDisabled
                ? 'border border-transparent text-[var(--text-muted)] opacity-55 cursor-not-allowed'
                : 'border border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer';

        return (
          <button
            key={tab.id}
            ref={(el) => {
              buttonRefs.current[tab.id] = el;
            }}
            type="button"
            role="tab"
            id={idPrefix ? `${idPrefix}-tab-${tab.id}` : undefined}
            aria-controls={idPrefix ? `${idPrefix}-panel-${tab.id}` : undefined}
            aria-selected={isActive}
            aria-disabled={isDisabled}
            disabled={isDisabled}
            tabIndex={isActive ? 0 : -1}
            data-tour-id={tab.tourId}
            onKeyDown={(e) => handleKeyDown(e, index)}
            onClick={() => {
              if (!isDisabled) {
                onChange(tab.id);
              }
            }}
            className={`whitespace-nowrap shrink-0 inline-flex items-center gap-2 transition-colors ${
              variant === 'pills' ? 'rounded-[var(--radius-sm)]' : ''
            } ${sizeClass} ${stateClass}`}
          >
            {tab.icon && <span className="shrink-0 inline-flex items-center">{tab.icon}</span>}
            <span>{tab.label}</span>

            {tab.locked === true && (
              <span
                title={t('responsiveTabs.lockedHint')}
                aria-label={t('responsiveTabs.lockedHint')}
                className="inline-flex items-center text-[var(--text-muted)] shrink-0"
              >
                <Lock size={13} aria-hidden={true} />
              </span>
            )}

            {hasBadge && (
              <span
                className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-[var(--radius-full)] text-[11px] font-semibold ${
                  isActive
                    ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                }`}
              >
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );

  if (mobileMode !== 'select') {
    return tablistBar;
  }

  return (
    <div className="w-full min-w-0">
      <div className="sm:hidden">
        <select
          aria-label={ariaLabel}
          value={activeTab}
          onChange={(event) => onChange(event.target.value as T)}
          className="w-full min-h-[40px] px-3 py-2 rounded-[var(--shell-radius-md,12px)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-[length:var(--text-sm)] font-medium focus-visible:outline-2 focus-visible:outline-[var(--border-focus)]"
        >
          {tabs.map((tab) => {
            const suffix =
              tab.badge !== null && tab.badge !== undefined ? ` (${tab.badge})` : '';
            const lockSuffix = tab.locked === true ? ' 🔒' : '';
            return (
              <option key={tab.id} value={tab.id} disabled={Boolean(tab.disabled)}>
                {`${tab.label}${suffix}${lockSuffix}`}
              </option>
            );
          })}
        </select>
      </div>
      {tablistBar}
    </div>
  );
}
