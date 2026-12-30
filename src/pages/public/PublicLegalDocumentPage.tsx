// FILE: src/pages/public/PublicLegalDocumentPage.tsx
import { ArrowLeft, Printer, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  LandingFooter,
  LandingNavbar,
} from '@/pages/public/landing/LandingNavbarFooter';
import {
  LEGAL_DOCUMENTS,
  resolveLegalDocumentByPath,
} from '@/pages/public/legal-documents-data';

export interface PublicLegalDocumentPageProps {
  currentPath: string;
  onNavigate: (path: string) => void;
}

export function PublicLegalDocumentPage({
  currentPath,
  onNavigate,
}: PublicLegalDocumentPageProps) {
  const { t } = useI18nStore();
  const activeDoc = resolveLegalDocumentByPath(currentPath);

  const handlePrint = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  return (
    <div className="min-h-dvh w-full bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col">
      <div className="print:hidden">
        <LandingNavbar onNavigate={onNavigate} isOnLanding={false} />
      </div>

      <main className="flex-1 mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
        <div className="print:hidden mb-6 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1.5 text-[length:var(--text-sm)] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{t('publicLegal.backToHome')}</span>
          </button>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<Printer className="h-4 w-4" aria-hidden="true" />}
            onClick={handlePrint}
          >
            {t('publicLegal.printButton')}
          </Button>
        </div>

        {/* Belge Sekme Navigasyonu */}
        <nav
          aria-label={t('publicLegal.docNavLabel')}
          className="print:hidden mb-8 flex flex-wrap gap-x-6 gap-y-2 border-b border-[var(--border-subtle)]"
        >
          {LEGAL_DOCUMENTS.map((doc) => {
            const isActive = doc.slug === activeDoc.slug;
            return (
              <button
                key={doc.slug}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onNavigate(doc.slug)}
                className={`-mb-px border-b-2 pb-3 pt-1 text-[length:var(--text-sm)] font-semibold transition-colors cursor-pointer ${
                  isActive
                    ? 'border-[var(--accent-primary)] text-[var(--text-primary)]'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t(doc.tabLabelKey)}
              </button>
            );
          })}
        </nav>

        <article className="rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-10">
          <header className="border-b border-[var(--border-subtle)] pb-6">
            <div className="flex items-center gap-2 text-[length:var(--text-xs)] font-semibold uppercase tracking-[0.14em] text-[var(--accent-primary)]">
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{activeDoc.eyebrow}</span>
            </div>

            <h1 className="mt-3 text-[clamp(1.55rem,2.8vw,2.2rem)] font-bold tracking-tight text-[var(--text-primary)] [text-wrap:balance]">
              {activeDoc.title}
            </h1>

            <p className="mt-3 max-w-3xl text-[length:var(--text-sm)] sm:text-[length:var(--text-base)] leading-relaxed text-[var(--text-secondary)]">
              {activeDoc.summary}
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[length:var(--text-xs)] text-[var(--text-muted)]">
              <span>
                {t('publicLegal.lastUpdatedLabel')}:{' '}
                <strong className="font-semibold text-[var(--text-secondary)]">
                  {activeDoc.lastUpdated}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{activeDoc.documentCode}</span>
            </div>
          </header>

          {/* İçindekiler */}
          <nav
            aria-label={t('publicLegal.tocLabel')}
            className="print:hidden mt-6 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 sm:p-5"
          >
            <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t('publicLegal.tocLabel')}
            </p>
            <ul className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {activeDoc.sections.map((section) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    className="text-[length:var(--text-sm)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition-colors"
                  >
                    {section.heading}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          {/* Madde Bölümleri */}
          <div className="mt-8 flex flex-col gap-8">
            {activeDoc.sections.map((section) => (
              <section
                key={section.id}
                id={section.id}
                className="scroll-mt-24 flex flex-col gap-3"
              >
                <h2 className="text-[length:var(--text-lg)] font-bold tracking-tight text-[var(--text-primary)]">
                  {section.heading}
                </h2>
                {section.paragraphs.map((paragraph) => (
                  <p
                    key={paragraph}
                    className="text-[length:var(--text-sm)] sm:text-[length:var(--text-base)] leading-relaxed text-[var(--text-secondary)]"
                  >
                    {paragraph}
                  </p>
                ))}
                {section.bullets && section.bullets.length > 0 && (
                  <ul className="mt-1 list-disc space-y-2 pl-5 text-[length:var(--text-sm)] sm:text-[length:var(--text-base)] leading-relaxed text-[var(--text-secondary)]">
                    {section.bullets.map((bullet) => (
                      <li key={bullet}>{bullet}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
        </article>
      </main>

      <div className="print:hidden">
        <LandingFooter onNavigate={onNavigate} isOnLanding={false} />
      </div>
    </div>
  );
}

export default PublicLegalDocumentPage;
