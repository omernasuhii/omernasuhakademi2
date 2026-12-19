// FILE: src/components/layout/DemoBanner.tsx
import { AlertTriangle, Clock, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface DemoBannerProps {
  onNavigate: (routePath: string) => void;
}

export function DemoBanner({ onNavigate }: DemoBannerProps) {
  const { isDemo, isDemoExpired, demoRemainingHours } = useAuthStore();
  const { t } = useI18nStore();

  if (!isDemo) {
    return null;
  }

  const safeHours = Math.max(0, Math.ceil(demoRemainingHours ?? 0));

  return (
    <div
      role="region"
      aria-label={t('demo.bannerTitle')}
      className={`w-full px-[var(--space-4)] py-2 border-b flex flex-wrap items-center justify-between gap-2 text-[length:var(--text-xs)] ${
        isDemoExpired
          ? 'bg-[var(--status-danger-soft)] border-[var(--status-danger)] text-[var(--status-danger)]'
          : 'bg-[var(--accent-warm-soft)] border-[var(--accent-warm)]/40 text-[var(--text-primary)]'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {isDemoExpired ? (
          <AlertTriangle
            className="h-4 w-4 shrink-0 text-[var(--status-danger)]"
            aria-hidden="true"
          />
        ) : (
          <Clock
            className="h-4 w-4 shrink-0 text-[var(--accent-warm)]"
            aria-hidden="true"
          />
        )}
        <span className="font-semibold">{t('demo.bannerTitle')}:</span>
        <span className="truncate">
          {isDemoExpired
            ? t('demo.expiredNotice')
            : t('demo.remainingHours', { hours: safeHours })}
        </span>
      </div>

      <Button
        variant={isDemoExpired ? 'danger' : 'primary'}
        size="sm"
        leftIcon={<Sparkles className="h-3.5 w-3.5" />}
        onClick={() => onNavigate('/demo/paket-gecis')}
      >
        {t('demo.upgradeCta')}
      </Button>
    </div>
  );
}
