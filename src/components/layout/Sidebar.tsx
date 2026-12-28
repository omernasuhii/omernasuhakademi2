// FILE: src/components/layout/Sidebar.tsx
import { useMemo } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CircleDot,
  GraduationCap,
  Lock,
  ShieldAlert,
} from 'lucide-react';
import { Badge, Drawer } from '@/components/ui';
import {
  getContextualSubPages,
  getGroupedSidebarSections,
  getPanelByKey,
  resolveParametricRoute,
  type BlueprintPageEntry,
} from '@/lib/config/blueprint';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useContextStore } from '@/lib/stores/context.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useModuleFlagsStore } from '@/lib/stores/moduleFlagsStore';
import { useRbacStore } from '@/lib/stores/rbac.store';
import { resolveStudentUiPolicy } from '@/lib/utils/access-gate-rules';
import {
  filterAdminNavigationByPermissions,
  isModuleEnabledForUser,
  resolveModuleKeyForRoute,
} from '@/lib/utils/rbac-policy';

export interface SidebarProps {
  currentPath: string;
  onNavigate: (routePath: string) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

function extractActiveCoachStudentId(actualPath: string): string | null {
  const clean = actualPath.split('?')[0]?.split('#')[0] ?? '';
  const match = /^\/koc\/ogrenciler\/([^/]+)\//.exec(clean);
  if (!match || !match[1] || match[1].startsWith(':')) {
    return null;
  }
  return decodeURIComponent(match[1]);
}

export function Sidebar({
  currentPath,
  onNavigate,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const { familyLinks, profile, memberships, claims } = useAuthStore();
  const { activePanelKey, activeOrganization, activeRoleId } = useContextStore();
  const { checkAccess, effectivePermissions } = useRbacStore();
  const { flags: globalModuleFlags } = useModuleFlagsStore();
  const { t } = useI18nStore();

  const staffRolePermissionsMap = useMemo(
    () => ({ [activeRoleId]: effectivePermissions }),
    [activeRoleId, effectivePermissions]
  );

  const studentUiPolicy = useMemo(
    () => resolveStudentUiPolicy(profile, memberships),
    [profile, memberships]
  );

  const panelDef = getPanelByKey(activePanelKey);
  const nonParametricSections = getGroupedSidebarSections(activePanelKey, {
    includeParametric: false,
  });

  const activeStudentId =
    activePanelKey === 'coach'
      ? extractActiveCoachStudentId(currentPath)
      : null;

  const contextualStudentPages =
    activePanelKey === 'coach' && activeStudentId
      ? getContextualSubPages('coach', '/koc/ogrenciler/:studentId')
      : [];

  const hasParentKvkkConsent =
    activePanelKey === 'parent'
      ? familyLinks.some((link) => link.kvkkConsent?.accepted === true)
      : true;

  const evaluateSidebarItem = (
    page: BlueprintPageEntry,
    resolvedRoutePath: string
  ): {
    visible: boolean;
    isSoftLocked: boolean;
    lockReason: string | null;
    isMaintenancePreview?: boolean;
  } => {
    const globalModuleKey = resolveModuleKeyForRoute(resolvedRoutePath);
    if (globalModuleKey) {
      const modEval = isModuleEnabledForUser(
        globalModuleKey,
        globalModuleFlags,
        claims.isSuperAdmin
      );
      if (!modEval.enabled) {
        return { visible: false, isSoftLocked: false, lockReason: null };
      }
      if (modEval.bypassAsAdmin) {
        return {
          visible: true,
          isSoftLocked: false,
          lockReason: null,
          isMaintenancePreview: true,
        };
      }
    }

    if (
      !claims.isSuperAdmin &&
      activePanelKey === 'student' &&
      studentUiPolicy.hiddenRoutes.includes(resolvedRoutePath)
    ) {
      return { visible: false, isSoftLocked: false, lockReason: null };
    }

    const requiresKvkk = page.conditionalRules.some((rule) =>
      rule.includes('kvkkConsent.accepted == true')
    );

    const decision = checkAccess({
      routePath: resolvedRoutePath,
      panelKey: page.panelKey,
      requiredPermissions: page.requiredPermissions,
      requiredModuleKey: page.requiredModule
        ? String(page.requiredModule)
        : undefined,
      coachingFeatureKey: page.lockableFeatureKey,
      requireKvkkConsent: requiresKvkk,
      hasKvkkConsent: hasParentKvkkConsent,
    });

    if (decision.allowed) {
      return { visible: true, isSoftLocked: false, lockReason: null };
    }

    if (
      decision.reason === 'subscription_frozen_locked' ||
      decision.reason === 'kvkk_consent_required'
    ) {
      return {
        visible: true,
        isSoftLocked: true,
        lockReason: decision.reason,
      };
    }

    if (
      decision.reason === 'role_denied' ||
      decision.reason === 'module_disabled'
    ) {
      return { visible: false, isSoftLocked: false, lockReason: null };
    }

    return { visible: true, isSoftLocked: true, lockReason: decision.reason };
  };

  const getTranslatedPageTitle = (page: BlueprintPageEntry): string => {
    const translated = t(page.titleKey);
    return translated !== page.titleKey ? translated : page.title;
  };

  const renderNavButton = (
    page: BlueprintPageEntry,
    resolvedRoutePath: string,
    isCompact: boolean
  ) => {
    const evalState = evaluateSidebarItem(page, resolvedRoutePath);
    if (!evalState.visible) {
      return null;
    }

    const isActive = currentPath === resolvedRoutePath;
    const label = getTranslatedPageTitle(page);

    return (
      <button
        key={page.id}
        type="button"
        title={label}
        aria-current={isActive ? 'page' : undefined}
        onClick={() => {
          onNavigate(resolvedRoutePath);
          onCloseMobile();
        }}
        className={`w-full min-h-[38px] px-3 py-2 rounded-[var(--radius-md)] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
          isActive
            ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary)]/30 font-semibold'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] border border-transparent'
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          {evalState.isSoftLocked ? (
            <Lock
              className="h-4 w-4 shrink-0 text-[var(--status-warning)]"
              aria-hidden="true"
            />
          ) : (
            <CircleDot
              className={`h-3.5 w-3.5 shrink-0 ${
                isActive
                  ? 'text-[var(--accent-primary)]'
                  : 'text-[var(--text-muted)]'
              }`}
              aria-hidden="true"
            />
          )}
          {!isCompact && (
            <span className="text-[length:var(--text-xs)] truncate">
              {label}
            </span>
          )}
        </span>

        {!isCompact && evalState.isSoftLocked && (
          <Badge tone="warning" size="sm">
            {evalState.lockReason === 'kvkk_consent_required' ? (
              <ShieldAlert className="h-3 w-3" aria-hidden="true" />
            ) : (
              t('shell.lockedBadge')
            )}
          </Badge>
        )}

        {!isCompact && !evalState.isSoftLocked && evalState.isMaintenancePreview && (
          <Badge tone="warning" size="sm">
            {t('moduleFlags.maintenanceShortBadge')}
          </Badge>
        )}
      </button>
    );
  };

  const renderSidebarBody = (isCompact: boolean) => (
    <div className="h-full flex flex-col justify-between">
      <div className="flex-1 overflow-y-auto px-3 py-4 flex flex-col gap-[var(--space-5)]">
        {/* Panel Başlığı */}
        <div className="px-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] border border-[var(--border-subtle)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
              <GraduationCap className="h-5 w-5" aria-hidden="true" />
            </div>
            {!isCompact && (
              <div className="min-w-0">
                <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] truncate">
                  {panelDef ? t(panelDef.titleKey) : t('common.appName')}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate">
                  {activeOrganization?.name ?? t('common.independentContext')}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Bağlamsal Parametreli Öğrenci Yönetimi Alt Menüsü (Yalnızca geçerli :studentId aktifken) */}
        {activeStudentId && contextualStudentPages.length > 0 && (
          <div className="rounded-[var(--radius-lg)] bg-[var(--bg-surface-elevated)] border border-[var(--accent-primary)]/30 p-2 flex flex-col gap-1">
            {!isCompact && (
              <div className="px-2 py-1 flex items-center justify-between gap-2">
                <span className="text-[length:var(--text-xs)] font-semibold text-[var(--accent-primary)] truncate">
                  {t('shell.studentContextSubMenu', {
                    studentId: activeStudentId,
                  })}
                </span>
              </div>
            )}
            <div className="flex flex-col gap-1">
              {contextualStudentPages.map((page) => {
                const resolvedPath = resolveParametricRoute(page.routePath, {
                  studentId: activeStudentId,
                });
                return renderNavButton(page, resolvedPath, isCompact);
              })}
            </div>
          </div>
        )}

        {/* Standart (Parametresiz) Panel Bölüm Grupları */}
        {nonParametricSections.map((group) => {
          const isStaffFilteredPanel =
            activePanelKey === 'admin' ||
            activePanelKey === 'hq' ||
            activePanelKey === 'institution';
          const permittedPages = isStaffFilteredPanel
            ? filterAdminNavigationByPermissions(
                group.pages,
                activeRoleId,
                staffRolePermissionsMap,
                claims.isSuperAdmin
              )
            : group.pages;

          const renderedItems = permittedPages
            .map((page) => renderNavButton(page, page.routePath, isCompact))
            .filter(Boolean);

          if (renderedItems.length === 0) {
            return null;
          }

          return (
            <div key={group.section} className="flex flex-col gap-1">
              {!isCompact && (
                <p className="px-2.5 pb-1 text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {group.section}
                </p>
              )}
              <div className="flex flex-col gap-1">{renderedItems}</div>
            </div>
          );
        })}
      </div>

      {/* Masaüstü Daraltma/Genişletme Alt Çubuğu */}
      <div className="hidden lg:flex items-center justify-end p-3 border-t border-[var(--border-subtle)]">
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={
            collapsed ? t('shell.expandSidebar') : t('shell.collapseSidebar')
          }
          title={
            collapsed ? t('shell.expandSidebar') : t('shell.collapseSidebar')
          }
          className="h-8 w-8 rounded-[var(--radius-sm)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center transition-colors cursor-pointer"
        >
          {collapsed ? (
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Masaüstü Sabit / Daraltılabilir Yan Menü */}
      <aside
        aria-label={t('shell.sidebarNavigation')}
        className={`hidden lg:flex flex-col shrink-0 bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] transition-[width] duration-200 ${
          collapsed ? 'w-[74px]' : 'w-[280px]'
        }`}
      >
        {renderSidebarBody(collapsed)}
      </aside>

      {/* Mobil Kayan Çekmece Yan Menü */}
      <Drawer
        open={mobileOpen}
        onClose={onCloseMobile}
        side="left"
        widthClassName="max-w-xs"
        title={panelDef ? t(panelDef.titleKey) : t('common.appName')}
      >
        {renderSidebarBody(false)}
      </Drawer>
    </>
  );
}
