// FILE: src/components/layout/PanelTopbar.tsx
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { ChevronDown, Compass, LogOut, Menu, Moon, Sun, UserCircle } from 'lucide-react';
import {
  findPanelNavItemByPath,
  PANEL_NAVIGATION_REGISTRY,
  type PanelContextKey,
} from '@/lib/config/panel-navigation.config';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface PanelTopbarUserProfile {
  displayName: string;
  email?: string | null;
  roleLabel: string;
  avatarUrl?: string | null;
}

export interface PanelTopbarProps {
  contextKey: PanelContextKey;
  activePathname: string;
  customTitle?: string | null;
  customSubtitle?: string | null;
  onOpenMobileMenu: () => void;
  isMobileMenuOpen?: boolean;
  onNavigate?: (routePath: string) => void;
  topContextSlot?: ReactNode;
  notificationSlot?: ReactNode;
  extraActionsSlot?: ReactNode;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  userProfile: PanelTopbarUserProfile;
  profilePath?: string | null;
  profileMenuSwitcherSlot?: (closeMenu: () => void) => ReactNode;
  onRestartTour?: () => void;
  onLogout: () => void | Promise<void>;
  isLoggingOut?: boolean;
}

function normalizeLookupPath(contextKey: PanelContextKey, pathname: string): string {
  if (contextKey !== 'coach_student_context') return pathname;
  const clean = pathname.split('?')[0] ?? pathname;
  return clean.replace(/^(\/koc\/ogrenciler\/)([^/]+)/, '$1:studentId');
}

function getUserInitials(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'FO';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export function PanelTopbar({
  contextKey,
  activePathname,
  customTitle,
  customSubtitle,
  onOpenMobileMenu,
  isMobileMenuOpen,
  onNavigate,
  topContextSlot,
  notificationSlot,
  extraActionsSlot,
  theme,
  onToggleTheme,
  userProfile,
  profilePath,
  profileMenuSwitcherSlot,
  onRestartTour,
  onLogout,
  isLoggingOut,
}: PanelTopbarProps) {
  const { t } = useI18nStore();
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  const activeItem = useMemo(
    () => findPanelNavItemByPath(contextKey, normalizeLookupPath(contextKey, activePathname)),
    [contextKey, activePathname]
  );

  const resolvedTitle =
    customTitle?.trim() ||
    (activeItem
      ? t(activeItem.labelKey)
      : t(PANEL_NAVIGATION_REGISTRY[contextKey]?.titleKey ?? 'panelShell.brandName'));
  const resolvedSubtitle = customSubtitle?.trim() || null;

  useEffect(() => {
    setIsProfileMenuOpen(false);
  }, [activePathname]);

  useEffect(() => {
    if (!isProfileMenuOpen || typeof document === 'undefined') return;

    const handleMouseDown = (event: globalThis.MouseEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        menuContainerRef.current &&
        !menuContainerRef.current.contains(target)
      ) {
        setIsProfileMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsProfileMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isProfileMenuOpen]);

  const handleProfileLinkClick = (event: MouseEvent<HTMLAnchorElement>, targetPath: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      setIsProfileMenuOpen(false);
      return;
    }
    event.preventDefault();
    setIsProfileMenuOpen(false);
    if (onNavigate) {
      onNavigate(targetPath);
    } else if (typeof window !== 'undefined') {
      window.history.pushState(null, '', targetPath);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  const themeToggleLabel = t(
    theme === 'dark' ? 'panelShell.topbar.switchToLight' : 'panelShell.topbar.switchToDark'
  );

  return (
    <header className="sticky top-0 z-[var(--z-topbar,30)] w-full bg-[var(--bg-glass)] backdrop-blur-[12px] border-b border-[var(--border-subtle)]">
      <div className="min-h-[var(--topbar-height,62px)] px-[var(--shell-content-pad,1rem)] py-2 flex items-center justify-between gap-3">
        {/* Sol: Mobil Menü Tetikleyici + Başlık */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label={t('panelShell.topbar.openMenu')}
            aria-expanded={Boolean(isMobileMenuOpen)}
            className="lg:hidden h-10 w-10 shrink-0 rounded-[var(--shell-radius-md,12px)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            <Menu size={18} aria-hidden={true} />
          </button>

          <div className="min-w-0 overflow-hidden">
            <h1 className="text-[length:var(--text-base)] sm:text-[length:var(--text-lg)] font-bold text-[var(--text-primary)] truncate leading-tight">
              {resolvedTitle}
            </h1>
            {resolvedSubtitle && (
              <p className="text-[11px] sm:text-[length:var(--text-xs)] text-[var(--text-muted)] truncate leading-tight mt-0.5">
                {resolvedSubtitle}
              </p>
            )}
          </div>
        </div>

        {/* Orta Bağlam Yuvası (Masaüstü >= 1024px) */}
        {topContextSlot && (
          <div className="hidden lg:flex items-center min-w-0 shrink">{topContextSlot}</div>
        )}

        {/* Sağ Aksiyonlar & Kullanıcı Profil Menüsü */}
        <div className="flex items-center gap-2 shrink-0">
          {extraActionsSlot && <div className="flex items-center gap-2 shrink-0">{extraActionsSlot}</div>}

          <button
            type="button"
            data-tour-id="topbar-theme-toggle"
            onClick={onToggleTheme}
            aria-label={themeToggleLabel}
            title={themeToggleLabel}
            className="h-10 w-10 shrink-0 rounded-[var(--shell-radius-md,12px)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            {theme === 'dark' ? <Sun size={17} aria-hidden={true} /> : <Moon size={17} aria-hidden={true} />}
          </button>

          {notificationSlot && <div className="flex items-center shrink-0">{notificationSlot}</div>}

          <div ref={menuContainerRef} className="relative shrink-0">
            <button
              type="button"
              data-tour-id="topbar-profile-menu"
              aria-haspopup="menu"
              aria-expanded={isProfileMenuOpen}
              aria-label={t('panelShell.topbar.profileMenuAria')}
              onClick={() => setIsProfileMenuOpen((prev) => !prev)}
              className="h-10 px-1.5 sm:px-2.5 rounded-[var(--shell-radius-md,12px)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] inline-flex items-center gap-2 transition-colors cursor-pointer max-w-[220px]"
            >
              {userProfile.avatarUrl ? (
                <img
                  src={userProfile.avatarUrl}
                  alt={userProfile.displayName}
                  className="h-7 w-7 rounded-full object-cover shrink-0 border border-[var(--border-subtle)]"
                />
              ) : (
                <span
                  aria-hidden="true"
                  className="h-7 w-7 rounded-full shrink-0 flex items-center justify-center text-[11px] font-bold text-white bg-[linear-gradient(135deg,var(--accent-primary),var(--accent-secondary))]"
                >
                  {getUserInitials(userProfile.displayName)}
                </span>
              )}

              <span className="hidden sm:flex flex-col items-start min-w-0 text-left leading-tight">
                <span className="text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)] truncate max-w-[130px]">
                  {userProfile.displayName}
                </span>
                <span className="text-[11px] text-[var(--text-muted)] truncate max-w-[130px]">
                  {userProfile.roleLabel}
                </span>
              </span>

              <ChevronDown
                size={15}
                aria-hidden={true}
                className={`hidden sm:block shrink-0 text-[var(--text-muted)] transition-transform ${
                  isProfileMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {isProfileMenuOpen && (
              <div
                role="menu"
                aria-label={t('panelShell.topbar.profileMenuAria')}
                className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-[var(--shell-radius-lg,16px)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-glass)] z-[calc(var(--z-topbar,30)+10)] overflow-hidden py-1.5"
              >
                <div className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] space-y-1">
                  <p className="text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)] truncate">
                    {userProfile.displayName}
                  </p>
                  {userProfile.email && (
                    <p className="text-[11px] text-[var(--text-muted)] truncate">{userProfile.email}</p>
                  )}
                  <span className="inline-flex items-center px-2 py-0.5 rounded-[var(--radius-full)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] text-[11px] font-medium">
                    {userProfile.roleLabel}
                  </span>
                </div>

                {profileMenuSwitcherSlot && (
                  <div className="border-b border-[var(--border-subtle)]">
                    {profileMenuSwitcherSlot(() => setIsProfileMenuOpen(false))}
                  </div>
                )}

                {profilePath && (
                  <a
                    href={profilePath}
                    role="menuitem"
                    onClick={(e) => handleProfileLinkClick(e, profilePath)}
                    className="w-full px-3.5 py-2 text-[length:var(--text-xs)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] flex items-center gap-2.5 transition-colors"
                  >
                    <UserCircle size={15} aria-hidden={true} className="shrink-0" />
                    <span className="truncate">{t('panelShell.topbar.myProfile')}</span>
                  </a>
                )}

                {onRestartTour && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsProfileMenuOpen(false);
                      onRestartTour();
                    }}
                    className="w-full px-3.5 py-2 text-left text-[length:var(--text-xs)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <Compass size={15} aria-hidden={true} className="shrink-0" />
                    <span className="truncate">{t('panelShell.topbar.restartTour')}</span>
                  </button>
                )}

                <div className="my-1 border-t border-[var(--border-subtle)]" />

                <button
                  type="button"
                  role="menuitem"
                  disabled={Boolean(isLoggingOut)}
                  onClick={() => {
                    setIsProfileMenuOpen(false);
                    void onLogout();
                  }}
                  className="w-full px-3.5 py-2 text-left text-[length:var(--text-xs)] font-medium text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <LogOut size={15} aria-hidden={true} className="shrink-0" />
                  <span className="truncate">
                    {isLoggingOut ? t('panelShell.topbar.loggingOut') : t('panelShell.topbar.logout')}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mobil İkinci Bağlam Şeridi (< 1024px) */}
      {topContextSlot && (
        <div className="lg:hidden border-t border-[var(--border-subtle)] py-2 px-[var(--shell-content-pad,1rem)]">
          {topContextSlot}
        </div>
      )}
    </header>
  );
}
