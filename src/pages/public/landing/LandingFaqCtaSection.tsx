// FILE: src/pages/public/landing/LandingFaqCtaSection.tsx
import { useState } from 'react';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui';
import { PUBLIC_FAQ_ITEMS } from '@/lib/config/public-showcase';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface LandingFaqCtaSectionProps {
  onNavigate: (path: string) => void;
}

export function LandingFaqCtaSection({
  onNavigate,
}: LandingFaqCtaSectionProps) {
  const { t } = useI18nStore();
  const [openFaqId, setOpenFaqId] = useState<string | null>(
    PUBLIC_FAQ_ITEMS[0]?.id ?? null
  );

  return (
    <section
      id="sss"
      aria-labelledby="sss-baslik"
      className="scroll-mt-20 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/55"
    >
      <div className="mx-auto w-full max-w-4xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="max-w-2xl">
          <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-[0.14em] text-[var(--accent-primary)]">
            {t('publicLanding.faqEyebrow')}
          </p>
          <h2
            id="sss-baslik"
            className="mt-3 text-[clamp(1.65rem,2.9vw,2.3rem)] font-bold tracking-tight text-[var(--text-primary)] [text-wrap:balance]"
          >
            {t('publicLanding.faqTitle')}
          </h2>
        </div>

        <div className="mt-10 divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
          {PUBLIC_FAQ_ITEMS.map((item) => {
            const isOpen = openFaqId === item.id;
            return (
              <div key={item.id} className="py-5">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={`faq-panel-${item.id}`}
                  onClick={() => setOpenFaqId(isOpen ? null : item.id)}
                  className="flex w-full items-center justify-between gap-4 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
                >
                  <span className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                    {item.question}
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform duration-200 ${
                      isOpen ? 'rotate-180 text-[var(--accent-primary)]' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {isOpen && (
                  <p
                    id={`faq-panel-${item.id}`}
                    className="mt-3 pr-8 text-[length:var(--text-sm)] leading-relaxed text-[var(--text-secondary)]"
                  >
                    {item.answer}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {/* Çift Kanallı Kapanış Dönüşüm Bandı */}
        <div className="mt-14 grid grid-cols-1 gap-6 rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-8 lg:grid-cols-2">
          <div className="flex flex-col justify-between gap-4 lg:border-r lg:border-[var(--border-subtle)] lg:pr-6">
            <div>
              <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
                {t('publicLanding.closingIndividualEyebrow')}
              </p>
              <h3 className="mt-1.5 text-[length:var(--text-xl)] font-bold text-[var(--text-primary)]">
                {t('publicLanding.closingIndividualTitle')}
              </h3>
              <p className="mt-2 text-[length:var(--text-sm)] leading-relaxed text-[var(--text-secondary)]">
                {t('publicLanding.closingIndividualDesc')}
              </p>
            </div>
            <div>
              <Button
                type="button"
                variant="primary"
                rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                onClick={() => onNavigate('/kayit')}
              >
                {t('publicLanding.heroPrimaryCta')}
              </Button>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-4 lg:pl-2">
            <div>
              <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {t('publicLanding.closingB2bEyebrow')}
              </p>
              <h3 className="mt-1.5 text-[length:var(--text-xl)] font-bold text-[var(--text-primary)]">
                {t('publicLanding.closingB2bTitle')}
              </h3>
              <p className="mt-2 text-[length:var(--text-sm)] leading-relaxed text-[var(--text-secondary)]">
                {t('publicLanding.closingB2bDesc')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => onNavigate('/kurumsal-basvuru')}
              >
                {t('publicLanding.closingB2bCta')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => onNavigate('/kariyer')}
              >
                {t('publicLanding.closingCareerCta')}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default LandingFaqCtaSection;
