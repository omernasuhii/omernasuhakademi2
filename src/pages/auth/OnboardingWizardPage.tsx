// FILE: src/pages/auth/OnboardingWizardPage.tsx
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  LogOut,
  Phone,
  User,
} from 'lucide-react';
import { Button, CitySelect, Input, toast } from '@/components/ui';
import {
  completeOnboardingAndHydrate,
  getCapturedReferral,
  loadActiveCurriculumLevelsForOnboarding,
  mapFirebaseAuthErrorToKey,
  signOutAndClearStores,
  splitDisplayName,
} from '@/lib/services/auth-onboarding.service';
import type {
  CompleteUserOnboardingInput,
  SelfOnboardingRoleId,
} from '@/lib/services/functions-client.service';
import type { LegalDocumentSlug } from '@/lib/config/legal-documents';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useTaxonomyStore } from '@/lib/stores/taxonomyStore';
import type { CurriculumLevelDoc } from '@/lib/types/schema';
import { resolveStudentAcademicScope } from '@/lib/utils/taxonomy-resolver';
import { AuthShellLayout } from './AuthShellLayout';
import { LegalDocumentModal } from './LegalDocumentModal';
import { OnboardingRoleFieldsSection } from './OnboardingRoleFieldsSection';
import { OnboardingStepRole } from './OnboardingStepRole';

export interface OnboardingWizardPageProps {
  onComplete: (defaultRoute: string) => void;
}

export function OnboardingWizardPage({
  onComplete,
}: OnboardingWizardPageProps) {
  const { t } = useI18nStore();
  const authState = useAuthStore();
  const {
    taxonomy,
    activeGradeLevels,
    activeTracks,
    activeCurriculumVersions,
  } = useTaxonomyStore();
  const initialNames = useMemo(
    () => splitDisplayName(authState.firebaseUser?.displayName),
    [authState.firebaseUser?.displayName]
  );

  const [step, setStep] = useState<1 | 2>(1);
  const [selectedRole, setSelectedRole] = useState<SelfOnboardingRoleId>('student');
  const [firstName, setFirstName] = useState(initialNames.firstName);
  const [lastName, setLastName] = useState(initialNames.lastName);
  const [city, setCity] = useState('Aksaray');
  const [district, setDistrict] = useState('');
  const [phone, setPhone] = useState('');
  const [referredByCode, setReferredByCode] = useState(
    () => getCapturedReferral() ?? ''
  );
  const [legalSlug, setLegalSlug] = useState<LegalDocumentSlug | null>(null);

  const [levels, setLevels] = useState<CurriculumLevelDoc[]>([]);
  const [gradeId, setGradeId] = useState('');
  const [trackId, setTrackId] = useState('');
  const [targetExamLevelIds, setTargetExamLevelIds] = useState<string[]>([]);
  const [targetUniversity, setTargetUniversity] = useState('');

  const [headline, setHeadline] = useState('');
  const [deliveryOnline, setDeliveryOnline] = useState(true);
  const [deliveryInPerson, setDeliveryInPerson] = useState(true);
  const [isDiscoverable, setIsDiscoverable] = useState(true);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isProviderRole =
    selectedRole === 'coach' || selectedRole === 'private_tutor';

  useEffect(() => {
    if (step !== 2 || selectedRole !== 'student' || levels.length > 0) {
      return;
    }
    let cancelled = false;
    void loadActiveCurriculumLevelsForOnboarding().then((items) => {
      if (!cancelled) {
        setLevels(items);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [step, selectedRole, levels.length]);

  const resolvedScope = useMemo(
    () =>
      resolveStudentAcademicScope(taxonomy, levels, [], [], {
        gradeId: gradeId || null,
        trackId: trackId || null,
        targetExamLevelIds,
      }),
    [gradeId, trackId, targetExamLevelIds, taxonomy, levels]
  );

  const gradeOptions = useMemo(
    () => activeGradeLevels.map((g) => ({ value: g.id, label: g.label })),
    [activeGradeLevels]
  );

  const trackOptions = useMemo(
    () =>
      (resolvedScope.allowedTracks.length > 0
        ? resolvedScope.allowedTracks
        : activeTracks
      ).map((tr) => ({
        value: tr.id,
        label: tr.shortLabel && tr.shortLabel !== tr.label
          ? `${tr.label} (${tr.shortLabel})`
          : tr.label,
      })),
    [resolvedScope.allowedTracks, activeTracks]
  );

  const examLevelOptions = useMemo(() => {
    if (levels.length > 0) {
      return levels.map((lvl) => ({
        id: lvl.id,
        label: lvl.shortName ? `${lvl.shortName} — ${lvl.name}` : lvl.name,
      }));
    }
    const defaultIds = resolvedScope.gradeLevel?.defaultExamLevelIds ?? [];
    return defaultIds.map((id) => ({ id, label: id.toUpperCase() }));
  }, [levels, resolvedScope.gradeLevel]);

  const resolvedCurriculumVersionLabel = useMemo(() => {
    const versionObj = activeCurriculumVersions.find(
      (v) => v.code === resolvedScope.curriculumVersion
    );
    return versionObj?.label ?? null;
  }, [activeCurriculumVersions, resolvedScope.curriculumVersion]);

  const handleGradeChange = (nextGradeId: string) => {
    setGradeId(nextGradeId);
    const matchedGrade = activeGradeLevels.find((g) => g.id === nextGradeId);
    if (!matchedGrade) {
      setTrackId('');
      setTargetExamLevelIds([]);
      return;
    }
    if (!matchedGrade.requiresTrackSelection) {
      setTrackId(matchedGrade.allowedTrackIds[0] ?? 'genel');
    } else if (
      !matchedGrade.allowedTrackIds.includes(trackId)
    ) {
      setTrackId(matchedGrade.allowedTrackIds[0] ?? '');
    }
    setTargetExamLevelIds([...matchedGrade.defaultExamLevelIds]);
  };

  const handleToggleExamLevel = (levelId: string) => {
    setTargetExamLevelIds((prev) =>
      prev.includes(levelId)
        ? prev.filter((id) => id !== levelId)
        : [...prev, levelId]
    );
  };

  const handleSignOut = async () => {
    setIsSigningOut(true);
    try {
      await signOutAndClearStores();
    } finally {
      setIsSigningOut(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanFirst = firstName.trim();
    const cleanLast = lastName.trim();
    const cleanCity = city.trim() || 'Aksaray';

    if (cleanFirst.length < 2 || cleanLast.length < 2) {
      setErrorMsg(t('onboarding.nameValidationError'));
      return;
    }

    const deliveryModes: Array<'online' | 'in_person'> = [];
    if (deliveryOnline) deliveryModes.push('online');
    if (deliveryInPerson) deliveryModes.push('in_person');
    if (isProviderRole && deliveryModes.length === 0) {
      setErrorMsg(t('onboarding.deliveryModeRequiredError'));
      return;
    }

    const selectedTrack =
      activeTracks.find((tr) => tr.id === trackId) ?? resolvedScope.selectedTrack;

    const payload: CompleteUserOnboardingInput = {
      selectedRole,
      firstName: cleanFirst,
      lastName: cleanLast,
      city: cleanCity,
      district: district.trim() || null,
      phone: phone.trim() || null,
      referredByCode: referredByCode.trim().toUpperCase() || null,
      ...(selectedRole === 'student'
        ? {
            gradeId: gradeId || null,
            trackId: selectedTrack?.id ?? (trackId || null),
            branchCode: selectedTrack?.code ?? null,
            curriculumVersion: resolvedScope.curriculumVersion || null,
            targetExamLevelIds,
            targetUniversity: targetUniversity.trim() || null,
          }
        : {}),
      ...(isProviderRole
        ? {
            headline: headline.trim() || null,
            deliveryModes,
            isDiscoverable,
          }
        : {}),
    };

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const result = await completeOnboardingAndHydrate(payload);
      toast.success(t('onboarding.completedToast'));
      onComplete(result.defaultRoute);
    } catch (err) {
      const fallbackMessage =
        err instanceof Error && err.message
          ? err.message
          : t(mapFirebaseAuthErrorToKey(err));
      setErrorMsg(fallbackMessage);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthShellLayout
      wide
      headerAction={
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleSignOut}
          loading={isSigningOut}
          disabled={isSubmitting || isSigningOut}
          leftIcon={<LogOut className="h-4 w-4" />}
        >
          {t('onboarding.switchAccountCta')}
        </Button>
      }
    >
      <div className="rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-lg)] p-6 sm:p-8 flex flex-col gap-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-3">
            <span className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
              {t('onboarding.stepProgress', { current: step, total: 2 })}
            </span>
            {authState.firebaseUser?.email && (
              <span className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate max-w-[220px]">
                {authState.firebaseUser.email}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-44" aria-hidden="true">
            <div className="h-1.5 flex-1 rounded-full bg-[var(--accent-primary)]" />
            <div
              className={`h-1.5 flex-1 rounded-full transition-colors ${
                step === 2
                  ? 'bg-[var(--accent-primary)]'
                  : 'bg-[var(--border-subtle)]'
              }`}
            />
          </div>
        </div>

        {step === 1 ? (
          <OnboardingStepRole
            selectedRole={selectedRole}
            isSuperAdminClaim={authState.claims.isSuperAdmin}
            onSelectRole={setSelectedRole}
            onContinue={() => {
              setErrorMsg(null);
              setStep(2);
            }}
          />
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-6" noValidate>
            <div className="flex flex-col gap-1.5">
              <h1 className="text-[length:var(--text-2xl)] font-bold tracking-tight text-[var(--text-primary)]">
                {t('onboarding.step2Title')}
              </h1>
              <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
                {t('onboarding.step2Subtitle')}
              </p>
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                id="onboarding-first-name"
                label={t('onboarding.firstNameLabel')}
                placeholder={t('onboarding.firstNamePlaceholder')}
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                leftAddon={<User className="h-4 w-4" />}
                disabled={isSubmitting}
                required
              />
              <Input
                id="onboarding-last-name"
                label={t('onboarding.lastNameLabel')}
                placeholder={t('onboarding.lastNamePlaceholder')}
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                leftAddon={<User className="h-4 w-4" />}
                disabled={isSubmitting}
                required
              />
              <CitySelect
                id="onboarding-city"
                label={t('onboarding.cityLabel')}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                disabled={isSubmitting}
                required
              />
              <Input
                id="onboarding-district"
                label={t('onboarding.districtLabel')}
                placeholder={t('onboarding.districtPlaceholder')}
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                disabled={isSubmitting}
              />
              <Input
                id="onboarding-phone"
                type="tel"
                label={t('onboarding.phoneLabel')}
                placeholder="05XX XXX XX XX"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                leftAddon={<Phone className="h-4 w-4" />}
                disabled={isSubmitting}
              />
              <Input
                id="onboarding-referral"
                label={t('onboarding.referralCodeLabel')}
                placeholder="FOC-XXXXXX"
                value={referredByCode}
                onChange={(e) => setReferredByCode(e.target.value.toUpperCase())}
                disabled={isSubmitting}
              />
            </div>

            <OnboardingRoleFieldsSection
              selectedRole={selectedRole}
              gradeOptions={gradeOptions}
              trackOptions={trackOptions}
              requiresTrackSelection={
                resolvedScope.gradeLevel?.requiresTrackSelection ?? true
              }
              resolvedCurriculumVersionLabel={resolvedCurriculumVersionLabel}
              examLevelOptions={examLevelOptions}
              gradeId={gradeId}
              onGradeIdChange={handleGradeChange}
              trackId={trackId}
              onTrackIdChange={setTrackId}
              targetExamLevelIds={targetExamLevelIds}
              onToggleExamLevel={handleToggleExamLevel}
              targetUniversity={targetUniversity}
              onTargetUniversityChange={setTargetUniversity}
              headline={headline}
              onHeadlineChange={setHeadline}
              deliveryOnline={deliveryOnline}
              onToggleOnline={() => setDeliveryOnline((prev) => !prev)}
              deliveryInPerson={deliveryInPerson}
              onToggleInPerson={() => setDeliveryInPerson((prev) => !prev)}
              isDiscoverable={isDiscoverable}
              onDiscoverableChange={setIsDiscoverable}
              disabled={isSubmitting}
            />

            <p className="text-[length:var(--text-xs)] leading-relaxed text-[var(--text-muted)]">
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

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 pt-4 border-t border-[var(--border-subtle)]">
              <Button
                type="button"
                variant="ghost"
                size="lg"
                onClick={() => setStep(1)}
                disabled={isSubmitting}
                leftIcon={<ArrowLeft className="h-4 w-4" />}
              >
                {t('common.back')}
              </Button>

              <Button
                type="submit"
                variant="primary"
                size="lg"
                loading={isSubmitting}
                disabled={isSubmitting}
                leftIcon={<CheckCircle2 className="h-4 w-4" />}
              >
                {isSubmitting
                  ? t('onboarding.completingCta')
                  : t('onboarding.completeCta')}
              </Button>
            </div>
          </form>
        )}
      </div>

      <LegalDocumentModal
        slug={legalSlug}
        onClose={() => setLegalSlug(null)}
      />
    </AuthShellLayout>
  );
}
