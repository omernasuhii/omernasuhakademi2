// FILE: src/pages/public/landing/LandingModelsPricingSection.tsx
import { ArrowRight, Check } from 'lucide-react';
import { Button } from '@/components/ui';
import { SHOWCASE_MODEL_CARDS } from '@/lib/config/public-showcase';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface LandingModelsPricingSectionProps {
  onNavigate: (path: string) => void;
}

export function LandingModelsPricingSection({
  onNavigate,
}: LandingModelsPricingSectionProps) {
  const { t } = useI18nStore();

  return (
    <section
      id="modeller"
      aria-labelledby="modeller-baslik"
      className="scroll-mt-20 mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24"
    >
      <div className="max-w-2xl">
        <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-[0.14em] text-[var(--accent-primary)]">
          {t('publicLanding.modelsEyebrow')}
        </p>
        <h2
          id="modeller-baslik"
          className="mt-3 text-[clamp(1.65rem,2.9vw,2.3rem)] font-bold tracking-tight text-[var(--text-primary)] [text-wrap:balance]"
        >
          {t('publicLanding.modelsTitle')}
        </h2>
        <p className="mt-3 text-[length:var(--text-base)] leading-relaxed text-[var(--text-secondary)]">
          {t('publicLanding.modelsSubtitle')}
        </p>
      </div>

      {/* 4 Sütunlu Şeffaf Ekosistem Modeli Karşılaştırması */}
      <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
        {SHOWCASE_MODEL_CARDS.map((card) => (
          <article
            key={card.id}
            className={`flex flex-col justify-between gap-6 rounded-[var(--radius-xl)] border p-6 ${
              card.featured
                ? 'border-[var(--accent-primary)] bg-[var(--bg-surface)] shadow-[var(--shadow-md)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[length:var(--text-base)] font-bold text-[var(--text-primary)]">
                  {card.audience}
                </h3>
                {card.featured && (
                  <span className="text-[length:var(--text-xs)] font-semibold text-[var(--accent-primary)]">
                    {t('publicLanding.modelsFeaturedLabel')}
                  </span>
                )}
              </div>

              <p className="mt-3 text-[clamp(1.3rem,2vw,1.6rem)] font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
                {card.priceHeadline}
              </p>
              <p className="mt-1 text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {card.priceSubtext}
              </p>

              <p className="mt-4 border-t border-[var(--border-subtle)] pt-4 text-[length:var(--text-sm)] leading-relaxed text-[var(--text-secondary)]">
                {card.description}
              </p>

              <ul className="mt-4 flex flex-col gap-2.5">
                {card.features.map((feature) => (
                  <li
                    key={feature}
                    className="flex items-start gap-2 text-[length:var(--text-xs)] leading-relaxed text-[var(--text-primary)]"
                  >
                    <Check
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="pt-2">
              <Button
                type="button"
                variant={card.featured ? 'primary' : 'outline'}
                fullWidth
                rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                onClick={() => onNavigate(card.ctaPath)}
              >
                {card.ctaLabel}
              </Button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export default LandingModelsPricingSection;
