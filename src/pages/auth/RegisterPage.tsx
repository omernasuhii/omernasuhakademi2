// FILE: src/pages/auth/RegisterPage.tsx
import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  Eye,
  EyeOff,
  Gift,
  KeyRound,
  Lock,
  Mail,
  Phone,
  ShieldAlert,
  User,
} from 'lucide-react';
import { WhatsAppOtpModal } from '@/components/auth/WhatsAppOtpModal';
import { SeoHead } from '@/components/seo/SeoHead';
import { Button, CitySelect, Input, Select, toast } from '@/components/ui';
import { auth } from '@/lib/infra/firebase';
import type { LegalDocumentSlug } from '@/lib/config/legal-documents';
import {
  completeOnboardingAndHydrate,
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
  callRegisterStudentAccount,
  type SelfOnboardingRoleId,
} from '@/lib/services/functions-client.service';
import { authStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { AuthShellLayout } from './AuthShellLayout';
import { LegalDocumentModal } from './LegalDocumentModal';

export interface RegisterPageProps {
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
}

type RegisterSelectableRole = Exclude<SelfOnboardingRoleId, 'super_admin'>;

const APPROVAL_REQUIRED_ROLES: ReadonlySet<RegisterSelectableRole> = new Set([
  'coach',
  'private_tutor',
  'institution_admin',
  'library_admin',
  'store_admin',
  'publisher',
]);

export function RegisterPage({ onNavigate }: RegisterPageProps) {
  const { t } = useI18nStore();
  const [selectedRole, setSelectedRole] =
    useState<RegisterSelectableRole>('student');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('Aksaray');
  const [headline, setHeadline] = useState('');
  const [referralCode, setReferralCode] = useState(
    () => getCapturedReferral() ?? ''
  );
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [otpModalOpen, setOtpModalOpen] = useState(false);
  const [verifiedPhone, setVerifiedPhone] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [legalSlug, setLegalSlug] = useState<LegalDocumentSlug | null>(null);

  const capturedReferral = useMemo(() => getCapturedReferral(), []);
  const strength = useMemo(() => evaluatePasswordStrength(password), [password]);
  const isBusy = isSubmitting || isGoogleSubmitting;
  const isEducatorRole =
    selectedRole === 'coach' || selectedRole === 'private_tutor';
  const requiresAdminApproval = APPROVAL_REQUIRED_ROLES.has(selectedRole);

  const roleOptions = useMemo(
    () => [
      { value: 'student', label: t('onboarding.roleStudentTitle') },
      { value: 'parent', label: t('onboarding.roleParentTitle') },
      {
        value: 'coach',
        label: `${t('onboarding.roleCoachTitle')} (${t('auth.registerApprovalBadge')})`,
      },
      {
        value: 'private_tutor',
        label: `${t('onboarding.roleTutorTitle')} (${t('auth.registerApprovalBadge')})`,
      },
      {
        value: 'institution_admin',
        label: `${t('onboarding.roleInstitutionTitle')} (${t('auth.registerApprovalBadge')})`,
      },
      {
        value: 'library_admin',
        label: `${t('onboarding.roleLibraryTitle')} (${t('auth.registerApprovalBadge')})`,
      },
      {
        value: 'store_admin',
        label: `${t('onboarding.roleStoreTitle')} (${t('auth.registerApprovalBadge')})`,
      },
      {
        value: 'publisher',
        label: `${t('onboarding.rolePublisherTitle')} (${t('auth.registerApprovalBadge')})`,
      },
      { value: 'demo_user', label: t('onboarding.roleDemoTitle') },
    ],
    [t]
  );

  const strengthLabel =
    strength.level === 'strong'
      ? t('auth.passwordStrengthStrong')
      : strength.level === 'medium'
        ? t('auth.passwordStrengthMedium')
        : t('auth.passwordStrengthWeak');

  const strengthToneClass =
    strength.level === 'strong'
      ? 'bg-[var(--status-success)]'
      : strength.level === 'medium'
        ? 'bg-[var(--status-warning)]'
        : 'bg-[var(--status-danger)]';

  const provisionAccountByRole = async (params: {
    firstNameVal: string;
    lastNameVal: string;
    phoneToSave: string | null;
    otpProofToken: string | null;
    phoneVerificationDeferred: boolean;
    isGoogleFlow: boolean;
  }) => {
    const cleanReferral = referralCode.trim().toUpperCase() || null;

    if (selectedRole === 'student') {
      await callRegisterStudentAccount({
        firstName: params.firstNameVal,
        lastName: params.lastNameVal,
        phone: params.phoneToSave,
        otpProofToken: params.otpProofToken,
        phoneVerificationDeferred: params.phoneVerificationDeferred,
        isGoogleFlow: params.isGoogleFlow,
        referredByCode: cleanReferral,
      });
      await authStore.reloadProfile();
      onNavigate('/kayit-tamamla', { replace: true });
      return;
    }

    if (selectedRole === 'coach' || selectedRole === 'private_tutor') {
      const res = await callRegisterEducatorApplication({
        selectedRole,
        firstName: params.firstNameVal,
        lastName: params.lastNameVal,
        phone: params.phoneToSave,
        otpProofToken: params.otpProofToken,
        phoneVerificationDeferred: params.phoneVerificationDeferred,
        city: city.trim() || 'Aksaray',
        headline: headline.trim() || null,
        deliveryModes: ['online'],
        referredByCoachCode: cleanReferral,
      });
      await authStore.reloadProfile();
      toast.success(t('onboarding.completedToast'));
      if (res.approvalStatus === 'approved') {
        onNavigate(selectedRole === 'coach' ? '/koc/ozet' : '/ogretmen/ozet', {
          replace: true,
        });
      } else {
        onNavigate('/onay-bekleniyor', { replace: true });
      }
      return;
    }

    const onboardRes = await completeOnboardingAndHydrate({
      selectedRole,
      firstName: params.firstNameVal,
      lastName: params.lastNameVal,
      city: city.trim() || 'Aksaray',
      phone: params.phoneToSave,
      otpProofToken: params.otpProofToken,
      phoneVerificationDeferred: params.phoneVerificationDeferred,
      referredByCode: cleanReferral,
      headline: headline.trim() || null,
    });
    toast.success(t('onboarding.completedToast'));
    if (requiresAdminApproval) {
      onNavigate('/onay-bekleniyor', { replace: true });
    } else {
      onNavigate(onboardRes.defaultRoute, { replace: true });
    }
  };

  const finalizeEmailAccount = async (params: {
    otpProofToken: string | null;
    phoneVerificationDeferred: boolean;
    phoneToSave: string;
  }) => {
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const normalizedEmail = email.trim().toLowerCase();
      const signedInEmail =
        auth.currentUser?.email?.trim().toLowerCase() ?? '';
      if (!auth.currentUser || signedInEmail !== normalizedEmail) {
        await registerWithEmailPassword(normalizedEmail, password);
      }
      await provisionAccountByRole({
        firstNameVal: firstName.trim(),
        lastNameVal: lastName.trim(),
        phoneToSave: params.phoneToSave,
        otpProofToken: params.otpProofToken,
        phoneVerificationDeferred: params.phoneVerificationDeferred,
        isGoogleFlow: false,
      });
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

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    const cleanFirst = firstName.trim();
    const cleanLast = lastName.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const cleanPhone = phone.trim();

    if (cleanFirst.length < 2 || cleanLast.length < 2) {
      setErrorMsg(t('authErrors.name_required'));
      return;
    }
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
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
        email: trimmedEmail,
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

  const handleGoogleRegister = async () => {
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
      await provisionAccountByRole({
        firstNameVal: firstName.trim() || split.firstName || 'FocusON',
        lastNameVal: lastName.trim() || split.lastName || 'Üye',
        phoneToSave: phone.trim() || null,
        otpProofToken: null,
        phoneVerificationDeferred: false,
        isGoogleFlow: true,
      });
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
        title={`${t('auth.registerTitle')} | FocusON Akademi`}
        description={t('auth.registerSubtitle')}
        pathname="/kayit"
        noIndex
      />
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-[length:var(--text-2xl)] font-bold tracking-tight text-[var(--text-primary)]">
            {t('auth.registerTitle')}
          </h2>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed">
            {t('auth.registerSubtitle')}
          </p>
        </div>

        {capturedReferral && (
          <div className="rounded-[var(--radius-md)] border border-[var(--accent-primary)]/30 bg-[var(--accent-primary-soft)] px-3.5 py-2.5 flex items-center gap-2.5 text-[length:var(--text-xs)] text-[var(--text-primary)]">
            <Gift
              className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
              aria-hidden="true"
            />
            <span>
              {t('auth.referralAppliedNotice', { code: capturedReferral })}
            </span>
          </div>
        )}

        {isEducatorRole && (
          <div className="rounded-[var(--radius-md)] border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] px-3.5 py-2.5 flex items-start gap-2.5 text-[length:var(--text-xs)] text-[var(--text-primary)]">
            <Gift
              className="h-4 w-4 text-[var(--status-success)] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span>{t('auth.registerCoachGiftHint')}</span>
          </div>
        )}

        {requiresAdminApproval && (
          <div className="rounded-[var(--radius-md)] border border-[var(--status-warning)]/35 bg-[var(--status-warning-soft)] px-3.5 py-2.5 flex items-start gap-2.5 text-[length:var(--text-xs)] text-[var(--text-primary)]">
            <ShieldAlert
              className="h-4 w-4 text-[var(--status-warning)] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span>{t('auth.registerApprovalHint')}</span>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="rounded-[var(--radius-md)] border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] px-3.5 py-3 flex items-start gap-2.5 text-[length:var(--text-sm)] text-[var(--status-danger)]"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleRegister} className="flex flex-col gap-3.5" noValidate>
          <Select
            id="register-role"
            label={t('auth.registerRoleLabel')}
            value={selectedRole}
            options={roleOptions}
            onChange={(e) =>
              setSelectedRole(e.target.value as RegisterSelectableRole)
            }
            disabled={isBusy}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              id="register-first-name"
              label={t('auth.firstNameLabel')}
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              leftAddon={<User className="h-4 w-4" />}
              disabled={isBusy}
              required
            />
            <Input
              id="register-last-name"
              label={t('auth.lastNameLabel')}
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              leftAddon={<User className="h-4 w-4" />}
              disabled={isBusy}
              required
            />
          </div>

          {selectedRole !== 'student' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <CitySelect
                id="register-city"
                label={t('onboarding.cityLabel')}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                disabled={isBusy}
                required
              />
              <Input
                id="register-headline"
                label={t('auth.registerHeadlineLabel')}
                placeholder={t('auth.registerHeadlinePlaceholder')}
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                disabled={isBusy}
              />
            </div>
          )}

          <Input
            id="register-email"
            type="email"
            label={t('auth.emailLabel')}
            placeholder={t('auth.emailPlaceholder')}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            leftAddon={<Mail className="h-4 w-4" />}
            autoComplete="email"
            disabled={isBusy}
            required
          />

          <Input
            id="register-phone"
            type="tel"
            label={t('auth.phoneLabel')}
            placeholder={t('auth.phonePlaceholder')}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            leftAddon={<Phone className="h-4 w-4" />}
            autoComplete="tel"
            disabled={isBusy}
            required
          />

          <div className="flex flex-col gap-2">
            <Input
              id="register-password"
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
                    showPassword
                      ? t('auth.hidePassword')
                      : t('auth.showPassword')
                  }
                  className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              }
              autoComplete="new-password"
              disabled={isBusy}
              required
            />

            {password.length > 0 && (
              <div className="flex flex-col gap-1.5 pt-0.5">
                <div className="flex items-center justify-between text-[length:var(--text-xs)]">
                  <span className="text-[var(--text-muted)]">
                    {t('auth.passwordStrengthLabel')}
                  </span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {strengthLabel}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 h-1.5">
                  {[1, 2, 3].map((step) => (
                    <div
                      key={step}
                      className={`rounded-full transition-colors ${
                        strength.score >= step
                          ? strengthToneClass
                          : 'bg-[var(--border-subtle)]'
                      }`}
                    />
                  ))}
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  <span
                    className={`inline-flex items-center gap-1 ${
                      strength.hasMinLength ? 'text-[var(--status-success)]' : ''
                    }`}
                  >
                    <Check className="h-3 w-3" aria-hidden="true" />
                    {t('auth.ruleMinChars')}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 ${
                      strength.hasLetter ? 'text-[var(--status-success)]' : ''
                    }`}
                  >
                    <Check className="h-3 w-3" aria-hidden="true" />
                    {t('auth.ruleLetter')}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 ${
                      strength.hasDigit ? 'text-[var(--status-success)]' : ''
                    }`}
                  >
                    <Check className="h-3 w-3" aria-hidden="true" />
                    {t('auth.ruleDigit')}
                  </span>
                </div>
              </div>
            )}
          </div>

          <Input
            id="register-confirm-password"
            type={showConfirm ? 'text' : 'password'}
            label={t('auth.confirmPasswordLabel')}
            placeholder={t('auth.confirmPasswordPlaceholder')}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            leftAddon={<Lock className="h-4 w-4" />}
            rightAddon={
              <button
                type="button"
                onClick={() => setShowConfirm((prev) => !prev)}
                aria-label={
                  showConfirm
                    ? t('auth.hidePassword')
                    : t('auth.showPassword')
                }
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
              >
                {showConfirm ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            }
            autoComplete="new-password"
            disabled={isBusy}
            required
          />

          <Input
            id="register-referral"
            label={t('auth.referralCodeOptionalLabel')}
            placeholder={t('auth.referralCodeOptionalPlaceholder')}
            value={referralCode}
            onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
            leftAddon={<KeyRound className="h-4 w-4" />}
            disabled={isBusy}
          />

          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            loading={isSubmitting}
            disabled={isBusy}
          >
            {isSubmitting ? t('auth.creatingAccount') : t('auth.registerCta')}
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
          onClick={handleGoogleRegister}
          loading={isGoogleSubmitting}
          disabled={isBusy}
          leftIcon={
            <svg
              className="block h-4 w-4 shrink-0"
              viewBox="0 0 48 48"
              aria-hidden="true"
            >
              <path
                fill="#EA4335"
                d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
              />
              <path
                fill="#FBBC05"
                d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
              />
            </svg>
          }
        >
          {t('auth.quickGoogleRegister')}
        </Button>

        <p className="text-center text-[length:var(--text-xs)] leading-relaxed text-[var(--text-muted)]">
          {t('publicLegal.legalConsentPrefix')}{' '}
          <button
            type="button"
            onClick={() => setLegalSlug('kvkk-aydinlatma')}
            className="font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
          >
            {t('publicLegal.kvkkLinkLabel')}
          </button>{' '}
          {t('publicLegal.legalConsentMiddle')}{' '}
          <button
            type="button"
            onClick={() => setLegalSlug('kullanim-kosullari')}
            className="font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
          >
            {t('publicLegal.termsLinkLabel')}
          </button>{' '}
          {t('publicLegal.legalConsentSuffix')}
        </p>

        <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[length:var(--text-sm)] text-[var(--text-secondary)]">
          <span>{t('auth.hasAccountPrompt')} </span>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            disabled={isBusy}
            className="font-semibold text-[var(--accent-primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] rounded cursor-pointer"
          >
            {t('auth.loginLinkCta')}
          </button>
          <span className="text-[var(--text-muted)]" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            onClick={() => onNavigate('/kurumsal-basvuru')}
            disabled={isBusy}
            className="font-medium text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] rounded cursor-pointer"
          >
            {t('auth.b2bLeadLinkCta')}
          </button>
        </div>
      </div>

      <WhatsAppOtpModal
        open={otpModalOpen}
        phone={verifiedPhone || phone}
        purpose={`${selectedRole}_registration`}
        allowDefer
        onClose={() => setOtpModalOpen(false)}
        onVerified={async (res) => {
          setOtpModalOpen(false);
          await finalizeEmailAccount({
            otpProofToken: res.otpProofToken,
            phoneVerificationDeferred: false,
            phoneToSave: res.normalizedPhone,
          });
        }}
        onDeferred={async () => {
          setOtpModalOpen(false);
          await finalizeEmailAccount({
            otpProofToken: null,
            phoneVerificationDeferred: true,
            phoneToSave: verifiedPhone || phone,
          });
        }}
      />

      <LegalDocumentModal
        slug={legalSlug}
        onClose={() => setLegalSlug(null)}
      />
    </AuthShellLayout>
  );
}
