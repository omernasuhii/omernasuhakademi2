// FILE: src/components/layout/AppShell.tsx
import { useEffect, useState, type ReactNode } from 'react';
import { ToastContainer } from '@/components/ui';
import { getPanelByPath } from '@/lib/config/blueprint';
import { contextStore, useContextStore } from '@/lib/stores/context.store';
import { DemoBanner } from './DemoBanner';
import { DevNotesDrawer } from './DevNotesDrawer';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';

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
  const { activePanelKey } = useContextStore();
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [devNotesOpen, setDevNotesOpen] = useState<boolean>(false);
  const [openDevNotesCount, setOpenDevNotesCount] = useState<number>(0);

  useEffect(() => {
    contextStore.setRoutePath(currentPath);
    const matchedPanel = getPanelByPath(currentPath);
    if (matchedPanel && matchedPanel.key !== activePanelKey) {
      void contextStore.switchContext({ panelKey: matchedPanel.key });
    }
  }, [currentPath, activePanelKey]);

  return (
    <div className="min-h-dvh w-full bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col overflow-x-clip">
      <DemoBanner onNavigate={onNavigate} />

      <div className="flex-1 flex min-w-0">
        <Sidebar
          currentPath={currentPath}
          onNavigate={onNavigate}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        <div className="flex-1 flex flex-col min-w-0">
          <Topbar
            currentPath={currentPath}
            onNavigate={onNavigate}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onOpenDevNotes={() => setDevNotesOpen(true)}
            openDevNotesCount={openDevNotesCount}
            unreadNotificationsCount={unreadNotificationsCount}
          />

          <main className="flex-1 p-[var(--space-5)] min-w-0 overflow-x-clip">
            {children}
          </main>
        </div>
      </div>

      <DevNotesDrawer
        open={devNotesOpen}
        onClose={() => setDevNotesOpen(false)}
        currentPath={currentPath}
        onOpenCountChange={setOpenDevNotesCount}
      />

      <ToastContainer />
    </div>
  );
}
