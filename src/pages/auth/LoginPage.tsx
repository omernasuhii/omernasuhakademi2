// FILE: src/pages/auth/LoginPage.tsx
import { useState, type FormEvent } from 'react';
import { AlertCircle, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { SeoHead } from '@/components/seo/SeoHead';
import { Button, Input } from '@/components/ui';
import {
  checkGoogleUserRegisteredOrSignOut,
  mapFirebaseAuthErrorToKey,
  signInWithEmailPassword,
  signInWithGoogleMinimal,
} from '@/lib/services/auth-onboarding.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { AuthShellLayout } from './AuthShellLayout';
import { ForgotPasswordModal } from './ForgotPasswordModal';

export interface LoginPageProps {
  onNavigate: (path: string) => void;
}

export function LoginPage({ onNavigate }: LoginPageProps) {
  const { t } = useI18nStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showRegisterShortcut, setShowRegisterShortcut] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);

  const isBusy = isSubmitting || isGoogleSubmitting;

  const handleEmailLogin = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMsg(t('authErrors.invalid_email'));
      setShowRegisterShortcut(false);
      return;
    }
    if (!password) {
      setErrorMsg(t('authErrors.password_required'));
      setShowRegisterShortcut(false);
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    setShowRegisterShortcut(false);
    try {
      await signInWithEmailPassword(trimmedEmail, password);
    } catch (err) {
      setErrorMsg(t(mapFirebaseAuthErrorToKey(err)));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    setIsGoogleSubmitting(true);
    setErrorMsg(null);
    setShowRegisterShortcut(false);
    try {
      const cred = await signInWithGoogleMinimal();
      const isRegistered = await checkGoogleUserRegisteredOrSignOut(
        cred.user.uid
      );
      if (!isRegistered) {
        setErrorMsg(t('authErrors.google_account_not_registered'));
        setShowRegisterShortcut(true);
      }
    } catch (err) {
      setErrorMsg(t(mapFirebaseAuthErrorToKey(err)));
    } finally {
      setIsGoogleSubmitting(false);
    }
  };

  return (
    <AuthShellLayout>
      <SeoHead
        title="Giriş Yap | FocusON Akademi"
        description="FocusON Akademi eğitim, koçluk ve kurum yönetim platformuna güvenle giriş yapın."
        pathname="/giris"
        robotsOverride="noindex, follow"
      />
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-[length:var(--text-2xl)] font-bold tracking-tight text-[var(--text-primary)]">
            {t('auth.loginTitle')}
          </h2>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed">
            {t('auth.loginEmailSubtitle')}
          </p>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-[var(--radius-md)] border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] px-3.5 py-3 flex flex-col gap-2.5 text-[length:var(--text-sm)] text-[var(--status-danger)]"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle
                className="h-4 w-4 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>{errorMsg}</span>
            </div>
            {showRegisterShortcut && (
              <div className="flex flex-wrap items-center gap-2 pl-6">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onNavigate('/kayit')}
                >
                  {t('auth.registerLinkCta')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onNavigate('/egitimci-kayit')}
                >
                  {t('auth.educatorRegisterLinkCta')}
                </Button>
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleEmailLogin} className="flex flex-col gap-4" noValidate>
          <Input
            id="login-email"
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

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="login-password"
                className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]"
              >
                {t('auth.passwordLabel')}
              </label>
              <button
                type="button"
                onClick={() => setForgotOpen(true)}
                disabled={isBusy}
                className="text-[length:var(--text-xs)] font-medium text-[var(--accent-primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] rounded cursor-pointer"
              >
                {t('auth.forgotPasswordLink')}
              </button>
            </div>

            <Input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              placeholder={t('auth.passwordPlaceholder')}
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
              autoComplete="current-password"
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
            {isSubmitting ? t('auth.signingIn') : t('auth.loginTitle')}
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
          onClick={handleGoogleLogin}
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
          {t('auth.continueWithGoogle')}
        </Button>

        <p className="text-center text-[length:var(--text-xs)] text-[var(--text-muted)] leading-relaxed">
          {t('auth.parentLoginHint')}
        </p>

        <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-[length:var(--text-sm)] text-[var(--text-secondary)]">
          <span>{t('auth.noAccountPrompt')}</span>
          <button
            type="button"
            onClick={() => onNavigate('/kayit')}
            disabled={isBusy}
            className="font-semibold text-[var(--accent-primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] rounded cursor-pointer"
          >
            {t('auth.registerLinkCta')}
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onNavigate('/egitimci-kayit')}
            disabled={isBusy}
            className="font-semibold text-[var(--accent-primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] rounded cursor-pointer"
          >
            {t('auth.educatorRegisterLinkCta')}
          </button>
        </div>

        <div className="pt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[length:var(--text-xs)] text-[var(--text-muted)]">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            disabled={isBusy}
            className="hover:text-[var(--accent-primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] rounded cursor-pointer"
          >
            {t('publicLegal.backToHome')}
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onNavigate('/kurumsal-basvuru')}
            disabled={isBusy}
            className="hover:text-[var(--accent-primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] rounded cursor-pointer"
          >
            {t('publicIntake.navB2bLink')}
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onNavigate('/kariyer')}
            disabled={isBusy}
            className="hover:text-[var(--accent-primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] rounded cursor-pointer"
          >
            {t('publicIntake.navCareerLink')}
          </button>
          <span aria-hidden="true">·</span>
          <a
            href="/yasal/kvkk-aydinlatma"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-[var(--accent-primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] rounded"
          >
            {t('publicLegal.kvkkLinkLabel')}
          </a>
        </div>
      </div>

      <ForgotPasswordModal
        open={forgotOpen}
        initialEmail={email}
        onClose={() => setForgotOpen(false)}
      />
    </AuthShellLayout>
  );
}
