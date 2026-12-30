// FILE: src/components/shells/PanelRouteView.tsx
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useState,
  type ComponentType,
} from 'react';
import { ArrowLeft, Compass } from 'lucide-react';
import { AppShell } from '@/components/layout';
import { ModuleAvailabilityGuard } from '@/components/resilience/ModuleAvailabilityGuard';
import { RouteErrorBoundary } from '@/components/resilience/RouteErrorBoundary';
import { SeoHead } from '@/components/seo/SeoHead';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  LockedState,
  SkeletonLoader,
  toast,
} from '@/components/ui';
import {
  getPanelByKey,
  getPanelByPath,
  PANEL_DEFINITIONS,
} from '@/lib/config/blueprint';
import {
  resolvePageLoader,
  type PageComponentProps,
} from '@/lib/config/page-registry';
import { resolveRouteGuard } from '@/lib/routing/route-guard';
import { callEndProviderLink } from '@/lib/services/functions-client.service';
import { authStore, useAuthStore } from '@/lib/stores/auth.store';
import { contextStore, useContextStore } from '@/lib/stores/context.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useRbacStore } from '@/lib/stores/rbac.store';
import {
  isDualWalletGatedStudentRoute,
  StudentEntitlementGuard,
} from '@/components/student/StudentEntitlementGuard';
import { PageShellPlaceholder } from './PageShellPlaceholder';

const LazyCoachStudentSubscriptionGuard = lazy(
  () => import('@/components/coaching/CoachStudentSubscriptionGuard')
);

function isCoachStudentActionRoute(routePath: string): boolean {
  const clean = routePath.split('?')[0] ?? routePath;
  if (!clean.startsWith('/koc/ogrenciler/:studentId/')) {
    return false;
  }
  return clean !== '/koc/ogrenciler/:studentId/cuzdan';
}

export interface NavigateOptions {
  replace?: boolean;
}

export interface PanelRouteViewProps {
  currentPath: string;
  currentSearch?: string;
  onNavigate: (routePath: string, options?: NavigateOptions) => void;
  unreadNotificationsCount?: number;
}

const lazyComponentCache = new Map<
  string,
  ComponentType<PageComponentProps>
>();

function getOrCreateLazyPageComponent(
  routePattern: string
): ComponentType<PageComponentProps> | null {
  const loader = resolvePageLoader(routePattern);
  if (!loader) {
    return null;
  }
  const existing = lazyComponentCache.get(routePattern);
  if (existing) {
    return existing;
  }
  const created = lazy(loader);
  lazyComponentCache.set(routePattern, created);
  return created;
}

export function PanelRouteView({
  currentPath,
  currentSearch = '',
  onNavigate,
  unreadNotificationsCount = 0,
}: PanelRouteViewProps) {
  const authState = useAuthStore();
  const contextState = useContextStore();
  // Abonelik ile RBAC durumu değiştiğinde rota koruyucusunun yeniden hesaplanmasını sağlar
  useRbacStore();
  const { t } = useI18nStore();
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [isLeavingCoach, setIsLeavingCoach] = useState(false);

  // URL'deki panel aktif bağlamdaki panelden farklıysa ve kullanıcının erişimi varsa senkronize et
  useEffect(() => {
    const matchedPanel = getPanelByPath(currentPath);
    if (!matchedPanel || matchedPanel.key === contextState.activePanelKey) {
      return;
    }
    const canSwitchToPanel =
      authState.claims.isSuperAdmin ||
      contextState.availableContexts.some(
        (ctx) => ctx.panelKey === matchedPanel.key
      );
    if (canSwitchToPanel) {
      void contextStore.switchContext({ panelKey: matchedPanel.key });
    }
  }, [
    currentPath,
    contextState.activePanelKey,
    contextState.availableContexts,
    authState.claims.isSuperAdmin,
  ]);

  const guardResult = useMemo(
    () =>
      resolveRouteGuard({
        actualPath: currentPath,
        search: currentSearch,
      }),
    [
      currentPath,
      currentSearch,
      authState.isLoading,
      authState.firebaseUser,
      authState.needsOnboarding,
      authState.isDemoExpired,
      contextState.activePanelKey,
      contextState.activeRoleId,
      contextState.activeOrgId,
      contextState.coachingLockState.accessStatus,
    ]
  );

  useEffect(() => {
    if (guardResult.type === 'redirect') {
      onNavigate(guardResult.to, { replace: true });
    }
  }, [guardResult, onNavigate]);

  const activePanelDef =
    getPanelByKey(contextState.activePanelKey) ?? PANEL_DEFINITIONS[0];

  const handleLockedPrimaryAction = () => {
    if (guardResult.type !== 'locked') {
      return;
    }
    switch (guardResult.decision.reason) {
      case 'demo_expired':
        onNavigate('/demo/paket-gecis');
        break;
      case 'subscription_frozen_locked':
        onNavigate('/ogrenci/abonelikler');
        break;
      case 'unauthenticated':
        onNavigate('/');
        break;
      default:
        if (activePanelDef) {
          onNavigate(activePanelDef.defaultRoute);
        }
        break;
    }
  };

  const activeFrozenLinkId = contextState.coachingLockState.activeLinkId;

  const handleConfirmLeaveCoach = async (): Promise<void> => {
    if (!activeFrozenLinkId) {
      return;
    }
    setIsLeavingCoach(true);
    try {
      await callEndProviderLink({ linkId: activeFrozenLinkId });
      await authStore.refreshIdentity();
      toast.success(t('coachingStatus.leaveCoachSuccessToast'));
      setLeaveModalOpen(false);
      onNavigate('/ogrenci/ozet');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : t('coachingStatus.leaveCoachError');
      toast.error(msg);
    } finally {
      setIsLeavingCoach(false);
    }
  };

  const protectedPageTitle =
    guardResult.type === 'allow' && guardResult.page
      ? `${guardResult.page.title} | FocusON Akademi`
      : guardResult.type === 'locked'
        ? `${guardResult.page.title} | FocusON Akademi`
        : `${activePanelDef ? t(activePanelDef.titleKey) : 'Panel'} | FocusON Akademi`;

  return (
    <AppShell
      currentPath={currentPath}
      onNavigate={(to) => onNavigate(to)}
      unreadNotificationsCount={unreadNotificationsCount}
    >
      <SeoHead
        title={protectedPageTitle}
        description="FocusON Akademi korumalı kullanıcı paneli."
        pathname={currentPath}
        noIndex
      />
      {guardResult.type === 'loading' ||
      guardResult.type === 'redirect' ||
      guardResult.type === 'onboarding' ? (
        <div className="max-w-[var(--container-max)] mx-auto">
          <SkeletonLoader variant="card" count={3} />
        </div>
      ) : guardResult.type === 'locked' ? (
        <div className="max-w-[var(--container-max)] mx-auto py-[var(--space-6)]">
          <LockedState
            decision={guardResult.decision}
            onAction={handleLockedPrimaryAction}
            onSecondaryAction={
              guardResult.decision.reason === 'subscription_frozen_locked' &&
              activeFrozenLinkId
                ? () => setLeaveModalOpen(true)
                : undefined
            }
          />
          <ConfirmModal
            open={leaveModalOpen}
            onClose={() => setLeaveModalOpen(false)}
            onConfirm={handleConfirmLeaveCoach}
            title={t('coachingStatus.leaveConfirmTitle')}
            description={t('coachingStatus.leaveConfirmDesc')}
            confirmLabel={t('lockReasons.leaveCoachCta')}
            tone="danger"
            isSubmitting={isLeavingCoach}
          />
        </div>
      ) : guardResult.type === 'not_found' ? (
        <div className="max-w-[var(--container-max)] mx-auto py-[var(--space-6)]">
          <Card variant="glass" padding="lg">
            <div className="flex flex-col items-center justify-center text-center gap-[var(--space-4)] py-[var(--space-6)]">
              <div className="h-12 w-12 rounded-[var(--radius-lg)] bg-[var(--status-danger-soft)] text-[var(--status-danger)] flex items-center justify-center">
                <Compass className="h-6 w-6" aria-hidden="true" />
              </div>

              <Badge tone="danger" size="md" dot>
                {t('notFound.badge')}
              </Badge>

              <div className="max-w-lg flex flex-col gap-2">
                <h2 className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)]">
                  {t('notFound.title')}
                </h2>
                <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed">
                  {t('notFound.description', { path: guardResult.path })}
                </p>
              </div>

              {activePanelDef && (
                <div className="pt-2">
                  <Button
                    variant="primary"
                    size="md"
                    leftIcon={<ArrowLeft className="h-4 w-4" />}
                    onClick={() => onNavigate(activePanelDef.defaultRoute)}
                  >
                    {t('notFound.backToActivePanelCta')} (
                    {activePanelDef.defaultRoute})
                  </Button>
                </div>
              )}
            </div>
          </Card>
        </div>
      ) : guardResult.page ? (
        (() => {
          const LazyImplementedPage = getOrCreateLazyPageComponent(
            guardResult.page.routePath
          );
          if (LazyImplementedPage) {
            const pageInstanceKey = `${guardResult.page.routePath}::${guardResult.params.studentId ?? ''}`;
            const pageNode = (
              <LazyImplementedPage
                key={pageInstanceKey}
                page={guardResult.page}
                params={guardResult.params}
                onNavigate={(to) => onNavigate(to)}
              />
            );
            const wrappedPageNode =
              guardResult.page.panelKey === 'student' &&
              isDualWalletGatedStudentRoute(guardResult.page.routePath) ? (
                <StudentEntitlementGuard
                  featureOrRouteKey={guardResult.page.routePath}
                  onNavigate={(to) => onNavigate(to)}
                >
                  {pageNode}
                </StudentEntitlementGuard>
              ) : guardResult.page.panelKey === 'coach' &&
                isCoachStudentActionRoute(guardResult.page.routePath) &&
                guardResult.params.studentId ? (
                <LazyCoachStudentSubscriptionGuard
                  key={guardResult.params.studentId}
                  studentId={guardResult.params.studentId}
                  onNavigate={(to) => onNavigate(to)}
                >
                  {pageNode}
                </LazyCoachStudentSubscriptionGuard>
              ) : (
                pageNode
              );

            return (
              <RouteErrorBoundary
                resetKey={currentPath}
                onNavigateHome={() =>
                  onNavigate(activePanelDef?.defaultRoute ?? '/')
                }
              >
                <Suspense
                  fallback={
                    <div className="max-w-[var(--container-max)] mx-auto">
                      <SkeletonLoader variant="card" count={3} />
                    </div>
                  }
                >
                  <ModuleAvailabilityGuard
                    routePath={guardResult.page.routePath}
                    fallbackRoute={activePanelDef?.defaultRoute ?? '/'}
                    onNavigate={(to) => onNavigate(to)}
                  >
                    {wrappedPageNode}
                  </ModuleAvailabilityGuard>
                </Suspense>
              </RouteErrorBoundary>
            );
          }

          return (
            <ModuleAvailabilityGuard
              routePath={guardResult.page.routePath}
              fallbackRoute={activePanelDef?.defaultRoute ?? '/'}
              onNavigate={(to) => onNavigate(to)}
            >
              <PageShellPlaceholder
                page={guardResult.page}
                params={guardResult.params}
                onNavigate={(to) => onNavigate(to)}
              />
            </ModuleAvailabilityGuard>
          );
        })()
      ) : null}
    </AppShell>
  );
}
