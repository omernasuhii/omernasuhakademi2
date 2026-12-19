// FILE: src/pages/auth/EducatorRegisterPage.tsx
import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  Compass,
  Eye,
  EyeOff,
  Gift,
  KeyRound,
  Lock,
  Mail,
  Phone,
  User,
} from 'lucide-react';
import { WhatsAppOtpModal } from '@/components/auth/WhatsAppOtpModal';
import { SeoHead } from '@/components/seo/SeoHead';
import { Button, CitySelect, Input, toast } from '@/components/ui';
import {
  evaluatePasswordStrength,
  getCapturedReferral,
  mapFirebaseAuthErrorToKey,
  registerWithEmailPassword,
  signInWithGoogleMinimal,
  splitDisplayName,
} from '@/lib/services/auth-onboarding.service';
import { firestoreService } from '@/lib/services/firestore.service';
import {
  callCheckRegistrationAvailability,
  callRegisterEducatorApplication,
} from '@/lib/services/functions-client.service';
import { authStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { AuthShellLayout } from './AuthShellLayout';

export interface EducatorRegisterPageProps {
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
}

export function EducatorRegisterPage({
  onNavigate,
}: EducatorRegisterPageProps) {
  const { t } = useI18nStore();
  const [selectedRole, setSelectedRole] = useState<'coach' | 'private_tutor'>(
    'coach'
  );
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('Aksaray');
  const [headline, setHeadline] = useState('');
  const [referredByCoachCode, setReferredByCoachCode] = useState(
    () => getCapturedReferral() ?? ''
  );
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [otpModalOpen, setOtpModalOpen] = useState(false);
  const [verifiedPhone, setVerifiedPhone] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const strength = useMemo(() => evaluatePasswordStrength(password), [password]);
  const isBusy = isSubmitting || isGoogleSubmitting;

  const finalizeEducatorAccount = async (params: {
    otpProofToken: string | null;
    phoneVerificationDeferred: boolean;
    phoneToSave: string;
  }) => {
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      await registerWithEmailPassword(email.trim(), password);
      const res = await callRegisterEducatorApplication({
        selectedRole,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: params.phoneToSave,
        otpProofToken: params.otpProofToken,
        phoneVerificationDeferred: params.phoneVerificationDeferred,
        city: city.trim() || 'Aksaray',
        headline: headline.trim() || null,
        deliveryModes: ['online'],
        referredByCoachCode: referredByCoachCode.trim().toUpperCase() || null,
      });
      await authStore.reloadProfile();
      toast.success(
        `Başvurunuz alındı! Koç kodunuz: ${res.coachCode} (+1.500 TL Hoş Geldin Hediyesi tanımlandı)`
      );
      onNavigate('/onay-bekleniyor', { replace: true });
    } catch (err) {
      const key = mapFirebaseAuthErrorToKey(err);
      setErrorMsg(
        key !== 'authErrors.unknown'
          ? t(key)
          : err instanceof Error
            ? err.message
            : t('authErrors.unknown')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleApplySubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanFirst = firstName.trim();
    const cleanLast = lastName.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = phone.trim();

    if (cleanFirst.length < 2 || cleanLast.length < 2) {
      setErrorMsg(t('authErrors.name_required'));
      return;
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg(t('authErrors.invalid_email'));
      return;
    }
    if (cleanPhone.replace(/\D/g, '').length < 10) {
      setErrorMsg(t('authErrors.invalid_phone'));
      return;
    }
    if (!strength.isValid) {
      setErrorMsg(t('authErrors.weak_password'));
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg(t('authErrors.passwords_mismatch'));
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const avail = await callCheckRegistrationAvailability({
        email: cleanEmail,
        phone: cleanPhone,
      });
      if (avail.emailTaken) {
        setErrorMsg(t('authErrors.email_already_in_use'));
        return;
      }
      if (avail.phoneTaken) {
        setErrorMsg(t('authErrors.phone_already_in_use'));
        return;
      }
      setVerifiedPhone(avail.normalizedPhone ?? cleanPhone);
      setOtpModalOpen(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('authErrors.unknown'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleApply = async () => {
    setIsGoogleSubmitting(true);
    setErrorMsg(null);
    try {
      const cred = await signInWithGoogleMinimal();
      const existing = await firestoreService
        .getById('users', cred.user.uid)
        .catch(() => null);
      if (existing && !existing.isDeleted) {
        await authStore.reloadProfile();
        return;
      }
      const split = splitDisplayName(cred.user.displayName);
      const res = await callRegisterEducatorApplication({
        selectedRole,
        firstName: firstName.trim() || split.firstName || 'Eğitimci',
        lastName: lastName.trim() || split.lastName || 'Üye',
        phone: phone.trim() || null,
        phoneVerificationDeferred: false,
        city: city.trim() || 'Aksaray',
        headline: headline.trim() || null,
        deliveryModes: ['online'],
        referredByCoachCode: referredByCoachCode.trim().toUpperCase() || null,
      });
      await authStore.reloadProfile();
      toast.success(
        `Başvurunuz alındı! Koç kodunuz: ${res.coachCode} (+1.500 TL Hoş Geldin Hediyesi tanımlandı)`
      );
      onNavigate('/onay-bekleniyor', { replace: true });
    } catch (err) {
      const key = mapFirebaseAuthErrorToKey(err);
      setErrorMsg(
        key !== 'authErrors.unknown'
          ? t(key)
          : err instanceof Error
            ? err.message
            : t('authErrors.unknown')
      );
    } finally {
      setIsGoogleSubmitting(false);
    }
  };

  return (
    <AuthShellLayout>
      <SeoHead
        title="Eğitimci Başvurusu (Koç & Özel Ders) | FocusON Akademi"
        description="Öğrenci koçu veya özel ders hocası olarak başvurun, 1.500 TL Hoş Geldin Hediyesi ile başlayın."
        pathname="/egitimci-kayit"
        robotsOverride="noindex, follow"
      />
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-[length:var(--text-xl)] font-bold tracking-tight text-[var(--text-primary)]">
            {t('educatorRegister.pageTitle')}
          </h2>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed">
            {t('educatorRegister.pageSubtitle')}
          </p>
        </div>

        <div className="rounded-[var(--radius-md)] border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] px-3.5 py-3 flex items-start gap-2.5">
          <Gift
            className="h-4 w-4 text-[var(--status-success)] shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <div className="flex flex-col gap-0.5">
            <span className="text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
              {t('educatorRegister.giftBannerTitle')}
            </span>
            <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              {t('educatorRegister.giftBannerDesc')}
            </span>
          </div>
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

        <div className="flex flex-col gap-2">
          <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-primary)]">
            {t('educatorRegister.roleSelectLabel')}
          </span>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setSelectedRole('coach')}
              disabled={isBusy}
              className={`rounded-[var(--radius-md)] border p-3 text-left transition-colors cursor-pointer ${
                selectedRole === 'coach'
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold text-[length:var(--text-sm)] text-[var(--text-primary)]">
                <Compass className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                <span>{t('educatorRegister.roleCoachLabel')}</span>
              </div>
              <p className="mt-1 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {t('educatorRegister.roleCoachHint')}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setSelectedRole('private_tutor')}
              disabled={isBusy}
              className={`rounded-[var(--radius-md)] border p-3 text-left transition-colors cursor-pointer ${
                selectedRole === 'private_tutor'
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold text-[length:var(--text-sm)] text-[var(--text-primary)]">
                <BookOpen className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                <span>{t('educatorRegister.roleTutorLabel')}</span>
              </div>
              <p className="mt-1 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {t('educatorRegister.roleTutorHint')}
              </p>
            </button>
          </div>
        </div>

        <form onSubmit={handleApplySubmit} className="flex flex-col gap-3.5" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              id="edu-first-name"
              label={t('auth.firstNameLabel')}
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              leftAddon={<User className="h-4 w-4" />}
              disabled={isBusy}
              required
            />
            <Input
              id="edu-last-name"
              label={t('auth.lastNameLabel')}
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              leftAddon={<User className="h-4 w-4" />}
              disabled={isBusy}
              required
            />
          </div>

          <Input
            id="edu-email"
            type="email"
            label={t('auth.emailLabel')}
            placeholder={t('auth.emailPlaceholder')}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            leftAddon={<Mail className="h-4 w-4" />}
            disabled={isBusy}
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              id="edu-phone"
              type="tel"
              label={t('auth.phoneLabel')}
              placeholder={t('auth.phonePlaceholder')}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              leftAddon={<Phone className="h-4 w-4" />}
              disabled={isBusy}
              required
            />
            <CitySelect
              id="edu-city"
              label={t('educatorRegister.cityLabel')}
              value={city}
              onChange={(e) => setCity(e.target.value)}
              disabled={isBusy}
              required
            />
          </div>

          <Input
            id="edu-headline"
            label={t('educatorRegister.headlineLabel')}
            placeholder={t('educatorRegister.headlinePlaceholder')}
            value={headline}
            onChange={(e) => setHeadline(e.target.value)}
            disabled={isBusy}
          />

          <Input
            id="edu-ref-code"
            label={t('educatorRegister.referralCoachLabel')}
            placeholder={t('educatorRegister.referralCoachPlaceholder')}
            value={referredByCoachCode}
            onChange={(e) =>
              setReferredByCoachCode(e.target.value.toUpperCase())
            }
            leftAddon={<KeyRound className="h-4 w-4" />}
            disabled={isBusy}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              id="edu-password"
              type={showPassword ? 'text' : 'password'}
              label={t('auth.passwordLabel')}
              placeholder={t('auth.passwordCreatePlaceholder')}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              leftAddon={<Lock className="h-4 w-4" />}
              rightAddon={
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword ? t('auth.hidePassword') : t('auth.showPassword')
                  }
                  className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              }
              disabled={isBusy}
              required
            />
            <Input
              id="edu-confirm-password"
              type={showPassword ? 'text' : 'password'}
              label={t('auth.confirmPasswordLabel')}
              placeholder={t('auth.confirmPasswordPlaceholder')}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              leftAddon={<Lock className="h-4 w-4" />}
              disabled={isBusy}
              required
            />
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            loading={isSubmitting}
            disabled={isBusy}
          >
            {t('educatorRegister.submitCta')}
          </Button>
        </form>

        <div className="relative flex items-center justify-center">
          <div className="w-full border-t border-[var(--border-subtle)]" />
          <span className="px-3 bg-[var(--bg-surface)] text-[length:var(--text-xs)] text-[var(--text-muted)] uppercase tracking-wider shrink-0">
            {t('auth.orDivider')}
          </span>
          <div className="w-full border-t border-[var(--border-subtle)]" />
        </div>

        <Button
          type="button"
          variant="secondary"
          size="lg"
          fullWidth
          onClick={handleGoogleApply}
          loading={isGoogleSubmitting}
          disabled={isBusy}
        >
          {t('educatorRegister.googleApplyCta')}
        </Button>

        <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          <button
            type="button"
            onClick={() => onNavigate('/giris')}
            disabled={isBusy}
            className="font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
          >
            {t('auth.loginLinkCta')}
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onNavigate('/kayit')}
            disabled={isBusy}
            className="hover:text-[var(--accent-primary)] hover:underline cursor-pointer"
          >
            {t('auth.registerLinkCta')}
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onNavigate('/kurumsal-basvuru')}
            disabled={isBusy}
            className="hover:text-[var(--accent-primary)] hover:underline cursor-pointer"
          >
            {t('publicIntake.navB2bLink')}
          </button>
        </div>
      </div>

      <WhatsAppOtpModal
        open={otpModalOpen}
        phone={verifiedPhone || phone}
        purpose="educator_registration"
        allowDefer
        onClose={() => setOtpModalOpen(false)}
        onVerified={async (res) => {
          setOtpModalOpen(false);
          await finalizeEducatorAccount({
            otpProofToken: res.otpProofToken,
            phoneVerificationDeferred: false,
            phoneToSave: res.normalizedPhone,
          });
        }}
        onDeferred={async () => {
          setOtpModalOpen(false);
          await finalizeEducatorAccount({
            otpProofToken: null,
            phoneVerificationDeferred: true,
            phoneToSave: verifiedPhone || phone,
          });
        }}
      />
    </AuthShellLayout>
  );
}
