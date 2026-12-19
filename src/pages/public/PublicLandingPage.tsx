// FILE: src/pages/public/PublicLandingPage.tsx
import { useCallback, useState } from 'react';
import { ArrowRight, ArrowUpRight, GraduationCap } from 'lucide-react';
import { Button } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import heroCampusImg from '@/assets/images/landing_hero_campus_1797026808266.jpg';
import {
  LandingFooter,
  LandingNavbar,
} from '@/pages/public/landing/LandingNavbarFooter';
import { LandingRoleBentoSection } from '@/pages/public/landing/LandingRoleBentoSection';
import { LandingB2bFunnelFaqSection } from '@/pages/public/landing/LandingB2bFunnelFaqSection';

export interface PublicLandingPageProps {
  onNavigate: (path: string) => void;
}

export function PublicLandingPage({ onNavigate }: PublicLandingPageProps) {
  const { t } = useI18nStore();
  const [heroImgError, setHeroImgError] = useState(false);

  const handleJumpSection = useCallback((sectionId: string) => {
    if (typeof document === 'undefined') {
      return;
    }
    const el = document.getElementById(sectionId);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const proofItems = [
    {
      value: '12',
      label: t('publicLanding.proof1Label'),
      sub: t('publicLanding.proof1Sub'),
    },
    {
      value: '28 Gün',
      label: t('publicLanding.proof2Label'),
      sub: t('publicLanding.proof2Sub'),
    },
    {
      value: '6698 KVKK',
      label: t('publicLanding.proof3Label'),
      sub: t('publicLanding.proof3Sub'),
    },
    {
      value: 'QR · RFID',
      label: t('publicLanding.proof4Label'),
      sub: t('publicLanding.proof4Sub'),
    },
  ];

  return (
    <div className="min-h-dvh w-full bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col">
      <LandingNavbar
        onNavigate={onNavigate}
        onJumpSection={handleJumpSection}
        isOnLanding
      />

      <main className="flex-1">
        {/* BÖLÜNMÜŞ EDİTORYAL HERO (2 SÜTUN, DENGELİ YÜKSEKLİK) */}
        <section
          aria-labelledby="hero-baslik"
          className="mx-auto w-full max-w-7xl px-4 pb-14 pt-10 sm:px-6 sm:pt-14 lg:px-8 lg:pb-20 lg:pt-16"
        >
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-stretch lg:gap-12">
            <div className="lg:col-span-6 flex flex-col justify-center gap-6">
              <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-[0.16em] text-[var(--accent-primary)]">
                {t('publicLanding.heroEyebrow')}
              </p>

              <h1
                id="hero-baslik"
                className="text-[clamp(2.15rem,3.9vw,3.45rem)] font-bold leading-[1.08] tracking-[-0.025em] text-[var(--text-primary)] [text-wrap:balance]"
              >
                {t('publicLanding.heroTitle')}
              </h1>

              <p className="max-w-xl text-[length:var(--text-base)] sm:text-[length:var(--text-lg)] leading-relaxed text-[var(--text-secondary)]">
                {t('publicLanding.heroSubtitle')}
              </p>

              <div className="flex flex-wrap items-center gap-5 pt-2">
                <Button
                  type="button"
                  variant="primary"
                  size="lg"
                  rightIcon={
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  }
                  onClick={() => onNavigate('/kayit')}
                >
                  {t('publicLanding.heroPrimaryCta')}
                </Button>

                <button
                  type="button"
                  onClick={() => handleJumpSection('kurumlar')}
                  className="inline-flex items-center gap-1.5 text-[length:var(--text-sm)] font-semibold text-[var(--text-secondary)] transition-colors hover:text-[var(--accent-primary)] cursor-pointer"
                >
                  <span>{t('publicLanding.heroSecondaryCta')}</span>
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="lg:col-span-6 flex">
              <figure className="relative flex w-full flex-col overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <div className="relative h-72 sm:h-96 lg:h-full lg:min-h-[380px] w-full overflow-hidden bg-[var(--bg-canvas)]">
                  {heroImgError ? (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-8 text-center">
                      <GraduationCap
                        className="h-12 w-12 text-[var(--accent-primary)]"
                        aria-hidden="true"
                      />
                      <p className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                        {t('publicLanding.brandName')}
                      </p>
                      <p className="max-w-sm text-[length:var(--text-xs)] text-[var(--text-muted)]">
                        {t('publicLanding.heroImageCaption')}
                      </p>
                    </div>
                  ) : (
                    <img
                      src={heroCampusImg}
                      alt={t('publicLanding.heroImageAlt')}
                      fetchPriority="high"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgError(true)}
                      className="h-full w-full object-cover object-center"
                    />
                  )}
                </div>
                <figcaption className="flex items-center justify-between gap-4 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3 text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  <span>{t('publicLanding.heroImageCaption')}</span>
                  <span className="shrink-0 font-medium text-[var(--text-secondary)]">
                    LGS · TYT · AYT · KPSS
                  </span>
                </figcaption>
              </figure>
            </div>
          </div>
        </section>

        {/* TAM GENİŞLİKLİ 4 SÜTUNLU MİMARİ KANIT ŞERİDİ */}
        <section
          aria-label={t('publicLanding.proofStripLabel')}
          className="border-y border-[var(--border-subtle)] bg-[var(--bg-surface)]"
        >
          <div className="mx-auto grid w-full max-w-7xl grid-cols-2 divide-x divide-y divide-[var(--border-subtle)] px-4 sm:px-6 lg:grid-cols-4 lg:divide-y-0 lg:px-8">
            {proofItems.map((item) => (
              <div
                key={item.label}
                className="flex flex-col gap-1 px-4 py-6 sm:px-6 first:pl-0 last:pr-0"
              >
                <span className="text-[clamp(1.25rem,2vw,1.65rem)] font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
                  {item.value}
                </span>
                <span className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                  {item.label}
                </span>
                <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {item.sub}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* EKOSİSTEM ROL DEĞİŞTİRİCİ + ASİMETRİK BENTO */}
        <LandingRoleBentoSection onNavigate={onNavigate} />

        {/* B2B DÖNÜŞÜM FORMU + SSS */}
        <LandingB2bFunnelFaqSection onNavigate={onNavigate} />

        {/* SESSİZ KAPANIŞ DÖNÜŞÜM BANDI */}
        <section className="border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
          <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-14 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
            <div className="max-w-xl">
              <h2 className="text-[clamp(1.35rem,2.4vw,1.85rem)] font-bold tracking-tight text-[var(--text-primary)]">
                {t('publicLanding.closingTitle')}
              </h2>
              <p className="mt-2 text-[length:var(--text-sm)] sm:text-[length:var(--text-base)] text-[var(--text-secondary)]">
                {t('publicLanding.closingSubtitle')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Button
                type="button"
                variant="primary"
                size="lg"
                onClick={() => onNavigate('/kayit')}
              >
                {t('publicLanding.heroPrimaryCta')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                onClick={() => onNavigate('/kariyer')}
              >
                {t('publicLanding.footerLinkCareer')}
              </Button>
            </div>
          </div>
        </section>
      </main>

      <LandingFooter
        onNavigate={onNavigate}
        onJumpSection={handleJumpSection}
        isOnLanding
      />
    </div>
  );
}

export default PublicLandingPage;
