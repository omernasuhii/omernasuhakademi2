// FILE: src/pages/auth/OnboardingStepRole.tsx
import {
  ArrowRight,
  BookOpen,
  Building2,
  Check,
  Compass,
  GraduationCap,
  HeartHandshake,
  Library,
  PenTool,
  ShieldCheck,
  Sparkles,
  Store,
} from 'lucide-react';
import { Button } from '@/components/ui';
import type { SelfOnboardingRoleId } from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface OnboardingStepRoleProps {
  selectedRole: SelfOnboardingRoleId;
  isSuperAdminClaim: boolean;
  onSelectRole: (role: SelfOnboardingRoleId) => void;
  onContinue: () => void;
}

interface RoleCardConfig {
  id: SelfOnboardingRoleId;
  titleKey: string;
  descKey: string;
  noteKey?: string;
  noteTone?: 'success' | 'warning';
  icon: typeof GraduationCap;
}

const PUBLIC_ROLE_CARDS: RoleCardConfig[] = [
  {
    id: 'student',
    titleKey: 'onboarding.roleStudentTitle',
    descKey: 'onboarding.roleStudentDesc',
    noteKey: 'onboarding.roleStudentFreeNote',
    noteTone: 'success',
    icon: GraduationCap,
  },
  {
    id: 'parent',
    titleKey: 'onboarding.roleParentTitle',
    descKey: 'onboarding.roleParentDesc',
    icon: HeartHandshake,
  },
  {
    id: 'coach',
    titleKey: 'onboarding.roleCoachTitle',
    descKey: 'onboarding.roleCoachDesc',
    noteKey: 'onboarding.roleApprovalRequiredNote',
    noteTone: 'warning',
    icon: Compass,
  },
  {
    id: 'private_tutor',
    titleKey: 'onboarding.roleTutorTitle',
    descKey: 'onboarding.roleTutorDesc',
    noteKey: 'onboarding.roleApprovalRequiredNote',
    noteTone: 'warning',
    icon: BookOpen,
  },
  {
    id: 'institution_admin',
    titleKey: 'onboarding.roleInstitutionTitle',
    descKey: 'onboarding.roleInstitutionDesc',
    noteKey: 'onboarding.roleApprovalRequiredNote',
    noteTone: 'warning',
    icon: Building2,
  },
  {
    id: 'library_admin',
    titleKey: 'onboarding.roleLibraryTitle',
    descKey: 'onboarding.roleLibraryDesc',
    noteKey: 'onboarding.roleApprovalRequiredNote',
    noteTone: 'warning',
    icon: Library,
  },
  {
    id: 'store_admin',
    titleKey: 'onboarding.roleStoreTitle',
    descKey: 'onboarding.roleStoreDesc',
    noteKey: 'onboarding.roleApprovalRequiredNote',
    noteTone: 'warning',
    icon: Store,
  },
  {
    id: 'publisher',
    titleKey: 'onboarding.rolePublisherTitle',
    descKey: 'onboarding.rolePublisherDesc',
    noteKey: 'onboarding.roleApprovalRequiredNote',
    noteTone: 'warning',
    icon: PenTool,
  },
  {
    id: 'demo_user',
    titleKey: 'onboarding.roleDemoTitle',
    descKey: 'onboarding.roleDemoDesc',
    icon: Sparkles,
  },
];

export function OnboardingStepRole({
  selectedRole,
  isSuperAdminClaim,
  onSelectRole,
  onContinue,
}: OnboardingStepRoleProps) {
  const { t } = useI18nStore();

  const cards: RoleCardConfig[] = isSuperAdminClaim
    ? [
        ...PUBLIC_ROLE_CARDS,
        {
          id: 'super_admin',
          titleKey: 'onboarding.roleSuperAdminTitle',
          descKey: 'onboarding.roleSuperAdminDesc',
          icon: ShieldCheck,
        },
      ]
    : PUBLIC_ROLE_CARDS;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <h1 className="text-[length:var(--text-2xl)] font-bold tracking-tight text-[var(--text-primary)]">
          {t('onboarding.step1Title')}
        </h1>
        <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed">
          {t('onboarding.step1Subtitle')}
        </p>
      </div>

      <div
        role="radiogroup"
        aria-label={t('onboarding.step1Title')}
        className="grid grid-cols-1 sm:grid-cols-2 gap-3.5"
      >
        {cards.map((card) => {
          const Icon = card.icon;
          const isSelected = selectedRole === card.id;
          return (
            <button
              key={card.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => onSelectRole(card.id)}
              className={`text-left rounded-[var(--radius-lg)] border p-4 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
                isSelected
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] shadow-[var(--shadow-sm)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-elevated)]'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div
                  className={`h-10 w-10 rounded-[var(--radius-md)] flex items-center justify-center shrink-0 ${
                    isSelected
                      ? 'bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                      : 'bg-[var(--bg-surface-elevated)] text-[var(--accent-primary)] border border-[var(--border-subtle)]'
                  }`}
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <span
                  aria-hidden="true"
                  className={`h-5 w-5 rounded-full border flex items-center justify-center shrink-0 mt-0.5 ${
                    isSelected
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                      : 'border-[var(--border-strong)] bg-transparent'
                  }`}
                >
                  {isSelected && <Check className="h-3 w-3" />}
                </span>
              </div>

              <h2 className="mt-3 text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                {t(card.titleKey)}
              </h2>
              <p className="mt-1 text-[length:var(--text-xs)] text-[var(--text-secondary)] leading-relaxed">
                {t(card.descKey)}
              </p>

              {card.noteKey && (
                <p
                  className={`mt-2.5 text-[length:var(--text-xs)] font-semibold ${
                    card.noteTone === 'warning'
                      ? 'text-[var(--status-warning)]'
                      : 'text-[var(--status-success)]'
                  }`}
                >
                  {t(card.noteKey)}
                </p>
              )}
            </button>
          );
        })}
      </div>

      <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] leading-relaxed">
        {t('onboarding.institutionalRoleNote')}
      </p>

      <div className="flex justify-end pt-2 border-t border-[var(--border-subtle)]">
        <Button
          type="button"
          variant="primary"
          size="lg"
          onClick={onContinue}
          rightIcon={<ArrowRight className="h-4 w-4" />}
        >
          {t('onboarding.continueToStep2')}
        </Button>
      </div>
    </div>
  );
}
