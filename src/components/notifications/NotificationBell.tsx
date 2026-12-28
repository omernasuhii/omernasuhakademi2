// FILE: src/components/notifications/NotificationBell.tsx
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Bell, BellOff, Calendar, Check, CheckCheck, CreditCard, FileText, Megaphone, MessageSquare,
} from 'lucide-react';
import { ResponsiveTabs, type ResponsiveTabItem } from '@/components/ui/ResponsiveTabs';
import {
  callGetPushChannelStatus,
  callMarkNotificationsRead,
  type GetPushChannelStatusResult,
} from '@/lib/services/functions-client.service';
import {
  getBrowserPushSupportState,
  requestAndRegisterWebPushToken,
  useLiveUserNotifications,
  type BrowserPushSupportState,
} from '@/lib/services/notifications.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { toast } from '@/lib/stores/toast.store';
import {
  formatNotificationBadgeCount,
  formatNotificationRelativeTime,
  sanitizeNotificationActionUrl,
  type NotificationCategory,
  type UserNotificationItem,
} from '@/lib/utils/notification-listener-guard';

export interface NotificationBellProps {
  userUid: string | null;
  onNavigate?: (routePath: string) => void;
}

type BellTabId = 'all' | 'unread';

function renderCategoryIcon(category: NotificationCategory) {
  if (category === 'program' || category === 'exam') return <FileText size={15} aria-hidden={true} />;
  if (category === 'appointment') return <Calendar size={15} aria-hidden={true} />;
  if (category === 'payment') return <CreditCard size={15} aria-hidden={true} />;
  if (category === 'chat') return <MessageSquare size={15} aria-hidden={true} />;
  if (category === 'announcement') return <Megaphone size={15} aria-hidden={true} />;
  if (category === 'reminder') return <AlertTriangle size={15} aria-hidden={true} />;
  return <Bell size={15} aria-hidden={true} />;
}

export function NotificationBell({ userUid, onNavigate }: NotificationBellProps) {
  const { t } = useI18nStore();
  const { items, unreadCount, isLoading } = useLiveUserNotifications(userUid);

  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<BellTabId>('all');
  const [isMarkingAll, setIsMarkingAll] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [pushSupport, setPushSupport] = useState<BrowserPushSupportState>(() => getBrowserPushSupportState());
  const [pushStatus, setPushStatus] = useState<GetPushChannelStatusResult | null>(null);
  const [isEnablingPush, setIsEnablingPush] = useState(false);
  const [pushConfigMissing, setPushConfigMissing] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const hasFetchedPushRef = useRef(false);

  const loadPushStatus = useCallback(async () => {
    if (!userUid) return;
    try { setPushStatus(await callGetPushChannelStatus()); } catch { /* Geçici push durum hatası yoksayılır */ }
  }, [userUid]);

  useEffect(() => {
    hasFetchedPushRef.current = false;
    setPushStatus(null);
    setIsOpen(false);
    setPushConfigMissing(false);
    setPushSupport(getBrowserPushSupportState());
  }, [userUid]);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    setPushSupport(getBrowserPushSupportState());
    if (!hasFetchedPushRef.current && userUid) {
      hasFetchedPushRef.current = true;
      void loadPushStatus();
    }
    const onMouseDown = (event: globalThis.MouseEvent) => {
      if (event.target instanceof Node && containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, userUid, loadPushStatus]);

  const badgeText = formatNotificationBadgeCount(unreadCount);
  const tabs = useMemo<ResponsiveTabItem<BellTabId>[]>(() => [
    { id: 'all', label: t('notificationsUi.tabAll'), badge: items.length > 0 ? items.length : null },
    { id: 'unread', label: t('notificationsUi.tabUnread'), badge: unreadCount > 0 ? unreadCount : null },
  ], [t, items.length, unreadCount]);

  const visibleItems = useMemo(
    () => (activeTab === 'unread' ? items.filter((item) => !item.read) : items),
    [activeTab, items]
  );

  const handleMarkSingleRead = async (notificationId: string) => {
    if (markingId) return;
    setMarkingId(notificationId);
    try {
      await callMarkNotificationsRead({ notificationIds: [notificationId] });
    } catch {
      toast.error(t('errors.defaultMessage'));
    } finally {
      setMarkingId((prev) => (prev === notificationId ? null : prev));
    }
  };

  const handleMarkAllRead = async () => {
    if (isMarkingAll || unreadCount === 0) return;
    setIsMarkingAll(true);
    try {
      await callMarkNotificationsRead({ markAll: true });
    } catch {
      toast.error(t('errors.defaultMessage'));
    } finally {
      setIsMarkingAll(false);
    }
  };

  const handleItemNavigate = (item: UserNotificationItem) => {
    if (!item.read) void callMarkNotificationsRead({ notificationIds: [item.id] }).catch(() => undefined);
    const safePath = sanitizeNotificationActionUrl(item.actionUrl);
    if (!safePath) return;
    setIsOpen(false);
    if (onNavigate) onNavigate(safePath);
    else if (typeof window !== 'undefined') {
      window.history.pushState(null, '', safePath);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  const handleEnablePush = async () => {
    if (isEnablingPush) return;
    setIsEnablingPush(true);
    setPushConfigMissing(false);
    try {
      const result = await requestAndRegisterWebPushToken();
      setPushSupport(getBrowserPushSupportState());
      if (result.ok) {
        toast.success(t('notificationsUi.pushEnabledSuccess'));
        await loadPushStatus();
      } else if (result.reason === 'missing_vapid_key') {
        setPushConfigMissing(true);
      } else if (result.reason === 'server_error' || result.reason === 'token_unavailable') {
        toast.error(t('errors.defaultMessage'));
      }
    } finally {
      setIsEnablingPush(false);
    }
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={t('notificationsUi.bellAriaLabel')}
        title={t('notificationsUi.title')}
        className="relative h-10 w-10 shrink-0 rounded-[var(--shell-radius-md,12px)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center transition-colors cursor-pointer"
      >
        <Bell size={17} aria-hidden={true} />
        {badgeText && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-[var(--radius-full)] bg-[var(--status-danger)] text-[var(--text-on-danger)] text-[10px] font-bold leading-none inline-flex items-center justify-center shadow-[var(--shadow-sm)]">
            {badgeText}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label={t('notificationsUi.title')}
          className="fixed sm:absolute right-2 sm:right-0 top-[calc(var(--topbar-height,62px)+0.5rem)] sm:top-full sm:mt-2 w-[min(94vw,380px)] rounded-[var(--shell-radius-lg,16px)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-[var(--shadow-glass)] z-[calc(var(--z-topbar,30)+20)] overflow-hidden flex flex-col max-h-[min(78vh,520px)]"
        >
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
            <h2 className="text-[length:var(--text-sm)] font-bold text-[var(--text-primary)] truncate">
              {t('notificationsUi.title')}
            </h2>
            <button
              type="button"
              disabled={isMarkingAll || unreadCount === 0}
              onClick={() => void handleMarkAllRead()}
              className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--accent-primary)] hover:underline disabled:opacity-45 disabled:no-underline disabled:cursor-not-allowed cursor-pointer shrink-0"
            >
              <CheckCheck size={14} aria-hidden={true} />
              <span>{isMarkingAll ? t('notificationsUi.markingAllRead') : t('notificationsUi.markAllRead')}</span>
            </button>
          </div>

          <div className="px-3 pt-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <ResponsiveTabs<BellTabId>
              tabs={tabs}
              activeTab={activeTab}
              onChange={setActiveTab}
              ariaLabel={t('notificationsUi.title')}
              variant="underline"
              size="sm"
            />
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]">
            {isLoading ? (
              <div className="p-4 space-y-3" aria-busy="true">
                <div className="h-14 rounded-[var(--radius-md)] bg-[var(--bg-surface)] animate-pulse" />
                <div className="h-14 rounded-[var(--radius-md)] bg-[var(--bg-surface)] animate-pulse" />
                <div className="h-14 rounded-[var(--radius-md)] bg-[var(--bg-surface)] animate-pulse" />
              </div>
            ) : visibleItems.length === 0 ? (
              <div className="px-4 py-8 text-center space-y-2">
                <div className="mx-auto h-10 w-10 rounded-full bg-[var(--bg-surface)] text-[var(--text-muted)] flex items-center justify-center">
                  <Bell size={18} aria-hidden={true} />
                </div>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {activeTab === 'unread' ? t('notificationsUi.emptyUnread') : t('notificationsUi.emptyAll')}
                </p>
              </div>
            ) : (
              visibleItems.map((item) => {
                const isUnread = !item.read;
                const safePath = sanitizeNotificationActionUrl(item.actionUrl);
                const iconTone = item.urgent
                  ? 'bg-[var(--status-danger-soft)] text-[var(--status-danger)]'
                  : isUnread
                    ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-muted)]';
                return (
                  <div
                    key={item.id}
                    className={`px-4 py-3 flex items-start gap-3 transition-colors ${
                      isUnread ? 'bg-[color-mix(in_srgb,var(--accent-primary)_6%,transparent)]' : ''
                    } hover:bg-[var(--bg-surface-hover)]`}
                  >
                    <span aria-hidden="true" className={`h-8 w-8 rounded-[var(--radius-md)] shrink-0 flex items-center justify-center mt-0.5 ${iconTone}`}>
                      {renderCategoryIcon(item.category)}
                    </span>
                    <div
                      onClick={() => handleItemNavigate(item)}
                      role={safePath ? 'button' : undefined}
                      tabIndex={safePath ? 0 : undefined}
                      onKeyDown={(e) => {
                        if (safePath && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          handleItemNavigate(item);
                        }
                      }}
                      className={`flex-1 min-w-0 ${safePath ? 'cursor-pointer' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          {isUnread && <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[var(--accent-primary)] shrink-0" />}
                          <span className="text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)] truncate">{item.title}</span>
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                          {formatNotificationRelativeTime(item.createdAtMs)}
                        </span>
                      </div>
                      {item.body && (
                        <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] line-clamp-2 mt-0.5 leading-snug">
                          {item.body}
                        </p>
                      )}
                    </div>
                    {isUnread && (
                      <button
                        type="button"
                        disabled={markingId === item.id}
                        onClick={(e) => { e.stopPropagation(); void handleMarkSingleRead(item.id); }}
                        aria-label={t('notificationsUi.markReadAria')}
                        title={t('notificationsUi.markReadAria')}
                        className="h-7 w-7 shrink-0 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--accent-primary-soft)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] inline-flex items-center justify-center transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        <Check size={13} aria-hidden={true} />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {pushSupport !== 'unsupported' && (
            <div className="px-4 py-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between gap-2">
              {pushConfigMissing ? (
                <span className="text-[11px] text-[var(--text-muted)] leading-snug">{t('notificationsUi.pushMissingConfigHint')}</span>
              ) : pushSupport === 'denied' ? (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                  <BellOff size={13} aria-hidden={true} className="shrink-0" />
                  <span>{t('notificationsUi.pushDeniedHint')}</span>
                </span>
              ) : pushSupport === 'granted' && pushStatus?.ready ? (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--status-success)]">
                  <Check size={13} aria-hidden={true} className="shrink-0" />
                  <span>{t('notificationsUi.pushActiveLabel', { count: Math.max(1, pushStatus.activeDeviceCount) })}</span>
                </span>
              ) : (
                <button
                  type="button"
                  disabled={isEnablingPush}
                  onClick={() => void handleEnablePush()}
                  className="w-full min-h-[34px] px-3 rounded-[var(--radius-md)] border border-[color-mix(in_srgb,var(--accent-primary)_35%,transparent)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] hover:bg-[color-mix(in_srgb,var(--accent-primary)_22%,transparent)] text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <Bell size={13} aria-hidden={true} />
                  <span>{isEnablingPush ? t('notificationsUi.pushEnabling') : t('notificationsUi.pushEnableButton')}</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
