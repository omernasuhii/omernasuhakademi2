// FILE: src/pages/admin/AdminUsersPage.tsx
import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Link2, ShieldAlert, Users, Wifi } from 'lucide-react';
import { WeeklyProgramStudioView } from '@/components/program/WeeklyProgramStudioView';
import { Card, Tabs } from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { usersAdminService, type UsersAdminMetrics } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { OrganizationDoc, UserDoc } from '@/lib/types/domains/identity';
import { LinksAuditTab } from './users/LinksAuditTab';
import { ProviderProfilesTab } from './users/ProviderProfilesTab';
import { UserDetailDrawer } from './users/UserDetailDrawer';
import { UsersListTab } from './users/UsersListTab';

type UsersTabKey = 'users' | 'providers' | 'links' | 'weekly_program';

export default function AdminUsersPage({ page }: PageComponentProps) {
  const { t } = useI18nStore();
  const [activeTab, setActiveTab] = useState<UsersTabKey>('users');
  const [metrics, setMetrics] = useState<UsersAdminMetrics>({
    totalUsersCount: 0,
    activeOnlineUsersCount: 0,
    unverifiedProvidersCount: 0,
  });
  const [organizations, setOrganizations] = useState<OrganizationDoc[]>([]);
  const [selectedUser, setSelectedUser] = useState<UserDoc | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const loadHeaderData = useCallback(async () => {
    try {
      const [m, orgs] = await Promise.all([
        usersAdminService.getUsersAdminMetrics(),
        usersAdminService.listOrganizationsBrief(),
      ]);
      setMetrics(m);
      setOrganizations(orgs);
    } catch {
      // Metrics errors are non-fatal; tabs display full DataStateBoundary
    }
  }, []);

  useEffect(() => {
    void loadHeaderData();
  }, [loadHeaderData]);

  const handleDataChanged = useCallback(async () => {
    await loadHeaderData();
    setRefreshNonce((n) => n + 1);
  }, [loadHeaderData]);

  return (
    <div className="w-full space-y-6">
      <header className="space-y-1">
        <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
          {page.title}
        </h1>
        {page.ragSummary && (
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            {page.ragSummary}
          </p>
        )}
      </header>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {t('adminUsers.kpiTotalUsers')}
              </span>
              <div className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
                {metrics.totalUsersCount}
              </div>
            </div>
            <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
              <Users className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {t('adminUsers.kpiOnlineUsers')}
              </span>
              <div className="text-[length:var(--text-2xl)] font-bold text-[var(--status-success)]">
                {metrics.activeOnlineUsersCount}
              </div>
            </div>
            <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-success-soft)] text-[var(--status-success)] flex items-center justify-center shrink-0">
              <Wifi className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {t('adminUsers.kpiUnverifiedProviders')}
              </span>
              <div className="text-[length:var(--text-2xl)] font-bold text-[var(--status-warning)]">
                {metrics.unverifiedProvidersCount}
              </div>
            </div>
            <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-warning-soft)] text-[var(--status-warning)] flex items-center justify-center shrink-0">
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
        </Card>
      </div>

      <Tabs<UsersTabKey>
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          {
            key: 'users',
            label: t('adminUsers.tabUsers'),
            icon: <Users className="h-4 w-4" aria-hidden="true" />,
          },
          {
            key: 'providers',
            label: t('adminUsers.tabProviders'),
            icon: <ShieldAlert className="h-4 w-4" aria-hidden="true" />,
            badgeCount: metrics.unverifiedProvidersCount,
          },
          {
            key: 'links',
            label: t('adminUsers.tabLinks'),
            icon: <Link2 className="h-4 w-4" aria-hidden="true" />,
          },
          {
            key: 'weekly_program',
            label: t('weeklyProgram.studio.tabWeeklyProgram'),
            icon: <CalendarDays className="h-4 w-4" aria-hidden="true" />,
          },
        ]}
      />

      {activeTab === 'weekly_program' ? (
        <WeeklyProgramStudioView />
      ) : (
        <Card>
          {activeTab === 'users' && (
            <UsersListTab
              organizations={organizations}
              onInspectUser={setSelectedUser}
              onDataChanged={handleDataChanged}
              refreshNonce={refreshNonce}
            />
          )}

          {activeTab === 'providers' && (
            <ProviderProfilesTab onDataChanged={handleDataChanged} />
          )}

          {activeTab === 'links' && (
            <LinksAuditTab
              organizations={organizations}
              onDataChanged={handleDataChanged}
            />
          )}
        </Card>
      )}

      <UserDetailDrawer
        user={selectedUser}
        organizations={organizations}
        onClose={() => setSelectedUser(null)}
        onUserUpdated={handleDataChanged}
      />
    </div>
  );
}
