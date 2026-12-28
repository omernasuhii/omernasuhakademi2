// FILE: src/components/student/StudentEntitlementGuard.tsx
import type { ReactNode } from 'react';
import { ArrowUpRight, Lock, UserPlus } from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useContextStore } from '@/lib/stores/context.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { resolveStudentUiPolicy } from '@/lib/utils/access-gate-rules';
import {
  evaluateStudentEntitlementAccess,
  type StudentEntitlementDenyReason,
  type SubscriptionEntitlementSnapshot,
} from '@/lib/utils/dual-wallet-pricing';

export interface StudentEntitlementGuardProps {
  featureOrRouteKey: string;
  onNavigate: (routePath: string) => void;
  children: ReactNode;
}

const GATED_STUDENT_ROUTES = new Set<string>([
  '/ogrenci/yapay-zeka',
  '/ogrenci/soru-kasasi',
  '/ogrenci/haftalik-program',
  '/ogrenci/deneme-analiz',
  '/ogrenci/calisma-araclari',
  '/ogrenci/raporlar',
]);

export function isDualWalletGatedStudentRoute(routePath: string): boolean {
  return GATED_STUDENT_ROUTES.has(routePath);
}

export function StudentEntitlementGuard({
  featureOrRouteKey,
  onNavigate,
  children,
}: StudentEntitlementGuardProps) {
  const { profile, memberships, claims } = useAuthStore();
  const { activePanelKey } = useContextStore();
  const { t } = useI18nStore();

  // SuperAdmin incelemeleri ve öğrenci dışındaki paneller bu kilitten muaftır
  if (claims.isSuperAdmin || activePanelKey !== 'student') {
    return <>{children}</>;
  }

  // Kurum öğrencileri bireysel abonelik/paket kilidinden tamamen muaftır
  const studentUiPolicy = resolveStudentUiPolicy(profile, memberships);
  if (studentUiPolicy.hideBillingAndPricing) {
    return <>{children}</>;
  }

  const evaluation = evaluateStudentEntitlementAccess(
    profile
      ? {
          activeCourseOrgId: profile.activeCourseOrgId ?? null,
          activeCoachOrgId: profile.activeCoachOrgId ?? null,
          activeCoachId: profile.activeCoachId ?? null,
          subscriptionStatus: profile.subscriptionStatus ?? null,
          subscriptionPlan: profile.subscriptionPlan ?? null,
          subscriptionEndDate: profile.subscriptionEndDate ?? null,
          isTrial: profile.isTrial ?? false,
          askedAiQuestionsCount: profile.askedAiQuestionsCount ?? 0,
          entitlementSnapshot:
            (profile.entitlementSnapshot as SubscriptionEntitlementSnapshot | null) ??
            null,
        }
      : null,
    featureOrRouteKey
  );
  if (evaluation.allowed) {
    return <>{children}</>;
  }

  const reason = evaluation.reason as StudentEntitlementDenyReason;

  const isNoCoach = reason === 'no_coach_assigned';
  const titleKey = `dualWallet.lockTitle_${reason}`;
  const descKey = `dualWallet.lockDesc_${reason}`;
  const ctaLabel = isNoCoach
    ? t('dualWallet.assignCoachFirstCta')
    : t('dualWallet.goToSubscriptionsCta');
  const ctaRoute = isNoCoach ? '/ogrenci/kesif' : '/ogrenci/abonelikler';

  return (
    <div className="max-w-[var(--container-max)] mx-auto py-[var(--space-6)]">
      <Card variant="glass" padding="lg">
        <div className="flex flex-col items-center justify-center text-center gap-[var(--space-4)] py-[var(--space-6)]">
          <div className="h-12 w-12 rounded-[var(--radius-lg)] bg-[var(--status-warning-soft)] text-[var(--status-warning)] flex items-center justify-center">
            {isNoCoach ? (
              <UserPlus className="h-6 w-6" aria-hidden="true" />
            ) : (
              <Lock className="h-6 w-6" aria-hidden="true" />
            )}
          </div>

          <Badge tone="warning" size="sm" dot>
            {t('dualWallet.entitlementLockedBadge')}
          </Badge>

          <div className="max-w-lg space-y-2">
            <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
              {t(titleKey)}
            </h2>
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed">
              {t(descKey)}
            </p>
          </div>

          <div className="pt-2">
            <Button
              variant="primary"
              size="md"
              rightIcon={<ArrowUpRight className="h-4 w-4" />}
              onClick={() => onNavigate(ctaRoute)}
            >
              {ctaLabel}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
