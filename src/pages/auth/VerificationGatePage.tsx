// FILE: src/pages/auth/VerificationGatePage.tsx
import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  LogOut,
  MessageSquare,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import { WhatsAppOtpModal } from '@/components/auth/WhatsAppOtpModal';
import { SeoHead } from '@/components/seo/SeoHead';
import { Button, Input, toast } from '@/components/ui';
import { signOutAndClearStores } from '@/lib/services/auth-onboarding.service';
import {
  callDeferPhoneVerification,
  callSendWhatsAppOtp,
} from '@/lib/services/functions-client.service';
import { authStore, useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { getDefaultRouteForProfile } from '@/lib/utils/access-gate-rules';
import { AuthShellLayout } from './AuthShellLayout';

export interface VerificationGatePageProps {
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
}

export function VerificationGatePage({
  onNavigate,
}: VerificationGatePageProps) {
  const { t } = useI18nStore();
  const authState = useAuthStore();
  const [phone, setPhone] = useState(authState.profile?.phone ?? '');
  const [otpModalOpen, setOtpModalOpen] = useState(false);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [sandboxCode, setSandboxCode] = useState<string | null>(null);
  const [normalizedPhone, setNormalizedPhone] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isDeferring, setIsDeferring] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isBusy = isSending || isDeferring || isSigningOut;
  const targetRoute = getDefaultRouteForProfile(authState.profile);

  const handleSendOtp = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = phone.trim();
    if (cleaned.length < 10) {
      setErrorMsg(t('authErrors.invalid_phone'));
      return;
    }

    setIsSending(true);
    setErrorMsg(null);
    try {
      const res = await callSendWhatsAppOtp({
        phone: cleaned,
        purpose: 'post_login_verification',
      });
      setChallengeId(res.challengeId);
      setNormalizedPhone(res.normalizedPhone);
      setSandboxCode(res.sandboxPreviewCode);
      setOtpModalOpen(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('authErrors.unknown'));
    } finally {
      setIsSending(false);
    }
  };

  const handleDefer = async () => {
    setIsDeferring(true);
    setErrorMsg(null);
    try {
      await callDeferPhoneVerification({ reason: 'verification_gate' });
      await authStore.reloadProfile();
      onNavigate(targetRoute, { replace: true });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('authErrors.unknown'));
    } finally {
      setIsDeferring(false);
    }
  };

  const handleSignOut = async () => {
    setIsSigningOut(true);
    try {
      await signOutAndClearStores();
      onNavigate('/giris', { replace: true });
    } finally {
      setIsSigningOut(false);
    }
  };

  return (
    <AuthShellLayout>
      <SeoHead
        title="Telefon Doğrulaması | FocusON Akademi"
        description="WhatsApp 6 haneli telefon doğrulaması."
        pathname="/dogrulama"
        robotsOverride="noindex, nofollow"
      />
      <div className="flex flex-col gap-5">
        <div className="flex items-start gap-3">
          <div className="h-11 w-11 shrink-0 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-1">
            <h2 className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)]">
              {t('verificationGate.title')}
            </h2>
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed">
              {t('verificationGate.subtitle')}
            </p>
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

        <form onSubmit={handleSendOtp} className="flex flex-col gap-4" noValidate>
          <Input
            id="verify-gate-phone"
            type="tel"
            label={t('verificationGate.phoneInputLabel')}
            placeholder={t('auth.phonePlaceholder')}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            leftAddon={<Phone className="h-4 w-4" />}
            disabled={isBusy}
            required
          />

          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            loading={isSending}
            disabled={isBusy}
            leftIcon={<MessageSquare className="h-4 w-4" />}
          >
            {t('verificationGate.sendCodeCta')}
          </Button>
        </form>

        <Button
          type="button"
          variant="outline"
          size="md"
          fullWidth
          onClick={handleDefer}
          loading={isDeferring}
          disabled={isBusy}
        >
          {t('verificationGate.deferCta')}
        </Button>

        <div className="pt-2 border-t border-[var(--border-subtle)] flex justify-center">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleSignOut}
            loading={isSigningOut}
            disabled={isBusy}
            leftIcon={<LogOut className="h-3.5 w-3.5" />}
          >
            {t('verificationGate.backToLoginCta')}
          </Button>
        </div>
      </div>

      <WhatsAppOtpModal
        open={otpModalOpen}
        phone={normalizedPhone || phone}
        purpose="post_login_verification"
        allowDefer
        initialChallengeId={challengeId}
        initialSandboxCode={sandboxCode}
        onClose={() => setOtpModalOpen(false)}
        onVerified={async () => {
          setOtpModalOpen(false);
          await authStore.reloadProfile();
          toast.success(t('otp.verifiedSuccessToast'));
          onNavigate(targetRoute, { replace: true });
        }}
        onDeferred={async () => {
          setOtpModalOpen(false);
          await authStore.reloadProfile();
          onNavigate(targetRoute, { replace: true });
        }}
      />
    </AuthShellLayout>
  );
}
