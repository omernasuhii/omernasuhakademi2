// FILE: src/pages/public/landing/LandingHeroSection.tsx
import {
  ArrowRight,
  ArrowUpRight,
  BrainCircuit,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { Button } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface LandingHeroSectionProps {
  onNavigate: (path: string) => void;
}

const ROOT_CAUSE_SAMPLE: ReadonlyArray<{
  label: string;
  share: number;
  count: string;
}> = [
  { label: 'Bilgi Eksikliği', share: 34, count: '11' },
  { label: 'Dikkat Hatası', share: 24, count: '8' },
  { label: 'Zaman Yetmedi', share: 16, count: '5' },
  { label: 'İşlem Hatası', share: 11, count: '4' },
  { label: 'Yorum Hatası', share: 9, count: '3' },
  { label: 'Okuma Hatası', share: 6, count: '2' },
];

export function LandingHeroSection({ onNavigate }: LandingHeroSectionProps) {
  const { t } = useI18nStore();

  const trustSignals = [
    {
      title: t('publicLanding.trust1Title'),
      sub: t('publicLanding.trust1Sub'),
    },
    {
      title: t('publicLanding.trust2Title'),
      sub: t('publicLanding.trust2Sub'),
    },
    {
      title: t('publicLanding.trust3Title'),
      sub: t('publicLanding.trust3Sub'),
    },
    {
      title: t('publicLanding.trust4Title'),
      sub: t('publicLanding.trust4Sub'),
    },
  ];

  return (
    <section
      aria-labelledby="landing-hero-title"
      className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
    >
      <div className="mx-auto w-full max-w-7xl px-4 pb-12 pt-10 sm:px-6 sm:pt-14 lg:px-8 lg:pb-16 lg:pt-16">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-stretch lg:gap-12">
          {/* Sol Değer Önerisi ve Dönüşüm Aksiyonları */}
          <div className="lg:col-span-6 flex flex-col justify-center gap-6">
            <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-[0.14em] text-[var(--accent-primary)]">
              {t('publicLanding.heroEyebrow')}
            </p>

            <h1
              id="landing-hero-title"
              className="text-[clamp(2.05rem,3.7vw,3.35rem)] font-bold leading-[1.09] tracking-[-0.025em] text-[var(--text-primary)] [text-wrap:balance]"
            >
              {t('publicLanding.heroTitle')}
            </h1>

            <p className="max-w-xl text-[length:var(--text-base)] sm:text-[length:var(--text-lg)] leading-relaxed text-[var(--text-secondary)]">
              {t('publicLanding.heroSubtitle')}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                type="button"
                variant="primary"
                size="lg"
                rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
                onClick={() => onNavigate('/kayit')}
              >
                {t('publicLanding.heroPrimaryCta')}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={() => onNavigate('/kurumsal-basvuru')}
              >
                {t('publicLanding.heroSecondaryCta')}
              </Button>
            </div>

            <div>
              <button
                type="button"
                onClick={() => onNavigate('/kayit?mode=demo')}
                className="inline-flex items-center gap-1.5 text-[length:var(--text-sm)] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--accent-primary)] cursor-pointer"
              >
                <span>{t('publicLanding.heroDemoLink')}</span>
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Sağ Glassmorphism Canlı Ekosistem Önizleme Kartı (Sıfır Harici Görsel) */}
          <div className="lg:col-span-6 flex">
            <div className="flex w-full flex-col justify-between gap-5 rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 sm:p-6 shadow-[var(--shadow-md)]">
              {/* Üst Özet Başlık */}
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--border-subtle)] pb-4">
                <div>
                  <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {t('publicLanding.previewHeaderKicker')}
                  </p>
                  <p className="mt-0.5 text-[length:var(--text-base)] font-bold text-[var(--text-primary)]">
                    {t('publicLanding.previewHeaderTitle')}
                  </p>
                </div>
                <div className="inline-flex items-center gap-1.5 text-[length:var(--text-sm)] font-bold text-[var(--status-success)] tabular-nums">
                  <TrendingUp className="h-4 w-4" aria-hidden="true" />
                  <span>+14,75 Net</span>
                </div>
              </div>

              {/* Net Gelişim Eğrisi SVG */}
              <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                <div className="mb-2 flex items-center justify-between text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  <span className="font-medium text-[var(--text-secondary)]">
                    {t('publicLanding.previewChartTitle')}
                  </span>
                  <span className="tabular-nums">Son 6 Deneme · 3-Sınav Ort.</span>
                </div>
                <svg
                  viewBox="0 0 360 92"
                  className="h-24 w-full"
                  role="img"
                  aria-label={t('publicLanding.previewChartAria')}
                >
                  <defs>
                    <linearGradient id="focusonNetArea" x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="0%"
                        stopColor="var(--accent-primary)"
                        stopOpacity="0.24"
                      />
                      <stop
                        offset="100%"
                        stopColor="var(--accent-primary)"
                        stopOpacity="0.02"
                      />
                    </linearGradient>
                  </defs>
                  <line
                    x1="8"
                    y1="22"
                    x2="352"
                    y2="22"
                    stroke="var(--border-subtle)"
                    strokeDasharray="3 3"
                  />
                  <line
                    x1="8"
                    y1="52"
                    x2="352"
                    y2="52"
                    stroke="var(--border-subtle)"
                    strokeDasharray="3 3"
                  />
                  <line
                    x1="8"
                    y1="82"
                    x2="352"
                    y2="82"
                    stroke="var(--border-subtle)"
                  />
                  <path
                    d="M 16 70 L 82 60 L 148 52 L 214 39 L 280 28 L 344 16 L 344 82 L 16 82 Z"
                    fill="url(#focusonNetArea)"
                  />
                  <polyline
                    fill="none"
                    stroke="var(--accent-primary)"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points="16,70 82,60 148,52 214,39 280,28 344,16"
                  />
                  {[
                    [16, 70],
                    [82, 60],
                    [148, 52],
                    [214, 39],
                    [280, 28],
                    [344, 16],
                  ].map(([cx, cy]) => (
                    <circle
                      key={`${cx}-${cy}`}
                      cx={cx}
                      cy={cy}
                      r="3.5"
                      fill="var(--bg-surface)"
                      stroke="var(--accent-primary)"
                      strokeWidth="2"
                    />
                  ))}
                </svg>
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
                  <span>71,25</span>
                  <span>75,50</span>
                  <span>78,00</span>
                  <span>81,75</span>
                  <span>84,25</span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    86,00 Net
                  </span>
                </div>
              </div>

              {/* 6 Kök Neden Dağılımı */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
                  <p className="text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
                    {t('publicLanding.previewRootCausesTitle')}
                  </p>
                  <div className="mt-2.5 flex flex-col gap-2">
                    {ROOT_CAUSE_SAMPLE.map((item) => (
                      <div key={item.label} className="flex flex-col gap-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-[var(--text-secondary)]">
                            {item.label}
                          </span>
                          <span className="font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                            {item.count} · %{item.share}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
                          <div
                            className="h-full rounded-full bg-[var(--accent-primary)]"
                            style={{ width: `${item.share}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* ON Asistan İpucu & KVKK Onaylı Veli Nabzı */}
                <div className="flex flex-col justify-between gap-3">
                  <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
                    <div className="flex items-center gap-2 text-[length:var(--text-xs)] font-semibold text-[var(--accent-primary)]">
                      <BrainCircuit className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{t('publicLanding.previewAiTipTitle')}</span>
                    </div>
                    <p className="mt-1.5 text-[length:var(--text-xs)] leading-relaxed text-[var(--text-secondary)]">
                      {t('publicLanding.previewAiTipBody')}
                    </p>
                  </div>

                  <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
                    <div className="flex items-center gap-2 text-[length:var(--text-xs)] font-semibold text-[var(--status-success)]">
                      <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{t('publicLanding.previewParentPulseTitle')}</span>
                    </div>
                    <p className="mt-1.5 text-[length:var(--text-xs)] leading-relaxed text-[var(--text-secondary)]">
                      {t('publicLanding.previewParentPulseBody')}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Alt 4 Sütunlu Güven Şeridi */}
      <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mx-auto grid w-full max-w-7xl grid-cols-1 divide-y divide-[var(--border-subtle)] px-4 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x sm:px-6 lg:px-8">
          {trustSignals.map((item) => (
            <div key={item.title} className="flex flex-col gap-1 py-5 lg:px-6 lg:first:pl-0 lg:last:pr-0">
              <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {item.title}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {item.sub}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export default LandingHeroSection;
