// FILE: src/pages/admin/AdminSystemSettingsPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  Activity,
  Bell,
  Clock,
  Code2,
  CreditCard,
  Gift,
  GraduationCap,
  Lock,
  MessageSquareWarning,
  RefreshCw,
  Save,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  Badge,
  type BadgeTone,
  Button,
  Card,
  CitySelect,
  type ColumnDef,
  ConfirmModal,
  DataStateBoundary,
  DataTable,
  Drawer,
  Input,
  Modal,
  Select,
  type SelectOption,
  Switch,
  Tabs,
  type TabItem,
  Textarea,
  toast,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  ALL_SYSTEM_SETTING_IDS,
  AppError,
  assertNoSecretKeysInConfig,
  type CurriculumRulesConfigPayload,
  type DeliveryHealthMetrics,
  type FinancialConfigPayload,
  type LoadedSettingsRecord,
  type NotificationsConfigPayload,
  type ReferralConfigPayload,
  type SecurityConfigPayload,
  type SettingsConfigMap,
  type SystemConfigPayload,
  systemSettingsService,
} from '@/lib/services';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useRbacStore } from '@/lib/stores/rbac.store';
import {
  SYSTEM_SETTING_IDS,
  type SystemSettingId,
} from '@/lib/types/constants';
import type {
  CommunicationLogDoc,
  NotificationDoc,
} from '@/lib/types/domains/system';

import { GoLiveReadinessCard } from '@/components/admin/GoLiveReadinessCard';
import { AdminCommsHubSection } from './comms/AdminCommsHubSection';

type MainTabKey = 'config' | 'comms_hub' | 'notifications_monitor';

const EXAM_TYPE_OPTIONS: ReadonlyArray<string> = [
  'LGS',
  'TYT',
  'AYT',
  'YDT',
  'KPSS',
];

function getDeliveryStatusTone(status: string): BadgeTone {
  if (status === 'delivered') return 'success';
  if (status === 'sent' || status === 'queued_firebase_mail') return 'info';
  if (status === 'queued') return 'warning';
  if (status === 'failed') return 'danger';
  return 'neutral';
}

function getChannelTone(channel: string): BadgeTone {
  if (channel === 'whatsapp') return 'success';
  if (channel === 'email') return 'info';
  if (channel === 'push') return 'accent';
  if (channel === 'sms') return 'warning';
  return 'neutral';
}

function toTimestampMillis(value: unknown): number {
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export default function AdminSystemSettingsPage({ page }: PageComponentProps) {
  const { t, formatDateTime, formatNumber } = useI18nStore();
  const { firebaseUser, claims } = useAuthStore();
  const { checkAccess } = useRbacStore();

  const accessDecision = useMemo(
    () =>
      checkAccess({
        routePath: page.routePath,
        panelKey: page.panelKey,
        requiredPermissions: page.requiredPermissions,
      }),
    [checkAccess, page.panelKey, page.requiredPermissions, page.routePath]
  );

  // Genel Sayfa Durumu
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<AppError | unknown | null>(null);
  const [activeMainTab, setActiveMainTab] = useState<MainTabKey>('config');

  // KPI & Sistem Ayarları
  const [settingsRecord, setSettingsRecord] =
    useState<LoadedSettingsRecord | null>(null);
  const [activeCategory, setActiveCategory] = useState<SystemSettingId>(
    SYSTEM_SETTING_IDS.SYSTEM
  );
  const [draftConfigMap, setDraftConfigMap] =
    useState<SettingsConfigMap | null>(null);
  const [healthMetrics, setHealthMetrics] = useState<DeliveryHealthMetrics>({
    totalLogs24h: 0,
    dailyNotificationDeliveryRate: 100,
    whatsappTotal24h: 0,
    whatsappDeliveryFailureRate: 0,
  });

  // JSON Drawer & Kayıt Onayı
  const [isJsonDrawerOpen, setIsJsonDrawerOpen] = useState<boolean>(false);
  const [isConfirmCriticalOpen, setIsConfirmCriticalOpen] =
    useState<boolean>(false);
  const [isSavingSetting, setIsSavingSetting] = useState<boolean>(false);

  // Sekme B: communication_logs durumu
  const [commLogs, setCommLogs] = useState<CommunicationLogDoc[]>([]);
  const [commCursor, setCommCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [commHasMore, setCommHasMore] = useState<boolean>(false);
  const [commLoadingMore, setCommLoadingMore] = useState<boolean>(false);
  const [channelFilter, setChannelFilter] = useState<string>('all');
  const [deliveryStatusFilter, setDeliveryStatusFilter] =
    useState<string>('all');

  // Sekme B: notifications durumu
  const [notificationsList, setNotificationsList] = useState<NotificationDoc[]>(
    []
  );
  const [notifCursor, setNotifCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [notifHasMore, setNotifHasMore] = useState<boolean>(false);
  const [notifLoadingMore, setNotifLoadingMore] = useState<boolean>(false);
  const [notifTypeFilter, setNotifTypeFilter] = useState<string>('all');

  // Test Bildirimi Modalı
  const [isTestModalOpen, setIsTestModalOpen] = useState<boolean>(false);
  const [isSendingTestNotif, setIsSendingTestNotif] = useState<boolean>(false);
  const [testTargetUserId, setTestTargetUserId] = useState<string>('');
  const [testTitle, setTestTitle] = useState<string>('');
  const [testMessage, setTestMessage] = useState<string>('');

  const loadSettingsAndHealth = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [allSettings, health, commRes, notifRes] = await Promise.all([
        systemSettingsService.getAllSettings(),
        systemSettingsService.getDeliveryHealthMetrics(24),
        systemSettingsService.listCommunicationLogs({ limit: 20 }),
        systemSettingsService.listRecentNotifications({ limit: 20 }),
      ]);

      setSettingsRecord(allSettings);
      setDraftConfigMap({
        system: structuredClone(allSettings.system.config),
        financial: structuredClone(allSettings.financial.config),
        referral: structuredClone(allSettings.referral.config),
        notifications: structuredClone(allSettings.notifications.config),
        security: structuredClone(allSettings.security.config),
        curriculum_rules: structuredClone(allSettings.curriculum_rules.config),
      });
      setHealthMetrics(health);

      setCommLogs(commRes.items);
      setCommCursor(commRes.lastCursor);
      setCommHasMore(commRes.hasMore);

      setNotificationsList(notifRes.items);
      setNotifCursor(notifRes.lastCursor);
      setNotifHasMore(notifRes.hasMore);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!accessDecision.allowed) {
      setLoading(false);
      return;
    }
    void loadSettingsAndHealth();
  }, [accessDecision.allowed, loadSettingsAndHealth]);

  useEffect(() => {
    if (firebaseUser?.uid && !testTargetUserId) {
      setTestTargetUserId(firebaseUser.uid);
    }
  }, [firebaseUser?.uid, testTargetUserId]);

  const reloadCommunicationLogs = useCallback(
    async (nextChannel: string, nextStatus: string) => {
      try {
        const res = await systemSettingsService.listCommunicationLogs({
          channel: nextChannel,
          deliveryStatus: nextStatus,
          limit: 20,
        });
        setCommLogs(res.items);
        setCommCursor(res.lastCursor);
        setCommHasMore(res.hasMore);
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : t('errors.unknown_error')
        );
      }
    },
    [t]
  );

  const handleLoadMoreCommLogs = async (): Promise<void> => {
    if (!commHasMore || commLoadingMore) return;
    setCommLoadingMore(true);
    try {
      const res = await systemSettingsService.listCommunicationLogs({
        channel: channelFilter,
        deliveryStatus: deliveryStatusFilter,
        cursor: commCursor,
        limit: 20,
      });
      setCommLogs((prev) => [...prev, ...res.items]);
      setCommCursor(res.lastCursor);
      setCommHasMore(res.hasMore);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.unknown_error')
      );
    } finally {
      setCommLoadingMore(false);
    }
  };

  const reloadNotifications = useCallback(
    async (nextType: string) => {
      try {
        const res = await systemSettingsService.listRecentNotifications({
          notifType: nextType,
          limit: 20,
        });
        setNotificationsList(res.items);
        setNotifCursor(res.lastCursor);
        setNotifHasMore(res.hasMore);
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : t('errors.unknown_error')
        );
      }
    },
    [t]
  );

  const handleLoadMoreNotifications = async (): Promise<void> => {
    if (!notifHasMore || notifLoadingMore) return;
    setNotifLoadingMore(true);
    try {
      const res = await systemSettingsService.listRecentNotifications({
        notifType: notifTypeFilter,
        cursor: notifCursor,
        limit: 20,
      });
      setNotificationsList((prev) => [...prev, ...res.items]);
      setNotifCursor(res.lastCursor);
      setNotifHasMore(res.hasMore);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.unknown_error')
      );
    } finally {
      setNotifLoadingMore(false);
    }
  };

  const categoryMeta = useMemo(
    () => ({
      [SYSTEM_SETTING_IDS.SYSTEM]: {
        title: t('adminSettings.catSystemTitle'),
        icon: <Settings className="h-4 w-4" />,
        isCritical: false,
      },
      [SYSTEM_SETTING_IDS.FINANCIAL]: {
        title: t('adminSettings.catFinancialTitle'),
        icon: <CreditCard className="h-4 w-4" />,
        isCritical: true,
      },
      [SYSTEM_SETTING_IDS.REFERRAL]: {
        title: t('adminSettings.catReferralTitle'),
        icon: <Gift className="h-4 w-4" />,
        isCritical: false,
      },
      [SYSTEM_SETTING_IDS.NOTIFICATIONS]: {
        title: t('adminSettings.catNotificationsTitle'),
        icon: <Bell className="h-4 w-4" />,
        isCritical: false,
      },
      [SYSTEM_SETTING_IDS.SECURITY]: {
        title: t('adminSettings.catSecurityTitle'),
        icon: <ShieldCheck className="h-4 w-4" />,
        isCritical: true,
      },
      [SYSTEM_SETTING_IDS.CURRICULUM_RULES]: {
        title: t('adminSettings.catCurriculumTitle'),
        icon: <GraduationCap className="h-4 w-4" />,
        isCritical: false,
      },
    }),
    [t]
  );

  const latestPersistedEntry = useMemo(() => {
    if (!settingsRecord) return null;
    const entries = ALL_SYSTEM_SETTING_IDS.map((id) => settingsRecord[id]).filter(
      (entry) => entry.isPersisted && entry.updatedAt !== null
    );
    if (entries.length === 0) return null;
    entries.sort(
      (a, b) => toTimestampMillis(b.updatedAt) - toTimestampMillis(a.updatedAt)
    );
    return entries[0] ?? null;
  }, [settingsRecord]);

  const updateCategoryDraft = <K extends SystemSettingId>(
    category: K,
    updater: (prev: SettingsConfigMap[K]) => SettingsConfigMap[K]
  ): void => {
    setDraftConfigMap((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        [category]: updater(prev[category]),
      };
    });
  };

  const executeSaveActiveCategory = async (): Promise<void> => {
    if (!draftConfigMap) return;
    const payload = draftConfigMap[activeCategory];

    try {
      assertNoSecretKeysInConfig(payload);
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('adminSettings.secretGuardValidationToast')
      );
      return;
    }

    setIsSavingSetting(true);
    try {
      const savedEntry = await systemSettingsService.saveSettingDoc(
        activeCategory,
        payload
      );

      setSettingsRecord((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          [activeCategory]: savedEntry,
        };
      });

      setDraftConfigMap((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          [activeCategory]: structuredClone(savedEntry.config),
        };
      });

      setIsConfirmCriticalOpen(false);
      toast.success(
        t('adminSettings.saveSuccessToast', {
          category: categoryMeta[activeCategory].title,
        })
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsSavingSetting(false);
    }
  };

  const handleSaveButtonClick = (): void => {
    if (!draftConfigMap) return;
    const payload = draftConfigMap[activeCategory];

    try {
      assertNoSecretKeysInConfig(payload);
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('adminSettings.secretGuardValidationToast')
      );
      return;
    }

    if (categoryMeta[activeCategory].isCritical) {
      setIsConfirmCriticalOpen(true);
      return;
    }

    void executeSaveActiveCategory();
  };

  const handleSendTestNotification = async (): Promise<void> => {
    const cleanUid = testTargetUserId.trim();
    const cleanTitle = testTitle.trim();
    const cleanMessage = testMessage.trim();

    if (!cleanUid || !cleanTitle || !cleanMessage) {
      toast.error(t('errors.invalid_argument'));
      return;
    }

    setIsSendingTestNotif(true);
    try {
      await systemSettingsService.sendTestNotification(
        cleanUid,
        cleanTitle,
        cleanMessage
      );
      toast.success(t('adminSettings.testNotifSentToast'));
      setIsTestModalOpen(false);
      setTestTitle('');
      setTestMessage('');
      await reloadNotifications(notifTypeFilter);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsSendingTestNotif(false);
    }
  };

  const mainTabs: ReadonlyArray<TabItem<MainTabKey>> = useMemo(
    () => [
      {
        key: 'config',
        label: t('adminSettings.mainTabConfig'),
        icon: <Settings className="h-4 w-4" />,
        badgeCount: ALL_SYSTEM_SETTING_IDS.length,
      },
      {
        key: 'comms_hub',
        label: t('commsAdmin.mainTabLabel'),
        icon: <Send className="h-4 w-4" />,
      },
      {
        key: 'notifications_monitor',
        label: t('adminSettings.mainTabNotifications'),
        icon: <Bell className="h-4 w-4" />,
        badgeCount: commLogs.length + notificationsList.length,
      },
    ],
    [commLogs.length, notificationsList.length, t]
  );

  const localeOptions: ReadonlyArray<SelectOption> = useMemo(
    () => [
      { value: 'tr', label: 'Türkçe (tr)' },
      { value: 'en', label: 'English (en)' },
    ],
    []
  );

  const currencyOptions: ReadonlyArray<SelectOption> = useMemo(
    () => [
      { value: 'TRY', label: 'TRY (₺)' },
      { value: 'USD', label: 'USD ($)' },
      { value: 'EUR', label: 'EUR (€)' },
    ],
    []
  );

  const weekdayOptions: ReadonlyArray<SelectOption> = useMemo(
    () => [
      { value: 'monday', label: t('adminSettings.dayMonday') },
      { value: 'tuesday', label: t('adminSettings.dayTuesday') },
      { value: 'wednesday', label: t('adminSettings.dayWednesday') },
      { value: 'thursday', label: t('adminSettings.dayThursday') },
      { value: 'friday', label: t('adminSettings.dayFriday') },
      { value: 'saturday', label: t('adminSettings.daySaturday') },
      { value: 'sunday', label: t('adminSettings.daySunday') },
    ],
    [t]
  );

  const channelFilterOptions: ReadonlyArray<SelectOption> = useMemo(
    () => [
      { value: 'all', label: t('adminSettings.filterAllChannels') },
      { value: 'whatsapp', label: t('adminSettings.channelWhatsapp') },
      { value: 'email', label: t('adminSettings.channelEmail') },
      { value: 'sms', label: t('adminSettings.channelSms') },
      { value: 'push', label: t('adminSettings.channelPush') },
    ],
    [t]
  );

  const deliveryStatusOptions: ReadonlyArray<SelectOption> = useMemo(
    () => [
      { value: 'all', label: t('adminSettings.filterAllDeliveryStatuses') },
      { value: 'queued', label: t('adminSettings.statusQueued') },
      { value: 'queued_firebase_mail', label: 'queued_firebase_mail' },
      { value: 'sent', label: t('adminSettings.statusSent') },
      { value: 'delivered', label: t('adminSettings.statusDelivered') },
      { value: 'failed', label: t('adminSettings.statusFailed') },
    ],
    [t]
  );

  const notifTypeOptions: ReadonlyArray<SelectOption> = useMemo(
    () => [
      { value: 'all', label: t('adminSettings.filterAllNotifTypes') },
      { value: 'system_test', label: t('adminSettings.notifTypeSystemTest') },
      { value: 'announcement', label: t('adminSettings.notifTypeAnnouncement') },
      { value: 'payment', label: t('adminSettings.notifTypePayment') },
      { value: 'coaching', label: t('adminSettings.notifTypeCoaching') },
    ],
    [t]
  );

  const commLogColumns: ReadonlyArray<ColumnDef<CommunicationLogDoc>> = useMemo(
    () => [
      {
        key: 'channel',
        label: t('adminSettings.colChannel'),
        render: (row) => (
          <Badge tone={getChannelTone(row.channel)} size="sm">
            {row.channel}
          </Badge>
        ),
      },
      {
        key: 'direction',
        label: t('adminSettings.colDirection'),
        render: (row) => (
          <span className="text-[length:var(--text-xs)] font-mono text-[var(--text-secondary)]">
            {row.direction}
          </span>
        ),
      },
      {
        key: 'recipient',
        label: t('adminSettings.colRecipient'),
        render: (row) => (
          <span className="text-[length:var(--text-sm)] font-mono text-[var(--text-primary)]">
            {row.recipient}
          </span>
        ),
      },
      {
        key: 'templateName',
        label: t('adminSettings.colTemplate'),
        render: (row) => (
          <code className="text-[length:var(--text-xs)] font-mono text-[var(--text-secondary)]">
            {row.templateName ?? '—'}
          </code>
        ),
      },
      {
        key: 'deliveryStatus',
        label: t('adminSettings.colDeliveryStatus'),
        render: (row) => (
          <Badge tone={getDeliveryStatusTone(row.deliveryStatus)} size="sm" dot>
            {row.deliveryStatus}
          </Badge>
        ),
      },
      {
        key: 'createdAt',
        label: t('adminSettings.colCreatedAt'),
        render: (row) => (
          <span className="text-[length:var(--text-xs)] text-[var(--text-muted)] tabular-nums">
            {formatDateTime(row.createdAt)}
          </span>
        ),
      },
    ],
    [formatDateTime, t]
  );

  const notificationColumns: ReadonlyArray<ColumnDef<NotificationDoc>> = useMemo(
    () => [
      {
        key: 'userId',
        label: t('adminSettings.colNotifUser'),
        render: (row) => (
          <code className="text-[length:var(--text-xs)] font-mono text-[var(--text-secondary)]">
            {row.userId}
          </code>
        ),
      },
      {
        key: 'notifType',
        label: t('adminSettings.colNotifType'),
        render: (row) => (
          <Badge tone="accent" size="sm">
            {row.notifType}
          </Badge>
        ),
      },
      {
        key: 'title',
        label: t('adminSettings.colNotifTitle'),
        render: (row) => (
          <div className="space-y-0.5 max-w-md">
            <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
              {row.title}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] line-clamp-2">
              {row.message}
            </p>
          </div>
        ),
      },
      {
        key: 'isRead',
        label: t('adminSettings.colNotifRead'),
        render: (row) => (
          <Badge tone={row.isRead ? 'success' : 'warning'} size="sm">
            {row.isRead
              ? t('adminSettings.notifReadYes')
              : t('adminSettings.notifReadNo')}
          </Badge>
        ),
      },
      {
        key: 'createdAt',
        label: t('adminSettings.colCreatedAt'),
        render: (row) => (
          <span className="text-[length:var(--text-xs)] text-[var(--text-muted)] tabular-nums">
            {formatDateTime(row.createdAt)}
          </span>
        ),
      },
    ],
    [formatDateTime, t]
  );

  const activeConfig = draftConfigMap ? draftConfigMap[activeCategory] : null;
  const activeEntryMeta = settingsRecord ? settingsRecord[activeCategory] : null;

  return (
    <DataStateBoundary
      loading={loading}
      error={error}
      accessDecision={accessDecision}
      isEmpty={!draftConfigMap}
      skeletonVariant="kpi"
      onRetry={() => void loadSettingsAndHealth()}
    >
      <div className="space-y-[var(--space-6)]">
        {/* Başlık & Üst Eylemler */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] tracking-tight">
              {t('adminSettings.pageTitle')}
            </h1>
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
              {t('adminSettings.pageSubtitle')}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            leftIcon={<RefreshCw className="h-4 w-4" />}
            onClick={() => void loadSettingsAndHealth()}
          >
            {t('common.refresh')}
          </Button>
        </div>

        {/* Üst 3 KPI Kartı */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-[var(--space-4)]">
          <Card variant="glass" padding="md">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5">
                <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)]">
                  {t('adminSettings.kpiDeliveryRateLabel')}
                </span>
                <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] tabular-nums">
                  %{healthMetrics.dailyNotificationDeliveryRate}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] tabular-nums">
                  {formatNumber(healthMetrics.totalLogs24h)} log / 24s
                </p>
              </div>
              <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-success-soft)] text-[var(--status-success)] flex items-center justify-center shrink-0">
                <Activity className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
          </Card>

          <Card variant="glass" padding="md">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5">
                <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)]">
                  {t('adminSettings.kpiWhatsappFailureLabel')}
                </span>
                <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] tabular-nums">
                  %{healthMetrics.whatsappDeliveryFailureRate}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] tabular-nums">
                  {formatNumber(healthMetrics.whatsappTotal24h)} WhatsApp / 24s
                </p>
              </div>
              <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-warning-soft)] text-[var(--status-warning)] flex items-center justify-center shrink-0">
                <MessageSquareWarning className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
          </Card>

          <Card variant="glass" padding="md">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5 min-w-0">
                <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)]">
                  {t('adminSettings.kpiLastUpdateLabel')}
                </span>
                <p className="text-[length:var(--text-lg)] font-bold text-[var(--text-primary)] truncate tabular-nums">
                  {latestPersistedEntry?.updatedAt
                    ? formatDateTime(latestPersistedEntry.updatedAt)
                    : t('adminSettings.kpiNotPersistedYet')}
                </p>
                {latestPersistedEntry && (
                  <code className="text-[length:var(--text-xs)] font-mono text-[var(--text-muted)]">
                    system_settings/{latestPersistedEntry.id}
                  </code>
                )}
              </div>
              <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                <Clock className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
          </Card>
        </div>

        {/* Secret Manager Güvenlik Politikası Uyarısı */}
        <div className="rounded-[var(--radius-lg)] border border-[var(--status-warning)]/40 bg-[var(--status-warning-soft)] px-[var(--space-4)] py-[var(--space-3)] flex items-start gap-3">
          <div className="h-9 w-9 rounded-[var(--radius-md)] bg-[var(--bg-surface)]/80 text-[var(--status-warning)] flex items-center justify-center shrink-0 mt-0.5">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-0.5 min-w-0">
            <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
              {t('adminSettings.secretGuardBannerTitle')}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] leading-relaxed">
              {t('adminSettings.secretGuardBannerBody')}
            </p>
          </div>
        </div>

        {/* Süper Admin Canlıya Geçiş (Go-Live) Hazırlık Denetimi Kartı */}
        {claims.isSuperAdmin && <GoLiveReadinessCard />}

        {/* Ana Sekmeler */}
        <Tabs
          items={mainTabs}
          activeKey={activeMainTab}
          onChange={setActiveMainTab}
        />

        {/* Sekme A: Sistem Konfigürasyonu (6 Doküman) */}
        {activeMainTab === 'config' && draftConfigMap && activeConfig && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-[var(--space-6)] items-start">
            {/* Sol: 6 Kategori Seçici */}
            <div className="lg:col-span-4 space-y-2.5">
              {ALL_SYSTEM_SETTING_IDS.map((settingId) => {
                const meta = categoryMeta[settingId];
                const entry = settingsRecord?.[settingId];
                const isSelected = activeCategory === settingId;

                return (
                  <button
                    key={settingId}
                    type="button"
                    onClick={() => setActiveCategory(settingId)}
                    className={`w-full text-left p-[var(--space-4)] rounded-[var(--radius-lg)] border transition-all flex items-start justify-between gap-3 cursor-pointer ${
                      isSelected
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] shadow-[var(--shadow-sm)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)]'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        className={`h-9 w-9 rounded-[var(--radius-md)] flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                            : 'bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {meta.icon}
                      </span>
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                            {meta.title}
                          </span>
                          {meta.isCritical && (
                            <Lock
                              className="h-3.5 w-3.5 text-[var(--status-warning)] shrink-0"
                              aria-hidden="true"
                            />
                          )}
                        </div>
                        <code className="text-[length:var(--text-xs)] font-mono text-[var(--text-muted)] block truncate">
                          {settingId}
                        </code>
                      </div>
                    </div>

                    <Badge
                      tone={entry?.isPersisted ? 'success' : 'neutral'}
                      size="sm"
                    >
                      {entry?.isPersisted
                        ? t('adminSettings.persistedBadge')
                        : t('adminSettings.defaultBadge')}
                    </Badge>
                  </button>
                );
              })}
            </div>

            {/* Sağ: Seçili Kategori Formu */}
            <div className="lg:col-span-8">
              <Card
                variant="default"
                header={
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="space-y-0.5">
                      <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
                        {categoryMeta[activeCategory].title}
                      </h2>
                      <div className="flex items-center gap-2 flex-wrap">
                        <code className="text-[length:var(--text-xs)] font-mono text-[var(--text-muted)]">
                          system_settings/{activeCategory}
                        </code>
                        {activeEntryMeta?.updatedAt && (
                          <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)] tabular-nums">
                            • {formatDateTime(activeEntryMeta.updatedAt)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <Button
                        variant="outline"
                        size="sm"
                        leftIcon={<Code2 className="h-4 w-4" />}
                        onClick={() => setIsJsonDrawerOpen(true)}
                      >
                        {t('adminSettings.previewJsonCta')}
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        isSubmitting={isSavingSetting}
                        leftIcon={<Save className="h-4 w-4" />}
                        onClick={handleSaveButtonClick}
                      >
                        {t('adminSettings.saveSettingsCta')}
                      </Button>
                    </div>
                  </div>
                }
              >
                {/* 1. system */}
                {activeCategory === SYSTEM_SETTING_IDS.SYSTEM && (
                  <SystemCategoryForm
                    value={draftConfigMap.system}
                    localeOptions={localeOptions}
                    onChange={(next) =>
                      updateCategoryDraft(SYSTEM_SETTING_IDS.SYSTEM, () => next)
                    }
                  />
                )}

                {/* 2. financial */}
                {activeCategory === SYSTEM_SETTING_IDS.FINANCIAL && (
                  <FinancialCategoryForm
                    value={draftConfigMap.financial}
                    currencyOptions={currencyOptions}
                    onChange={(next) =>
                      updateCategoryDraft(
                        SYSTEM_SETTING_IDS.FINANCIAL,
                        () => next
                      )
                    }
                  />
                )}

                {/* 3. referral */}
                {activeCategory === SYSTEM_SETTING_IDS.REFERRAL && (
                  <ReferralCategoryForm
                    value={draftConfigMap.referral}
                    onChange={(next) =>
                      updateCategoryDraft(
                        SYSTEM_SETTING_IDS.REFERRAL,
                        () => next
                      )
                    }
                  />
                )}

                {/* 4. notifications */}
                {activeCategory === SYSTEM_SETTING_IDS.NOTIFICATIONS && (
                  <NotificationsCategoryForm
                    value={draftConfigMap.notifications}
                    onChange={(next) =>
                      updateCategoryDraft(
                        SYSTEM_SETTING_IDS.NOTIFICATIONS,
                        () => next
                      )
                    }
                  />
                )}

                {/* 5. security */}
                {activeCategory === SYSTEM_SETTING_IDS.SECURITY && (
                  <SecurityCategoryForm
                    value={draftConfigMap.security}
                    onChange={(next) =>
                      updateCategoryDraft(
                        SYSTEM_SETTING_IDS.SECURITY,
                        () => next
                      )
                    }
                  />
                )}

                {/* 6. curriculum_rules */}
                {activeCategory === SYSTEM_SETTING_IDS.CURRICULUM_RULES && (
                  <CurriculumRulesCategoryForm
                    value={draftConfigMap.curriculum_rules}
                    weekdayOptions={weekdayOptions}
                    onChange={(next) =>
                      updateCategoryDraft(
                        SYSTEM_SETTING_IDS.CURRICULUM_RULES,
                        () => next
                      )
                    }
                  />
                )}
              </Card>
            </div>
          </div>
        )}

        {/* Sekme B: Çok Kanallı İletişim & Otomasyon Merkezi (Faz 6.2) */}
        {activeMainTab === 'comms_hub' && <AdminCommsHubSection />}

        {/* Sekme C: Bildirim & İletişim Motoru İzleyici */}
        {activeMainTab === 'notifications_monitor' && (
          <div className="space-y-[var(--space-6)]">
            {/* İletişim Teslimat Logları */}
            <section className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
                    {t('adminSettings.commLogsTitle')}
                  </h2>
                  <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                    {t('adminSettings.commLogsSubtitle')}
                  </p>
                </div>
              </div>

              <DataTable
                columns={commLogColumns}
                data={commLogs}
                getRowKey={(row) => row.id}
                hasMore={commHasMore}
                isLoadingMore={commLoadingMore}
                onLoadMore={() => void handleLoadMoreCommLogs()}
                emptyTitle={t('adminSettings.commLogsEmptyTitle')}
                emptyDescription={t('adminSettings.commLogsEmptyDescription')}
                toolbar={
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Select
                      options={channelFilterOptions}
                      value={channelFilter}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setChannelFilter(nextVal);
                        void reloadCommunicationLogs(
                          nextVal,
                          deliveryStatusFilter
                        );
                      }}
                    />
                    <Select
                      options={deliveryStatusOptions}
                      value={deliveryStatusFilter}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setDeliveryStatusFilter(nextVal);
                        void reloadCommunicationLogs(channelFilter, nextVal);
                      }}
                    />
                  </div>
                }
              />
            </section>

            {/* Uygulama İçi Bildirim Akışı + Test Aracı */}
            <section className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
                    {t('adminSettings.notificationsTitle')}
                  </h2>
                  <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                    {t('adminSettings.notificationsSubtitle')}
                  </p>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<Send className="h-4 w-4" />}
                  onClick={() => setIsTestModalOpen(true)}
                >
                  {t('adminSettings.sendTestNotifCta')}
                </Button>
              </div>

              <DataTable
                columns={notificationColumns}
                data={notificationsList}
                getRowKey={(row) => row.id}
                hasMore={notifHasMore}
                isLoadingMore={notifLoadingMore}
                onLoadMore={() => void handleLoadMoreNotifications()}
                emptyTitle={t('adminSettings.notificationsEmptyTitle')}
                emptyDescription={t(
                  'adminSettings.notificationsEmptyDescription'
                )}
                toolbar={
                  <div className="max-w-xs">
                    <Select
                      options={notifTypeOptions}
                      value={notifTypeFilter}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setNotifTypeFilter(nextVal);
                        void reloadNotifications(nextVal);
                      }}
                    />
                  </div>
                }
              />
            </section>
          </div>
        )}
      </div>

      {/* Salt Okunur JSON Önizleme Drawer */}
      <Drawer
        open={isJsonDrawerOpen}
        onClose={() => setIsJsonDrawerOpen(false)}
        title={t('adminSettings.jsonDrawerTitle')}
        description={t('adminSettings.jsonDrawerSubtitle', {
          id: activeCategory,
        })}
        widthClassName="max-w-xl"
      >
        <pre className="p-[var(--space-4)] rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] text-[length:var(--text-xs)] font-mono text-[var(--text-primary)] overflow-x-auto leading-relaxed">
          {activeConfig ? JSON.stringify(activeConfig, null, 2) : '{}'}
        </pre>
      </Drawer>

      {/* Kritik Kategori Kaydetme Onay Modalı */}
      <ConfirmModal
        open={isConfirmCriticalOpen}
        onClose={() => setIsConfirmCriticalOpen(false)}
        onConfirm={executeSaveActiveCategory}
        isSubmitting={isSavingSetting}
        tone="primary"
        title={t('adminSettings.confirmCriticalTitle')}
        description={t('adminSettings.confirmCriticalDescription', {
          category: categoryMeta[activeCategory].title,
        })}
        confirmLabel={t('adminSettings.saveSettingsCta')}
      />

      {/* Test Bildirimi Gönderme Modalı */}
      <Modal
        open={isTestModalOpen}
        onClose={() => {
          if (!isSendingTestNotif) {
            setIsTestModalOpen(false);
          }
        }}
        title={t('adminSettings.testNotifModalTitle')}
        description={t('adminSettings.testNotifModalDesc')}
        size="md"
        footer={
          <>
            <Button
              variant="outline"
              disabled={isSendingTestNotif}
              onClick={() => setIsTestModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              isSubmitting={isSendingTestNotif}
              leftIcon={<Send className="h-4 w-4" />}
              onClick={() => void handleSendTestNotification()}
            >
              {t('adminSettings.sendTestNotifCta')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label={t('adminSettings.fieldTargetUidLabel')}
            required
            value={testTargetUserId}
            onChange={(e) => setTestTargetUserId(e.target.value)}
          />
          <Input
            label={t('adminSettings.fieldNotifTitleLabel')}
            required
            placeholder={t('adminSettings.fieldNotifTitlePlaceholder')}
            value={testTitle}
            onChange={(e) => setTestTitle(e.target.value)}
          />
          <Textarea
            label={t('adminSettings.fieldNotifMessageLabel')}
            required
            rows={4}
            maxLength={600}
            placeholder={t('adminSettings.fieldNotifMessagePlaceholder')}
            value={testMessage}
            onChange={(e) => setTestMessage(e.target.value)}
          />
        </div>
      </Modal>
    </DataStateBoundary>
  );
}

/* ============================================================================
 * 6 KİLİTİ KATEGORİ ALT FORM BİLEŞENLERİ (Tip Güvenli & Sıfır Hardcode)
 * ============================================================================ */

function SystemCategoryForm({
  value,
  localeOptions,
  onChange,
}: {
  value: SystemConfigPayload;
  localeOptions: ReadonlyArray<SelectOption>;
  onChange: (next: SystemConfigPayload) => void;
}) {
  const { t } = useI18nStore();

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input
          label={t('adminSettings.fieldPlatformName')}
          value={value.platformName}
          onChange={(e) =>
            onChange({ ...value, platformName: e.target.value })
          }
        />
        <Select
          label={t('adminSettings.fieldDefaultLocale')}
          options={localeOptions}
          value={value.defaultLocale}
          onChange={(e) =>
            onChange({ ...value, defaultLocale: e.target.value })
          }
        />
        <CitySelect
          label={t('adminSettings.fieldDefaultCity')}
          value={value.defaultCity}
          onChange={(e) => onChange({ ...value, defaultCity: e.target.value })}
        />
        <Input
          label={t('adminSettings.fieldDemoDurationHours')}
          type="number"
          min={1}
          max={720}
          value={String(value.demoDurationHours)}
          onChange={(e) =>
            onChange({
              ...value,
              demoDurationHours: Number(e.target.value) || 1,
            })
          }
        />
        <Input
          label={t('adminSettings.fieldMaxUploadSizeMb')}
          type="number"
          min={1}
          max={250}
          value={String(value.maxUploadSizeMb)}
          onChange={(e) =>
            onChange({
              ...value,
              maxUploadSizeMb: Number(e.target.value) || 1,
            })
          }
        />
        <Input
          label={t('adminSettings.fieldMaxAvatarSizeMb')}
          type="number"
          min={1}
          max={50}
          value={String(value.maxAvatarSizeMb)}
          onChange={(e) =>
            onChange({
              ...value,
              maxAvatarSizeMb: Number(e.target.value) || 1,
            })
          }
        />
      </div>

      <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
        <Switch
          checked={value.maintenanceMode}
          onChange={(checked) =>
            onChange({ ...value, maintenanceMode: checked })
          }
          label={t('adminSettings.fieldMaintenanceMode')}
          description={t('adminSettings.fieldMaintenanceModeDesc')}
        />
      </div>

      <Textarea
        label={t('adminSettings.fieldMaintenanceMessage')}
        rows={3}
        maxLength={500}
        value={value.maintenanceMessage}
        onChange={(e) =>
          onChange({ ...value, maintenanceMessage: e.target.value })
        }
      />
    </div>
  );
}

function FinancialCategoryForm({
  value,
  currencyOptions,
  onChange,
}: {
  value: FinancialConfigPayload;
  currencyOptions: ReadonlyArray<SelectOption>;
  onChange: (next: FinancialConfigPayload) => void;
}) {
  const { t } = useI18nStore();

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Select
          label={t('adminSettings.fieldCurrency')}
          options={currencyOptions}
          value={value.currency}
          onChange={(e) => onChange({ ...value, currency: e.target.value })}
        />
        <Input
          label={t('adminSettings.fieldDefaultVatRate')}
          type="number"
          min={0}
          max={100}
          value={String(value.defaultVatRate)}
          onChange={(e) =>
            onChange({
              ...value,
              defaultVatRate: Number(e.target.value) || 0,
            })
          }
        />
        <Input
          label={t('adminSettings.fieldCoachPrepaidFee')}
          type="number"
          min={0}
          value={String(value.coachPrepaid28dPerStudent)}
          onChange={(e) =>
            onChange({
              ...value,
              coachPrepaid28dPerStudent: Number(e.target.value) || 0,
            })
          }
        />
        <Input
          label={t('adminSettings.fieldGracePeriodDays')}
          type="number"
          min={0}
          max={30}
          value={String(value.gracePeriodDays)}
          onChange={(e) =>
            onChange({
              ...value,
              gracePeriodDays: Number(e.target.value) || 0,
            })
          }
        />
      </div>

      <div className="space-y-3 pt-4 border-t border-[var(--border-subtle)]">
        <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
          {t('adminSettings.sectionPrepaidTiers')}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Input
            label={t('adminSettings.fieldTierBronze')}
            type="number"
            min={0}
            value={String(value.prepaidTiers.bronze)}
            onChange={(e) =>
              onChange({
                ...value,
                prepaidTiers: {
                  ...value.prepaidTiers,
                  bronze: Number(e.target.value) || 0,
                },
              })
            }
          />
          <Input
            label={t('adminSettings.fieldTierSilver')}
            type="number"
            min={0}
            value={String(value.prepaidTiers.silver)}
            onChange={(e) =>
              onChange({
                ...value,
                prepaidTiers: {
                  ...value.prepaidTiers,
                  silver: Number(e.target.value) || 0,
                },
              })
            }
          />
          <Input
            label={t('adminSettings.fieldTierGold')}
            type="number"
            min={0}
            value={String(value.prepaidTiers.gold)}
            onChange={(e) =>
              onChange({
                ...value,
                prepaidTiers: {
                  ...value.prepaidTiers,
                  gold: Number(e.target.value) || 0,
                },
              })
            }
          />
        </div>
      </div>

      <div className="space-y-3 pt-4 border-t border-[var(--border-subtle)]">
        <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
          {t('adminSettings.sectionQuotaPackages')}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <Input
            label={t('adminSettings.fieldPkgTutor10')}
            type="number"
            min={0}
            value={String(value.quotaPackages.tutor_10)}
            onChange={(e) =>
              onChange({
                ...value,
                quotaPackages: {
                  ...value.quotaPackages,
                  tutor_10: Number(e.target.value) || 0,
                },
              })
            }
          />
          <Input
            label={t('adminSettings.fieldPkgTutor25')}
            type="number"
            min={0}
            value={String(value.quotaPackages.tutor_25)}
            onChange={(e) =>
              onChange({
                ...value,
                quotaPackages: {
                  ...value.quotaPackages,
                  tutor_25: Number(e.target.value) || 0,
                },
              })
            }
          />
          <Input
            label={t('adminSettings.fieldPkgStoreStandard')}
            type="number"
            min={0}
            value={String(value.quotaPackages.store_standard)}
            onChange={(e) =>
              onChange({
                ...value,
                quotaPackages: {
                  ...value.quotaPackages,
                  store_standard: Number(e.target.value) || 0,
                },
              })
            }
          />
          <Input
            label={t('adminSettings.fieldPkgLibraryPro')}
            type="number"
            min={0}
            value={String(value.quotaPackages.library_pro)}
            onChange={(e) =>
              onChange({
                ...value,
                quotaPackages: {
                  ...value.quotaPackages,
                  library_pro: Number(e.target.value) || 0,
                },
              })
            }
          />
          <Input
            label={t('adminSettings.fieldPkgInstitution100')}
            type="number"
            min={0}
            value={String(value.quotaPackages.institution_100)}
            onChange={(e) =>
              onChange({
                ...value,
                quotaPackages: {
                  ...value.quotaPackages,
                  institution_100: Number(e.target.value) || 0,
                },
              })
            }
          />
        </div>
      </div>
    </div>
  );
}

function ReferralCategoryForm({
  value,
  onChange,
}: {
  value: ReferralConfigPayload;
  onChange: (next: ReferralConfigPayload) => void;
}) {
  const { t } = useI18nStore();

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
          <Switch
            checked={value.isEnabled}
            onChange={(checked) => onChange({ ...value, isEnabled: checked })}
            label={t('adminSettings.fieldReferralEnabled')}
            description={t('adminSettings.fieldReferralEnabledDesc')}
          />
        </div>
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
          <Switch
            checked={value.chocolateBankEnabled}
            onChange={(checked) =>
              onChange({ ...value, chocolateBankEnabled: checked })
            }
            label={t('adminSettings.fieldChocolateBankEnabled')}
            description={t('adminSettings.fieldChocolateBankDesc')}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input
          label={t('adminSettings.fieldInviterBonus')}
          type="number"
          min={0}
          value={String(value.inviterBonusAmount)}
          onChange={(e) =>
            onChange({
              ...value,
              inviterBonusAmount: Number(e.target.value) || 0,
            })
          }
        />
        <Input
          label={t('adminSettings.fieldInviteeBonus')}
          type="number"
          min={0}
          value={String(value.inviteeBonusAmount)}
          onChange={(e) =>
            onChange({
              ...value,
              inviteeBonusAmount: Number(e.target.value) || 0,
            })
          }
        />
        <Input
          label={t('adminSettings.fieldChocolateThreshold')}
          type="number"
          min={1}
          value={String(value.chocolateRewardThreshold)}
          onChange={(e) =>
            onChange({
              ...value,
              chocolateRewardThreshold: Number(e.target.value) || 1,
            })
          }
        />
        <Input
          label={t('adminSettings.fieldMonthlyMaxRewards')}
          type="number"
          min={1}
          value={String(value.monthlyMaxRewardCount)}
          onChange={(e) =>
            onChange({
              ...value,
              monthlyMaxRewardCount: Number(e.target.value) || 1,
            })
          }
        />
      </div>
    </div>
  );
}

function NotificationsCategoryForm({
  value,
  onChange,
}: {
  value: NotificationsConfigPayload;
  onChange: (next: NotificationsConfigPayload) => void;
}) {
  const { t } = useI18nStore();

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
          {t('adminSettings.sectionChannels')}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
            <Switch
              checked={value.channels.inApp}
              onChange={(checked) =>
                onChange({
                  ...value,
                  channels: { ...value.channels, inApp: checked },
                })
              }
              label={t('adminSettings.channelInApp')}
            />
          </div>
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
            <Switch
              checked={value.channels.email}
              onChange={(checked) =>
                onChange({
                  ...value,
                  channels: { ...value.channels, email: checked },
                })
              }
              label={t('adminSettings.channelEmail')}
            />
          </div>
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
            <Switch
              checked={value.channels.whatsapp}
              onChange={(checked) =>
                onChange({
                  ...value,
                  channels: { ...value.channels, whatsapp: checked },
                })
              }
              label={t('adminSettings.channelWhatsapp')}
            />
          </div>
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
            <Switch
              checked={value.channels.push}
              onChange={(checked) =>
                onChange({
                  ...value,
                  channels: { ...value.channels, push: checked },
                })
              }
              label={t('adminSettings.channelPush')}
            />
          </div>
        </div>
      </div>

      <div className="space-y-3 pt-4 border-t border-[var(--border-subtle)]">
        <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
          {t('adminSettings.sectionTemplateNames')}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label={t('adminSettings.fieldTplWelcome')}
            value={value.templateNames.welcome}
            onChange={(e) =>
              onChange({
                ...value,
                templateNames: {
                  ...value.templateNames,
                  welcome: e.target.value,
                },
              })
            }
          />
          <Input
            label={t('adminSettings.fieldTplCoachReminder')}
            value={value.templateNames.coachReminder}
            onChange={(e) =>
              onChange({
                ...value,
                templateNames: {
                  ...value.templateNames,
                  coachReminder: e.target.value,
                },
              })
            }
          />
          <Input
            label={t('adminSettings.fieldTplPaymentAlert')}
            value={value.templateNames.paymentAlert}
            onChange={(e) =>
              onChange({
                ...value,
                templateNames: {
                  ...value.templateNames,
                  paymentAlert: e.target.value,
                },
              })
            }
          />
          <Input
            label={t('adminSettings.fieldTplExamPublished')}
            value={value.templateNames.examPublished}
            onChange={(e) =>
              onChange({
                ...value,
                templateNames: {
                  ...value.templateNames,
                  examPublished: e.target.value,
                },
              })
            }
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-[var(--border-subtle)]">
        <Input
          label={t('adminSettings.fieldQuietHoursStart')}
          type="time"
          value={value.quietHoursStart}
          onChange={(e) =>
            onChange({ ...value, quietHoursStart: e.target.value })
          }
        />
        <Input
          label={t('adminSettings.fieldQuietHoursEnd')}
          type="time"
          value={value.quietHoursEnd}
          onChange={(e) =>
            onChange({ ...value, quietHoursEnd: e.target.value })
          }
        />
      </div>
    </div>
  );
}

function SecurityCategoryForm({
  value,
  onChange,
}: {
  value: SecurityConfigPayload;
  onChange: (next: SecurityConfigPayload) => void;
}) {
  const { t } = useI18nStore();

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
          {t('adminSettings.sectionRateLimits')}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label={t('adminSettings.fieldRateLogin')}
            type="number"
            min={1}
            value={String(value.rateLimits.loginMaxAttemptsPerMin)}
            onChange={(e) =>
              onChange({
                ...value,
                rateLimits: {
                  ...value.rateLimits,
                  loginMaxAttemptsPerMin: Number(e.target.value) || 1,
                },
              })
            }
          />
          <Input
            label={t('adminSettings.fieldRateOtp')}
            type="number"
            min={1}
            value={String(value.rateLimits.otpMaxAttemptsPerHour)}
            onChange={(e) =>
              onChange({
                ...value,
                rateLimits: {
                  ...value.rateLimits,
                  otpMaxAttemptsPerHour: Number(e.target.value) || 1,
                },
              })
            }
          />
          <Input
            label={t('adminSettings.fieldRateApi')}
            type="number"
            min={10}
            value={String(value.rateLimits.apiRequestsPerMin)}
            onChange={(e) =>
              onChange({
                ...value,
                rateLimits: {
                  ...value.rateLimits,
                  apiRequestsPerMin: Number(e.target.value) || 10,
                },
              })
            }
          />
          <Input
            label={t('adminSettings.fieldSessionTimeout')}
            type="number"
            min={15}
            max={1440}
            value={String(value.sessionTimeoutMinutes)}
            onChange={(e) =>
              onChange({
                ...value,
                sessionTimeoutMinutes: Number(e.target.value) || 15,
              })
            }
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-[var(--border-subtle)]">
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
          <Switch
            checked={value.discoveryContactMaskingEnabled}
            onChange={(checked) =>
              onChange({ ...value, discoveryContactMaskingEnabled: checked })
            }
            label={t('adminSettings.fieldDiscoveryMasking')}
            description={t('adminSettings.fieldDiscoveryMaskingDesc')}
          />
        </div>
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
          <Switch
            checked={value.antiPoachingDefaultEnabled}
            onChange={(checked) =>
              onChange({ ...value, antiPoachingDefaultEnabled: checked })
            }
            label={t('adminSettings.fieldAntiPoaching')}
            description={t('adminSettings.fieldAntiPoachingDesc')}
          />
        </div>
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 sm:col-span-2">
          <Switch
            checked={value.bypassPhoneVerification}
            onChange={(checked) =>
              onChange({ ...value, bypassPhoneVerification: checked })
            }
            label={t('adminSettings.fieldBypassPhoneVerification')}
            description={t('adminSettings.fieldBypassPhoneVerificationDesc')}
          />
        </div>
      </div>
    </div>
  );
}

function CurriculumRulesCategoryForm({
  value,
  weekdayOptions,
  onChange,
}: {
  value: CurriculumRulesConfigPayload;
  weekdayOptions: ReadonlyArray<SelectOption>;
  onChange: (next: CurriculumRulesConfigPayload) => void;
}) {
  const { t } = useI18nStore();

  const toggleExamType = (examType: string): void => {
    const exists = value.activeExamTypes.includes(examType);
    const nextList = exists
      ? value.activeExamTypes.filter((item) => item !== examType)
      : [...value.activeExamTypes, examType];
    onChange({
      ...value,
      activeExamTypes: nextList,
    });
  };

  return (
    <div className="space-y-6">
      <div className="space-y-2.5">
        <label className="block text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
          {t('adminSettings.fieldActiveExamTypes')}
        </label>
        <div className="flex flex-wrap gap-2">
          {EXAM_TYPE_OPTIONS.map((examType) => {
            const selected = value.activeExamTypes.includes(examType);
            return (
              <button
                key={examType}
                type="button"
                onClick={() => toggleExamType(examType)}
                className={`px-3.5 py-2 rounded-[var(--radius-md)] text-[length:var(--text-sm)] font-medium border transition-colors cursor-pointer ${
                  selected
                    ? 'bg-[var(--accent-primary)] text-[var(--text-on-accent)] border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                {examType}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input
          label={t('adminSettings.fieldMaxActiveCourseOrgs')}
          type="number"
          min={1}
          value={String(value.maxActiveCourseOrgs)}
          onChange={(e) =>
            onChange({
              ...value,
              maxActiveCourseOrgs: Number(e.target.value) || 1,
            })
          }
        />
        <Input
          label={t('adminSettings.fieldMaxActiveCoaches')}
          type="number"
          min={1}
          value={String(value.maxActiveCoaches)}
          onChange={(e) =>
            onChange({
              ...value,
              maxActiveCoaches: Number(e.target.value) || 1,
            })
          }
        />
        <Input
          label={t('adminSettings.fieldFreeStudentAiQuota')}
          type="number"
          min={0}
          value={String(value.freeStudentDefaultAiQuota)}
          onChange={(e) =>
            onChange({
              ...value,
              freeStudentDefaultAiQuota: Number(e.target.value) || 0,
            })
          }
        />
        <Select
          label={t('adminSettings.fieldWeeklyAutoPublishDay')}
          options={weekdayOptions}
          value={value.weeklyProgramAutoPublishDay}
          onChange={(e) =>
            onChange({ ...value, weeklyProgramAutoPublishDay: e.target.value })
          }
        />
      </div>

      <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
        <Switch
          checked={value.requireCoachApprovalForPublish}
          onChange={(checked) =>
            onChange({ ...value, requireCoachApprovalForPublish: checked })
          }
          label={t('adminSettings.fieldRequireCoachApproval')}
          description={t('adminSettings.fieldRequireCoachApprovalDesc')}
        />
      </div>
    </div>
  );
}
