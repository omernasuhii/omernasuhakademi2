// FILE: src/pages/public/landing/LandingEcosystemRolesSection.tsx
import { useState } from 'react';
import { ArrowRight, ArrowUpRight, Check } from 'lucide-react';
import { Button } from '@/components/ui';
import {
  SHOWCASE_ROLE_TABS,
  type ShowcaseRoleKey,
} from '@/lib/config/public-showcase';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface LandingEcosystemRolesSectionProps {
  onNavigate: (path: string) => void;
}

export function LandingEcosystemRolesSection({
  onNavigate,
}: LandingEcosystemRolesSectionProps) {
  const { t } = useI18nStore();
  const [activeKey, setActiveKey] = useState<ShowcaseRoleKey>('student');

  const activeTab =
    SHOWCASE_ROLE_TABS.find((tab) => tab.key === activeKey) ??
    SHOWCASE_ROLE_TABS[0];

  return (
    <section
      id="ekosistem"
      aria-labelledby="ekosistem-baslik"
      className="scroll-mt-20 mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24"
    >
      <div className="max-w-2xl">
        <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-[0.14em] text-[var(--accent-primary)]">
          {t('publicLanding.ecosystemEyebrow')}
        </p>
        <h2
          id="ekosistem-baslik"
          className="mt-3 text-[clamp(1.65rem,2.9vw,2.3rem)] font-bold tracking-tight text-[var(--text-primary)] [text-wrap:balance]"
        >
          {t('publicLanding.ecosystemTitle')}
        </h2>
        <p className="mt-3 text-[length:var(--text-base)] leading-relaxed text-[var(--text-secondary)]">
          {t('publicLanding.ecosystemSubtitle')}
        </p>
      </div>

      {/* Etkileşimli 6 Rol Sekmesi */}
      <div
        role="tablist"
        aria-label={t('publicLanding.ecosystemTablistAria')}
        className="mt-8 flex flex-wrap gap-2 border-b border-[var(--border-subtle)] pb-3"
      >
        {SHOWCASE_ROLE_TABS.map((tab) => {
          const selected = tab.key === activeKey;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              id={`role-tab-${tab.key}`}
              aria-selected={selected}
              aria-controls={`role-panel-${tab.key}`}
              onClick={() => setActiveKey(tab.key)}
              className={`min-h-[40px] whitespace-nowrap rounded-[var(--radius-md)] px-4 py-2 text-[length:var(--text-sm)] font-semibold transition-colors cursor-pointer ${
                selected
                  ? 'bg-[var(--accent-primary)] text-[var(--text-on-accent)] shadow-[var(--shadow-sm)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
              }`}
            >
              {tab.tabLabel}
            </button>
          );
        })}
      </div>

      {/* 2 Sütunlu Rol Vitrin Kartı */}
      <div
        role="tabpanel"
        id={`role-panel-${activeTab.key}`}
        aria-labelledby={`role-tab-${activeTab.key}`}
        className="mt-8 grid grid-cols-1 gap-8 rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-8 lg:grid-cols-12 lg:p-10"
      >
        <div className="lg:col-span-7 flex flex-col justify-between gap-6">
          <div>
            <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-[0.12em] text-[var(--accent-primary)]">
              {activeTab.eyebrow}
            </p>
            <h3 className="mt-2.5 text-[clamp(1.3rem,2.3vw,1.75rem)] font-bold tracking-tight text-[var(--text-primary)] [text-wrap:balance]">
              {activeTab.title}
            </h3>
            <p className="mt-3 text-[length:var(--text-sm)] sm:text-[length:var(--text-base)] leading-relaxed text-[var(--text-secondary)]">
              {activeTab.subtitle}
            </p>

            <ul className="mt-6 flex flex-col gap-3">
              {activeTab.benefits.map((benefit) => (
                <li
                  key={benefit}
                  className="flex items-start gap-2.5 text-[length:var(--text-sm)] text-[var(--text-primary)]"
                >
                  <Check
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                    aria-hidden="true"
                  />
                  <span>{benefit}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-2">
            <Button
              type="button"
              variant="primary"
              rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
              onClick={() => onNavigate(activeTab.ctaPath)}
            >
              {activeTab.ctaLabel}
            </Button>

            <button
              type="button"
              onClick={() => onNavigate(activeTab.secondaryPath)}
              className="inline-flex items-center gap-1.5 text-[length:var(--text-sm)] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition-colors cursor-pointer"
            >
              <span>{activeTab.secondaryLabel}</span>
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="lg:col-span-5 flex flex-col justify-between gap-6 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-6">
          <div>
            <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t('publicLanding.roleSpotlightKicker')}
            </p>
            <h4 className="mt-2 text-[length:var(--text-lg)] font-bold text-[var(--text-primary)]">
              {activeTab.spotlightTitle}
            </h4>
            <p className="mt-2 text-[length:var(--text-sm)] leading-relaxed text-[var(--text-secondary)]">
              {activeTab.spotlightDetail}
            </p>
          </div>

          <div className="border-t border-[var(--border-subtle)] pt-4">
            <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t('publicLanding.rolePanelScopeLabel')}
            </p>
            <p className="mt-1.5 text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
              {activeTab.panelScopeLabel}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

export default LandingEcosystemRolesSection;
