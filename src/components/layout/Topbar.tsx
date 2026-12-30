// FILE: src/components/layout/Topbar.tsx
import {
  Bell,
  ChevronRight,
  LogOut,
  Menu,
  StickyNote,
  User,
} from 'lucide-react';
import { Badge, Button, ThemeToggle } from '@/components/ui';
import { getBreadcrumbs } from '@/lib/config/blueprint';
import { authStore, useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { ContextSwitcher } from './ContextSwitcher';

export interface TopbarProps {
  currentPath: string;
  onNavigate: (routePath: string) => void;
  onOpenMobileMenu: () => void;
  onOpenDevNotes: () => void;
  openDevNotesCount?: number;
  unreadNotificationsCount?: number;
}

export function Topbar({
  currentPath,
  onNavigate,
  onOpenMobileMenu,
  onOpenDevNotes,
  openDevNotesCount = 0,
  unreadNotificationsCount = 0,
}: TopbarProps) {
  const { profile, firebaseUser, claims } = useAuthStore();
  const { t } = useI18nStore();

  const breadcrumbs = getBreadcrumbs(currentPath);
  const isSuperAdmin = Boolean(claims.isSuperAdmin);

  const displayName =
    profile?.firstName && profile?.lastName
      ? `${profile.firstName} ${profile.lastName}`
      : (firebaseUser?.displayName ?? firebaseUser?.email ?? '');

  return (
    <header className="sticky top-0 z-[var(--z-dropdown)] min-h-[60px] px-[var(--space-4)] py-2.5 glass-panel border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
      {/* Sol: Mobil Menü Butonu + Dinamik Breadcrumb İzi */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label={t('shell.openMobileMenu')}
          className="lg:hidden h-9 w-9 rounded-[var(--radius-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center shrink-0 cursor-pointer"
        >
          <Menu className="h-4 w-4" aria-hidden="true" />
        </button>

        <nav
          aria-label={t('shell.breadcrumbNavigation')}
          className="flex items-center gap-1.5 min-w-0 overflow-hidden"
        >
          {breadcrumbs.map((crumb, index) => {
            const resolvedLabel = crumb.labelKey
              ? t(crumb.labelKey) !== crumb.labelKey
                ? t(crumb.labelKey)
                : crumb.label
              : crumb.label;

            return (
              <div
                key={`${crumb.label}_${index}`}
                className="flex items-center gap-1.5 min-w-0"
              >
                {index > 0 && (
                  <ChevronRight
                    className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                )}
                {crumb.routePath && !crumb.isCurrent ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (crumb.routePath) {
                        onNavigate(crumb.routePath);
                      }
                    }}
                    className="text-[length:var(--text-xs)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] truncate cursor-pointer transition-colors"
                  >
                    {resolvedLabel}
                  </button>
                ) : (
                  <span
                    aria-current={crumb.isCurrent ? 'page' : undefined}
                    className={`text-[length:var(--text-xs)] truncate ${
                      crumb.isCurrent
                        ? 'font-semibold text-[var(--text-primary)]'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {resolvedLabel}
                  </span>
                )}
              </div>
            );
          })}
        </nav>
      </div>

      {/* Sağ: Bağlam Değiştirici, Tema, Bildirimler, Süper Admin Dev Notes ve Kullanıcı Çıkış */}
      <div className="flex items-center gap-2 shrink-0">
        <ContextSwitcher onNavigate={onNavigate} />

        {isSuperAdmin && (
          <Button
            variant="outline"
            size="sm"
            leftIcon={<StickyNote className="h-3.5 w-3.5" />}
            onClick={onOpenDevNotes}
            rightIcon={
              openDevNotesCount > 0 ? (
                <Badge tone="warning" size="sm">
                  {openDevNotesCount}
                </Badge>
              ) : undefined
            }
          >
            <span className="hidden sm:inline">
              {t('shell.devNotesButton')}
            </span>
          </Button>
        )}

        <ThemeToggle />

        <div
          role="status"
          aria-label={t('shell.unreadNotifications', {
            count: unreadNotificationsCount,
          })}
          title={t('shell.notificationsLabel')}
          className="relative h-9 w-9 rounded-[var(--radius-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] inline-flex items-center justify-center"
        >
          <Bell className="h-4 w-4" aria-hidden="true" />
          {unreadNotificationsCount > 0 && (
            <span className="absolute -top-1 -right-1 h-4 min-w-[16px] px-1 rounded-[var(--radius-full)] bg-[var(--accent-primary)] text-[var(--text-on-accent)] text-[10px] font-bold inline-flex items-center justify-center">
              {unreadNotificationsCount}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 pl-1 border-l border-[var(--border-subtle)]">
          <div className="hidden md:flex items-center gap-2">
            <div className="h-8 w-8 rounded-[var(--radius-full)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-[var(--accent-primary)] inline-flex items-center justify-center">
              <User className="h-4 w-4" aria-hidden="true" />
            </div>
            {displayName && (
              <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-primary)] max-w-[140px] truncate">
                {displayName}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => void authStore.signOut()}
            aria-label={t('auth.signOut')}
            title={t('auth.signOut')}
            className="h-9 w-9 rounded-[var(--radius-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--status-danger)] hover:border-[var(--status-danger)]/40 inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
