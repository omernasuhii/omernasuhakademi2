// FILE: src/pages/public/landing/LandingCorePillarsSection.tsx
import { SHOWCASE_CORE_PILLARS } from '@/lib/config/public-showcase';
import { useI18nStore } from '@/lib/stores/i18n.store';

export function LandingCorePillarsSection() {
  const { t } = useI18nStore();

  return (
    <section
      id="ozellikler"
      aria-labelledby="ozellikler-baslik"
      className="scroll-mt-20 border-y border-[var(--border-subtle)] bg-[var(--bg-surface)]/55"
    >
      <div className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="max-w-2xl">
          <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-[0.14em] text-[var(--accent-primary)]">
            {t('publicLanding.pillarsEyebrow')}
          </p>
          <h2
            id="ozellikler-baslik"
            className="mt-3 text-[clamp(1.65rem,2.9vw,2.3rem)] font-bold tracking-tight text-[var(--text-primary)] [text-wrap:balance]"
          >
            {t('publicLanding.pillarsTitle')}
          </h2>
          <p className="mt-3 text-[length:var(--text-base)] leading-relaxed text-[var(--text-secondary)]">
            {t('publicLanding.pillarsSubtitle')}
          </p>
        </div>

        {/* 3x2 Mühendislik ve Pedagoji Sütunu Izgarası */}
        <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {SHOWCASE_CORE_PILLARS.map((pillar) => (
            <article
              key={pillar.index}
              className="flex flex-col justify-between gap-5 rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 transition-colors hover:border-[var(--border-strong)]"
            >
              <div>
                <p className="text-[length:var(--text-xs)] font-semibold tracking-wider text-[var(--text-muted)] tabular-nums">
                  {pillar.index} · {pillar.kicker}
                </p>
                <h3 className="mt-2.5 text-[length:var(--text-lg)] font-bold leading-snug text-[var(--text-primary)]">
                  {pillar.title}
                </h3>
                <p className="mt-2.5 text-[length:var(--text-sm)] leading-relaxed text-[var(--text-secondary)]">
                  {pillar.description}
                </p>
              </div>

              <div className="border-t border-[var(--border-subtle)] pt-3.5 text-[length:var(--text-xs)] font-medium text-[var(--accent-primary)]">
                {pillar.metricLabel}
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export default LandingCorePillarsSection;
