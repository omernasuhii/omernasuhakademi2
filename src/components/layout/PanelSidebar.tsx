// FILE: src/components/layout/PanelSidebar.tsx
import { useEffect, useMemo, type MouseEvent, type ReactNode } from 'react';
import { ArrowLeft, Lock, PanelLeftClose, PanelLeftOpen, Wrench, X } from 'lucide-react';
import {
  findPanelNavItemByPath,
  PANEL_NAVIGATION_REGISTRY,
  type PanelContextKey,
  type ResolvedPanelNavGroup,
  type ResolvedPanelNavItem,
} from '@/lib/config/panel-navigation.config';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { PanelNavIcon } from './PanelNavIcon';

export interface PanelSidebarStudentContext {
  studentUid: string;
  displayName: string;
  subtitle?: string | null;
  relationBadge?: string | null;
}

export interface PanelSidebarProps {
  contextKey: PanelContextKey;
  groups: readonly ResolvedPanelNavGroup[];
  activePathname: string;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  onNavigate?: (routePath: string) => void;
  brandName?: string;
  brandLogoUrl?: string | null;
  homePath: string;
  organizationName?: string | null;
  selectedStudentContext?: PanelSidebarStudentContext | null;
  renderStudentSelector?: (compact: boolean, closeDrawer: () => void) => ReactNode;
  onClearSelectedStudent?: () => void;
  footerSlot?: ReactNode;
}

function resolveTargetPath(rawPath: string, studentUid?: string | null): string {
  if (!studentUid || !rawPath.includes(':studentId')) return rawPath;
  return rawPath.replace(':studentId', encodeURIComponent(studentUid));
}

function normalizeLookupPath(contextKey: PanelContextKey, pathname: string): string {
  if (contextKey !== 'coach_student_context') return pathname;
  const clean = pathname.split('?')[0] ?? pathname;
  return clean.replace(/^(\/koc\/ogrenciler\/)([^/]+)/, '$1:studentId');
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Ö';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export function PanelSidebar({
  contextKey,
  groups,
  activePathname,
  isCollapsed,
  onToggleCollapse,
  isMobileOpen,
  onCloseMobile,
  onNavigate,
  brandName,
  brandLogoUrl,
  homePath,
  organizationName,
  selectedStudentContext,
  renderStudentSelector,
  onClearSelectedStudent,
  footerSlot,
}: PanelSidebarProps) {
  const { t } = useI18nStore();

  const resolvedBrandName = brandName?.trim() || t('panelShell.brandName');
  const contextMeta = PANEL_NAVIGATION_REGISTRY[contextKey];
  const contextTitle = contextMeta ? t(contextMeta.titleKey) : '';
  const resolvedHomePath = resolveTargetPath(homePath, selectedStudentContext?.studentUid);

  const activeItem = useMemo(
    () => findPanelNavItemByPath(contextKey, normalizeLookupPath(contextKey, activePathname)),
    [contextKey, activePathname]
  );

  useEffect(() => {
    if (!isMobileOpen || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [isMobileOpen, onCloseMobile]);

  const handleLinkClick = (event: MouseEvent<HTMLAnchorElement>, targetPath: string, closeDrawer: boolean) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    if (onNavigate) {
      onNavigate(targetPath);
    } else if (typeof window !== 'undefined') {
      window.history.pushState(null, '', targetPath);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
    if (closeDrawer) onCloseMobile();
  };

  const renderNavItem = (item: ResolvedPanelNavItem, compact: boolean, closeDrawer: boolean) => {
    const label = t(item.labelKey);
    const isActive = activeItem?.id === item.id;
    const targetPath = resolveTargetPath(item.path, selectedStudentContext?.studentUid);
    const maintenanceTitle = item.maintenanceMessage || t('panelShell.sidebar.maintenancePreview');
    const lockedTitle = t('panelShell.sidebar.lockedFeature');

    return (
      <a
        key={item.id}
        href={targetPath}
        data-tour-id={item.tourId}
        aria-current={isActive ? 'page' : undefined}
        aria-label={compact ? label : undefined}
        title={compact ? label : undefined}
        onClick={(e) => handleLinkClick(e, targetPath, closeDrawer)}
        className={`group relative flex items-center min-w-0 min-h-[38px] rounded-[var(--shell-radius-md,12px)] transition-colors ${
          compact ? 'justify-center px-2 py-2' : 'justify-between gap-2 px-3 py-2'
        } ${
          isActive
            ? 'bg-[color-mix(in_srgb,var(--accent-primary)_14%,transparent)] text-[var(--text-primary)] font-semibold'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
        }`}
      >
        {isActive && (
          <span aria-hidden="true" className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[var(--accent-primary)]" />
        )}

        <span className={`flex items-center min-w-0 ${compact ? 'justify-center relative' : 'gap-2.5 flex-1'}`}>
          <span
            className={`relative shrink-0 inline-flex items-center justify-center ${
              isActive ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)] group-hover:text-[var(--text-primary)]'
            }`}
          >
            <PanelNavIcon name={item.iconName} size={18} strokeWidth={1.9} />
            {compact && item.isMaintenancePreview && (
              <span aria-hidden="true" className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-[var(--status-warning)]" />
            )}
            {compact && !item.isMaintenancePreview && item.isLockedByEntitlement && (
              <span aria-hidden="true" className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-[var(--text-muted)]" />
            )}
          </span>

          {!compact && (
            <span className="text-[length:var(--text-xs)] overflow-hidden text-ellipsis whitespace-nowrap">{label}</span>
          )}
        </span>

        {!compact && (item.isMaintenancePreview || item.isLockedByEntitlement) && (
          <span className="flex items-center gap-1.5 shrink-0">
            {item.isMaintenancePreview && (
              <span title={maintenanceTitle} aria-label={maintenanceTitle} className="inline-flex items-center justify-center rounded-[var(--radius-sm)] p-1 bg-[var(--status-warning-soft)] text-[var(--status-warning)]">
                <Wrench size={12} aria-hidden={true} />
              </span>
            )}
            {item.isLockedByEntitlement && (
              <span title={lockedTitle} aria-label={lockedTitle} className="inline-flex items-center justify-center text-[var(--text-muted)]">
                <Lock size={13} aria-hidden={true} />
              </span>
            )}
          </span>
        )}
      </a>
    );
  };

  const renderSidebarContent = (compact: boolean, isMobileDrawer: boolean) => {
    const showCoachCard =
      contextKey === 'coach_student_context' &&
      (Boolean(selectedStudentContext) || Boolean(renderStudentSelector));

    return (
      <div className="h-full flex flex-col min-w-0 bg-[var(--bg-surface)]">
        <div className={`shrink-0 border-b border-[var(--border-subtle)] px-3 py-3 flex items-center gap-2 ${compact ? 'flex-col justify-center' : 'justify-between'}`}>
          <a
            href={resolvedHomePath}
            onClick={(e) => handleLinkClick(e, resolvedHomePath, isMobileDrawer)}
            className="flex items-center gap-2.5 min-w-0 text-left focus-visible:outline-2 focus-visible:outline-[var(--border-focus)] rounded-[var(--radius-md)]"
          >
            {brandLogoUrl ? (
              <img src={brandLogoUrl} alt={resolvedBrandName} className="h-9 w-9 rounded-[10px] object-cover shrink-0 border border-[var(--border-subtle)]" />
            ) : (
              <span
                aria-hidden="true"
                className="h-9 w-9 rounded-[10px] shrink-0 flex items-center justify-center font-bold text-xs tracking-wider text-white shadow-[var(--shadow-sm)] bg-[linear-gradient(135deg,var(--accent-primary),var(--accent-secondary))]"
              >
                ON
              </span>
            )}
            {!compact && (
              <div className="min-w-0">
                <p className="text-[length:var(--text-sm)] font-bold text-[var(--text-primary)] truncate leading-tight">{resolvedBrandName}</p>
                <p className="text-[11px] text-[var(--text-muted)] truncate leading-tight mt-0.5">{contextTitle}</p>
              </div>
            )}
          </a>

          {isMobileDrawer ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label={t('panelShell.sidebar.closeMenu')}
              className="h-8 w-8 shrink-0 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              <X size={16} aria-hidden={true} />
            </button>
          ) : (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-expanded={!isCollapsed}
              aria-label={t(isCollapsed ? 'panelShell.sidebar.expand' : 'panelShell.sidebar.collapse')}
              title={t(isCollapsed ? 'panelShell.sidebar.expand' : 'panelShell.sidebar.collapse')}
              className="h-8 w-8 shrink-0 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              {isCollapsed ? <PanelLeftOpen size={16} aria-hidden={true} /> : <PanelLeftClose size={16} aria-hidden={true} />}
            </button>
          )}
        </div>

        {!compact && organizationName && (
          <div className="shrink-0 px-3 pt-2.5">
            <div className="px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-secondary)] truncate">
              {organizationName}
            </div>
          </div>
        )}

        {showCoachCard && (
          <div className="shrink-0 px-3 pt-3">
            {compact ? (
              <div className="flex flex-col items-center gap-1.5 p-1.5 rounded-[var(--shell-radius-md,12px)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                {renderStudentSelector ? (
                  renderStudentSelector(true, onCloseMobile)
                ) : selectedStudentContext ? (
                  <span
                    title={selectedStudentContext.displayName}
                    className="h-8 w-8 rounded-full bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] font-semibold text-xs flex items-center justify-center shrink-0"
                  >
                    {getInitials(selectedStudentContext.displayName)}
                  </span>
                ) : null}
                {onClearSelectedStudent && (
                  <button
                    type="button"
                    onClick={() => {
                      onClearSelectedStudent();
                      onCloseMobile();
                    }}
                    title={t('panelShell.sidebar.backToCoachGeneral')}
                    aria-label={t('panelShell.sidebar.backToCoachGeneral')}
                    className="h-7 w-7 rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] inline-flex items-center justify-center cursor-pointer"
                  >
                    <ArrowLeft size={14} aria-hidden={true} />
                  </button>
                )}
              </div>
            ) : (
              <div className="rounded-[var(--shell-radius-md,12px)] bg-[var(--bg-elevated)] border border-[color-mix(in_srgb,var(--accent-primary)_35%,transparent)] p-2.5 space-y-2">
                {renderStudentSelector ? (
                  renderStudentSelector(false, onCloseMobile)
                ) : selectedStudentContext ? (
                  <>
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span aria-hidden="true" className="h-8 w-8 rounded-full bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] font-semibold text-xs flex items-center justify-center shrink-0">
                        {getInitials(selectedStudentContext.displayName)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] truncate">{t('panelShell.sidebar.selectedStudentLabel')}</p>
                        <p className="text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)] overflow-hidden text-ellipsis whitespace-nowrap">
                          {selectedStudentContext.displayName}
                        </p>
                        {selectedStudentContext.subtitle && (
                          <p className="text-[11px] text-[var(--text-secondary)] truncate">{selectedStudentContext.subtitle}</p>
                        )}
                      </div>
                    </div>
                    {selectedStudentContext.relationBadge && (
                      <div className="inline-flex max-w-full items-center px-2 py-0.5 rounded-[var(--radius-full)] bg-[var(--accent-warm-soft)] text-[var(--accent-gold)] text-[11px] font-medium truncate">
                        {selectedStudentContext.relationBadge}
                      </div>
                    )}
                  </>
                ) : null}
                {onClearSelectedStudent && (
                  <button
                    type="button"
                    onClick={() => {
                      onClearSelectedStudent();
                      onCloseMobile();
                    }}
                    className="w-full min-h-[32px] px-2.5 py-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] text-[length:var(--text-xs)] font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <ArrowLeft size={14} aria-hidden={true} />
                    <span className="truncate">{t('panelShell.sidebar.backToCoachGeneral')}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <nav aria-label={t('panelShell.sidebar.navAriaLabel')} className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-2.5 py-3 space-y-4">
          {groups.map((group, groupIndex) => (
            <div key={group.id} className={compact && groupIndex > 0 ? 'pt-3 border-t border-[var(--border-subtle)] space-y-1' : 'space-y-1'}>
              {!compact && (
                <p className="px-3 pb-1 text-[0.72rem] tracking-[0.06em] uppercase font-semibold text-[var(--text-muted)] truncate">
                  {t(group.labelKey)}
                </p>
              )}
              <div className="space-y-1">{group.items.map((item) => renderNavItem(item, compact, isMobileDrawer))}</div>
            </div>
          ))}
        </nav>

        {footerSlot && <div className="shrink-0 border-t border-[var(--border-subtle)] p-2.5">{footerSlot}</div>}
      </div>
    );
  };

  return (
    <>
      <aside
        aria-label={t('panelShell.sidebar.navAriaLabel')}
        className={`hidden lg:flex lg:flex-col shrink-0 sticky top-0 h-dvh border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] z-[var(--z-sidebar,40)] transition-[width] duration-200 ease-out ${
          isCollapsed ? 'w-[var(--sidebar-collapsed-width,76px)]' : 'w-[var(--sidebar-width,264px)]'
        }`}
      >
        {renderSidebarContent(isCollapsed, false)}
      </aside>

      {isMobileOpen && (
        <div className="lg:hidden fixed inset-0 z-[var(--z-drawer,60)] flex">
          <div aria-hidden="true" onClick={onCloseMobile} className="fixed inset-0 bg-[rgba(2,6,23,0.62)] backdrop-blur-[4px]" />
          <div role="dialog" aria-modal="true" aria-label={t('panelShell.sidebar.mobileMenuTitle')} className="relative h-full w-[min(86vw,300px)] max-w-full bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] shadow-[var(--shadow-glass)] flex flex-col">
            {renderSidebarContent(false, true)}
          </div>
        </div>
      )}
    </>
  );
}
