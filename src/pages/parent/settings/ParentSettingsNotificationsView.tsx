// FILE: src/pages/parent/settings/ParentSettingsNotificationsView.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  Bell,
  CheckCheck,
  ExternalLink,
  Globe,
  Laptop,
  PowerOff,
  SlidersHorizontal,
  Smartphone,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  Select,
  SkeletonLoader,
  Switch,
  Tabs,
  ThemeToggle,
  toast,
} from '@/components/ui';
import { NotificationChannelPreferencesCard } from '@/components/settings/NotificationChannelPreferencesCard';
import { parentSettingsService } from '@/lib/services/parent-settings.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { UserDeviceDoc } from '@/lib/types/domains/identity';
import type { NotificationDoc } from '@/lib/types/domains/system';
import { extractTimestampMs } from '@/lib/utils/attendance-stats';

export interface ParentSettingsNotificationsViewProps {
  parentUid: string;
  onNavigate?: (routePath: string) => void;
}

const NOTIF_PAGE_SIZE = 20;

export function ParentSettingsNotificationsView({
  parentUid,
  onNavigate,
}: ParentSettingsNotificationsViewProps) {
  const { t, locale } = useI18nStore();
  const { profile } = useAuthStore();

  const [subTab, setSubTab] = useState<string>('notifications');

  // Notifications state
  const [unreadOnly, setUnreadOnly] = useState<boolean>(false);
  const [notifications, setNotifications] = useState<NotificationDoc[]>([]);
  const [notifCursor, setNotifCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [notifHasMore, setNotifHasMore] = useState<boolean>(false);
  const [loadingNotifs, setLoadingNotifs] = useState<boolean>(true);
  const [loadingMoreNotifs, setLoadingMoreNotifs] = useState<boolean>(false);
  const [markingAll, setMarkingAll] = useState<boolean>(false);
  const [notifError, setNotifError] = useState<string | null>(null);

  // Devices state
  const [devices, setDevices] = useState<UserDeviceDoc[]>([]);
  const [loadingDevices, setLoadingDevices] = useState<boolean>(true);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [newDeviceName, setNewDeviceName] = useState<string>('');
  const [registeringDevice, setRegisteringDevice] = useState<boolean>(false);
  const [deactivateTarget, setDeactivateTarget] =
    useState<UserDeviceDoc | null>(null);
  const [deactivating, setDeactivating] = useState<boolean>(false);

  // Preferences state
  const [selectedLocale, setSelectedLocale] = useState<string>(
    profile?.locale ?? locale ?? 'tr'
  );
  const [toursEnabled, setToursEnabled] = useState<boolean>(
    profile?.completedTours?.parent_onboarding_tour !== true
  );
  const [savingPrefs, setSavingPrefs] = useState<boolean>(false);

  useEffect(() => {
    setSelectedLocale(profile?.locale ?? locale ?? 'tr');
    setToursEnabled(profile?.completedTours?.parent_onboarding_tour !== true);
  }, [profile?.locale, profile?.completedTours, locale]);

  const dateTimeFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'tr-TR', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    [locale]
  );

  const loadNotifications = useCallback(async () => {
    if (!parentUid) return;
    setLoadingNotifs(true);
    setNotifError(null);
    try {
      const page = await parentSettingsService.listParentNotificationsPaginated(
        parentUid,
        { unreadOnly, limit: NOTIF_PAGE_SIZE }
      );
      setNotifications(page.items);
      setNotifCursor(page.lastCursor);
      setNotifHasMore(page.hasMore);
    } catch (err) {
      setNotifError(
        err instanceof Error ? err.message : t('parentSettings.notifsLoadError')
      );
    } finally {
      setLoadingNotifs(false);
    }
  }, [parentUid, unreadOnly, t]);

  const loadDevices = useCallback(async () => {
    if (!parentUid) return;
    setLoadingDevices(true);
    setDeviceError(null);
    try {
      const list = await parentSettingsService.listParentDevices(parentUid);
      setDevices(list);
    } catch (err) {
      setDeviceError(
        err instanceof Error
          ? err.message
          : t('parentSettings.devicesLoadError')
      );
    } finally {
      setLoadingDevices(false);
    }
  }, [parentUid, t]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  const handleLoadMoreNotifs = async (): Promise<void> => {
    if (!notifHasMore || !notifCursor || loadingMoreNotifs) return;
    setLoadingMoreNotifs(true);
    try {
      const nextPage =
        await parentSettingsService.listParentNotificationsPaginated(
          parentUid,
          { unreadOnly, limit: NOTIF_PAGE_SIZE, cursor: notifCursor }
        );
      setNotifications((prev) => {
        const ids = new Set(prev.map((n) => n.id));
        const merged = [...prev];
        for (const item of nextPage.items) {
          if (!ids.has(item.id)) merged.push(item);
        }
        return merged;
      });
      setNotifCursor(nextPage.lastCursor);
      setNotifHasMore(nextPage.hasMore);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('parentSettings.notifsLoadError')
      );
    } finally {
      setLoadingMoreNotifs(false);
    }
  };

  const handleMarkOneRead = async (notif: NotificationDoc): Promise<void> => {
    if (notif.isRead) return;
    try {
      await parentSettingsService.markParentNotificationRead(notif.id);
      setNotifications((prev) =>
        unreadOnly
          ? prev.filter((item) => item.id !== notif.id)
          : prev.map((item) =>
              item.id === notif.id ? { ...item, isRead: true } : item
            )
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.defaultMessage')
      );
    }
  };

  const handleMarkAllRead = async (): Promise<void> => {
    setMarkingAll(true);
    try {
      const count =
        await parentSettingsService.markAllParentNotificationsRead(parentUid);
      if (count > 0) {
        toast.success(t('parentSettings.markAllSuccess', { count }));
        await loadNotifications();
      } else {
        toast.info(t('parentSettings.noUnreadToMark'));
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.defaultMessage')
      );
    } finally {
      setMarkingAll(false);
    }
  };

  const handleRegisterWebDevice = async (
    e: React.FormEvent<HTMLFormElement>
  ): Promise<void> => {
    e.preventDefault();
    setRegisteringDevice(true);
    try {
      const fallbackLabel =
        typeof navigator !== 'undefined' && navigator.platform
          ? `${navigator.platform} Web`
          : t('parentSettings.defaultWebDeviceName');
      await parentSettingsService.registerParentWebDevice(
        parentUid,
        newDeviceName.trim() || fallbackLabel
      );
      setNewDeviceName('');
      toast.success(t('parentSettings.deviceRegisteredSuccess'));
      await loadDevices();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.defaultMessage')
      );
    } finally {
      setRegisteringDevice(false);
    }
  };

  const handleConfirmDeactivateDevice = async (): Promise<void> => {
    if (!deactivateTarget) return;
    setDeactivating(true);
    try {
      await parentSettingsService.deactivateParentDevice(
        parentUid,
        deactivateTarget.id
      );
      toast.success(t('parentSettings.deviceDeactivatedSuccess'));
      setDeactivateTarget(null);
      await loadDevices();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.defaultMessage')
      );
    } finally {
      setDeactivating(false);
    }
  };

  const handleSavePreferences = async (): Promise<void> => {
    setSavingPrefs(true);
    try {
      await parentSettingsService.updateParentPreferences(parentUid, {
        locale: selectedLocale,
        completedTours: {
          ...(profile?.completedTours ?? {}),
          parent_onboarding_tour: !toursEnabled,
        },
      });
      toast.success(t('parentSettings.preferencesSavedSuccess'));
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.defaultMessage')
      );
    } finally {
      setSavingPrefs(false);
    }
  };

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  return (
    <div className="space-y-5">
      <Tabs
        activeKey={subTab}
        onChange={setSubTab}
        ariaLabel={t('parentSettings.subTabsAria')}
        items={[
          {
            key: 'notifications',
            label: t('parentSettings.tabNotifications'),
            icon: <Bell className="h-4 w-4" />,
            badgeCount: unreadCount,
          },
          {
            key: 'devices',
            label: t('parentSettings.tabDevices'),
            icon: <Laptop className="h-4 w-4" />,
            badgeCount: devices.filter((d) => d.isActive).length,
          },
          {
            key: 'preferences',
            label: t('parentSettings.tabPreferences'),
            icon: <SlidersHorizontal className="h-4 w-4" />,
          },
        ]}
      />

      {subTab === 'notifications' && (
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                {t('parentSettings.notifsTitle')}
              </h2>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('parentSettings.notifsSubtitle')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Switch
                checked={unreadOnly}
                onChange={setUnreadOnly}
                label={t('parentSettings.unreadOnlyToggle')}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<CheckCheck className="h-4 w-4" />}
                isSubmitting={markingAll}
                onClick={() => void handleMarkAllRead()}
              >
                {t('parentSettings.markAllReadCta')}
              </Button>
            </div>
          </div>

          {loadingNotifs ? (
            <SkeletonLoader variant="card" count={2} />
          ) : notifError ? (
            <ErrorState
              title={t('parentSettings.notifsLoadErrorTitle')}
              error={notifError}
              onRetry={() => void loadNotifications()}
            />
          ) : notifications.length === 0 ? (
            <EmptyState
              icon={<Bell className="h-8 w-8" />}
              title={t('parentSettings.notifsEmptyTitle')}
              description={t('parentSettings.notifsEmptyDesc')}
            />
          ) : (
            <div className="space-y-2.5">
              {notifications.map((notif) => {
                const createdMs = extractTimestampMs(notif.createdAt);
                return (
                  <div
                    key={notif.id}
                    className={`rounded-[var(--radius-md)] border p-4 transition-colors ${
                      notif.isRead
                        ? 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
                        : 'border-[var(--accent-primary)] bg-[var(--bg-surface-elevated)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                            {notif.title}
                          </h3>
                          {!notif.isRead && (
                            <Badge tone="info" dot>
                              {t('parentSettings.unreadBadge')}
                            </Badge>
                          )}
                        </div>
                        <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed">
                          {notif.message}
                        </p>
                        <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                          {createdMs !== null
                            ? dateTimeFormatter.format(new Date(createdMs))
                            : '—'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {notif.actionLink && onNavigate && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            rightIcon={<ExternalLink className="h-3.5 w-3.5" />}
                            onClick={() => {
                              void handleMarkOneRead(notif);
                              onNavigate(notif.actionLink as string);
                            }}
                          >
                            {t('parentSettings.openLinkCta')}
                          </Button>
                        )}
                        {!notif.isRead && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => void handleMarkOneRead(notif)}
                          >
                            {t('parentSettings.markReadCta')}
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}

              {notifHasMore && (
                <div className="flex justify-center pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    isSubmitting={loadingMoreNotifs}
                    onClick={() => void handleLoadMoreNotifs()}
                  >
                    {t('common.loadMore')}
                  </Button>
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      {subTab === 'devices' && (
        <Card className="p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                {t('parentSettings.devicesTitle')}
              </h2>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('parentSettings.devicesSubtitle')}
              </p>
            </div>
          </div>

          <form
            onSubmit={(e) => void handleRegisterWebDevice(e)}
            className="flex flex-wrap items-end gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4"
          >
            <div className="flex-1 min-w-[220px]">
              <FormField label={t('parentSettings.deviceNameLabel')}>
                <Input
                  value={newDeviceName}
                  onChange={(e) => setNewDeviceName(e.target.value)}
                  placeholder={t('parentSettings.deviceNamePlaceholder')}
                  maxLength={120}
                />
              </FormField>
            </div>
            <Button
              type="submit"
              size="sm"
              isSubmitting={registeringDevice}
              leftIcon={<Laptop className="h-4 w-4" />}
            >
              {t('parentSettings.registerDeviceCta')}
            </Button>
          </form>

          {loadingDevices ? (
            <SkeletonLoader variant="card" count={2} />
          ) : deviceError ? (
            <ErrorState
              title={t('parentSettings.devicesLoadErrorTitle')}
              error={deviceError}
              onRetry={() => void loadDevices()}
            />
          ) : devices.length === 0 ? (
            <EmptyState
              icon={<Smartphone className="h-8 w-8" />}
              title={t('parentSettings.devicesEmptyTitle')}
              description={t('parentSettings.devicesEmptyDesc')}
            />
          ) : (
            <div className="space-y-2.5">
              {devices.map((device) => {
                const updatedMs = extractTimestampMs(device.updatedAt);
                return (
                  <div
                    key={device.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] flex items-center justify-center text-[var(--text-secondary)] shrink-0">
                        {device.platform === 'web' ? (
                          <Laptop className="h-5 w-5" aria-hidden="true" />
                        ) : (
                          <Smartphone className="h-5 w-5" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-[var(--text-primary)] truncate">
                            {device.deviceName ||
                              t('parentSettings.defaultWebDeviceName')}
                          </p>
                          <Badge
                            tone={device.isActive ? 'success' : 'neutral'}
                            dot
                          >
                            {device.isActive
                              ? t('common.active')
                              : t('parentSettings.deviceInactiveBadge')}
                          </Badge>
                        </div>
                        <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                          {(device.platform ?? 'web').toUpperCase()} •{' '}
                          {updatedMs !== null
                            ? dateTimeFormatter.format(new Date(updatedMs))
                            : '—'}
                        </p>
                      </div>
                    </div>

                    {device.isActive && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        leftIcon={<PowerOff className="h-3.5 w-3.5" />}
                        onClick={() => setDeactivateTarget(device)}
                      >
                        {t('parentSettings.deactivateDeviceCta')}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {subTab === 'preferences' && (
        <div className="space-y-6 max-w-2xl">
          <Card className="p-6 space-y-6">
            <div>
              <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                {t('parentSettings.prefsTitle')}
              </h2>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('parentSettings.prefsSubtitle')}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4">
              <div className="space-y-0.5">
                <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                  {t('parentSettings.themeTitle')}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('parentSettings.themeDesc')}
                </p>
              </div>
              <ThemeToggle showLabel />
            </div>

            <FormField
              label={t('parentSettings.localeLabel')}
              hint={t('parentSettings.localeHint')}
            >
              <div className="flex items-center gap-2">
                <Globe
                  className="h-4 w-4 text-[var(--text-muted)] shrink-0"
                  aria-hidden="true"
                />
                <Select
                  value={selectedLocale}
                  onChange={(e) => setSelectedLocale(e.target.value)}
                  options={[
                    { value: 'tr', label: 'Türkçe (TR)' },
                    { value: 'en', label: 'English (EN)' },
                  ]}
                />
              </div>
            </FormField>

            <Switch
              checked={toursEnabled}
              onChange={setToursEnabled}
              label={t('parentSettings.toursToggleLabel')}
              description={t('parentSettings.toursToggleDesc')}
            />

            <div className="flex justify-end pt-2">
              <Button
                type="button"
                isSubmitting={savingPrefs}
                onClick={() => void handleSavePreferences()}
              >
                {t('common.save')}
              </Button>
            </div>
          </Card>

          <NotificationChannelPreferencesCard uid={parentUid} />
        </div>
      )}

      <ConfirmModal
        open={deactivateTarget !== null}
        onClose={() => setDeactivateTarget(null)}
        onConfirm={handleConfirmDeactivateDevice}
        tone="danger"
        isSubmitting={deactivating}
        title={t('parentSettings.deactivateConfirmTitle')}
        description={t('parentSettings.deactivateConfirmDesc', {
          deviceName:
            deactivateTarget?.deviceName ||
            t('parentSettings.defaultWebDeviceName'),
        })}
        confirmLabel={t('parentSettings.deactivateDeviceCta')}
      />
    </div>
  );
}
