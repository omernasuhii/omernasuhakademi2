// FILE: src/pages/student/StudentSettingsPage.tsx
import { useCallback, useEffect, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  Badge,
  Button,
  Card,
  type ColumnDef,
  ConfirmModal,
  DataStateBoundary,
  DataTable,
  FormField,
  Input,
  Select,
  Switch,
  Tabs,
  ThemeToggle,
  toast,
} from '@/components/ui';
import { NotificationChannelPreferencesCard } from '@/components/settings/NotificationChannelPreferencesCard';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { studentAccountService } from '@/lib/services/student-account.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { UserDeviceDoc } from '@/lib/types/domains/identity';
import type { NotificationDoc } from '@/lib/types/domains/system';

type SettingsTabKey = 'preferences' | 'devices' | 'notifications';

export default function StudentSettingsPage({ page, onNavigate }: PageComponentProps) {
  const { t, locale: activeLocale, formatDateTime } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const activeUid = firebaseUser?.uid ?? profile?.uid ?? 'demo-student-01';

  const [activeTab, setActiveTab] = useState<SettingsTabKey>('preferences');
  const [selectedLocale, setSelectedLocale] = useState<string>(profile?.locale || activeLocale || 'tr');
  const [isSavingLocale, setIsSavingLocale] = useState<boolean>(false);
  const [resetToursModalOpen, setResetToursModalOpen] = useState<boolean>(false);
  const [isResettingTours, setIsResettingTours] = useState<boolean>(false);

  const [devices, setDevices] = useState<UserDeviceDoc[]>([]);
  const [loadingDevices, setLoadingDevices] = useState<boolean>(true);
  const [devicesError, setDevicesError] = useState<unknown>(null);
  const [newDeviceName, setNewDeviceName] = useState<string>('Web Tarayıcı (Masaüstü)');
  const [isRegisteringDevice, setIsRegisteringDevice] = useState<boolean>(false);
  const [deviceToDeactivate, setDeviceToDeactivate] = useState<UserDeviceDoc | null>(null);
  const [isDeactivatingDevice, setIsDeactivatingDevice] = useState<boolean>(false);

  const [notifications, setNotifications] = useState<NotificationDoc[]>([]);
  const [notifCursor, setNotifCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMoreNotifs, setHasMoreNotifs] = useState<boolean>(false);
  const [unreadOnly, setUnreadOnly] = useState<boolean>(false);
  const [loadingNotifs, setLoadingNotifs] = useState<boolean>(true);
  const [notifsError, setNotifsError] = useState<unknown>(null);
  const [isMarkingAllRead, setIsMarkingAllRead] = useState<boolean>(false);

  const loadDevices = useCallback(async () => {
    setLoadingDevices(true);
    setDevicesError(null);
    try {
      const list = await studentAccountService.listUserDevices(activeUid);
      setDevices(list);
    } catch (err) {
      setDevicesError(err);
    } finally {
      setLoadingDevices(false);
    }
  }, [activeUid]);

  const loadNotifications = useCallback(
    async (reset = true) => {
      setLoadingNotifs(true);
      setNotifsError(null);
      try {
        const res = await studentAccountService.listStudentNotificationsPaginated(activeUid, {
          unreadOnly,
          cursor: reset ? null : notifCursor,
          limit: 20,
        });
        setNotifications((prev) => (reset ? res.items : [...prev, ...res.items]));
        setNotifCursor(res.lastCursor);
        setHasMoreNotifs(res.hasMore);
      } catch (err) {
        setNotifsError(err);
      } finally {
        setLoadingNotifs(false);
      }
    },
    [activeUid, unreadOnly, notifCursor]
  );

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  useEffect(() => {
    void loadNotifications(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeUid, unreadOnly]);

  const handleSaveLocale = async () => {
    setIsSavingLocale(true);
    try {
      await studentAccountService.updateUserPreferences(activeUid, { locale: selectedLocale });
      toast.success(t('studentSettings.localeSavedToast'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setIsSavingLocale(false);
    }
  };

  const handleResetCompletedTours = async () => {
    setIsResettingTours(true);
    try {
      const preservedCommsFlags: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(profile?.completedTours ?? {})) {
        if (k.startsWith('comms_optin_')) {
          preservedCommsFlags[k] = v;
        }
      }
      await studentAccountService.updateUserPreferences(activeUid, {
        completedTours: preservedCommsFlags,
      });
      setResetToursModalOpen(false);
      toast.success(t('studentSettings.toursResetToast'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setIsResettingTours(false);
    }
  };

  const handleRegisterCurrentDevice = async () => {
    setIsRegisteringDevice(true);
    try {
      await studentAccountService.registerCurrentWebDevice(activeUid, newDeviceName);
      toast.success(t('studentSettings.deviceRegisteredToast'));
      await loadDevices();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setIsRegisteringDevice(false);
    }
  };

  const handleConfirmDeactivateDevice = async () => {
    if (!deviceToDeactivate) return;
    setIsDeactivatingDevice(true);
    try {
      await studentAccountService.deactivateDevice(deviceToDeactivate.id);
      toast.success(t('studentSettings.deviceDeactivatedToast'));
      setDeviceToDeactivate(null);
      await loadDevices();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setIsDeactivatingDevice(false);
    }
  };

  const handleMarkSingleNotifRead = async (notif: NotificationDoc) => {
    if (notif.isRead) return;
    try {
      await studentAccountService.markNotificationRead(notif.id);
      setNotifications((prev) => prev.map((n) => (n.id === notif.id ? { ...n, isRead: true } : n)));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    }
  };

  const handleMarkAllRead = async () => {
    setIsMarkingAllRead(true);
    try {
      const count = await studentAccountService.markAllUnreadNotificationsRead(activeUid);
      toast.success(t('studentSettings.markedAllReadToast', { count }));
      await loadNotifications(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.defaultMessage'));
    } finally {
      setIsMarkingAllRead(false);
    }
  };

  const activeDevicesCount = devices.filter((d) => d.isActive).length;
  const completedToursCount = Object.keys(profile?.completedTours ?? {}).filter(
    (k) => !k.startsWith('comms_optin_')
  ).length;

  const deviceColumns: ColumnDef<UserDeviceDoc>[] = [
    {
      key: 'deviceName',
      label: t('studentSettings.colDeviceName'),
      render: (row) => (
        <div>
          <div className="font-medium text-[var(--text-primary)]">{row.deviceName || t('studentSettings.unnamedDevice')}</div>
          <div className="font-mono text-xs text-[var(--text-muted)]">{row.platform || 'web'} · {row.id}</div>
        </div>
      ),
    },
    {
      key: 'isActive',
      label: t('common.status'),
      render: (row) => (
        <Badge tone={row.isActive ? 'success' : 'neutral'}>{row.isActive ? t('common.active') : t('common.inactive')}</Badge>
      ),
    },
    {
      key: 'updatedAt',
      label: t('studentSettings.colLastUpdated'),
      render: (row) => <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">{formatDateTime(row.updatedAt)}</span>,
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) =>
        row.isActive ? (
          <Button variant="ghost" size="sm" onClick={() => setDeviceToDeactivate(row)}>
            {t('studentSettings.deactivateDeviceCta')}
          </Button>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">—</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">{t(page.titleKey)}</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">{t('studentSettings.pageSubtitle')}</p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => onNavigate('/ogrenci/profilim')}>
          {t('studentSettings.backToProfileCta')}
        </Button>
      </header>

      <Tabs
        activeKey={activeTab}
        onChange={(v) => setActiveTab(v)}
        items={[
          { key: 'preferences', label: t('studentSettings.tabPreferences') },
          { key: 'devices', label: t('studentSettings.tabDevices'), badgeCount: activeDevicesCount },
          { key: 'notifications', label: t('studentSettings.tabNotifications') },
        ]}
      />

      {activeTab === 'preferences' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card className="space-y-4 p-6">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">{t('studentSettings.languageAndThemeTitle')}</h2>
            <FormField label={t('studentSettings.fieldLanguage')}>
              <Select
                value={selectedLocale}
                onChange={(e) => setSelectedLocale(e.target.value)}
                options={[
                  { value: 'tr', label: 'Türkçe (tr)' },
                  { value: 'en', label: 'English (en)' },
                ]}
              />
            </FormField>
            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-4">
              <div>
                <div className="text-sm font-medium text-[var(--text-primary)]">{t('studentSettings.themeLabel')}</div>
                <div className="text-xs text-[var(--text-muted)]">{t('studentSettings.themeHint')}</div>
              </div>
              <ThemeToggle />
            </div>
            <div className="flex justify-end pt-2">
              <Button onClick={() => void handleSaveLocale()} isSubmitting={isSavingLocale}>
                {t('studentSettings.savePreferencesCta')}
              </Button>
            </div>
          </Card>

          <Card className="flex flex-col justify-between space-y-4 p-6">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">{t('studentSettings.onboardingToursTitle')}</h2>
              <p className="mt-1 text-xs text-[var(--text-muted)]">{t('studentSettings.onboardingToursDesc')}</p>
              <div className="mt-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 text-xs text-[var(--text-muted)]">
                {t('studentSettings.completedToursCountLabel', { count: completedToursCount })}
              </div>
            </div>
            <div className="flex justify-end">
              <Button variant="secondary" onClick={() => setResetToursModalOpen(true)}>
                {t('studentSettings.resetToursCta')}
              </Button>
            </div>
          </Card>

          <div className="lg:col-span-2">
            <NotificationChannelPreferencesCard uid={activeUid} />
          </div>
        </div>
      )}

      {activeTab === 'devices' && (
        <div className="space-y-4">
          <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex-1 max-w-md">
              <FormField label={t('studentSettings.registerDeviceLabel')} hint={t('studentSettings.noHardDeleteDeviceHint')}>
                <Input value={newDeviceName} onChange={(e) => setNewDeviceName(e.target.value)} placeholder="Örn: Chrome Masaüstü Tarayıcı" />
              </FormField>
            </div>
            <Button onClick={() => void handleRegisterCurrentDevice()} isSubmitting={isRegisteringDevice}>
              {t('studentSettings.registerCurrentBrowserCta')}
            </Button>
          </Card>

          <DataStateBoundary
            loading={loadingDevices}
            error={devicesError}
            isEmpty={devices.length === 0}
            emptyTitle={t('studentSettings.emptyDevicesTitle')}
            emptyDescription={t('studentSettings.emptyDevicesDesc')}
            emptyActionLabel={t('studentSettings.registerCurrentBrowserCta')}
            onEmptyAction={() => void handleRegisterCurrentDevice()}
            onRetry={() => void loadDevices()}
          >
            <DataTable columns={deviceColumns} data={devices} getRowKey={(r) => r.id} />
          </DataStateBoundary>
        </div>
      )}

      {activeTab === 'notifications' && (
        <div className="space-y-4">
          <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <Switch checked={unreadOnly} onChange={setUnreadOnly} label={t('studentSettings.unreadOnlySwitch')} />
            <Button variant="secondary" size="sm" onClick={() => void handleMarkAllRead()} isSubmitting={isMarkingAllRead}>
              {t('studentSettings.markAllReadCta')}
            </Button>
          </Card>

          <DataStateBoundary
            loading={loadingNotifs}
            error={notifsError}
            isEmpty={notifications.length === 0}
            emptyTitle={t('studentSettings.emptyNotificationsTitle')}
            emptyDescription={t('studentSettings.emptyNotificationsDesc')}
            onRetry={() => void loadNotifications(true)}
          >
            <div className="space-y-2.5">
              {notifications.map((notif) => (
                <Card key={notif.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--text-primary)]">{notif.title}</span>
                      <Badge tone={notif.isRead ? 'neutral' : 'info'}>
                        {notif.isRead ? t('studentSettings.readBadge') : t('studentSettings.unreadBadge')}
                      </Badge>
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">{notif.message}</p>
                    <div className="font-mono text-xs tabular-nums text-[var(--text-muted)]">{formatDateTime(notif.createdAt)}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {notif.actionLink && (
                      <Button variant="secondary" size="sm" onClick={() => onNavigate(notif.actionLink ?? '/ogrenci/ozet')}>
                        {t('studentSettings.openActionLinkCta')}
                      </Button>
                    )}
                    {!notif.isRead && (
                      <Button variant="ghost" size="sm" onClick={() => void handleMarkSingleNotifRead(notif)}>
                        {t('studentSettings.markReadSingleCta')}
                      </Button>
                    )}
                  </div>
                </Card>
              ))}
              {hasMoreNotifs && (
                <div className="flex justify-center pt-2">
                  <Button variant="secondary" size="sm" onClick={() => void loadNotifications(false)}>{t('common.next')}</Button>
                </div>
              )}
            </div>
          </DataStateBoundary>
        </div>
      )}

      <ConfirmModal
        open={resetToursModalOpen}
        onClose={() => setResetToursModalOpen(false)}
        onConfirm={() => void handleResetCompletedTours()}
        title={t('studentSettings.confirmResetToursTitle')}
        description={t('studentSettings.confirmResetToursDesc')}
        isSubmitting={isResettingTours}
      />

      <ConfirmModal
        open={Boolean(deviceToDeactivate)}
        onClose={() => setDeviceToDeactivate(null)}
        onConfirm={() => void handleConfirmDeactivateDevice()}
        title={t('studentSettings.confirmDeactivateDeviceTitle')}
        description={t('studentSettings.confirmDeactivateDeviceDesc', {
          name: deviceToDeactivate?.deviceName || deviceToDeactivate?.id || '',
        })}
        tone="danger"
        isSubmitting={isDeactivatingDevice}
      />
    </div>
  );
}
