// FILE: src/pages/public/PublicCareerApplicationPage.tsx
import { useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Briefcase,
  CheckCircle2,
  FileText,
  Send,
  Upload,
} from 'lucide-react';
import { SeoHead } from '@/components/seo/SeoHead';
import { Button, CitySelect, Input, Select, Textarea, toast } from '@/components/ui';
import {
  callRequestPublicCvUploadUrl,
  callSubmitPublicCareerApplication,
  type PublicCareerRoleType,
  type SubmitPublicCareerApplicationResult,
} from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { AuthShellLayout } from '@/pages/auth/AuthShellLayout';

export interface PublicCareerApplicationPageProps {
  onNavigate: (path: string) => void;
}

const MAX_CV_BYTES = 5 * 1024 * 1024;

export function PublicCareerApplicationPage({
  onNavigate,
}: PublicCareerApplicationPageProps) {
  const { t } = useI18nStore();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [roleType, setRoleType] = useState<PublicCareerRoleType>('coach');
  const [experienceYears, setExperienceYears] = useState('2');
  const [branchOrSpecialty, setBranchOrSpecialty] = useState('');
  const [university, setUniversity] = useState('');
  const [department, setDepartment] = useState('');
  const [linkedinUrl, setLinkedinUrl] = useState('');
  const [coverLetter, setCoverLetter] = useState('');
  const [kvkkAccepted, setKvkkAccepted] = useState(false);
  const [websiteTrap, setWebsiteTrap] = useState('');

  const [cvFile, setCvFile] = useState<File | null>(null);
  const [cvStoragePath, setCvStoragePath] = useState<string | null>(null);
  const [uploadingCv, setUploadingCv] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitted, setSubmitted] =
    useState<SubmitPublicCareerApplicationResult | null>(null);

  const roleOptions = [
    { value: 'coach', label: t('publicIntake.hrRoleCoach') },
    { value: 'private_tutor', label: t('publicIntake.hrRolePrivateTutor') },
    { value: 'content_editor', label: t('publicIntake.hrRoleContentEditor') },
    { value: 'turnstile_desk', label: t('publicIntake.hrRoleTurnstileDesk') },
    { value: 'hq_admin', label: t('publicIntake.hrRoleHqAdmin') },
  ];

  const handleCvFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setCvFile(null);
      setCvStoragePath(null);
      return;
    }
    if (
      file.type !== 'application/pdf' &&
      !file.name.toLowerCase().endsWith('.pdf')
    ) {
      setErrorMsg(t('publicIntake.errorCvPdfOnly'));
      e.target.value = '';
      return;
    }
    if (file.size > MAX_CV_BYTES) {
      setErrorMsg(t('publicIntake.errorCvMaxSize'));
      e.target.value = '';
      return;
    }
    setCvFile(file);
    setCvStoragePath(null);
  };

  const uploadCvIfSelected = async (
    applicantEmail: string
  ): Promise<string | null> => {
    if (!cvFile) return cvStoragePath;
    if (cvStoragePath) return cvStoragePath;

    setUploadingCv(true);
    try {
      const signed = await callRequestPublicCvUploadUrl({
        fileName: cvFile.name,
        contentType: 'application/pdf',
        sizeBytes: cvFile.size,
        applicantEmail,
        websiteTrap,
      });

      if (signed.uploadUrl && !signed.isEmulatorStub) {
        const putRes = await fetch(signed.uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/pdf' },
          body: cvFile,
        });
        if (!putRes.ok) {
          throw new Error(t('publicIntake.errorCvUploadFailed'));
        }
      }

      setCvStoragePath(signed.storagePath);
      return signed.storagePath;
    } finally {
      setUploadingCv(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (fullName.trim().length < 2) {
      setErrorMsg(t('publicIntake.errorFullNameRequired'));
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
    if (branchOrSpecialty.trim().length < 2) {
      setErrorMsg(t('publicIntake.errorBranchRequired'));
      return;
    }
    if (linkedinUrl.trim() && !linkedinUrl.trim().startsWith('https://')) {
      setErrorMsg(t('publicIntake.errorHttpsOnly'));
      return;
    }
    if (!kvkkAccepted) {
      setErrorMsg(t('publicIntake.errorKvkkRequired'));
      return;
    }

    const expNum = Math.max(0, Math.min(60, Math.round(Number(experienceYears) || 0)));
    setIsSubmitting(true);
    try {
      const uploadedPath = await uploadCvIfSelected(email.trim().toLowerCase());
      const res = await callSubmitPublicCareerApplication({
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        city: city.trim(),
        roleType,
        experienceYears: expNum,
        branchOrSpecialty: branchOrSpecialty.trim(),
        university: university.trim() || null,
        department: department.trim() || null,
        portfolioOrLinkedinUrl: linkedinUrl.trim() || null,
        coverLetter: coverLetter.trim() || null,
        cvStoragePath: uploadedPath,
        kvkkAccepted: true,
        websiteTrap,
      });
      setSubmitted(res);
      toast.success(t('publicIntake.hrSuccessToast'));
    } catch (err) {
      const message = err instanceof Error ? err.message : t('common.error');
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const isBusy = isSubmitting || uploadingCv;

  return (
    <AuthShellLayout
      wide
      headerAction={
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onNavigate('/kurumsal-basvuru')}
          >
            {t('publicIntake.navB2bLink')}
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
        title="Kariyer ve Eğitimci Başvurusu | FocusON Akademi"
        description="Eğitim koçu, branş özel ders öğretmeni, soru yazarı veya operasyon uzmanı olarak FocusON Akademi ağına katılın."
        pathname="/kariyer"
        ogType="website"
      />
      <div className="rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-lg)] p-6 sm:p-8 flex flex-col gap-6">
        <div className="flex flex-col gap-2 border-b border-[var(--border-subtle)] pb-5">
          <div className="inline-flex items-center gap-2 text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
            <Briefcase className="h-4 w-4" aria-hidden="true" />
            <span>{t('publicIntake.hrEyebrow')}</span>
          </div>
          <h1 className="text-[clamp(1.35rem,2.4vw,1.9rem)] font-bold text-[var(--text-primary)] tracking-tight">
            {t('publicIntake.hrTitle')}
          </h1>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] max-w-2xl">
            {t('publicIntake.hrSubtitle')}
          </p>
        </div>

        {submitted ? (
          <div className="rounded-[var(--radius-lg)] border border-[var(--status-success)]/35 bg-[var(--status-success-soft)] p-6 flex flex-col gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="h-6 w-6 text-[var(--status-success)] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
                  {t('publicIntake.hrSuccessTitle')}
                </h2>
                <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
                  {t('publicIntake.hrSuccessDesc')}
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
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
            <div className="sr-only" aria-hidden="true">
              <label htmlFor="hr-website-trap">Website</label>
              <input
                id="hr-website-trap"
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
                id="hr-fullname"
                label={t('publicIntake.fullNameLabel')}
                placeholder="Ayşe Yılmaz"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                disabled={isBusy}
                required
              />

              <Select
                id="hr-role"
                label={t('publicIntake.roleLabel')}
                options={roleOptions}
                value={roleType}
                onChange={(e) => setRoleType(e.target.value as PublicCareerRoleType)}
                disabled={isBusy}
                required
              />

              <Input
                id="hr-email"
                type="email"
                label={t('publicIntake.emailLabel')}
                placeholder="aday@ornek.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={isBusy}
                required
              />

              <Input
                id="hr-phone"
                type="tel"
                label={t('publicIntake.phoneLabel')}
                placeholder="05XX XXX XX XX"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                disabled={isBusy}
                required
              />

              <CitySelect
                id="hr-city"
                label={t('publicIntake.cityLabel')}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                disabled={isBusy}
                required
              />

              <Input
                id="hr-experience"
                type="number"
                min={0}
                max={60}
                label={t('publicIntake.experienceYearsLabel')}
                value={experienceYears}
                onChange={(e) => setExperienceYears(e.target.value)}
                disabled={isBusy}
                required
              />

              <Input
                id="hr-branch"
                label={t('publicIntake.branchLabel')}
                placeholder={t('publicIntake.branchPlaceholder')}
                value={branchOrSpecialty}
                onChange={(e) => setBranchOrSpecialty(e.target.value)}
                disabled={isBusy}
                required
              />

              <Input
                id="hr-linkedin"
                type="url"
                label={t('publicIntake.linkedinLabel')}
                placeholder="https://linkedin.com/in/..."
                value={linkedinUrl}
                onChange={(e) => setLinkedinUrl(e.target.value)}
                disabled={isBusy}
              />

              <Input
                id="hr-university"
                label={t('publicIntake.universityLabel')}
                placeholder="ODTÜ / Boğaziçi / İTÜ"
                value={university}
                onChange={(e) => setUniversity(e.target.value)}
                disabled={isBusy}
              />

              <Input
                id="hr-department"
                label={t('publicIntake.departmentLabel')}
                placeholder="Matematik Öğretmenliği / PDR"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                disabled={isBusy}
              />
            </div>

            <div className="rounded-[var(--radius-lg)] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                  <Upload className="h-4 w-4 text-[var(--accent-primary)]" />
                  <span>{t('publicIntake.cvUploadLabel')}</span>
                </div>
                <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('publicIntake.cvUploadHint')}
                </span>
              </div>

              <input
                id="hr-cv-file"
                type="file"
                accept="application/pdf,.pdf"
                onChange={handleCvFileChange}
                disabled={isBusy}
                className="block w-full text-[length:var(--text-xs)] text-[var(--text-secondary)] file:mr-3 file:py-1.5 file:px-3 file:rounded-[var(--radius-sm)] file:border file:border-[var(--border-subtle)] file:bg-[var(--bg-surface)] file:text-[var(--text-primary)] file:cursor-pointer"
              />

              {cvFile && (
                <div className="flex items-center gap-2 text-[length:var(--text-xs)] text-[var(--status-success)]">
                  <FileText className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {cvFile.name} ({Math.max(1, Math.round(cvFile.size / 1024))} KB)
                  </span>
                </div>
              )}
            </div>

            <Textarea
              id="hr-cover-letter"
              label={t('publicIntake.coverLetterLabel')}
              placeholder={t('publicIntake.coverLetterPlaceholder')}
              rows={3}
              value={coverLetter}
              onChange={(e) => setCoverLetter(e.target.value)}
              disabled={isBusy}
            />

            <label className="flex items-start gap-2.5 text-[length:var(--text-sm)] text-[var(--text-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={kvkkAccepted}
                onChange={(e) => setKvkkAccepted(e.target.checked)}
                disabled={isBusy}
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
                loading={isBusy}
                disabled={isBusy}
                leftIcon={<Send className="h-4 w-4" />}
              >
                {t('publicIntake.submitHrCta')}
              </Button>
            </div>
          </form>
        )}
      </div>
    </AuthShellLayout>
  );
}

export default PublicCareerApplicationPage;
