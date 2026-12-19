// FILE: src/pages/auth/StudentStep1Info.tsx
import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Phone,
  User,
} from 'lucide-react';
import { Button, Input } from '@/components/ui';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { auth, db } from '@/lib/infra/firebase';
import {
  readStudentWizardDraft,
  writeStudentWizardDraft,
} from '@/lib/services/fallback-auth-registration.service';
import { callLinkGoogleStudentPassword } from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface StudentStep1InfoProps {
  uid: string;
  email: string;
  initialFirstName: string;
  initialLastName: string;
  initialPhone: string;
  hasPasswordProvider: boolean;
  onNext: (updated: {
    firstName: string;
    lastName: string;
    phone: string;
  }) => void;
}

export function StudentStep1Info({
  uid,
  email,
  initialFirstName,
  initialLastName,
  initialPhone,
  hasPasswordProvider,
  onNext,
}: StudentStep1InfoProps) {
  const { t } = useI18nStore();
  const [firstName, setFirstName] = useState(initialFirstName);
  const [lastName, setLastName] = useState(initialLastName);
  const [phone, setPhone] = useState(initialPhone);
  const [optionalPassword, setOptionalPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanFirst = firstName.trim();
    const cleanLast = lastName.trim();
    const cleanPhone = phone.trim();

    if (cleanFirst.length < 2 || cleanLast.length < 2) {
      setErrorMsg(t('authErrors.name_required'));
      return;
    }
    if (cleanPhone && cleanPhone.replace(/\D/g, '').length < 10) {
      setErrorMsg(t('authErrors.invalid_phone'));
      return;
    }
    if (optionalPassword && optionalPassword.length < 6) {
      setErrorMsg(t('authErrors.weak_password'));
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      if (optionalPassword && !hasPasswordProvider) {
        await callLinkGoogleStudentPassword({ password: optionalPassword });
      }

      const existingDraft = readStudentWizardDraft(uid);
      writeStudentWizardDraft(uid, {
        firstName: cleanFirst,
        lastName: cleanLast,
        phone: cleanPhone || null,
        referredByCode: existingDraft?.referredByCode ?? null,
        phoneVerified: existingDraft?.phoneVerified ?? false,
        phoneVerificationDeferred:
          existingDraft?.phoneVerificationDeferred ?? false,
        step: 2,
      });

      if (auth.currentUser) {
        await updateDoc(doc(db, 'users', uid), {
          firstName: cleanFirst,
          lastName: cleanLast,
          phone: cleanPhone || null,
          onboardingStep: 2,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }

      onNext({
        firstName: cleanFirst,
        lastName: cleanLast,
        phone: cleanPhone,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : t('authErrors.unknown')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-1">
        <h3 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
          {t('wizard.step1Title')}
        </h3>
        <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          {t('wizard.step1Subtitle')}
        </p>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-[var(--radius-md)] border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] px-3.5 py-2.5 flex items-start gap-2 text-[length:var(--text-xs)] text-[var(--status-danger)]"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <Input
          id="wiz-step1-first"
          label={t('auth.firstNameLabel')}
          value={firstName}
          onChange={(e) => setFirstName(e.target.value)}
          leftAddon={<User className="h-4 w-4" />}
          disabled={isSubmitting}
          required
        />
        <Input
          id="wiz-step1-last"
          label={t('auth.lastNameLabel')}
          value={lastName}
          onChange={(e) => setLastName(e.target.value)}
          leftAddon={<User className="h-4 w-4" />}
          disabled={isSubmitting}
          required
        />
      </div>

      <Input
        id="wiz-step1-email"
        type="email"
        label={t('auth.emailLabel')}
        value={email}
        hint={t('wizard.googleEmailLockedHint')}
        leftAddon={<Mail className="h-4 w-4" />}
        disabled
        readOnly
      />

      <Input
        id="wiz-step1-phone"
        type="tel"
        label={t('auth.phoneLabel')}
        placeholder={t('auth.phonePlaceholder')}
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        leftAddon={<Phone className="h-4 w-4" />}
        disabled={isSubmitting}
      />

      {!hasPasswordProvider && (
        <Input
          id="wiz-step1-password"
          type={showPassword ? 'text' : 'password'}
          label={t('wizard.optionalPasswordLabel')}
          hint={t('wizard.optionalPasswordHint')}
          placeholder={t('auth.passwordCreatePlaceholder')}
          value={optionalPassword}
          onChange={(e) => setOptionalPassword(e.target.value)}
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
          disabled={isSubmitting}
        />
      )}

      <Button
        type="submit"
        variant="primary"
        size="lg"
        fullWidth
        loading={isSubmitting}
        disabled={isSubmitting}
      >
        {t('common.next')}
      </Button>
    </form>
  );
}
