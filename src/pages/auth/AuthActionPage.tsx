// FILE: src/pages/auth/AuthActionPage.tsx
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  applyActionCode,
  confirmPasswordReset,
  verifyPasswordResetCode,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  MailCheck,
} from 'lucide-react';
import { SeoHead } from '@/components/seo/SeoHead';
import { Button, Input, SkeletonLoader, toast } from '@/components/ui';
import { auth } from '@/lib/infra/firebase';
import {
  evaluatePasswordStrength,
  mapFirebaseAuthErrorToKey,
} from '@/lib/services/auth-onboarding.service';
import { errorService } from '@/lib/services/error.service';
import { authStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { AuthShellLayout } from './AuthShellLayout';

export interface AuthActionPageProps {
  search: string;
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
}

type ActionViewState = 'loading' | 'reset_form' | 'success' | 'error';

export function AuthActionPage({ search, onNavigate }: AuthActionPageProps) {
  const { t } = useI18nStore();

  const params = useMemo(() => {
    const clean = search.startsWith('?') ? search.slice(1) : search;
    return new URLSearchParams(clean);
  }, [search]);

  const mode = params.get('mode') ?? '';
  const oobCode = params.get('oobCode') ?? '';

  const [viewState, setViewState] = useState<ActionViewState>('loading');
  const [accountEmail, setAccountEmail] = useState<string>('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string>('');

  const strength = useMemo(
    () => evaluatePasswordStrength(newPassword),
    [newPassword]
  );

  useEffect(() => {
    let cancelled = false;

    async function runInitialAction() {
      if (!mode || !oobCode) {
        setErrorMessage(t('authAction.invalidLinkError'));
        setViewState('error');
        return;
      }

      setViewState('loading');
      setErrorMessage(null);

      try {
        if (mode === 'verifyEmail') {
          await applyActionCode(auth, oobCode);
          if (auth.currentUser) {
            await auth.currentUser.reload();
            await authStore.reloadProfile();
          }
          if (!cancelled) {
            setSuccessMessage(t('authAction.emailVerifiedSuccess'));
            setViewState('success');
          }
          return;
        }

        if (mode === 'resetPassword') {
          const email = await verifyPasswordResetCode(auth, oobCode);
          if (!cancelled) {
            setAccountEmail(email);
            setViewState('reset_form');
          }
          return;
        }

        if (!cancelled) {
          setErrorMessage(t('authAction.unsupportedModeError'));
          setViewState('error');
        }
      } catch (err) {
        errorService.capture(err, {
          source: 'client',
          operation: 'AuthActionPage.runInitialAction',
          routePath: '/auth-action',
          severity: 'warning',
        });
        if (!cancelled) {
          setErrorMessage(t('authAction.expiredOrUsedLinkError'));
          setViewState('error');
        }
      }
    }

    void runInitialAction();
    return () => {
      cancelled = true;
    };
  }, [mode, oobCode, t]);

  const handlePasswordResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!strength.isValid) {
      setErrorMessage(t('authErrors.weak_password'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage(t('authErrors.passwords_mismatch'));
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      await confirmPasswordReset(auth, oobCode, newPassword);
      const msg = t('authAction.passwordResetSuccess');
      setSuccessMessage(msg);
      setViewState('success');
      toast.success(msg);
    } catch (err) {
      errorService.capture(err, {
        source: 'client',
        operation: 'AuthActionPage.handlePasswordResetSubmit',
        routePath: '/auth-action',
        severity: 'warning',
      });
      const key = mapFirebaseAuthErrorToKey(err);
      setErrorMessage(
        key !== 'authErrors.unknown'
          ? t(key)
          : t('authAction.expiredOrUsedLinkError')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthShellLayout>
      <SeoHead
        title={`${t('authAction.pageTitle')} | FocusON Akademi`}
        description={t('authAction.pageSubtitle')}
        pathname="/auth-action"
        noIndex
      />

      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[length:var(--text-2xl)] font-bold tracking-tight text-[var(--text-primary)]">
            {mode === 'verifyEmail'
              ? t('authAction.verifyEmailHeading')
              : mode === 'resetPassword'
                ? t('authAction.resetPasswordHeading')
                : t('authAction.pageTitle')}
          </h1>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed">
            {accountEmail
              ? t('authAction.resetForAccountSubtitle', { email: accountEmail })
              : t('authAction.pageSubtitle')}
          </p>
        </div>

        {viewState === 'loading' && (
          <div className="py-4">
            <SkeletonLoader variant="card" count={1} />
          </div>
        )}

        {viewState === 'error' && (
          <div className="flex flex-col gap-4">
            <div
              role="alert"
              className="rounded-[var(--radius-md)] border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] px-4 py-3.5 flex items-start gap-3 text-[length:var(--text-sm)] text-[var(--status-danger)]"
            >
              <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMessage ?? t('authAction.invalidLinkError')}</span>
            </div>

            <Button
              type="button"
              variant="primary"
              size="lg"
              fullWidth
              leftIcon={<ArrowLeft className="h-4 w-4" />}
              onClick={() => onNavigate('/', { replace: true })}
            >
              {t('authAction.backToLoginCta')}
            </Button>
          </div>
        )}

        {viewState === 'success' && (
          <div className="flex flex-col gap-4">
            <div className="rounded-[var(--radius-lg)] border border-[var(--status-success)]/35 bg-[var(--status-success-soft)] px-4 py-4 flex items-start gap-3">
              {mode === 'verifyEmail' ? (
                <MailCheck
                  className="h-5 w-5 text-[var(--status-success)] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
              ) : (
                <CheckCircle2
                  className="h-5 w-5 text-[var(--status-success)] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
              )}
              <p className="text-[length:var(--text-sm)] text-[var(--text-primary)] leading-relaxed">
                {successMessage}
              </p>
            </div>

            <Button
              type="button"
              variant="primary"
              size="lg"
              fullWidth
              onClick={() => onNavigate('/', { replace: true })}
            >
              {t('authAction.continueToAppCta')}
            </Button>
          </div>
        )}

        {viewState === 'reset_form' && (
          <form
            onSubmit={handlePasswordResetSubmit}
            className="flex flex-col gap-4"
            noValidate
          >
            {errorMessage && (
              <div
                role="alert"
                className="rounded-[var(--radius-md)] border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] px-3.5 py-3 flex items-start gap-2.5 text-[length:var(--text-sm)] text-[var(--status-danger)]"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="flex flex-col gap-2">
              <Input
                id="reset-new-password"
                type={showPassword ? 'text' : 'password'}
                label={t('authAction.newPasswordLabel')}
                placeholder={t('auth.passwordCreatePlaceholder')}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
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
                disabled={isSubmitting}
                required
              />

              {newPassword.length > 0 && (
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
              )}
            </div>

            <Input
              id="reset-confirm-password"
              type={showPassword ? 'text' : 'password'}
              label={t('auth.confirmPasswordLabel')}
              placeholder={t('auth.confirmPasswordPlaceholder')}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              leftAddon={<Lock className="h-4 w-4" />}
              autoComplete="new-password"
              disabled={isSubmitting}
              required
            />

            <Button
              type="submit"
              variant="primary"
              size="lg"
              fullWidth
              loading={isSubmitting}
              disabled={isSubmitting}
            >
              {isSubmitting
                ? t('authAction.savingPasswordCta')
                : t('authAction.savePasswordCta')}
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              fullWidth
              disabled={isSubmitting}
              onClick={() => onNavigate('/', { replace: true })}
            >
              {t('authAction.backToLoginCta')}
            </Button>
          </form>
        )}
      </div>
    </AuthShellLayout>
  );
}
