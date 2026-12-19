// FILE: src/pages/auth/AuthShellLayout.tsx
import type { ReactNode } from 'react';
import {
  Compass,
  GraduationCap,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { ThemeToggle } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface AuthShellLayoutProps {
  children: ReactNode;
  wide?: boolean;
  headerAction?: ReactNode;
}

export function AuthShellLayout({
  children,
  wide = false,
  headerAction,
}: AuthShellLayoutProps) {
  const { t } = useI18nStore();

  const highlights = [
    {
      icon: GraduationCap,
      title: t('auth.featureStudentFreeTitle'),
      description: t('auth.featureStudentFreeDesc'),
    },
    {
      icon: TrendingUp,
      title: t('auth.featureAnalyticsTitle'),
      description: t('auth.featureAnalyticsDesc'),
    },
    {
      icon: ShieldCheck,
      title: t('auth.featureZeroTrustTitle'),
      description: t('auth.featureZeroTrustDesc'),
    },
  ];

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col">
      <header className="w-full border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-[var(--radius-md)] bg-[var(--accent-primary)] text-[var(--text-on-accent)] flex items-center justify-center shrink-0">
              <Compass className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-[length:var(--text-sm)] font-bold tracking-tight text-[var(--text-primary)] truncate">
                {t('auth.brandName')}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate">
                {t('auth.brandTagline')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {headerAction}
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
        {wide ? (
          <div className="w-full max-w-4xl">{children}</div>
        ) : (
          <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-[1.05fr_0.95fr] gap-8 lg:gap-12 items-center">
            <section
              aria-label={t('auth.brandName')}
              className="hidden lg:flex flex-col gap-8 pr-4"
            >
              <div className="flex flex-col gap-4">
                <div className="inline-flex items-center gap-2 text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>{t('auth.heroEyebrow')}</span>
                </div>

                <h1 className="text-[clamp(1.85rem,3vw,2.6rem)] font-bold tracking-tight leading-[1.15] text-[var(--text-primary)]">
                  {t('auth.heroTitle')}
                </h1>

                <p className="text-[length:var(--text-base)] text-[var(--text-secondary)] leading-relaxed max-w-xl">
                  {t('auth.heroSubtitle')}
                </p>
              </div>

              <div className="rounded-[var(--radius-lg)] border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] p-4 flex items-start gap-3">
                <div className="h-9 w-9 rounded-[var(--radius-md)] bg-[var(--bg-surface)] text-[var(--status-success)] flex items-center justify-center shrink-0">
                  <GraduationCap className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                    {t('auth.freeStudentBannerTitle')}
                  </p>
                  <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                    {t('auth.freeStudentBannerDesc')}
                  </p>
                </div>
              </div>

              <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                {highlights.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.title}
                      className="py-4 flex items-start gap-3.5"
                    >
                      <div className="h-8 w-8 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-[var(--accent-primary)] flex items-center justify-center shrink-0 mt-0.5">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                          {item.title}
                        </h2>
                        <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                          {item.description}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="w-full max-w-md mx-auto lg:max-w-none">
              <div className="rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-lg)] p-6 sm:p-8">
                {children}
              </div>

              <p className="lg:hidden mt-4 text-center text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('auth.freeStudentBannerTitle')}
              </p>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
