// FILE: src/pages/auth/ForgotPasswordModal.tsx
import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Mail } from 'lucide-react';
import { Button, Input, Modal, toast } from '@/components/ui';
import {
  mapFirebaseAuthErrorToKey,
  sendPasswordReset,
} from '@/lib/services/auth-onboarding.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface ForgotPasswordModalProps {
  open: boolean;
  initialEmail?: string;
  onClose: () => void;
}

export function ForgotPasswordModal({
  open,
  initialEmail = '',
  onClose,
}: ForgotPasswordModalProps) {
  const { t } = useI18nStore();
  const [email, setEmail] = useState(initialEmail);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (open) {
      setEmail(initialEmail);
      setErrorMsg(null);
      setSent(false);
    }
  }, [open, initialEmail]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = email.trim();
    if (!cleaned || !cleaned.includes('@')) {
      setErrorMsg(t('authErrors.invalid_email'));
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      await sendPasswordReset(cleaned);
      setSent(true);
      toast.success(t('auth.resetEmailSentToast'));
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code ?? '').toLowerCase()
          : '';
      // Hesap varlığını sızdırmamak için user-not-found durumunda da nötr başarı mesajı gösterilir
      if (code === 'auth/user-not-found') {
        setSent(true);
        toast.success(t('auth.resetEmailSentToast'));
      } else {
        setErrorMsg(t(mapFirebaseAuthErrorToKey(err)));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('auth.forgotPasswordTitle')}
      description={t('auth.forgotPasswordSubtitle')}
      size="sm"
    >
      {sent ? (
        <div className="flex flex-col gap-4 py-2">
          <div className="rounded-[var(--radius-md)] border border-[var(--status-success)]/30 bg-[var(--status-success-soft)] p-4 flex items-start gap-3">
            <CheckCircle2
              className="h-5 w-5 text-[var(--status-success)] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <p className="text-[length:var(--text-sm)] text-[var(--text-primary)] leading-relaxed">
              {t('auth.resetEmailSentInfo')}
            </p>
          </div>

          <div className="flex justify-end">
            <Button variant="primary" size="md" onClick={onClose}>
              {t('common.close')}
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <Input
            id="forgot-password-email"
            type="email"
            label={t('auth.emailLabel')}
            placeholder={t('auth.emailPlaceholder')}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            leftAddon={<Mail className="h-4 w-4" />}
            error={errorMsg ?? undefined}
            autoComplete="email"
            required
          />

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              size="md"
              onClick={onClose}
              disabled={isSubmitting}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              loading={isSubmitting}
              disabled={isSubmitting}
            >
              {t('auth.sendResetLinkCta')}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
