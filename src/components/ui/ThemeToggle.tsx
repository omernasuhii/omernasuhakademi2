// FILE: src/components/ui/ThemeToggle.tsx
import { Moon, Sun } from 'lucide-react';
import { useThemeStore } from '@/lib/stores/theme.store';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface ThemeToggleProps {
  className?: string;
  showLabel?: boolean;
}

export function ThemeToggle({
  className = '',
  showLabel = false,
}: ThemeToggleProps) {
  const { resolvedTheme, toggleTheme } = useThemeStore();
  const { t } = useI18nStore();
  const isDark = resolvedTheme === 'dark';
  const label = t(isDark ? 'common.lightTheme' : 'common.darkTheme');

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      aria-pressed={isDark}
      title={label}
      className={`min-h-[38px] px-3 py-1.5 rounded-[var(--radius-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] hover:border-[var(--border-strong)] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${className}`}
    >
      {isDark ? (
        <Sun
          className="h-4 w-4 text-[var(--accent-warm)] shrink-0"
          aria-hidden="true"
        />
      ) : (
        <Moon
          className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
          aria-hidden="true"
        />
      )}
      {showLabel && (
        <span className="text-[length:var(--text-xs)] font-medium">
          {label}
        </span>
      )}
    </button>
  );
}
