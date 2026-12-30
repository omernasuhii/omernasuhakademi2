// FILE: src/pages/public/LegalDocumentPage.tsx
import { ArrowLeft, FileText, Printer, ShieldCheck } from 'lucide-react';
import { PublicSiteLayout } from '@/components/public/PublicSiteLayout';
import { SeoHead } from '@/components/seo/SeoHead';
import { Button } from '@/components/ui';
import {
  findLegalDocumentBySlug,
  LEGAL_DOCUMENTS,
} from '@/lib/config/legal-documents';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface LegalDocumentPageProps {
  slug?: string;
  currentPath: string;
  onNavigate: (path: string) => void;
}

export function LegalDocumentPage({
  slug,
  currentPath,
  onNavigate,
}: LegalDocumentPageProps) {
  const { t } = useI18nStore();
  const activeDoc = findLegalDocumentBySlug(slug);

  const handlePrint = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  if (!activeDoc) {
    return (
      <PublicSiteLayout currentPath={currentPath} onNavigate={onNavigate}>
        <SeoHead
          title={t('publicLegal.directorySeoTitle')}
          description={t('publicLegal.directorySeoDesc')}
          pathname="/yasal"
          ogType="website"
        />

        <div className="mx-auto w-full max-w-5xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="mb-6 inline-flex items-center gap-1.5 text-[length:var(--text-sm)] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{t('publicLegal.backToHome')}</span>
          </button>

          <header className="max-w-2xl">
            <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-[0.14em] text-[var(--accent-primary)]">
              {t('publicLegal.directoryEyebrow')}
            </p>
            <h1 className="mt-2 text-[clamp(1.6rem,2.8vw,2.2rem)] font-bold tracking-tight text-[var(--text-primary)]">
              {t('publicLegal.directoryTitle')}
            </h1>
            <p className="mt-2.5 text-[length:var(--text-sm)] sm:text-[length:var(--text-base)] text-[var(--text-secondary)]">
              {t('publicLegal.directorySubtitle')}
            </p>
          </header>

          <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2">
            {LEGAL_DOCUMENTS.map((doc) => (
              <button
                key={doc.slug}
                type="button"
                onClick={() => onNavigate(`/yasal/${doc.slug}`)}
                className="flex flex-col justify-between gap-3 rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 text-left transition-colors hover:border-[var(--accent-primary)] cursor-pointer"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2 text-[length:var(--text-base)] font-bold text-[var(--text-primary)]">
                    <FileText
                      className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                    <span>{doc.title}</span>
                  </div>
                </div>
                <p className="text-[length:var(--text-sm)] leading-relaxed text-[var(--text-secondary)]">
                  {doc.summary}
                </p>
                <div className="flex items-center gap-3 text-[length:var(--text-xs)] text-[var(--text-muted)] tabular-nums">
                  <span>{doc.version}</span>
                  <span aria-hidden="true">·</span>
                  <span>{doc.lastUpdatedDisplay}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </PublicSiteLayout>
    );
  }

  return (
    <PublicSiteLayout currentPath={currentPath} onNavigate={onNavigate}>
      <SeoHead
        title={`${activeDoc.title} | FocusON Akademi`}
        description={activeDoc.summary}
        pathname={`/yasal/${activeDoc.slug}`}
        ogType="article"
      />

      <div className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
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
            variant="outline"
            size="sm"
            leftIcon={<Printer className="h-4 w-4" aria-hidden="true" />}
            onClick={handlePrint}
          >
            {t('publicLegal.printPdfCta')}
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
          {/* Sol: 5 Yasal Doküman Geçişi + İçindekiler */}
          <aside className="print:hidden lg:col-span-4 flex flex-col gap-6 lg:sticky lg:top-24">
            <nav
              aria-label={t('publicLegal.documentsNavAria')}
              className="rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
            >
              <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {t('publicLegal.documentsHeading')}
              </p>
              <ul className="mt-3 flex flex-col gap-1">
                {LEGAL_DOCUMENTS.map((doc) => {
                  const isCurrent = doc.slug === activeDoc.slug;
                  return (
                    <li key={doc.slug}>
                      <button
                        type="button"
                        aria-current={isCurrent ? 'page' : undefined}
                        onClick={() => onNavigate(`/yasal/${doc.slug}`)}
                        className={`w-full rounded-[var(--radius-md)] px-3 py-2.5 text-left text-[length:var(--text-sm)] font-medium transition-colors cursor-pointer ${
                          isCurrent
                            ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] font-semibold'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {doc.shortTitle}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </nav>

            <nav
              aria-label={t('publicLegal.tocHeading')}
              className="rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
            >
              <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {t('publicLegal.tocHeading')}
              </p>
              <ul className="mt-3 flex flex-col gap-2">
                {activeDoc.sections.map((section) => (
                  <li key={section.id}>
                    <a
                      href={`#${section.id}`}
                      className="block text-[length:var(--text-xs)] leading-relaxed text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition-colors"
                    >
                      {section.heading}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </aside>

          {/* Sağ: Belge İçeriği */}
          <article className="lg:col-span-8 rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-10">
            <header className="border-b border-[var(--border-subtle)] pb-6">
              <div className="flex items-center gap-2 text-[length:var(--text-xs)] font-semibold uppercase tracking-[0.14em] text-[var(--accent-primary)]">
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t('publicLegal.complianceEyebrow')}</span>
              </div>

              <h1 className="mt-3 text-[clamp(1.5rem,2.6vw,2.1rem)] font-bold tracking-tight text-[var(--text-primary)] [text-wrap:balance]">
                {activeDoc.title}
              </h1>

              <p className="mt-3 text-[length:var(--text-sm)] sm:text-[length:var(--text-base)] leading-relaxed text-[var(--text-secondary)]">
                {activeDoc.summary}
              </p>

              <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[length:var(--text-xs)] text-[var(--text-muted)] tabular-nums">
                <span>
                  {t('publicLegal.versionLabel')}:{' '}
                  <strong className="font-semibold text-[var(--text-primary)]">
                    {activeDoc.version}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {t('publicLegal.lastUpdatedLabel')}:{' '}
                  <time
                    dateTime={activeDoc.lastUpdatedIso}
                    className="font-semibold text-[var(--text-primary)]"
                  >
                    {activeDoc.lastUpdatedDisplay}
                  </time>
                </span>
              </div>
            </header>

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
        </div>
      </div>
    </PublicSiteLayout>
  );
}

export default LegalDocumentPage;
