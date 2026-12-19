// FILE: src/pages/public/landing/LandingB2bFunnelFaqSection.tsx
import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Send,
} from 'lucide-react';
import { Button, CitySelect, Input, Select, toast } from '@/components/ui';
import { LANDING_FAQ_ITEMS } from '@/lib/seo/seo-head';
import {
  callSubmitPublicLeadApplication,
  type PublicB2bOrgType,
  type SubmitPublicLeadApplicationResult,
} from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface LandingB2bFunnelFaqSectionProps {
  onNavigate: (path: string) => void;
}

export function LandingB2bFunnelFaqSection({
  onNavigate,
}: LandingB2bFunnelFaqSectionProps) {
  const { t } = useI18nStore();

  const [organizationName, setOrganizationName] = useState('');
  const [orgType, setOrgType] = useState<PublicB2bOrgType>('institution');
  const [contactFullName, setContactFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [kvkkAccepted, setKvkkAccepted] = useState(false);
  const [websiteTrap, setWebsiteTrap] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitted, setSubmitted] =
    useState<SubmitPublicLeadApplicationResult | null>(null);

  const [openFaqId, setOpenFaqId] = useState<string | null>(
    LANDING_FAQ_ITEMS[0]?.id ?? null
  );

  const orgTypeOptions = [
    { value: 'institution', label: t('publicIntake.orgTypeInstitution') },
    { value: 'library', label: t('publicIntake.orgTypeLibrary') },
    { value: 'store', label: t('publicIntake.orgTypeStore') },
    { value: 'publisher', label: t('publicIntake.orgTypePublisher') },
  ];

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (organizationName.trim().length < 2) {
      setErrorMsg(t('publicIntake.errorOrgNameRequired'));
      return;
    }
    if (contactFullName.trim().length < 2) {
      setErrorMsg(t('publicIntake.errorContactNameRequired'));
      return;
    }
    if (!email.trim().includes('@')) {
      setErrorMsg(t('publicIntake.errorEmailInvalid'));
      return;
    }
    if (phone.trim().length < 10) {
      setErrorMsg(t('publicIntake.errorPhoneInvalid'));
      return;
    }
    if (city.trim().length < 2) {
      setErrorMsg(t('publicIntake.errorCityRequired'));
      return;
    }
    if (!kvkkAccepted) {
      setErrorMsg(t('publicIntake.errorKvkkRequired'));
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await callSubmitPublicLeadApplication({
        organizationName: organizationName.trim(),
        orgType,
        contactFullName: contactFullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        city: city.trim(),
        district: null,
        estimatedStudentOrCapacity: null,
        notes: 'Kamusal vitrin sayfasından hızlı kurumsal başvuru.',
        kvkkAccepted: true,
        websiteTrap,
      });
      setSubmitted(result);
      toast.success(t('publicIntake.b2bSuccessToast'));
    } catch (err) {
      const message = err instanceof Error ? err.message : t('common.error');
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      {/* BÖLÜM 3: GERÇEK SUNUCU BAĞLANTILI KURUMSAL DÖNÜŞÜM FORMU */}
      <section
        id="kurumlar"
        aria-labelledby="kurumlar-baslik"
        className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24"
      >
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-5 flex flex-col gap-6">
            <div>
              <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-[0.14em] text-[var(--accent-primary)]">
                {t('publicLanding.b2bEyebrow')}
              </p>
              <h2
                id="kurumlar-baslik"
                className="mt-3 text-[clamp(1.65rem,3vw,2.25rem)] font-bold tracking-tight text-[var(--text-primary)] [text-wrap:balance]"
              >
                {t('publicLanding.b2bTitle')}
              </h2>
              <p className="mt-3 text-[length:var(--text-base)] leading-relaxed text-[var(--text-secondary)]">
                {t('publicLanding.b2bSubtitle')}
              </p>
            </div>

            <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
              <div className="py-4">
                <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                  {t('publicLanding.b2bPillar1Title')}
                </h3>
                <p className="mt-1 text-[length:var(--text-xs)] leading-relaxed text-[var(--text-muted)]">
                  {t('publicLanding.b2bPillar1Desc')}
                </p>
              </div>
              <div className="py-4">
                <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                  {t('publicLanding.b2bPillar2Title')}
                </h3>
                <p className="mt-1 text-[length:var(--text-xs)] leading-relaxed text-[var(--text-muted)]">
                  {t('publicLanding.b2bPillar2Desc')}
                </p>
              </div>
              <div className="py-4">
                <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                  {t('publicLanding.b2bPillar3Title')}
                </h3>
                <p className="mt-1 text-[length:var(--text-xs)] leading-relaxed text-[var(--text-muted)]">
                  {t('publicLanding.b2bPillar3Desc')}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5 text-[length:var(--text-sm)] font-medium">
              <button
                type="button"
                onClick={() => onNavigate('/kurumsal-basvuru')}
                className="inline-flex items-center gap-1.5 text-[var(--accent-primary)] hover:underline cursor-pointer"
              >
                <span>{t('publicLanding.b2bDetailedFormLink')}</span>
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/kariyer')}
                className="inline-flex items-center gap-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <span>{t('publicLanding.b2bCareerLink')}</span>
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-8">
            {submitted ? (
              <div className="flex flex-col gap-5 py-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2
                    className="mt-0.5 h-6 w-6 shrink-0 text-[var(--status-success)]"
                    aria-hidden="true"
                  />
                  <div>
                    <h3 className="text-[length:var(--text-lg)] font-bold text-[var(--text-primary)]">
                      {t('publicIntake.b2bSuccessTitle')}
                    </h3>
                    <p className="mt-1 text-[length:var(--text-sm)] text-[var(--text-secondary)]">
                      {t('publicIntake.b2bSuccessDesc')}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-3">
                  <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    {t('publicIntake.referenceCodeLabel')}
                  </span>
                  <span className="font-mono text-[length:var(--text-base)] font-bold text-[var(--accent-primary)] tabular-nums">
                    {submitted.referenceCode}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setSubmitted(null);
                      setOrganizationName('');
                      setContactFullName('');
                      setEmail('');
                      setPhone('');
                      setCity('');
                      setKvkkAccepted(false);
                    }}
                  >
                    {t('publicIntake.submitAnother')}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => onNavigate('/giris')}
                  >
                    {t('publicLanding.navLoginCta')}
                  </Button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleSubmit}
                className="flex flex-col gap-4"
                noValidate
              >
                <div className="border-b border-[var(--border-subtle)] pb-4">
                  <h3 className="text-[length:var(--text-lg)] font-bold text-[var(--text-primary)]">
                    {t('publicLanding.b2bFormHeading')}
                  </h3>
                  <p className="mt-1 text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    {t('publicLanding.b2bFormSubheading')}
                  </p>
                </div>

                {/* Spam Honeypot */}
                <div className="sr-only" aria-hidden="true">
                  <label htmlFor="landing-website-trap">Website</label>
                  <input
                    id="landing-website-trap"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={websiteTrap}
                    onChange={(e) => setWebsiteTrap(e.target.value)}
                  />
                </div>

                {errorMsg && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] px-3.5 py-3 text-[length:var(--text-sm)] text-[var(--status-danger)]"
                  >
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Input
                    id="landing-org-name"
                    label={t('publicIntake.orgNameLabel')}
                    placeholder={t('publicIntake.orgNamePlaceholder')}
                    value={organizationName}
                    onChange={(e) => setOrganizationName(e.target.value)}
                    disabled={isSubmitting}
                    required
                  />
                  <Select
                    id="landing-org-type"
                    label={t('publicIntake.orgTypeLabel')}
                    options={orgTypeOptions}
                    value={orgType}
                    onChange={(e) =>
                      setOrgType(e.target.value as PublicB2bOrgType)
                    }
                    disabled={isSubmitting}
                    required
                  />
                  <Input
                    id="landing-contact-name"
                    label={t('publicIntake.contactNameLabel')}
                    placeholder={t('publicIntake.contactNamePlaceholder')}
                    value={contactFullName}
                    onChange={(e) => setContactFullName(e.target.value)}
                    disabled={isSubmitting}
                    required
                  />
                  <Input
                    id="landing-email"
                    type="email"
                    label={t('publicIntake.emailLabel')}
                    placeholder={t('publicIntake.emailPlaceholder')}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={isSubmitting}
                    required
                  />
                  <Input
                    id="landing-phone"
                    type="tel"
                    label={t('publicIntake.phoneLabel')}
                    placeholder={t('publicIntake.phonePlaceholder')}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    disabled={isSubmitting}
                    required
                  />
                  <CitySelect
                    id="landing-city"
                    label={t('publicIntake.cityLabel')}
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    disabled={isSubmitting}
                    required
                  />
                </div>

                <label className="mt-1 flex items-start gap-2.5 text-[length:var(--text-xs)] leading-relaxed text-[var(--text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={kvkkAccepted}
                    onChange={(e) => setKvkkAccepted(e.target.checked)}
                    disabled={isSubmitting}
                    className="mt-0.5 h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
                  />
                  <span>
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.preventDefault();
                        onNavigate('/kvkk');
                      }}
                      className="font-semibold text-[var(--accent-primary)] underline-offset-2 hover:underline cursor-pointer"
                    >
                      {t('publicLegal.navKvkk')}
                    </button>{' '}
                    {t('publicLanding.b2bKvkkSuffix')}
                  </span>
                </label>

                <div className="pt-2">
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    isSubmitting={isSubmitting}
                    leftIcon={<Send className="h-4 w-4" aria-hidden="true" />}
                    className="w-full sm:w-auto"
                  >
                    {t('publicLanding.b2bSubmitCta')}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      </section>

      {/* BÖLÜM 4: SIKÇA SORULAN SORULAR (FAQPage JSON-LD İLE BİREBİR UYUMLU) */}
      <section
        id="sss"
        aria-labelledby="sss-baslik"
        className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/45"
      >
        <div className="mx-auto w-full max-w-4xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
          <div className="max-w-2xl">
            <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-[0.14em] text-[var(--accent-primary)]">
              {t('publicLanding.faqEyebrow')}
            </p>
            <h2
              id="sss-baslik"
              className="mt-3 text-[clamp(1.65rem,3vw,2.25rem)] font-bold tracking-tight text-[var(--text-primary)] [text-wrap:balance]"
            >
              {t('publicLanding.faqTitle')}
            </h2>
          </div>

          <div className="mt-10 divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
            {LANDING_FAQ_ITEMS.map((item) => {
              const isOpen = openFaqId === item.id;
              return (
                <div key={item.id} className="py-5">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={`faq-answer-${item.id}`}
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
                      id={`faq-answer-${item.id}`}
                      className="mt-3 pr-8 text-[length:var(--text-sm)] leading-relaxed text-[var(--text-secondary)]"
                    >
                      {item.answer}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </>
  );
}
