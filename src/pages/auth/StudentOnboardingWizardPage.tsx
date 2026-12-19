// FILE: src/pages/auth/StudentOnboardingWizardPage.tsx
import { useMemo, useState } from 'react';
import { LogOut } from 'lucide-react';
import { SeoHead } from '@/components/seo/SeoHead';
import { Button } from '@/components/ui';
import {
  signOutAndClearStores,
  splitDisplayName,
} from '@/lib/services/auth-onboarding.service';
import { readStudentWizardDraft } from '@/lib/services/fallback-auth-registration.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { AuthShellLayout } from './AuthShellLayout';
import { StudentStep1Info } from './StudentStep1Info';
import { StudentStep2Parent } from './StudentStep2Parent';
import { StudentStep3TaxonomyCode } from './StudentStep3TaxonomyCode';

export interface StudentOnboardingWizardPageProps {
  initialStepHint?: 1 | 2 | 3;
  onComplete: (defaultRoute: string) => void;
}

export function StudentOnboardingWizardPage({
  initialStepHint = 1,
  onComplete,
}: StudentOnboardingWizardPageProps) {
  const { t } = useI18nStore();
  const authState = useAuthStore();
  const fbUser = authState.firebaseUser;
  const uid = fbUser?.uid ?? '';
  const profile = authState.profile;

  const draft = useMemo(() => readStudentWizardDraft(uid), [uid]);
  const splitName = useMemo(
    () => splitDisplayName(fbUser?.displayName),
    [fbUser?.displayName]
  );

  const hasPasswordProvider = Boolean(
    fbUser?.providerData?.some((p) => p.providerId === 'password')
  );

  const computedInitialStep = useMemo<1 | 2 | 3>(() => {
    if (draft?.step === 2 || draft?.step === 3) return draft.step;
    if (profile?.onboardingStep === 3) return 3;
    if (profile?.onboardingStep === 2) return 2;
    if (hasPasswordProvider && (profile?.phone || draft?.phone)) return 2;
    return initialStepHint;
  }, [draft, profile?.onboardingStep, profile?.phone, hasPasswordProvider, initialStepHint]);

  const [step, setStep] = useState<1 | 2 | 3>(computedInitialStep);
  const [studentMeta, setStudentMeta] = useState({
    firstName: profile?.firstName || draft?.firstName || splitName.firstName,
    lastName: profile?.lastName || draft?.lastName || splitName.lastName,
    phone: profile?.phone || draft?.phone || '',
  });
  const [isSigningOut, setIsSigningOut] = useState(false);

  const handleSignOut = async () => {
    setIsSigningOut(true);
    try {
      await signOutAndClearStores();
    } finally {
      setIsSigningOut(false);
    }
  };

  const stepLabels = [
    '1. Öğrenci Bilgileri',
    '2. Veli Hesabı',
    '3. Akademik & Bağlantı',
  ];

  return (
    <AuthShellLayout>
      <SeoHead
        title="Öğrenci Kayıt Tamamlama | FocusON Akademi"
        description="Öğrenci profili, veli bağlantısı ve akademik hedef kurulumu."
        pathname="/kayit-tamamla"
        robotsOverride="noindex, nofollow"
      />
      <div className="flex flex-col gap-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <span className="text-[length:var(--text-xs)] font-semibold text-[var(--accent-primary)]">
              {t('onboarding.stepProgress', { current: step, total: 3 })}
            </span>
            <h2 className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)]">
              {t('wizard.title')}
            </h2>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleSignOut}
            loading={isSigningOut}
            leftIcon={<LogOut className="h-3.5 w-3.5" />}
          >
            {t('auth.signOut')}
          </Button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {stepLabels.map((label, idx) => {
            const stepNum = (idx + 1) as 1 | 2 | 3;
            const active = step === stepNum;
            const completed = step > stepNum;
            return (
              <div
                key={label}
                className={`rounded-[var(--radius-md)] border px-2.5 py-2 text-[length:var(--text-xs)] font-medium transition-colors ${
                  active
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                    : completed
                      ? 'border-[var(--status-success)]/40 bg-[var(--status-success-soft)] text-[var(--status-success)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                }`}
              >
                {label}
              </div>
            );
          })}
        </div>

        {step === 1 && (
          <StudentStep1Info
            uid={uid}
            email={fbUser?.email || profile?.email || ''}
            initialFirstName={studentMeta.firstName}
            initialLastName={studentMeta.lastName}
            initialPhone={studentMeta.phone}
            hasPasswordProvider={hasPasswordProvider}
            onNext={(updated) => {
              setStudentMeta(updated);
              setStep(2);
            }}
          />
        )}

        {step === 2 && (
          <StudentStep2Parent
            studentEmail={fbUser?.email || profile?.email || ''}
            canGoBack={!hasPasswordProvider || !studentMeta.phone}
            onBack={() => setStep(1)}
            onNext={() => setStep(3)}
          />
        )}

        {step === 3 && (
          <StudentStep3TaxonomyCode
            onBack={() => setStep(2)}
            onCompleted={onComplete}
          />
        )}
      </div>
    </AuthShellLayout>
  );
}
