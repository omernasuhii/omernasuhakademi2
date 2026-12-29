// FILE: src/components/auth/AuthAccessGate.tsx
import { useEffect, useMemo, type ReactNode } from 'react';
import { SkeletonLoader } from '@/components/ui';
import { isLocalPhoneVerifiedOrDeferred } from '@/lib/services/fallback-auth-registration.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import {
  evaluatePostLoginRoute,
  getDefaultRouteForProfile,
} from '@/lib/utils/access-gate-rules';
import {
  OnboardingWizardPage,
  PendingApprovalPage,
  StudentOnboardingWizardPage,
  VerificationGatePage,
} from '@/pages/auth';

export interface AuthAccessGateProps {
  currentPath: string;
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
  children: ReactNode;
}

const GATE_PATHS = new Set([
  '/kayit-tamamla',
  '/dogrulama',
  '/onay-bekleniyor',
]);

export function isAuthGatePath(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return GATE_PATHS.has(clean);
}

export function AuthAccessGate({
  currentPath,
  onNavigate,
  children,
}: AuthAccessGateProps) {
  const authState = useAuthStore();
  const cleanPath = currentPath.replace(/\/+$/, '') || '/';

  const gateDecision = useMemo(() => {
    const uid = authState.firebaseUser?.uid ?? '';
    const localFlags = isLocalPhoneVerifiedOrDeferred(uid);
    const evaluated = evaluatePostLoginRoute({
      profile: authState.profile,
      needsOnboarding: authState.needsOnboarding,
      isDemoExpired: authState.isDemoExpired,
      bypassPhoneVerification: authState.securityConfig.bypassPhoneVerification,
      isSuperAdmin: authState.claims.isSuperAdmin,
      isHqAdmin: authState.claims.isHqAdmin,
    });

    if (
      evaluated.status === 'redirect_verification' &&
      (localFlags.verified || localFlags.deferred)
    ) {
      return {
        ...evaluated,
        status: 'allow' as const,
        redirectTo: null,
      };
    }

    return evaluated;
  }, [
    authState.firebaseUser?.uid,
    authState.profile,
    authState.needsOnboarding,
    authState.isDemoExpired,
    authState.securityConfig.bypassPhoneVerification,
    authState.claims.isSuperAdmin,
    authState.claims.isHqAdmin,
  ]);

  const fallbackAllowedRoute = useMemo(
    () => getDefaultRouteForProfile(authState.profile),
    [authState.profile]
  );

  useEffect(() => {
    if (authState.isLoading) return;

    if (gateDecision.redirectTo) {
      if (cleanPath !== gateDecision.redirectTo) {
        onNavigate(gateDecision.redirectTo, { replace: true });
      }
      return;
    }

    if (gateDecision.status === 'allow' && isAuthGatePath(cleanPath)) {
      onNavigate(fallbackAllowedRoute, { replace: true });
    }
  }, [
    authState.isLoading,
    gateDecision,
    cleanPath,
    fallbackAllowedRoute,
    onNavigate,
  ]);

  if (authState.isLoading) {
    return (
      <main className="min-h-dvh w-full bg-[var(--bg-canvas)] p-[var(--space-6)] flex items-center justify-center">
        <div className="w-full max-w-md">
          <SkeletonLoader variant="card" count={1} />
        </div>
      </main>
    );
  }

  if (gateDecision.status === 'redirect_pending_approval') {
    return <PendingApprovalPage onNavigate={onNavigate} />;
  }

  if (gateDecision.status === 'redirect_onboarding') {
    const activeRole = authState.profile?.activeRoleContext?.roleId ?? null;
    if (activeRole === 'student') {
      return (
        <StudentOnboardingWizardPage
          initialStepHint={gateDecision.onboardingStepHint}
          onComplete={(targetRoute) => onNavigate(targetRoute, { replace: true })}
        />
      );
    }
    return (
      <OnboardingWizardPage
        onComplete={(targetRoute) => onNavigate(targetRoute, { replace: true })}
      />
    );
  }

  if (gateDecision.status === 'redirect_verification') {
    return <VerificationGatePage onNavigate={onNavigate} />;
  }

  if (gateDecision.redirectTo && cleanPath !== gateDecision.redirectTo) {
    return (
      <main className="min-h-dvh w-full bg-[var(--bg-canvas)] p-[var(--space-6)] flex items-center justify-center">
        <div className="w-full max-w-md">
          <SkeletonLoader variant="card" count={1} />
        </div>
      </main>
    );
  }

  return <>{children}</>;
}
