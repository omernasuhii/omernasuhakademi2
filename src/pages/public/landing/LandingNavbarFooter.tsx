// FILE: src/pages/public/landing/LandingNavbarFooter.tsx
import { ArrowRight } from 'lucide-react';
import { Button, ThemeToggle } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface LandingNavbarProps {
  onNavigate: (path: string) => void;
  onJumpSection?: (sectionId: string) => void;
  isOnLanding?: boolean;
}

export function LandingNavbar({
  onNavigate,
  onJumpSection,
  isOnLanding = true,
}: LandingNavbarProps) {
  const { t } = useI18nStore();

  const handleAnchorClick = (sectionId: string) => {
    if (isOnLanding && onJumpSection) {
      onJumpSection(sectionId);
      return;
    }
    onNavigate('/');
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        const el = document.getElementById(sectionId);
        el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    }
  };

  return (
    <header className="sticky top-0 z-[var(--z-sticky)] w-full border-b border-[var(--border-subtle)] bg-[var(--bg-glass)] backdrop-blur-md">
      {/* 3-Bölgeli Üst Bar Sözleşmesi: Marka | 4 Tek Satırlık Bağlantı | 1 Birincil Aksiyon */}
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="shrink-0 whitespace-nowrap text-left text-[length:var(--text-base)] font-bold tracking-tight text-[var(--text-primary)] transition-colors hover:text-[var(--accent-primary)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
        >
          {t('publicLanding.brandName')}
        </button>

        <nav
          aria-label={t('publicLanding.primaryNavLabel')}
          className="hidden md:flex items-center gap-7"
        >
          <button
            type="button"
            onClick={() => handleAnchorClick('ekosistem')}
            className="shrink-0 whitespace-nowrap text-[length:var(--text-sm)] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] cursor-pointer"
          >
            {t('publicLanding.navEcosystem')}
          </button>
          <button
            type="button"
            onClick={() => handleAnchorClick('moduller')}
            className="shrink-0 whitespace-nowrap text-[length:var(--text-sm)] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] cursor-pointer"
          >
            {t('publicLanding.navModules')}
          </button>
          <button
            type="button"
            onClick={() => handleAnchorClick('kurumlar')}
            className="shrink-0 whitespace-nowrap text-[length:var(--text-sm)] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] cursor-pointer"
          >
            {t('publicLanding.navInstitutions')}
          </button>
          <button
            type="button"
            onClick={() => handleAnchorClick('sss')}
            className="shrink-0 whitespace-nowrap text-[length:var(--text-sm)] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] cursor-pointer"
          >
            {t('publicLanding.navFaq')}
          </button>
        </nav>

        <div className="shrink-0">
          <Button
            type="button"
            variant="primary"
            size="sm"
            rightIcon={<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => onNavigate('/giris')}
            className="whitespace-nowrap shrink-0"
          >
            {t('publicLanding.navLoginCta')}
          </Button>
        </div>
      </div>
    </header>
  );
}

export interface LandingFooterProps {
  onNavigate: (path: string) => void;
  onJumpSection?: (sectionId: string) => void;
  isOnLanding?: boolean;
}

export function LandingFooter({
  onNavigate,
  onJumpSection,
  isOnLanding = true,
}: LandingFooterProps) {
  const { t } = useI18nStore();

  const handleSection = (sectionId: string) => {
    if (isOnLanding && onJumpSection) {
      onJumpSection(sectionId);
      return;
    }
    onNavigate('/');
  };

  return (
    <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]">
      <div className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-12">
          <div className="lg:col-span-4 flex flex-col gap-4">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="w-fit text-left text-[length:var(--text-base)] font-bold tracking-tight text-[var(--text-primary)] cursor-pointer"
            >
              {t('publicLanding.brandName')}
            </button>
            <p className="max-w-sm text-[length:var(--text-sm)] leading-relaxed text-[var(--text-muted)]">
              {t('publicLanding.footerDescription')}
            </p>
            <div className="pt-1">
              <ThemeToggle showLabel />
            </div>
          </div>

          <div className="lg:col-span-3 flex flex-col gap-3">
            <h2 className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-primary)]">
              {t('publicLanding.footerColPlatform')}
            </h2>
            <ul className="flex flex-col gap-2.5 text-[length:var(--text-sm)]">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/giris')}
                  className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {t('publicLanding.footerLinkLogin')}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/kayit')}
                  className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {t('publicLanding.footerLinkRegister')}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/kurumsal-basvuru')}
                  className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {t('publicLanding.footerLinkB2b')}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/kariyer')}
                  className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {t('publicLanding.footerLinkCareer')}
                </button>
              </li>
            </ul>
          </div>

          <div className="lg:col-span-2 flex flex-col gap-3">
            <h2 className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-primary)]">
              {t('publicLanding.footerColExplore')}
            </h2>
            <ul className="flex flex-col gap-2.5 text-[length:var(--text-sm)]">
              <li>
                <button
                  type="button"
                  onClick={() => handleSection('ekosistem')}
                  className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {t('publicLanding.navEcosystem')}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleSection('moduller')}
                  className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {t('publicLanding.navModules')}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleSection('kurumlar')}
                  className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {t('publicLanding.navInstitutions')}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleSection('sss')}
                  className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {t('publicLanding.navFaq')}
                </button>
              </li>
            </ul>
          </div>

          <div className="lg:col-span-3 flex flex-col gap-3">
            <h2 className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-primary)]">
              {t('publicLanding.footerColLegal')}
            </h2>
            <ul className="flex flex-col gap-2.5 text-[length:var(--text-sm)]">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/kvkk')}
                  className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {t('publicLegal.navKvkk')}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/gizlilik-politikasi')}
                  className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {t('publicLegal.navPrivacy')}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/kullanim-kosullari')}
                  className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {t('publicLegal.navTerms')}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/cerez-politikasi')}
                  className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {t('publicLegal.navCookies')}
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-6 text-[length:var(--text-xs)] text-[var(--text-muted)] sm:flex-row sm:items-center sm:justify-between">
          <p>{t('publicLanding.footerCopyright')}</p>
          <p>{t('publicLanding.footerComplianceLine')}</p>
        </div>
      </div>
    </footer>
  );
}
