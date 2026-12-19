// FILE: src/pages/public/PublicB2bApplicationPage.tsx
import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Send,
} from 'lucide-react';
import { SeoHead } from '@/components/seo/SeoHead';
import { Button, CitySelect, Input, Select, Textarea, toast } from '@/components/ui';
import {
  callSubmitPublicLeadApplication,
  type PublicB2bOrgType,
  type SubmitPublicLeadApplicationResult,
} from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { AuthShellLayout } from '@/pages/auth/AuthShellLayout';

export interface PublicB2bApplicationPageProps {
  onNavigate: (path: string) => void;
}

export function PublicB2bApplicationPage({
  onNavigate,
}: PublicB2bApplicationPageProps) {
  const { t } = useI18nStore();

  const [organizationName, setOrganizationName] = useState('');
  const [orgType, setOrgType] = useState<PublicB2bOrgType>('institution');
  const [contactFullName, setContactFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [district, setDistrict] = useState('');
  const [capacity, setCapacity] = useState('');
  const [notes, setNotes] = useState('');
  const [kvkkAccepted, setKvkkAccepted] = useState(false);
  const [websiteTrap, setWebsiteTrap] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitted, setSubmitted] =
    useState<SubmitPublicLeadApplicationResult | null>(null);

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

    const parsedCap = capacity.trim() ? Number(capacity) : null;
    if (parsedCap !== null && (!Number.isFinite(parsedCap) || parsedCap < 0)) {
      setErrorMsg(t('publicIntake.errorCapacityInvalid'));
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await callSubmitPublicLeadApplication({
        organizationName: organizationName.trim(),
        orgType,
        contactFullName: contactFullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        city: city.trim(),
        district: district.trim() || null,
        estimatedStudentOrCapacity: parsedCap,
        notes: notes.trim() || null,
        kvkkAccepted: true,
        websiteTrap,
      });
      setSubmitted(res);
      toast.success(t('publicIntake.b2bSuccessToast'));
    } catch (err) {
      const message = err instanceof Error ? err.message : t('common.error');
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const resetForm = () => {
    setSubmitted(null);
    setOrganizationName('');
    setContactFullName('');
    setEmail('');
    setPhone('');
    setCity('');
    setDistrict('');
    setCapacity('');
    setNotes('');
    setKvkkAccepted(false);
    setErrorMsg(null);
  };

  return (
    <AuthShellLayout
      wide
      headerAction={
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onNavigate('/')}
          >
            {t('publicLegal.backToHome')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onNavigate('/kariyer')}
          >
            {t('publicIntake.navCareerLink')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<ArrowLeft className="h-4 w-4" />}
            onClick={() => onNavigate('/giris')}
          >
            {t('publicIntake.backToLogin')}
          </Button>
        </div>
      }
    >
      <SeoHead
        title="Kurumsal (B2B) Başvuru | FocusON Akademi"
        description="Dershane, kolej, çalışma kütüphanesi, kırtasiye veya yayınevinizi FocusON Akademi çok kiracılı eğitim ekosistemine dahil edin."
        pathname="/kurumsal-basvuru"
        ogType="website"
      />
      <div className="rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-lg)] p-6 sm:p-8 flex flex-col gap-6">
        <div className="flex flex-col gap-2 border-b border-[var(--border-subtle)] pb-5">
          <div className="inline-flex items-center gap-2 text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
            <Building2 className="h-4 w-4" aria-hidden="true" />
            <span>{t('publicIntake.b2bEyebrow')}</span>
          </div>
          <h1 className="text-[clamp(1.35rem,2.4vw,1.9rem)] font-bold text-[var(--text-primary)] tracking-tight">
            {t('publicIntake.b2bTitle')}
          </h1>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] max-w-2xl">
            {t('publicIntake.b2bSubtitle')}
          </p>
        </div>

        {submitted ? (
          <div className="rounded-[var(--radius-lg)] border border-[var(--status-success)]/35 bg-[var(--status-success-soft)] p-6 flex flex-col gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="h-6 w-6 text-[var(--status-success)] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
                  {t('publicIntake.b2bSuccessTitle')}
                </h2>
                <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
                  {t('publicIntake.b2bSuccessDesc')}
                </p>
              </div>
            </div>

            <div className="rounded-[var(--radius-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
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
                variant="primary"
                onClick={() => onNavigate('/giris')}
              >
                {t('publicIntake.backToLogin')}
              </Button>
              <Button type="button" variant="secondary" onClick={resetForm}>
                {t('publicIntake.submitAnother')}
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
            {/* Görünmez Spam Honeypot Tuzağı */}
            <div className="sr-only" aria-hidden="true">
              <label htmlFor="b2b-website-trap">Website</label>
              <input
                id="b2b-website-trap"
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
                className="rounded-[var(--radius-md)] border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] px-3.5 py-3 flex items-start gap-2.5 text-[length:var(--text-sm)] text-[var(--status-danger)]"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                id="b2b-org-name"
                label={t('publicIntake.orgNameLabel')}
                placeholder={t('publicIntake.orgNamePlaceholder')}
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
                disabled={isSubmitting}
                required
              />

              <Select
                id="b2b-org-type"
                label={t('publicIntake.orgTypeLabel')}
                options={orgTypeOptions}
                value={orgType}
                onChange={(e) => setOrgType(e.target.value as PublicB2bOrgType)}
                disabled={isSubmitting}
                required
              />

              <Input
                id="b2b-contact-name"
                label={t('publicIntake.contactNameLabel')}
                placeholder={t('publicIntake.contactNamePlaceholder')}
                value={contactFullName}
                onChange={(e) => setContactFullName(e.target.value)}
                disabled={isSubmitting}
                required
              />

              <Input
                id="b2b-email"
                type="email"
                label={t('publicIntake.emailLabel')}
                placeholder="kurum@ornek.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={isSubmitting}
                required
              />

              <Input
                id="b2b-phone"
                type="tel"
                label={t('publicIntake.phoneLabel')}
                placeholder="05XX XXX XX XX"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                disabled={isSubmitting}
                required
              />

              <Input
                id="b2b-capacity"
                type="number"
                min={0}
                label={t('publicIntake.capacityLabel')}
                placeholder={t('publicIntake.capacityPlaceholder')}
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
                disabled={isSubmitting}
              />

              <CitySelect
                id="b2b-city"
                label={t('publicIntake.cityLabel')}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                disabled={isSubmitting}
                required
              />

              <Input
                id="b2b-district"
                label={t('publicIntake.districtLabel')}
                placeholder="Kadıköy"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <Textarea
              id="b2b-notes"
              label={t('publicIntake.notesLabel')}
              placeholder={t('publicIntake.notesPlaceholder')}
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={isSubmitting}
            />

            <label className="flex items-start gap-2.5 text-[length:var(--text-sm)] text-[var(--text-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={kvkkAccepted}
                onChange={(e) => setKvkkAccepted(e.target.checked)}
                disabled={isSubmitting}
                className="mt-1 h-4 w-4 rounded border-[var(--border-subtle)] accent-[var(--accent-primary)]"
              />
              <span>
                {t('publicIntake.kvkkConsentLabel')}{' '}
                <a
                  href="/yasal/kvkk-aydinlatma"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[var(--accent-primary)] hover:underline"
                >
                  {t('publicLegal.kvkkLinkLabel')}
                </a>{' '}
                ·{' '}
                <a
                  href="/yasal/kullanim-kosullari"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[var(--accent-primary)] hover:underline"
                >
                  {t('publicLegal.termsLinkLabel')}
                </a>
              </span>
            </label>

            <div className="flex justify-end pt-2 border-t border-[var(--border-subtle)]">
              <Button
                type="submit"
                variant="primary"
                size="lg"
                loading={isSubmitting}
                disabled={isSubmitting}
                leftIcon={<Send className="h-4 w-4" />}
              >
                {t('publicIntake.submitB2bCta')}
              </Button>
            </div>
          </form>
        )}
      </div>
    </AuthShellLayout>
  );
}

export default PublicB2bApplicationPage;
