// FILE: src/pages/auth/StudentStep2Parent.tsx
import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Phone,
  UserCheck,
  Users,
} from 'lucide-react';
import { Button, Input, Select, toast } from '@/components/ui';
import { callCompleteStudentStep2Parent } from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { FamilyRelationType } from '@/lib/types/constants';

export interface StudentStep2ParentProps {
  studentEmail: string;
  canGoBack: boolean;
  onBack: () => void;
  onNext: () => void;
}

export function StudentStep2Parent({
  studentEmail,
  canGoBack,
  onBack,
  onNext,
}: StudentStep2ParentProps) {
  const { t } = useI18nStore();
  const [relationType, setRelationType] =
    useState<FamilyRelationType>('mother');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanFirst = firstName.trim();
    const cleanLast = lastName.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanFirst.length < 2 || cleanLast.length < 2) {
      setErrorMsg(t('authErrors.name_required'));
      return;
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg(t('authErrors.invalid_email'));
      return;
    }
    if (cleanEmail === studentEmail.trim().toLowerCase()) {
      setErrorMsg('Veli e-posta adresi öğrencinin e-posta adresiyle aynı olamaz.');
      return;
    }
    if (password.length < 6) {
      setErrorMsg(t('authErrors.weak_password'));
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const result = await callCompleteStudentStep2Parent({
        relationType,
        firstName: cleanFirst,
        lastName: cleanLast,
        email: cleanEmail,
        phone: phone.trim() || null,
        password,
      });
      toast.success(
        result.isExistingParent
          ? 'Mevcut veli hesabınız oturumunuz bozulmadan bağlandı.'
          : 'Veli hesabınız otomatik oluşturuldu ve eşleştirildi.'
      );
      onNext();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('authErrors.unknown'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-1">
        <h3 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
          {t('wizard.step2Title')}
        </h3>
        <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] leading-relaxed">
          {t('wizard.step2Subtitle')}
        </p>
      </div>

      <div className="rounded-[var(--radius-md)] border border-[var(--accent-primary)]/25 bg-[var(--accent-primary-soft)] px-3.5 py-2.5 flex items-start gap-2.5 text-[length:var(--text-xs)] text-[var(--text-primary)]">
        <Users
          className="h-4 w-4 text-[var(--accent-primary)] shrink-0 mt-0.5"
          aria-hidden="true"
        />
        <span>{t('wizard.parentPasswordHint')}</span>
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

      <Select
        id="wiz-parent-relation"
        label={t('wizard.relationLabel')}
        value={relationType}
        onChange={(e) =>
          setRelationType(e.target.value as FamilyRelationType)
        }
        options={[
          { value: 'mother', label: t('wizard.relationMother') },
          { value: 'father', label: t('wizard.relationFather') },
          { value: 'guardian', label: t('wizard.relationGuardian') },
        ]}
        disabled={isSubmitting}
        required
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <Input
          id="wiz-parent-first"
          label={t('wizard.parentFirstNameLabel')}
          value={firstName}
          onChange={(e) => setFirstName(e.target.value)}
          leftAddon={<UserCheck className="h-4 w-4" />}
          disabled={isSubmitting}
          required
        />
        <Input
          id="wiz-parent-last"
          label={t('wizard.parentLastNameLabel')}
          value={lastName}
          onChange={(e) => setLastName(e.target.value)}
          leftAddon={<UserCheck className="h-4 w-4" />}
          disabled={isSubmitting}
          required
        />
      </div>

      <Input
        id="wiz-parent-email"
        type="email"
        label={t('wizard.parentEmailLabel')}
        placeholder="veli@eposta.com"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        leftAddon={<Mail className="h-4 w-4" />}
        disabled={isSubmitting}
        required
      />

      <Input
        id="wiz-parent-phone"
        type="tel"
        label={t('wizard.parentPhoneLabel')}
        placeholder={t('auth.phonePlaceholder')}
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        leftAddon={<Phone className="h-4 w-4" />}
        disabled={isSubmitting}
      />

      <Input
        id="wiz-parent-password"
        type={showPassword ? 'text' : 'password'}
        label={t('wizard.parentPasswordLabel')}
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
        disabled={isSubmitting}
        required
      />

      <div className="flex items-center gap-3 pt-1">
        {canGoBack && (
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={onBack}
            disabled={isSubmitting}
          >
            {t('common.back')}
          </Button>
        )}
        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          loading={isSubmitting}
          disabled={isSubmitting}
        >
          {t('wizard.step2SubmitCta')}
        </Button>
      </div>
    </form>
  );
}
