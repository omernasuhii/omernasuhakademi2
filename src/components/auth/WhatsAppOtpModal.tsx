// FILE: src/components/auth/WhatsAppOtpModal.tsx
import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { Button, Input, Modal, toast } from '@/components/ui';
import {
  callDeferPhoneVerification,
  callSendWhatsAppOtp,
  callVerifyWhatsAppOtp,
  type VerifyWhatsAppOtpResult,
} from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface WhatsAppOtpModalProps {
  open: boolean;
  phone: string;
  purpose?: string;
  allowDefer?: boolean;
  initialChallengeId?: string | null;
  initialSandboxCode?: string | null;
  onClose: () => void;
  onVerified: (result: VerifyWhatsAppOtpResult) => void | Promise<void>;
  onDeferred?: () => void | Promise<void>;
}

export function WhatsAppOtpModal({
  open,
  phone,
  purpose = 'registration',
  allowDefer = true,
  initialChallengeId = null,
  initialSandboxCode = null,
  onClose,
  onVerified,
  onDeferred,
}: WhatsAppOtpModalProps) {
  const { t } = useI18nStore();
  const [challengeId, setChallengeId] = useState<string | null>(
    initialChallengeId
  );
  const [sandboxCode, setSandboxCode] = useState<string | null>(
    initialSandboxCode
  );
  const [normalizedPhone, setNormalizedPhone] = useState(phone);
  const [code, setCode] = useState('');
  const [cooldownSec, setCooldownSec] = useState(0);
  const [isSending, setIsSending] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isDeferring, setIsDeferring] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isBusy = isSending || isVerifying || isDeferring;

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setCode('');
    setNormalizedPhone(phone);
    if (initialChallengeId) {
      setChallengeId(initialChallengeId);
      setSandboxCode(initialSandboxCode);
      setCooldownSec(60);
      return;
    }

    let cancelled = false;
    setIsSending(true);
    void callSendWhatsAppOtp({ phone, purpose })
      .then((res) => {
        if (cancelled) return;
        setChallengeId(res.challengeId);
        setNormalizedPhone(res.normalizedPhone);
        setSandboxCode(res.sandboxPreviewCode);
        setCooldownSec(60);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(
          err instanceof Error ? err.message : t('authErrors.unknown')
        );
      })
      .finally(() => {
        if (!cancelled) setIsSending(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, phone, purpose, initialChallengeId, initialSandboxCode, t]);

  useEffect(() => {
    if (!open || cooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSec((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, cooldownSec]);

  const handleResend = async () => {
    if (cooldownSec > 0 || isBusy) return;
    setIsSending(true);
    setErrorMsg(null);
    try {
      const res = await callSendWhatsAppOtp({ phone: normalizedPhone, purpose });
      setChallengeId(res.challengeId);
      setNormalizedPhone(res.normalizedPhone);
      setSandboxCode(res.sandboxPreviewCode);
      setCooldownSec(60);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('authErrors.unknown'));
    } finally {
      setIsSending(false);
    }
  };

  const handleVerify = async (e: FormEvent) => {
    e.preventDefault();
    if (!challengeId) {
      setErrorMsg(t('authErrors.unknown'));
      return;
    }
    const cleanCode = code.replace(/\D/g, '').slice(0, 6);
    if (cleanCode.length !== 6) {
      setErrorMsg('Lütfen 6 haneli doğrulama kodunu eksiksiz giriniz.');
      return;
    }

    setIsVerifying(true);
    setErrorMsg(null);
    try {
      const result = await callVerifyWhatsAppOtp({
        challengeId,
        code: cleanCode,
      });
      toast.success(t('otp.verifiedSuccessToast'));
      await onVerified(result);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('authErrors.unknown'));
    } finally {
      setIsVerifying(false);
    }
  };

  const handleDefer = async () => {
    if (!allowDefer || isBusy) return;
    setIsDeferring(true);
    setErrorMsg(null);
    try {
      await callDeferPhoneVerification({ reason: purpose });
      if (onDeferred) {
        await onDeferred();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('authErrors.unknown'));
    } finally {
      setIsDeferring(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!isBusy) onClose();
      }}
      title={t('otp.modalTitle')}
      description={t('otp.modalDesc', { phone: normalizedPhone })}
      size="sm"
      closeOnBackdrop={!isBusy}
    >
      <div className="flex flex-col gap-4">
        <div className="rounded-[var(--radius-md)] border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] px-3.5 py-2.5 flex items-center gap-2.5 text-[length:var(--text-xs)] text-[var(--text-primary)]">
          <MessageSquare
            className="h-4 w-4 text-[var(--status-success)] shrink-0"
            aria-hidden="true"
          />
          <span>{normalizedPhone}</span>
        </div>

        {sandboxCode && (
          <div className="rounded-[var(--radius-md)] border border-[var(--accent-primary)]/30 bg-[var(--accent-primary-soft)] px-3.5 py-2.5 flex items-center justify-between gap-2 text-[length:var(--text-xs)] text-[var(--text-primary)]">
            <span className="font-medium">
              {t('otp.sandboxHint', { code: sandboxCode })}
            </span>
            <button
              type="button"
              onClick={() => setCode(sandboxCode)}
              className="font-semibold text-[var(--accent-primary)] hover:underline shrink-0 cursor-pointer"
            >
              Doldur
            </button>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="rounded-[var(--radius-md)] border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] px-3.5 py-2.5 flex items-start gap-2 text-[length:var(--text-xs)] text-[var(--status-danger)]"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleVerify} className="flex flex-col gap-4" noValidate>
          <Input
            id="whatsapp-otp-code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            label={t('otp.codeLabel')}
            placeholder={t('otp.codePlaceholder')}
            value={code}
            onChange={(e) =>
              setCode(e.target.value.replace(/\D/g, '').slice(0, 6))
            }
            leftAddon={<ShieldCheck className="h-4 w-4" />}
            disabled={isBusy}
            className="tracking-[0.3em] font-mono font-bold text-center"
            required
          />

          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            loading={isVerifying}
            disabled={isBusy || code.replace(/\D/g, '').length !== 6}
            leftIcon={<CheckCircle2 className="h-4 w-4" />}
          >
            {isVerifying ? t('otp.verifying') : t('otp.verifyCta')}
          </Button>
        </form>

        <div className="flex flex-col gap-2 pt-1 border-t border-[var(--border-subtle)]">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            fullWidth
            onClick={handleResend}
            loading={isSending}
            disabled={isBusy || cooldownSec > 0}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          >
            {cooldownSec > 0
              ? t('otp.resendWait', { seconds: cooldownSec })
              : t('otp.resendCta')}
          </Button>

          {allowDefer && onDeferred && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              fullWidth
              onClick={handleDefer}
              loading={isDeferring}
              disabled={isBusy}
            >
              {t('otp.deferCta')}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
