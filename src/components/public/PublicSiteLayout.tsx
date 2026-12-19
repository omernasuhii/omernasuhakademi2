// FILE: src/components/public/PublicSiteLayout.tsx
import { useEffect, useState, type ReactNode } from 'react';
import { ArrowRight, Menu, X } from 'lucide-react';
import { Button, ThemeToggle } from '@/components/ui';
import { LEGAL_DOCUMENTS } from '@/lib/config/legal-documents';
import {
  getPanelByKey,
  PANEL_DEFINITIONS,
} from '@/lib/config/blueprint';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useContextStore } from '@/lib/stores/context.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { CookieConsentBanner } from './CookieConsentBanner';

export interface PublicSiteLayoutProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  children: ReactNode;
}

export function PublicSiteLayout({
  currentPath,
  onNavigate,
  children,
}: PublicSiteLayoutProps) {
  const { t } = useI18nStore();
  const authState = useAuthStore();
  const contextState = useContextStore();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isAuthenticated = Boolean(authState.firebaseUser);
  const activePanelDef =
    getPanelByKey(contextState.activePanelKey) ?? PANEL_DEFINITIONS[0];
  const dashboardPath = authState.isDemoExpired
    ? '/demo/paket-gecis'
    : activePanelDef?.defaultRoute ?? '/ogrenci/ozet';

  const isOnLanding = currentPath === '/' || currentPath === '';

  useEffect(() => {
    if (!mobileMenuOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileMenuOpen]);

  const handleSectionJump = (sectionId: string) => {
    setMobileMenuOpen(false);
    if (isOnLanding) {
      const target = document.getElementById(sectionId);
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    onNavigate('/');
    window.setTimeout(() => {
      const target = document.getElementById(sectionId);
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
  };

  const handleRouteClick = (path: string) => {
    setMobileMenuOpen(false);
    onNavigate(path);
  };

  const navLinks: ReadonlyArray<
    | { type: 'section'; id: string; label: string }
    | { type: 'route'; path: string; label: string }
  > = [
    { type: 'section', id: 'ekosistem', label: t('publicNav.ecosystem') },
    { type: 'section', id: 'ozellikler', label: t('publicNav.features') },
    { type: 'section', id: 'modeller', label: t('publicNav.models') },
    { type: 'section', id: 'sss', label: t('publicNav.faq') },
    { type: 'route', path: '/kurumsal-basvuru', label: t('publicNav.b2b') },
    { type: 'route', path: '/kariyer', label: t('publicNav.career') },
  ];

  return (
    <div className="min-h-dvh w-full bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col">
      <header className="print:hidden sticky top-0 z-[var(--z-sticky)] w-full border-b border-[var(--border-subtle)] bg-[var(--bg-glass)] backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => handleRouteClick('/')}
            className="shrink-0 whitespace-nowrap text-left text-[length:var(--text-base)] font-bold tracking-tight text-[var(--text-primary)] transition-colors hover:text-[var(--accent-primary)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
          >
            {t('publicNav.brandName')}
          </button>

          <nav
            aria-label={t('publicNav.primaryNavAria')}
            className="hidden lg:flex items-center gap-6"
          >
            {navLinks.map((link) =>
              link.type === 'section' ? (
                <button
                  key={link.id}
                  type="button"
                  onClick={() => handleSectionJump(link.id)}
                  className="shrink-0 whitespace-nowrap text-[length:var(--text-sm)] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {link.label}
                </button>
              ) : (
                <button
                  key={link.path}
                  type="button"
                  onClick={() => handleRouteClick(link.path)}
                  className="shrink-0 whitespace-nowrap text-[length:var(--text-sm)] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {link.label}
                </button>
              )
            )}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <ThemeToggle />

            {isAuthenticated ? (
              <Button
                type="button"
                variant="primary"
                size="sm"
                rightIcon={<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => handleRouteClick(dashboardPath)}
                className="whitespace-nowrap shrink-0"
              >
                {t('publicNav.goToPanelCta')}
              </Button>
            ) : (
              <div className="hidden sm:flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleRouteClick('/giris')}
                  className="whitespace-nowrap shrink-0"
                >
                  {t('publicNav.loginCta')}
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => handleRouteClick('/kayit')}
                  className="whitespace-nowrap shrink-0"
                >
                  {t('publicNav.startFreeCta')}
                </Button>
              </div>
            )}

            <button
              type="button"
              aria-label={t('publicNav.toggleMobileMenuAria')}
              aria-expanded={mobileMenuOpen}
              aria-controls="public-mobile-drawer"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Menu className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Mobil Çekmece Menü */}
        {mobileMenuOpen && (
          <div
            id="public-mobile-drawer"
            className="lg:hidden border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-4 shadow-[var(--shadow-lg)]"
          >
            <nav
              aria-label={t('publicNav.mobileNavAria')}
              className="flex flex-col gap-1"
            >
              {navLinks.map((link) =>
                link.type === 'section' ? (
                  <button
                    key={link.id}
                    type="button"
                    onClick={() => handleSectionJump(link.id)}
                    className="min-h-[44px] w-full rounded-[var(--radius-md)] px-3 text-left text-[length:var(--text-sm)] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {link.label}
                  </button>
                ) : (
                  <button
                    key={link.path}
                    type="button"
                    onClick={() => handleRouteClick(link.path)}
                    className="min-h-[44px] w-full rounded-[var(--radius-md)] px-3 text-left text-[length:var(--text-sm)] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {link.label}
                  </button>
                )
              )}
            </nav>

            {!isAuthenticated && (
              <div className="mt-4 flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-4">
                <Button
                  type="button"
                  variant="outline"
                  fullWidth
                  onClick={() => handleRouteClick('/giris')}
                >
                  {t('publicNav.loginCta')}
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  fullWidth
                  onClick={() => handleRouteClick('/kayit')}
                >
                  {t('publicNav.startFreeCta')}
                </Button>
              </div>
            )}
          </div>
        )}
      </header>

      <main className="flex-1">{children}</main>

      <footer className="print:hidden border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]">
        <div className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
          <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-12">
            <div className="lg:col-span-4 flex flex-col gap-3">
              <button
                type="button"
                onClick={() => handleRouteClick('/')}
                className="w-fit text-left text-[length:var(--text-base)] font-bold tracking-tight text-[var(--text-primary)] cursor-pointer"
              >
                {t('publicNav.brandName')}
              </button>
              <p className="max-w-sm text-[length:var(--text-sm)] leading-relaxed text-[var(--text-muted)]">
                {t('publicNav.footerSummary')}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('publicNav.footerLocation')}
              </p>
            </div>

            <div className="lg:col-span-2 flex flex-col gap-3">
              <h2 className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                {t('publicNav.footerColEcosystem')}
              </h2>
              <ul className="flex flex-col gap-2 text-[length:var(--text-sm)]">
                <li>
                  <button
                    type="button"
                    onClick={() => handleSectionJump('ekosistem')}
                    className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    {t('publicNav.ecosystem')}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => handleSectionJump('ozellikler')}
                    className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    {t('publicNav.features')}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => handleSectionJump('modeller')}
                    className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    {t('publicNav.models')}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => handleSectionJump('sss')}
                    className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    {t('publicNav.faq')}
                  </button>
                </li>
              </ul>
            </div>

            <div className="lg:col-span-3 flex flex-col gap-3">
              <h2 className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                {t('publicNav.footerColCorporate')}
              </h2>
              <ul className="flex flex-col gap-2 text-[length:var(--text-sm)]">
                <li>
                  <button
                    type="button"
                    onClick={() => handleRouteClick('/kurumsal-basvuru')}
                    className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    {t('publicNav.footerLinkB2b')}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => handleRouteClick('/kariyer')}
                    className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    {t('publicNav.footerLinkCareer')}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => handleRouteClick('/giris')}
                    className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    {t('publicNav.loginCta')}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => handleRouteClick('/kayit')}
                    className="hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    {t('publicNav.startFreeCta')}
                  </button>
                </li>
              </ul>
            </div>

            <div className="lg:col-span-3 flex flex-col gap-3">
              <h2 className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                {t('publicNav.footerColLegal')}
              </h2>
              <ul className="flex flex-col gap-2 text-[length:var(--text-sm)]">
                {LEGAL_DOCUMENTS.map((doc) => (
                  <li key={doc.slug}>
                    <button
                      type="button"
                      onClick={() => handleRouteClick(`/yasal/${doc.slug}`)}
                      className="text-left hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      {doc.shortTitle}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-6 text-[length:var(--text-xs)] text-[var(--text-muted)] sm:flex-row sm:items-center sm:justify-between">
            <p>{t('publicNav.footerCopyright')}</p>
            <p>{t('publicNav.footerCompliance')}</p>
          </div>
        </div>
      </footer>

      <CookieConsentBanner onNavigate={handleRouteClick} />
    </div>
  );
}

export default PublicSiteLayout;
