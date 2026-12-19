// FILE: src/App.tsx
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { User } from 'firebase/auth';
import { Globe } from 'lucide-react';
import {
  OfflineStatusBanner,
} from '@/components/resilience/OfflineStatusBanner';
import {
  RouteErrorBoundary,
} from '@/components/resilience/RouteErrorBoundary';
import {
  PanelRouteView,
  type NavigateOptions,
} from '@/components/shells';
import { Button, Drawer, SkeletonLoader, ToastContainer } from '@/components/ui';
import { getAccessToken, initAuth, logout } from '@/lib/infra/firebase';
import { resolveRouteGuard } from '@/lib/routing/route-guard';
import { captureReferralFromUrl } from '@/lib/services/auth-onboarding.service';
import { authStore, useAuthStore } from '@/lib/stores/auth.store';
import { initCoreRuntime } from '@/lib/stores/bootstrap';
import { contextStore } from '@/lib/stores/context.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { themeStore } from '@/lib/stores/theme.store';
import { AuthAccessGate } from '@/components/auth/AuthAccessGate';
import {
  EducatorRegisterPage,
  LoginPage,
  RegisterPage,
} from '@/pages/auth';

const LazyWorkspaceHub = lazy(() =>
  import('@/components/WorkspaceHub').then((mod) => ({
    default: mod.WorkspaceHub,
  }))
);

const LazyPublicLandingPage = lazy(
  () => import('@/pages/public/LandingPage')
);

const LazyPublicLegalDocumentPage = lazy(
  () => import('@/pages/public/LegalDocumentPage')
);

const LazyPublicB2bApplicationPage = lazy(
  () => import('@/pages/public/PublicB2bApplicationPage')
);

const LazyPublicCareerApplicationPage = lazy(
  () => import('@/pages/public/PublicCareerApplicationPage')
);

interface LocationSnapshot {
  pathname: string;
  search: string;
}

function readWindowLocation(): LocationSnapshot {
  if (typeof window === 'undefined') {
    return { pathname: '/giris', search: '' };
  }
  return {
    pathname: window.location.pathname || '/',
    search: window.location.search || '',
  };
}

export default function App() {
  const [locationState, setLocationState] =
    useState<LocationSnapshot>(readWindowLocation);
  const currentPathRef = useRef<string>(locationState.pathname);
  currentPathRef.current = locationState.pathname;

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [manualOAuthConnected, setManualOAuthConnected] = useState(false);
  const [workspaceHubDrawerOpen, setWorkspaceHubDrawerOpen] = useState(false);

  const authStoreState = useAuthStore();
  const { t } = useI18nStore();

  const navigate = useCallback(
    (targetUrl: string, options: NavigateOptions = {}) => {
      if (typeof window === 'undefined') {
        return;
      }

      const qIndex = targetUrl.indexOf('?');
      const nextPathname =
        (qIndex === -1 ? targetUrl : targetUrl.slice(0, qIndex)) || '/';
      const nextSearch = qIndex === -1 ? '' : targetUrl.slice(qIndex);
      const currentFull = `${window.location.pathname}${window.location.search}`;
      const nextFull = `${nextPathname}${nextSearch}`;

      if (currentFull !== nextFull) {
        if (options.replace) {
          window.history.replaceState(null, '', nextFull);
        } else {
          window.history.pushState(null, '', nextFull);
        }
      }

      contextStore.setRoutePath(nextPathname);
      setLocationState({
        pathname: nextPathname,
        search: nextSearch,
      });
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    []
  );

  // URL ?ref= davet kodu yakalama + tema + çekirdek store çalışma zamanı
  useEffect(() => {
    captureReferralFromUrl();
    const cleanupTheme = themeStore.init();
    const runtimeHandle = initCoreRuntime({
      getRoutePath: () => currentPathRef.current,
    });

    const unregisterSignOut = authStore.registerSignOutHook(() => {
      void import('@/lib/integrations/google/incremental-oauth').then((mod) =>
        mod.resetGrantedGoogleScopes()
      );
      setFirebaseUser(null);
      setAccessToken(null);
      setWorkspaceHubDrawerOpen(false);
    });

    return () => {
      unregisterSignOut();
      runtimeHandle.destroy();
      cleanupTheme();
    };
  }, []);

  // Tarayıcı geri/ileri (popstate) senkronizasyonu
  useEffect(() => {
    const handlePopState = () => {
      const nextLoc = readWindowLocation();
      contextStore.setRoutePath(nextLoc.pathname);
      setLocationState(nextLoc);
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  // Firebase Auth oturum ve token takibi (Zero-Trust: istemci users/{uid} yazmaz)
  useEffect(() => {
    const unsubscribe = initAuth(
      (user, token) => {
        setFirebaseUser(user);
        setAccessToken(token || getAccessToken());
      },
      () => {
        setFirebaseUser(null);
        setAccessToken(null);
        void import('@/lib/integrations/google/incremental-oauth').then((mod) =>
          mod.resetGrantedGoogleScopes()
        );
      }
    );
    return unsubscribe;
  }, []);

  // İzole Google Workspace Manuel OAuth mesaj dinleyicisi (statik adaptör importu olmadan)
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (
        typeof event.data === 'object' &&
        event.data !== null &&
        (event.data as { type?: string }).type === 'OAUTH_AUTH_SUCCESS'
      ) {
        setManualOAuthConnected(true);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, []);

  const isAuthenticated = Boolean(authStoreState.firebaseUser || firebaseUser);

  const rootGuardDecision = useMemo(
    () =>
      resolveRouteGuard({
        actualPath: locationState.pathname,
        search: locationState.search,
        isLoading: authStoreState.isLoading,
        isAuthenticated,
        needsOnboarding: authStoreState.needsOnboarding,
      }),
    [
      locationState.pathname,
      locationState.search,
      authStoreState.isLoading,
      isAuthenticated,
      authStoreState.needsOnboarding,
      authStoreState.isDemoExpired,
    ]
  );

  useEffect(() => {
    if (rootGuardDecision.type === 'redirect') {
      navigate(rootGuardDecision.to, { replace: true });
    }
  }, [rootGuardDecision, navigate]);

  const handleManualOAuthConnect = async () => {
    try {
      const mod = await import('@/lib/integrations/google/incremental-oauth');
      await mod.startManualOAuthFlow();
    } catch {
      // Hata WorkspaceHub içinde yönetilir
    }
  };

  const handleLogout = async () => {
    await logout();
    await authStore.signOut();
    const mod = await import('@/lib/integrations/google/incremental-oauth');
    mod.resetGrantedGoogleScopes();
    setFirebaseUser(null);
    setAccessToken(null);
    navigate('/giris', { replace: true });
  };

  const wrapWithResilience = (content: React.ReactNode) => (
    <>
      <OfflineStatusBanner />
      <RouteErrorBoundary
        resetKey={locationState.pathname}
        onNavigateHome={() => navigate('/')}
      >
        {content}
      </RouteErrorBoundary>
    </>
  );

  if (rootGuardDecision.type === 'loading') {
    return (
      <main className="min-h-dvh w-full bg-[var(--bg-canvas)] p-[var(--space-6)] flex items-center justify-center">
        <div className="w-full max-w-md">
          <SkeletonLoader variant="card" count={1} />
        </div>
      </main>
    );
  }

  // Kamusal Vitrin (/) — Oturumsuz ve Oturumlu Ziyaretçiler İçin
  const isOnPublicLandingRoute =
    rootGuardDecision.type === 'allow' &&
    Boolean(rootGuardDecision.isPublicLandingRoute);

  if (isOnPublicLandingRoute) {
    return wrapWithResilience(
      <>
        <Suspense
          fallback={
            <main className="min-h-dvh w-full bg-[var(--bg-canvas)] p-[var(--space-6)] flex items-center justify-center">
              <div className="w-full max-w-6xl">
                <SkeletonLoader variant="card" count={2} />
              </div>
            </main>
          }
        >
          <LazyPublicLandingPage onNavigate={(path) => navigate(path)} />
        </Suspense>
        <ToastContainer />
      </>
    );
  }

  // Zorunlu Yasal Sayfalar (/yasal ve /yasal/:slug)
  const isOnPublicLegalRoute =
    rootGuardDecision.type === 'allow' &&
    Boolean(rootGuardDecision.isPublicLegalRoute);

  if (isOnPublicLegalRoute) {
    return wrapWithResilience(
      <>
        <Suspense
          fallback={
            <main className="min-h-dvh w-full bg-[var(--bg-canvas)] p-[var(--space-6)] flex items-center justify-center">
              <div className="w-full max-w-4xl">
                <SkeletonLoader variant="card" count={1} />
              </div>
            </main>
          }
        >
          <LazyPublicLegalDocumentPage
            slug={rootGuardDecision.params.slug}
            currentPath={locationState.pathname}
            onNavigate={(path) => navigate(path)}
          />
        </Suspense>
        <ToastContainer />
      </>
    );
  }

  // Kamusal Başvuru Formları (/kurumsal-basvuru, /kariyer)
  const isOnPublicIntakeRoute =
    rootGuardDecision.type === 'allow' &&
    Boolean(rootGuardDecision.isPublicIntakeRoute);

  if (isOnPublicIntakeRoute) {
    const cleanPublicPath = locationState.pathname.replace(/\/+$/, '') || '/';
    return wrapWithResilience(
      <>
        <Suspense
          fallback={
            <main className="min-h-dvh w-full bg-[var(--bg-canvas)] p-[var(--space-6)] flex items-center justify-center">
              <div className="w-full max-w-3xl">
                <SkeletonLoader variant="card" count={1} />
              </div>
            </main>
          }
        >
          {cleanPublicPath === '/kariyer' ? (
            <LazyPublicCareerApplicationPage onNavigate={(path) => navigate(path)} />
          ) : (
            <LazyPublicB2bApplicationPage onNavigate={(path) => navigate(path)} />
          )}
        </Suspense>
        <ToastContainer />
      </>
    );
  }

  const isOnPublicAuthRoute =
    rootGuardDecision.type === 'allow' &&
    Boolean(rootGuardDecision.isPublicAuthRoute);

  // Tamamen oturum açmış kullanıcılar -> AuthAccessGate -> 12 Panelli AppShell
  if (isAuthenticated && !isOnPublicAuthRoute) {
    return wrapWithResilience(
      <>
        <AuthAccessGate
          currentPath={locationState.pathname}
          onNavigate={navigate}
        >
          <PanelRouteView
            currentPath={locationState.pathname}
            currentSearch={locationState.search}
            onNavigate={navigate}
          />

          <div className="fixed bottom-4 right-4 z-[var(--z-sticky)]">
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Globe className="h-4 w-4 text-[var(--accent-primary)]" />}
              onClick={() => setWorkspaceHubDrawerOpen(true)}
            >
              {t('shell.googleWorkspaceHubButton')}
            </Button>
          </div>

          <Drawer
            open={workspaceHubDrawerOpen}
            onClose={() => setWorkspaceHubDrawerOpen(false)}
            title={t('shell.googleWorkspaceHubDrawerTitle')}
            widthClassName="max-w-5xl"
          >
            <Suspense fallback={<SkeletonLoader variant="card" count={2} />}>
              <LazyWorkspaceHub
                firebaseUser={firebaseUser ?? authStoreState.firebaseUser}
                localUsername={null}
                accessToken={accessToken}
                manualOAuthConnected={manualOAuthConnected}
                onAccessTokenChange={setAccessToken}
                onManualOAuthConnect={handleManualOAuthConnect}
                onLogout={handleLogout}
              />
            </Suspense>
          </Drawer>
        </AuthAccessGate>
        <ToastContainer />
      </>
    );
  }

  // Kimlik doğrulama kapıları (/giris, /kayit, /egitimci-kayit)
  const cleanAuthPath = locationState.pathname.replace(/\/+$/, '') || '/giris';
  return wrapWithResilience(
    <>
      {cleanAuthPath === '/kayit' ? (
        <RegisterPage onNavigate={(path) => navigate(path)} />
      ) : cleanAuthPath === '/egitimci-kayit' ? (
        <EducatorRegisterPage onNavigate={(path) => navigate(path)} />
      ) : (
        <LoginPage onNavigate={(path) => navigate(path)} />
      )}
      <ToastContainer />
    </>
  );
}
