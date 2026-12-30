// FILE: src/components/layout/AppShell.tsx
import { useEffect, useState, type ReactNode } from 'react';
import { StickyNote } from 'lucide-react';
import { Badge, Button } from '@/components/ui';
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
        isSuperAdmin ? (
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
        ) : undefined
      }
      profileMenuSwitcherSlot={(closeMenu) => (
        <ContextSwitcher
          variant="list"
          onNavigate={onNavigate}
          onSelectComplete={closeMenu}
        />
      )}
      floatingSlot={
        <DevNotesDrawer
          open={devNotesOpen}
          onClose={() => setDevNotesOpen(false)}
          currentPath={currentPath}
          onOpenCountChange={setOpenDevNotesCount}
        />
      }
    >
      {children}
    </PanelShellLayout>
  );
}

