// FILE: src/pages/auth/StudentStep3TaxonomyCode.tsx
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  GraduationCap,
  KeyRound,
} from 'lucide-react';
import { Badge, Button, CitySelect, Input, Select, toast } from '@/components/ui';
import { loadActiveCurriculumLevelsForOnboarding } from '@/lib/services/auth-onboarding.service';
import { callCompleteStudentStep3Onboarding } from '@/lib/services/functions-client.service';
import { authStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useTaxonomyStore } from '@/lib/stores/taxonomyStore';
import type { CurriculumLevelDoc } from '@/lib/types/schema';
import { classifyConnectionCode } from '@/lib/utils/access-gate-rules';
import { resolveStudentAcademicScope } from '@/lib/utils/taxonomy-resolver';

export interface StudentStep3TaxonomyCodeProps {
  onBack: () => void;
  onCompleted: (defaultRoute: string) => void;
}

export function StudentStep3TaxonomyCode({
  onBack,
  onCompleted,
}: StudentStep3TaxonomyCodeProps) {
  const { t } = useI18nStore();
  const {
    taxonomy,
    activeGradeLevels,
    activeTracks,
    activeCurriculumVersions,
  } = useTaxonomyStore();

  const [levels, setLevels] = useState<CurriculumLevelDoc[]>([]);
  const [gradeId, setGradeId] = useState('');
  const [trackId, setTrackId] = useState('');
  const [targetExamLevelIds, setTargetExamLevelIds] = useState<string[]>([]);
  const [city, setCity] = useState('Aksaray');
  const [district, setDistrict] = useState('');
  const [targetUniversity, setTargetUniversity] = useState('');
  const [connectionCode, setConnectionCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadActiveCurriculumLevelsForOnboarding().then((items) => {
      if (!cancelled) setLevels(items);
    });
    return () => {
      cancelled = true;
    };
  }, []);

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
        label:
          tr.shortLabel && tr.shortLabel !== tr.label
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
    return (resolvedScope.gradeLevel?.defaultExamLevelIds ?? []).map((id) => ({
      id,
      label: id.toUpperCase(),
    }));
  }, [levels, resolvedScope.gradeLevel]);

  const versionLabel = useMemo(() => {
    const matched = activeCurriculumVersions.find(
      (v) => v.code === resolvedScope.curriculumVersion
    );
    return matched?.label ?? null;
  }, [activeCurriculumVersions, resolvedScope.curriculumVersion]);

  const parsedCode = useMemo(
    () => classifyConnectionCode(connectionCode),
    [connectionCode]
  );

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
    } else if (!matchedGrade.allowedTrackIds.includes(trackId)) {
      setTrackId(matchedGrade.allowedTrackIds[0] ?? '');
    }
    setTargetExamLevelIds([...matchedGrade.defaultExamLevelIds]);
  };

  const toggleExamLevel = (levelId: string) => {
    setTargetExamLevelIds((prev) =>
      prev.includes(levelId)
        ? prev.filter((id) => id !== levelId)
        : [...prev, levelId]
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!gradeId) {
      setErrorMsg('Lütfen sınıf / kademe seviyenizi seçiniz.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const effectiveTrackId =
        trackId ||
        resolvedScope.selectedTrack?.id ||
        resolvedScope.gradeLevel?.allowedTrackIds[0] ||
        null;

      const result = await callCompleteStudentStep3Onboarding({
        gradeId,
        trackId: effectiveTrackId,
        branchCode:
          resolvedScope.selectedTrack?.shortLabel ??
          resolvedScope.selectedTrack?.id?.toUpperCase() ??
          null,
        curriculumVersion: resolvedScope.curriculumVersion,
        targetExamLevelIds,
        targetUniversity: targetUniversity.trim() || null,
        city: city.trim() || 'Aksaray',
        district: district.trim() || null,
        connectionCode: connectionCode.trim() || null,
      });

      await authStore.reloadProfile();
      if (result.connection.connected && result.connection.targetName) {
        toast.success(`Bağlantı kuruldu: ${result.connection.targetName}`);
      } else {
        toast.success('Öğrenci kurulumunuz tamamlandı!');
      }
      onCompleted(result.defaultRoute || '/ogrenci/ozet');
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
          {t('wizard.step3Title')}
        </h3>
        <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          {t('wizard.step3Subtitle')}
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

      <Select
        id="wiz-step3-grade"
        label={t('onboarding.gradeLabel')}
        placeholder={t('onboarding.selectOptionPlaceholder')}
        options={gradeOptions}
        value={gradeId}
        onChange={(e) => handleGradeChange(e.target.value)}
        disabled={isSubmitting}
        required
      />

      {resolvedScope.gradeLevel?.requiresTrackSelection &&
        trackOptions.length > 0 && (
          <Select
            id="wiz-step3-track"
            label={t('onboarding.trackLabel')}
            placeholder={t('onboarding.selectOptionPlaceholder')}
            options={trackOptions}
            value={trackId}
            onChange={(e) => setTrackId(e.target.value)}
            disabled={isSubmitting}
          />
        )}

      {versionLabel && (
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          Aktif Müfredat: <strong className="text-[var(--text-primary)]">{versionLabel}</strong>
        </div>
      )}

      {examLevelOptions.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-primary)]">
            {t('taxonomyAdmin.targetExamLevelsLabel')}
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {examLevelOptions.map((lvl) => {
              const selected = targetExamLevelIds.includes(lvl.id);
              return (
                <button
                  key={lvl.id}
                  type="button"
                  onClick={() => toggleExamLevel(lvl.id)}
                  disabled={isSubmitting}
                  className={`px-3 py-2 rounded-[var(--radius-md)] border text-left text-[length:var(--text-xs)] font-medium transition-colors cursor-pointer ${
                    selected
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {lvl.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <CitySelect
          id="wiz-step3-city"
          label={t('onboarding.cityLabel')}
          value={city}
          onChange={(e) => setCity(e.target.value)}
          disabled={isSubmitting}
          required
        />
        <Input
          id="wiz-step3-district"
          label={t('onboarding.districtLabel')}
          value={district}
          onChange={(e) => setDistrict(e.target.value)}
          disabled={isSubmitting}
        />
      </div>

      <Input
        id="wiz-step3-university"
        label={t('onboarding.targetUniversityLabel')}
        placeholder="Örn: İTÜ Bilgisayar Mühendisliği"
        value={targetUniversity}
        onChange={(e) => setTargetUniversity(e.target.value)}
        leftAddon={<GraduationCap className="h-4 w-4" />}
        disabled={isSubmitting}
      />

      <div className="flex flex-col gap-1.5">
        <Input
          id="wiz-step3-connection-code"
          label={t('wizard.connectionCodeLabel')}
          placeholder={t('wizard.connectionCodePlaceholder')}
          hint={t('wizard.connectionCodeHint')}
          value={connectionCode}
          onChange={(e) => setConnectionCode(e.target.value.toUpperCase())}
          leftAddon={<KeyRound className="h-4 w-4" />}
          disabled={isSubmitting}
        />
        {connectionCode.trim().length > 0 && (
          <div className="flex items-center gap-2">
            <Badge
              tone={parsedCode.isValidFormat ? 'info' : 'warning'}
              size="sm"
            >
              {parsedCode.kind === 'focus'
                ? 'FocusON Bağımsız Öğrenci'
                : parsedCode.kind === 'coach'
                  ? 'Koç Bağlantı Kodu'
                  : parsedCode.kind === 'tutor'
                    ? 'Özel Ders Hocası Kodu'
                    : parsedCode.kind === 'organization' ||
                        parsedCode.kind === 'class'
                      ? 'Kurum / Sınıf Kodu'
                      : 'Kod Doğrulanacak'}
            </Badge>
          </div>
        )}
      </div>

      <div className="flex items-center gap-3 pt-1">
        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={onBack}
          disabled={isSubmitting}
        >
          {t('common.back')}
        </Button>
        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          loading={isSubmitting}
          disabled={isSubmitting}
          leftIcon={<CheckCircle2 className="h-4 w-4" />}
        >
          {t('wizard.completeWizardCta')}
        </Button>
      </div>
    </form>
  );
}
