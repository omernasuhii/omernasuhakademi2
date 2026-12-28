// FILE: src/components/layout/AppShell.tsx
import { useEffect, useState, type ReactNode } from 'react';
import { Bell, StickyNote } from 'lucide-react';
import { Badge, Button, ToastContainer } from '@/components/ui';
import { getPanelByPath } from '@/lib/config/blueprint';
import { useAuthStore } from '@/lib/stores/auth.store';
import { contextStore, useContextStore } from '@/lib/stores/context.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { ContextSwitcher } from './ContextSwitcher';
import { DemoBanner } from './DemoBanner';
import { DevNotesDrawer } from './DevNotesDrawer';
import { PanelShellLayout } from './PanelShellLayout';

export interface AppShellProps {
  currentPath: string;
  onNavigate: (routePath: string) => void;
  unreadNotificationsCount?: number;
  children: ReactNode;
}

export function AppShell({
  currentPath,
  onNavigate,
  unreadNotificationsCount = 0,
  children,
}: AppShellProps) {
  const { claims } = useAuthStore();
  const { activePanelKey } = useContextStore();
  const { t } = useI18nStore();
  const [devNotesOpen, setDevNotesOpen] = useState<boolean>(false);
  const [openDevNotesCount, setOpenDevNotesCount] = useState<number>(0);

  useEffect(() => {
    contextStore.setRoutePath(currentPath);
    const matchedPanel = getPanelByPath(currentPath);
    if (matchedPanel && matchedPanel.key !== activePanelKey) {
      void contextStore.switchContext({ panelKey: matchedPanel.key });
    }
  }, [currentPath, activePanelKey]);

  const isSuperAdmin = Boolean(claims.isSuperAdmin);

  return (
    <PanelShellLayout
      currentPath={currentPath}
      onNavigate={onNavigate}
      topBannerSlot={<DemoBanner onNavigate={onNavigate} />}
      extraTopbarActionsSlot={
        <>
          <ContextSwitcher onNavigate={onNavigate} />
          {isSuperAdmin && (
            <Button
              variant="outline"
              size="sm"
              leftIcon={<StickyNote className="h-3.5 w-3.5" />}
              onClick={() => setDevNotesOpen(true)}
              rightIcon={
                openDevNotesCount > 0 ? (
                  <Badge tone="warning" size="sm">
                    {openDevNotesCount}
                  </Badge>
                ) : undefined
              }
            >
              <span className="hidden sm:inline">{t('shell.devNotesButton')}</span>
            </Button>
          )}
        </>
      }
      notificationSlot={
        <div
          role="status"
          aria-label={t('shell.unreadNotifications', { count: unreadNotificationsCount })}
          title={t('shell.notificationsLabel')}
          className="relative h-10 w-10 rounded-[var(--shell-radius-md,12px)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] inline-flex items-center justify-center"
        >
          <Bell className="h-4 w-4" aria-hidden="true" />
          {unreadNotificationsCount > 0 && (
            <span className="absolute -top-1 -right-1 h-4 min-w-[16px] px-1 rounded-[var(--radius-full)] bg-[var(--accent-primary)] text-[var(--text-on-accent)] text-[10px] font-bold inline-flex items-center justify-center">
              {unreadNotificationsCount}
            </span>
          )}
        </div>
      }
      floatingSlot={
        <>
          <DevNotesDrawer
            open={devNotesOpen}
            onClose={() => setDevNotesOpen(false)}
            currentPath={currentPath}
            onOpenCountChange={setOpenDevNotesCount}
          />
          <ToastContainer />
        </>
      }
    >
      {children}
    </PanelShellLayout>
  );
}

