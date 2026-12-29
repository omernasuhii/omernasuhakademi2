// FILE: src/pages/auth/VerifyWhatsAppLinkPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  MessageSquare,
  RefreshCw,
} from 'lucide-react';
import { SeoHead } from '@/components/seo/SeoHead';
import { Button, SkeletonLoader, toast } from '@/components/ui';
import { errorService } from '@/lib/services/error.service';
import { callVerifyWhatsAppOtp } from '@/lib/services/functions-client.service';
import { authStore, useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { AuthShellLayout } from './AuthShellLayout';

export interface VerifyWhatsAppLinkPageProps {
  search: string;
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
}

type VerifyLinkState = 'loading' | 'success' | 'error' | 'invalid';

export function VerifyWhatsAppLinkPage({
  search,
  onNavigate,
}: VerifyWhatsAppLinkPageProps) {
  const { t } = useI18nStore();
  const authState = useAuthStore();

  const parsed = useMemo(() => {
    const clean = search.startsWith('?') ? search.slice(1) : search;
    const sp = new URLSearchParams(clean);
    const challengeId = (
      sp.get('ch') ??
      sp.get('challengeId') ??
      sp.get('t') ??
      ''
    ).trim();
    const uid = (sp.get('u') ?? sp.get('uid') ?? '').trim();
    const code = (sp.get('c') ?? sp.get('code') ?? '').trim();
    return { challengeId, uid, code };
  }, [search]);

  const [state, setState] = useState<VerifyLinkState>('loading');
  const [verifiedPhone, setVerifiedPhone] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);

  const runVerification = useCallback(async () => {
    if ((!parsed.challengeId && !parsed.uid) || !/^[0-9]{6}$/.test(parsed.code)) {
      setState('invalid');
      setErrorMsg(t('whatsappLink.invalidParamsError'));
      return;
    }

    setState('loading');
    setErrorMsg(null);
    setIsRetrying(true);
    try {
      const result = await callVerifyWhatsAppOtp({
        ...(parsed.challengeId ? { challengeId: parsed.challengeId } : {}),
        ...(parsed.uid ? { uid: parsed.uid } : {}),
        code: parsed.code,
      });

      if (result.verified) {
        setVerifiedPhone(result.normalizedPhone);
        if (authState.firebaseUser) {
          await authStore.reloadProfile();
        }
        setState('success');
        toast.success(t('whatsappLink.verifiedToast'));
      } else {
        setState('error');
        setErrorMsg(t('whatsappLink.failedError'));
      }
    } catch (err) {
      errorService.capture(err, {
        source: 'client',
        operation: 'VerifyWhatsAppLinkPage.runVerification',
        routePath: '/v',
        severity: 'warning',
      });
      setState('error');
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : t('whatsappLink.failedError')
      );
    } finally {
      setIsRetrying(false);
    }
  }, [authState.firebaseUser, parsed.challengeId, parsed.code, parsed.uid, t]);

  useEffect(() => {
    void runVerification();
  }, [runVerification]);

  return (
    <AuthShellLayout>
      <SeoHead
        title={`${t('whatsappLink.pageTitle')} | FocusON Akademi`}
        description={t('whatsappLink.pageSubtitle')}
        pathname="/v"
        noIndex
      />

      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-[var(--radius-lg)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
            <MessageSquare className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-0.5">
            <h1 className="text-[length:var(--text-xl)] font-bold tracking-tight text-[var(--text-primary)]">
              {t('whatsappLink.pageTitle')}
            </h1>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              {t('whatsappLink.pageSubtitle')}
            </p>
          </div>
        </div>

        {state === 'loading' && (
          <div className="py-3">
            <SkeletonLoader variant="card" count={1} />
          </div>
        )}

        {state === 'success' && (
          <div className="flex flex-col gap-4">
            <div className="rounded-[var(--radius-lg)] border border-[var(--status-success)]/35 bg-[var(--status-success-soft)] p-4 flex items-start gap-3">
              <CheckCircle2
                className="h-5 w-5 text-[var(--status-success)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="flex flex-col gap-1">
                <span className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                  {t('whatsappLink.successHeading')}
                </span>
                <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] leading-relaxed">
                  {verifiedPhone
                    ? t('whatsappLink.successWithPhoneDesc', {
                        phone: verifiedPhone,
                      })
                    : t('whatsappLink.successDesc')}
                </p>
              </div>
            </div>

            <Button
              type="button"
              variant="primary"
              size="lg"
              fullWidth
              rightIcon={<ArrowRight className="h-4 w-4" />}
              onClick={() => onNavigate('/', { replace: true })}
            >
              {authState.firebaseUser
                ? t('whatsappLink.continueToPanelCta')
                : t('whatsappLink.goToLoginCta')}
            </Button>
          </div>
        )}

        {(state === 'error' || state === 'invalid') && (
          <div className="flex flex-col gap-4">
            <div
              role="alert"
              className="rounded-[var(--radius-md)] border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] p-4 flex items-start gap-3 text-[length:var(--text-sm)] text-[var(--status-danger)]"
            >
              <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMsg ?? t('whatsappLink.failedError')}</span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              {state === 'error' && (
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  fullWidth
                  loading={isRetrying}
                  disabled={isRetrying}
                  leftIcon={<RefreshCw className="h-4 w-4" />}
                  onClick={() => void runVerification()}
                >
                  {t('common.retry')}
                </Button>
              )}
              <Button
                type="button"
                variant="primary"
                size="md"
                fullWidth
                onClick={() => onNavigate('/', { replace: true })}
              >
                {t('whatsappLink.goToLoginCta')}
              </Button>
            </div>
          </div>
        )}
      </div>
    </AuthShellLayout>
  );
}
