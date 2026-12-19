// FILE: src/pages/auth/OnboardingRoleFieldsSection.tsx
import { ShieldAlert } from 'lucide-react';
import { Badge, Input, Select, Switch } from '@/components/ui';
import type { SelfOnboardingRoleId } from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface OnboardingRoleFieldsSectionProps {
  selectedRole: SelfOnboardingRoleId;
  gradeOptions: ReadonlyArray<{ value: string; label: string }>;
  trackOptions: ReadonlyArray<{ value: string; label: string }>;
  requiresTrackSelection: boolean;
  resolvedCurriculumVersionLabel: string | null;
  examLevelOptions: ReadonlyArray<{ id: string; label: string }>;
  gradeId: string;
  onGradeIdChange: (value: string) => void;
  trackId: string;
  onTrackIdChange: (value: string) => void;
  targetExamLevelIds: readonly string[];
  onToggleExamLevel: (levelId: string) => void;
  targetUniversity: string;
  onTargetUniversityChange: (value: string) => void;
  headline: string;
  onHeadlineChange: (value: string) => void;
  deliveryOnline: boolean;
  onToggleOnline: () => void;
  deliveryInPerson: boolean;
  onToggleInPerson: () => void;
  isDiscoverable: boolean;
  onDiscoverableChange: (checked: boolean) => void;
  disabled: boolean;
}

export function OnboardingRoleFieldsSection({
  selectedRole,
  gradeOptions,
  trackOptions,
  requiresTrackSelection,
  resolvedCurriculumVersionLabel,
  examLevelOptions,
  gradeId,
  onGradeIdChange,
  trackId,
  onTrackIdChange,
  targetExamLevelIds,
  onToggleExamLevel,
  targetUniversity,
  onTargetUniversityChange,
  headline,
  onHeadlineChange,
  deliveryOnline,
  onToggleOnline,
  deliveryInPerson,
  onToggleInPerson,
  isDiscoverable,
  onDiscoverableChange,
  disabled,
}: OnboardingRoleFieldsSectionProps) {
  const { t } = useI18nStore();

  if (selectedRole === 'student') {
    return (
      <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
            {t('onboarding.studentSectionTitle')}
          </h2>
          {resolvedCurriculumVersionLabel && (
            <Badge tone="info" size="sm">
              {resolvedCurriculumVersionLabel}
            </Badge>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Select
            id="onboarding-grade"
            label={t('onboarding.gradeLabel')}
            placeholder={t('onboarding.selectPlaceholder')}
            value={gradeId}
            onChange={(e) => onGradeIdChange(e.target.value)}
            options={gradeOptions}
            disabled={disabled}
          />
          {requiresTrackSelection ? (
            <Select
              id="onboarding-track"
              label={t('onboarding.branchLabel')}
              placeholder={t('onboarding.selectPlaceholder')}
              value={trackId}
              onChange={(e) => onTrackIdChange(e.target.value)}
              options={trackOptions}
              disabled={disabled || trackOptions.length === 0}
            />
          ) : (
            <div className="flex flex-col justify-end gap-1.5">
              <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                {t('onboarding.branchLabel')}
              </span>
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-[length:var(--text-sm)] text-[var(--text-secondary)]">
                {trackOptions[0]?.label ?? t('taxonomyAdmin.trackAutoGeneral')}
              </div>
            </div>
          )}
          <Input
            id="onboarding-target-uni"
            label={t('onboarding.targetUniversityLabel')}
            placeholder={t('onboarding.targetUniversityPlaceholder')}
            value={targetUniversity}
            onChange={(e) => onTargetUniversityChange(e.target.value)}
            disabled={disabled}
          />
        </div>

        {examLevelOptions.length > 0 && (
          <div className="flex flex-col gap-2">
            <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)]">
              {t('taxonomyAdmin.targetExamLevelsLabel')}
            </span>
            <div className="flex flex-wrap gap-2">
              {examLevelOptions.map((lvl) => {
                const active = targetExamLevelIds.includes(lvl.id);
                return (
                  <button
                    key={lvl.id}
                    type="button"
                    disabled={disabled}
                    aria-pressed={active}
                    onClick={() => onToggleExamLevel(lvl.id)}
                    className={`rounded-[var(--radius-md)] border px-3 py-1.5 text-[length:var(--text-xs)] font-medium transition-colors ${
                      active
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
      </div>
    );
  }

  if (selectedRole === 'coach' || selectedRole === 'private_tutor') {
    return (
      <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 sm:p-5 flex flex-col gap-4">
        <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
          {t('onboarding.providerSectionTitle')}
        </h2>

        <Input
          id="onboarding-headline"
          label={t('onboarding.headlineLabel')}
          placeholder={t('onboarding.headlinePlaceholder')}
          value={headline}
          onChange={(e) => onHeadlineChange(e.target.value)}
          disabled={disabled}
        />

        <div className="flex flex-col gap-2">
          <span className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
            {t('onboarding.deliveryModesLabel')}
          </span>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={onToggleOnline}
              disabled={disabled}
              aria-pressed={deliveryOnline}
              className={`px-3.5 py-2 rounded-[var(--radius-md)] border text-[length:var(--text-sm)] font-medium transition-colors ${
                deliveryOnline
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
              }`}
            >
              {t('onboarding.deliveryOnline')}
            </button>
            <button
              type="button"
              onClick={onToggleInPerson}
              disabled={disabled}
              aria-pressed={deliveryInPerson}
              className={`px-3.5 py-2 rounded-[var(--radius-md)] border text-[length:var(--text-sm)] font-medium transition-colors ${
                deliveryInPerson
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
              }`}
            >
              {t('onboarding.deliveryInPerson')}
            </button>
          </div>
        </div>

        <Switch
          checked={isDiscoverable}
          onChange={onDiscoverableChange}
          label={t('onboarding.discoverableLabel')}
          description={t('onboarding.discoverableDesc')}
          disabled={disabled}
        />

        <div className="rounded-[var(--radius-md)] border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] px-3.5 py-2.5 flex items-start gap-2.5 text-[length:var(--text-xs)] text-[var(--text-primary)]">
          <ShieldAlert
            className="h-4 w-4 text-[var(--status-warning)] shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <span>{t('onboarding.verificationNotice')}</span>
        </div>
      </div>
    );
  }

  return null;
}
