// FILE: src/components/layout/PanelShellLayout.tsx
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { FloatingChatWidget } from '@/components/chat/FloatingChatWidget';
import { ActiveStudentBar, resolveLocalizedStudentBadge } from '@/components/context-bar/ActiveStudentBar';
import { LiveNotificationListener } from '@/components/notifications/LiveNotificationListener';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import { OnboardingTour } from '@/components/onboarding/OnboardingTour';
import { AppErrorBoundary } from '@/components/resilience/AppErrorBoundary';
import {
  isOnboardingTourCompleted,
  ONBOARDING_TOURS_REGISTRY,
  writeLocalCompletedTourVersion,
} from '@/lib/config/onboarding-tours.config';
import {
  findPanelNavItemByPath,
  getMobileBottomBarItems,
  PANEL_NAVIGATION_REGISTRY,
  resolvePanelContextKey,
  resolveVisiblePanelNavigation,
  shouldShowTopbarStudentSelector,
  type PanelContextKey,
} from '@/lib/config/panel-navigation.config';
import {
  markOnboardingTourCompletedSafely,
  type OnboardingTourOutcome,
} from '@/lib/services/functions-client.service';
import { resetActiveStudentStore, useActiveStudentStore } from '@/lib/stores/activeStudentStore';
import { authStore, useAuthStore } from '@/lib/stores/auth.store';
import { useContextStore } from '@/lib/stores/context.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useModuleFlagsStore } from '@/lib/stores/moduleFlagsStore';
import { useRbacStore } from '@/lib/stores/rbac.store';
import { useThemeStore } from '@/lib/stores/theme.store';
import { toSidebarStudentContext, type SelectableStudentItem } from '@/lib/utils/active-student-context';
import { DEFAULT_STAFF_ROLE_PERMISSIONS, isStaffRoleId, type RolePermissionsMap } from '@/lib/utils/rbac-policy';
import { PageTitleUpdater } from './PageTitleUpdater';
import { PanelMobileBottomBar } from './PanelMobileBottomBar';
import { PanelSidebar, type PanelSidebarStudentContext } from './PanelSidebar';
import { PanelTopbar, type PanelTopbarUserProfile } from './PanelTopbar';

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'focuson_sidebar_collapsed';

const PROFILE_PATH_BY_CONTEXT: Record<PanelContextKey, string> = {
  student: '/ogrenci/profilim',
  parent: '/veli/profil-ayarlar',
  coach_general: '/koc/profil-ayarlari',
  coach_student_context: '/koc/profil-ayarlari',
  private_tutor: '/ogretmen/profil-ayarlari',
  institution: '/kurum/profil-ayarlari',
  library: '/kutuphane/profil-ayarlari',
  store: '/magaza/profil-ayarlari',
  publisher: '/yayinci/profil-ayarlari',
  turnstile: '/danisma/canli-gecis',
  hq: '/genel-merkez/ozet',
  admin: '/yonetici/sistem-ayarlari',
  demo: '/demo/paket-gecis',
};

export interface PanelShellLayoutProps {
  children?: ReactNode;
  currentPath?: string;
  onNavigate?: (routePath: string) => void;
  customTitle?: string | null;
  customSubtitle?: string | null;
  selectedStudentContext?: PanelSidebarStudentContext | null;
  selectedStudentCoachOrgId?: string | null;
  onClearSelectedStudent?: () => void;
  topBannerSlot?: ReactNode;
  topContextSlot?: ReactNode;
  notificationSlot?: ReactNode;
  extraTopbarActionsSlot?: ReactNode;
  profileMenuSwitcherSlot?: (closeMenu: () => void) => ReactNode;
  sidebarFooterSlot?: ReactNode;
  floatingSlot?: ReactNode;
  disableFloatingChat?: boolean;
  disableOnboardingTour?: boolean;
  onRestartTour?: () => void;
}

function readInitialSidebarCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  try { return window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true'; } catch { return false; }
}

function extractStudentUidFromPath(pathname: string): string | null {
  const clean = pathname.split('?')[0] ?? pathname;
  const match = clean.match(/^\/koc\/ogrenciler\/([^/]+)/);
  if (!match?.[1] || match[1] === ':studentId') return null;
  try { return decodeURIComponent(match[1]); } catch { return match[1]; }
}

function extractEntitlementFeatures(snapshot: Record<string, unknown> | null | undefined): Readonly<Record<string, boolean>> | readonly string[] | null {
  const rawFeatures = snapshot?.['features'] ?? snapshot?.['activeFeatures'];
  if (Array.isArray(rawFeatures)) return rawFeatures.filter((item): item is string => typeof item === 'string');
  if (rawFeatures && typeof rawFeatures === 'object') {
    const out: Record<string, boolean> = {};
    for (const [key, val] of Object.entries(rawFeatures as Record<string, unknown>)) {
      if (typeof val === 'boolean') out[key] = val;
    }
    return out;
  }
  return null;
}

export function PanelShellLayout({
  children, currentPath, onNavigate, customTitle, customSubtitle,
  selectedStudentContext, selectedStudentCoachOrgId, onClearSelectedStudent,
  topBannerSlot, topContextSlot, notificationSlot, extraTopbarActionsSlot,
  profileMenuSwitcherSlot, sidebarFooterSlot, floatingSlot, disableFloatingChat = false, disableOnboardingTour = false, onRestartTour,
}: PanelShellLayoutProps) {
  const { isLoading: isAuthLoading, firebaseUser, profile, claims } = useAuthStore();
  const { activeRoleId, activeOrgId, activeOrganization } = useContextStore();
  const { effectivePermissions, activeRoleDoc } = useRbacStore();
  const { flags: moduleFlags, loadModuleFlagsOnce } = useModuleFlagsStore();
  const { resolvedTheme, toggleTheme } = useThemeStore();
  const { t } = useI18nStore();
  const activeStudentState = useActiveStudentStore();
  const { loadSelectableStudents, syncActiveStudentByUid, clearActiveStudent } = activeStudentState;

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(readInitialSidebarCollapsed);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState<boolean>(false);
  const [isLoggingOut, setIsLoggingOut] = useState<boolean>(false);
  const [isTourOpen, setIsTourOpen] = useState<boolean>(false);
  const autoTriggeredTourRef = useRef<Set<string>>(new Set());

  const activePathname = currentPath ?? (typeof window !== 'undefined' ? window.location.pathname : '/');

  useEffect(() => { void loadModuleFlagsOnce(); }, [loadModuleFlagsOnce]);
  useEffect(() => { setIsMobileDrawerOpen(false); }, [activePathname]);
  useEffect(() => {
    void loadSelectableStudents();
  }, [firebaseUser?.uid, activeRoleId, claims.isSuperAdmin, activeOrgId, loadSelectableStudents]);

  const navigateTo = useCallback((targetPath: string) => {
    if (onNavigate) onNavigate(targetPath);
    else if (typeof window !== 'undefined') {
      window.history.pushState(null, '', targetPath);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  }, [onNavigate]);

  const handleToggleCollapse = useCallback(() => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        try { window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(next)); } catch { /* yoksayılır */ }
      }
      return next;
    });
  }, []);

  const handleLogout = useCallback(async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      resetActiveStudentStore(true);
      await authStore.signOut();
      navigateTo('/');
    } finally {
      setIsLoggingOut(false);
    }
  }, [isLoggingOut, navigateTo]);

  const effectiveSelectedStudentContext = useMemo<PanelSidebarStudentContext | null>(() => {
    if (selectedStudentContext !== undefined) return selectedStudentContext;
    const base = toSidebarStudentContext(activeStudentState.selectedStudent);
    if (!base || !activeStudentState.selectedStudent) return null;
    return {
      ...base,
      relationBadge: resolveLocalizedStudentBadge(activeStudentState.selectedStudent, t).label,
    };
  }, [selectedStudentContext, activeStudentState.selectedStudent, t]);

  const effectiveSelectedStudentCoachOrgId =
    selectedStudentCoachOrgId ?? activeStudentState.selectedStudent?.activeCoachOrgId ?? null;

  const urlStudentUid = useMemo(() => extractStudentUidFromPath(activePathname), [activePathname]);
  const selectedStudentUid = urlStudentUid ?? effectiveSelectedStudentContext?.studentUid ?? null;

  useEffect(() => {
    if (!urlStudentUid) return;
    if (activeStudentState.selectedStudent?.studentUid === urlStudentUid) return;
    void syncActiveStudentByUid(urlStudentUid);
  }, [
    urlStudentUid,
    activeStudentState.selectedStudent?.studentUid,
    activeStudentState.selectableStudents,
    syncActiveStudentByUid,
  ]);

  const contextKey = useMemo(() => resolvePanelContextKey({
    roleId: activeRoleId,
    hasSelectedStudent: Boolean(urlStudentUid),
    isSuperAdmin: claims.isSuperAdmin,
    activePath: activePathname,
  }), [activeRoleId, urlStudentUid, claims.isSuperAdmin, activePathname]);

  const applyCoachRouteGuard = useCallback(() => {
    if (
      (activeRoleId === 'coach' || contextKey === 'coach_student_context') &&
      !findPanelNavItemByPath('coach_general', activePathname)
    ) {
      navigateTo(PANEL_NAVIGATION_REGISTRY.coach_general.homePath);
    }
  }, [activeRoleId, contextKey, activePathname, navigateTo]);

  const handleClearSelectedStudent = useCallback(() => {
    if (onClearSelectedStudent) onClearSelectedStudent();
    else clearActiveStudent();
    applyCoachRouteGuard();
  }, [onClearSelectedStudent, clearActiveStudent, applyCoachRouteGuard]);

  const handleStudentBarChanged = useCallback((student: SelectableStudentItem | null) => {
    if (!student) {
      applyCoachRouteGuard();
      return;
    }
    const cleanPath = (activePathname.split('?')[0] ?? activePathname).replace(/\/+$/, '') || '/';
    const encodedUid = encodeURIComponent(student.studentUid);
    const studentSubRouteMatch = cleanPath.match(/^\/koc\/ogrenciler\/[^/]+(\/.*)$/);
    if (studentSubRouteMatch?.[1]) {
      navigateTo(`/koc/ogrenciler/${encodedUid}${studentSubRouteMatch[1]}`);
      return;
    }
    navigateTo(`/koc/ogrenciler/${encodedUid}/ozet`);
  }, [activePathname, applyCoachRouteGuard, navigateTo]);

  const rolePermissionsMap = useMemo<RolePermissionsMap>(() => {
    if (claims.isSuperAdmin || activeRoleId === 'super_admin') {
      return { [activeRoleId]: { '*': true } };
    }
    const merged: Record<string, boolean> = {};
    if (isStaffRoleId(activeRoleId)) {
      for (const permKey of DEFAULT_STAFF_ROLE_PERMISSIONS[activeRoleId] ?? []) merged[permKey] = true;
    }
    for (const [key, allowed] of Object.entries(effectivePermissions)) merged[key] = allowed;
    return { [activeRoleId]: merged };
  }, [activeRoleId, claims.isSuperAdmin, effectivePermissions]);

  const entitlementFeatures = useMemo(() => extractEntitlementFeatures(profile?.entitlementSnapshot), [profile?.entitlementSnapshot]);

  const navGroups = useMemo(() => resolveVisiblePanelNavigation({
    contextKey, userRoleId: activeRoleId, isSuperAdmin: claims.isSuperAdmin, rolePermissionsMap, moduleFlags,
    activeCoachOrgId: profile?.activeCoachOrgId ?? null,
    selectedStudentCoachOrgId: effectiveSelectedStudentCoachOrgId,
    entitlementFeatures,
  }), [contextKey, activeRoleId, claims.isSuperAdmin, rolePermissionsMap, moduleFlags, profile?.activeCoachOrgId, effectiveSelectedStudentCoachOrgId, entitlementFeatures]);

  const mobileItems = useMemo(() => getMobileBottomBarItems(navGroups, 4), [navGroups]);

  const resolvedHomePath = useMemo(() => {
    const rawHome = PANEL_NAVIGATION_REGISTRY[contextKey]?.homePath ?? '/';
    return selectedStudentUid && rawHome.includes(':studentId') ? rawHome.replace(':studentId', encodeURIComponent(selectedStudentUid)) : rawHome;
  }, [contextKey, selectedStudentUid]);

  const actorUid = firebaseUser?.uid ?? null;
  const activeTourDefinition = ONBOARDING_TOURS_REGISTRY[contextKey];

  useEffect(() => {
    setIsTourOpen(false);
    if (!actorUid || disableOnboardingTour || isAuthLoading) return;

    const triggerKey = `${actorUid}:${contextKey}:${activeTourDefinition.version}`;
    if (autoTriggeredTourRef.current.has(triggerKey)) return;

    const completed = isOnboardingTourCompleted({
      userUid: actorUid,
      tourKey: contextKey,
      currentVersion: activeTourDefinition.version,
      serverCompletedTours: profile?.completedTours ?? null,
    });
    if (completed) {
      autoTriggeredTourRef.current.add(triggerKey);
      return;
    }

    const timerId = window.setTimeout(() => {
      autoTriggeredTourRef.current.add(triggerKey);
      setIsTourOpen(true);
    }, 600);
    return () => window.clearTimeout(timerId);
  }, [actorUid, disableOnboardingTour, isAuthLoading, contextKey, activeTourDefinition.version, profile?.completedTours]);

  const handleFinishTour = useCallback((outcome: OnboardingTourOutcome) => {
    setIsTourOpen(false);
    if (!actorUid) return;
    writeLocalCompletedTourVersion(actorUid, contextKey, activeTourDefinition.version);
    void markOnboardingTourCompletedSafely({
      tourKey: contextKey,
      version: activeTourDefinition.version,
      outcome,
    });
  }, [actorUid, contextKey, activeTourDefinition.version]);

  const handleRestartTour = useCallback(() => {
    setIsMobileDrawerOpen(false);
    setIsTourOpen(true);
    onRestartTour?.();
  }, [onRestartTour]);

  const effectiveNotificationSlot = useMemo<ReactNode>(() => {
    if (notificationSlot !== undefined) return notificationSlot;
    if (!actorUid) return undefined;
    return (
      <span data-tour-id="topbar-notification-bell" className="inline-flex shrink-0">
        <NotificationBell userUid={actorUid} onNavigate={navigateTo} />
      </span>
    );
  }, [notificationSlot, actorUid, navigateTo]);

  const shouldRenderSidebarStudentSelector = useMemo(
    () =>
      shouldShowTopbarStudentSelector(contextKey, activePathname) &&
      activeStudentState.actorScope !== 'none',
    [contextKey, activePathname, activeStudentState.actorScope]
  );

  const renderSidebarStudentSelector = useCallback(
    (compact: boolean, closeDrawer: () => void) => (
      <ActiveStudentBar
        variant="sidebar-card"
        compact={compact}
        allowClear={false}
        onStudentChanged={(student) => {
          closeDrawer();
          handleStudentBarChanged(student);
        }}
      />
    ),
    [handleStudentBarChanged]
  );

  const effectiveTopContextSlot = topContextSlot;

  const topbarUserProfile = useMemo<PanelTopbarUserProfile>(() => {
    const fullName = profile?.firstName && profile?.lastName ? `${profile.firstName} ${profile.lastName}`.trim() : '';
    const displayName = fullName || firebaseUser?.displayName?.trim() || firebaseUser?.email?.trim() || t('panelShell.brandName');
    const roleTranslationKey = `roles.${activeRoleId}`;
    const translatedRole = t(roleTranslationKey);
    const roleLabel = activeRoleDoc?.name?.trim() || (translatedRole !== roleTranslationKey ? translatedRole : activeRoleId);
    return { displayName, email: profile?.email ?? firebaseUser?.email ?? null, roleLabel, avatarUrl: profile?.avatarUrl ?? firebaseUser?.photoURL ?? null };
  }, [profile, firebaseUser, activeRoleId, activeRoleDoc, t]);

  return (
    <div className="min-h-dvh w-full bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col overflow-x-clip">
      <PageTitleUpdater
        contextKey={contextKey}
        activePathname={activePathname}
        customPageTitle={customTitle}
        selectedStudentName={effectiveSelectedStudentContext?.displayName ?? null}
        organizationName={activeOrganization?.name ?? null}
      />
      <a
        href="#panel-main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[var(--z-toast,1400)] focus:px-3 focus:py-2 focus:rounded-[var(--radius-md)] focus:bg-[var(--accent-primary)] focus:text-[var(--text-on-accent)] focus:text-[length:var(--text-xs)] focus:font-semibold"
      >
        {t('panelShell.skipToContent')}
      </a>
      {topBannerSlot}
      <div className="flex-1 flex min-w-0">
        <PanelSidebar
          contextKey={contextKey}
          groups={navGroups}
          activePathname={activePathname}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={handleToggleCollapse}
          isMobileOpen={isMobileDrawerOpen}
          onCloseMobile={() => setIsMobileDrawerOpen(false)}
          onNavigate={navigateTo}
          brandLogoUrl={activeOrganization?.branding?.logoUrl ?? null}
          homePath={resolvedHomePath}
          organizationName={activeOrganization?.name ?? null}
          selectedStudentContext={effectiveSelectedStudentContext}
          renderStudentSelector={shouldRenderSidebarStudentSelector ? renderSidebarStudentSelector : undefined}
          onClearSelectedStudent={handleClearSelectedStudent}
          footerSlot={sidebarFooterSlot}
        />
        <div className="flex-1 flex flex-col min-w-0">
          <PanelTopbar
            contextKey={contextKey}
            activePathname={activePathname}
            customTitle={customTitle}
            customSubtitle={customSubtitle}
            onOpenMobileMenu={() => setIsMobileDrawerOpen(true)}
            isMobileMenuOpen={isMobileDrawerOpen}
            onNavigate={navigateTo}
            topContextSlot={effectiveTopContextSlot}
            notificationSlot={effectiveNotificationSlot}
            extraActionsSlot={extraTopbarActionsSlot}
            theme={resolvedTheme}
            onToggleTheme={toggleTheme}
            userProfile={topbarUserProfile}
            profilePath={PROFILE_PATH_BY_CONTEXT[contextKey] ?? null}
            profileMenuSwitcherSlot={profileMenuSwitcherSlot}
            onRestartTour={handleRestartTour}
            onLogout={handleLogout}
            isLoggingOut={isLoggingOut}
          />
          <AppErrorBoundary
            scopeName={`panel:${contextKey}`}
            homePath={resolvedHomePath}
            resetKeys={[activePathname, contextKey, activeOrgId, effectiveSelectedStudentContext?.studentUid ?? null]}
            onNavigateHome={() => navigateTo(resolvedHomePath)}
          >
            <main
              id="panel-main-content"
              tabIndex={-1}
              className="flex-1 min-w-0 overflow-x-clip px-[var(--shell-content-pad,1rem)] pt-[var(--shell-content-pad,1rem)] pb-[calc(var(--shell-content-pad,1rem)+74px)] lg:pb-[var(--shell-content-pad,1rem)] focus:outline-none"
            >
              {children}
            </main>
          </AppErrorBoundary>
        </div>
      </div>
      <PanelMobileBottomBar
        contextKey={contextKey}
        items={mobileItems}
        activePathname={activePathname}
        onOpenMenu={() => setIsMobileDrawerOpen(true)}
        onNavigate={navigateTo}
        selectedStudentUid={selectedStudentUid}
      />
      {actorUid && <LiveNotificationListener userUid={actorUid} onNavigate={navigateTo} />}
      {actorUid && !disableFloatingChat && <FloatingChatWidget userUid={actorUid} />}
      {actorUid && !disableOnboardingTour && (
        <OnboardingTour isOpen={isTourOpen} definition={activeTourDefinition} onFinish={handleFinishTour} />
      )}
      {floatingSlot}
    </div>
  );
}
