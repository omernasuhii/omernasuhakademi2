// FILE: src/components/coaching/CoachStudentSubscriptionGuard.tsx
import { useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, Lock, Wallet } from 'lucide-react';
import { Badge, Button, Card, SkeletonLoader } from '@/components/ui';
import {
  coachPortfolioService,
  type CoachStudentAccessResult,
} from '@/lib/services/coach-portfolio.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface CoachStudentSubscriptionGuardProps {
  studentId: string;
  onNavigate: (routePath: string) => void;
  children: ReactNode;
}

/**
 * `/koc/ogrenciler/:studentId/*` altındaki tüm koçluk operasyon rotalarını kapsar;
 * yalnızca `/koc/ogrenciler/:studentId/cuzdan` (bağlantı sonlandırma / cari takip) hariç tutulur.
 */
export function isCoachStudentActionRoute(routePath: string): boolean {
  const clean = routePath.split('?')[0] ?? routePath;
  if (!clean.startsWith('/koc/ogrenciler/:studentId/')) {
    return false;
  }
  return clean !== '/koc/ogrenciler/:studentId/cuzdan';
}

export function CoachStudentSubscriptionGuard({
  studentId,
  onNavigate,
  children,
}: CoachStudentSubscriptionGuardProps) {
  const { firebaseUser, claims } = useAuthStore();
  const { t } = useI18nStore();
  const coachId = firebaseUser?.uid ?? '';
  const [access, setAccess] = useState<CoachStudentAccessResult | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    if (claims.isSuperAdmin || !coachId || !studentId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    void coachPortfolioService
      .verifyCoachStudentAccess(coachId, studentId, false)
      .then((res) => {
        if (!active) return;
        setAccess(res);
      })
      .catch(() => {
        if (!active) return;
        setAccess(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [coachId, studentId, claims.isSuperAdmin]);

  if (claims.isSuperAdmin) {
    return <>{children}</>;
  }

  if (loading) {
    return (
      <div className="max-w-[var(--container-max)] mx-auto">
        <SkeletonLoader variant="card" count={2} />
      </div>
    );
  }

  if (!access || !access.allowed) {
    return <>{children}</>;
  }

  if (!access.awaitingSubscription && !access.isFrozen) {
    return <>{children}</>;
  }

  const studentName =
    access.primaryLink?.studentSnapshot?.fullName ||
    [
      access.primaryLink?.studentSnapshot?.firstName,
      access.primaryLink?.studentSnapshot?.lastName,
    ]
      .filter(Boolean)
      .join(' ') ||
    t('coachRequests.studentFallback');

  const isAwaiting = access.awaitingSubscription;

  return (
    <div className="max-w-2xl mx-auto py-[var(--space-6)]">
      <Card variant="glass" padding="lg">
        <div className="flex flex-col items-center text-center gap-[var(--space-4)] py-[var(--space-4)]">
          <div className="h-12 w-12 rounded-[var(--radius-lg)] bg-[var(--status-warning-soft)] text-[var(--status-warning)] flex items-center justify-center">
            <Lock className="h-6 w-6" aria-hidden="true" />
          </div>

          <Badge tone="warning" size="md" dot>
            {isAwaiting
              ? t('coachStudentLock.awaitingBadge')
              : t('coachStudentLock.expiredBadge')}
          </Badge>

          <div className="space-y-2 max-w-xl">
            <h2 className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)]">
              {isAwaiting
                ? t('coachStudentLock.awaitingTitle', { student: studentName })
                : t('coachStudentLock.expiredTitle', { student: studentName })}
            </h2>
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed">
              {isAwaiting
                ? t('coachStudentLock.awaitingDesc')
                : t('coachStudentLock.expiredDesc')}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] leading-relaxed pt-1">
              {t('coachStudentLock.walletHint')}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <Button
              variant="primary"
              size="md"
              leftIcon={<Wallet className="h-4 w-4" />}
              onClick={() => onNavigate('/koc/cuzdan-kazanc')}
            >
              {t('coachStudentLock.loadStudentWalletCta')}
            </Button>
            <Button
              variant="outline"
              size="md"
              onClick={() => onNavigate(`/koc/ogrenciler/${studentId}/cuzdan`)}
            >
              {t('coachStudentLock.openLinkWalletCta')}
            </Button>
            <Button
              variant="ghost"
              size="md"
              leftIcon={<ArrowLeft className="h-4 w-4" />}
              onClick={() => onNavigate('/koc/ogrencilerim')}
            >
              {t('coachStudent360.backToPortfolio')}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

export default CoachStudentSubscriptionGuard;

