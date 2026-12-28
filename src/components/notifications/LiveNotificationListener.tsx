// FILE: src/components/notifications/LiveNotificationListener.tsx
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, Bell, Calendar, CreditCard, FileText, Megaphone, MessageSquare, X,
} from 'lucide-react';
import { callMarkNotificationsRead } from '@/lib/services/functions-client.service';
import { useLiveUserNotifications } from '@/lib/services/notifications.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  formatNotificationRelativeTime,
  sanitizeNotificationActionUrl,
  type NotificationCategory,
  type UserNotificationItem,
} from '@/lib/utils/notification-listener-guard';

export interface LiveNotificationListenerProps {
  userUid: string | null;
  onNavigate?: (routePath: string) => void;
}

const MAX_VISIBLE_TOASTS = 2;
const TOAST_AUTO_DISMISS_MS = 5_500;

function renderCategoryIcon(category: NotificationCategory) {
  switch (category) {
    case 'program':
    case 'exam':
      return <FileText size={16} aria-hidden={true} />;
    case 'appointment':
      return <Calendar size={16} aria-hidden={true} />;
    case 'payment':
      return <CreditCard size={16} aria-hidden={true} />;
    case 'chat':
      return <MessageSquare size={16} aria-hidden={true} />;
    case 'announcement':
      return <Megaphone size={16} aria-hidden={true} />;
    case 'reminder':
      return <AlertTriangle size={16} aria-hidden={true} />;
    default:
      return <Bell size={16} aria-hidden={true} />;
  }
}

export function LiveNotificationListener({ userUid, onNavigate }: LiveNotificationListenerProps) {
  const { t } = useI18nStore();
  const [visibleToasts, setVisibleToasts] = useState<UserNotificationItem[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const clearAllTimers = useCallback(() => {
    for (const timer of timersRef.current.values()) clearTimeout(timer);
    timersRef.current.clear();
  }, []);

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setVisibleToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  useEffect(() => {
    clearAllTimers();
    setVisibleToasts([]);
  }, [userUid, clearAllTimers]);

  useEffect(() => () => clearAllTimers(), [clearAllTimers]);

  const handleNewArrivals = useCallback((newItems: UserNotificationItem[]) => {
    if (newItems.length === 0) return;
    setVisibleToasts((prev) => {
      const existingIds = new Set(prev.map((entry) => entry.id));
      const incoming = newItems.filter((entry) => !existingIds.has(entry.id));
      if (incoming.length === 0) return prev;
      const merged = [...incoming, ...prev];
      const kept = merged.slice(0, MAX_VISIBLE_TOASTS);
      for (const dropped of merged.slice(MAX_VISIBLE_TOASTS)) {
        const oldTimer = timersRef.current.get(dropped.id);
        if (oldTimer !== undefined) {
          clearTimeout(oldTimer);
          timersRef.current.delete(dropped.id);
        }
      }
      for (const added of incoming) {
        if (kept.some((entry) => entry.id === added.id)) {
          const timer = setTimeout(() => dismissToast(added.id), TOAST_AUTO_DISMISS_MS);
          timersRef.current.set(added.id, timer);
        }
      }
      return kept;
    });
  }, [dismissToast]);

  useLiveUserNotifications(userUid, handleNewArrivals);

  const handleToastClick = (item: UserNotificationItem) => {
    dismissToast(item.id);
    if (!item.read) {
      void callMarkNotificationsRead({ notificationIds: [item.id] }).catch(() => undefined);
    }
    const safePath = sanitizeNotificationActionUrl(item.actionUrl);
    if (!safePath) return;
    if (onNavigate) onNavigate(safePath);
    else if (typeof window !== 'undefined') {
      window.history.pushState(null, '', safePath);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  if (visibleToasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="fixed top-[calc(var(--topbar-height,62px)+0.75rem)] right-3 sm:right-4 z-[calc(var(--z-floating,50)+10)] flex flex-col gap-2.5 w-[min(92vw,380px)] pointer-events-none"
    >
      {visibleToasts.map((item) => {
        const safePath = sanitizeNotificationActionUrl(item.actionUrl);
        const isUrgent = item.urgent === true;
        return (
          <div
            key={item.id}
            role="status"
            className={`pointer-events-auto rounded-[var(--shell-radius-lg,16px)] border bg-[var(--bg-elevated)] shadow-[var(--shadow-glass)] backdrop-blur-[12px] p-3.5 transition-all ${
              isUrgent ? 'border-[var(--status-danger)]' : 'border-[var(--border-subtle)]'
            }`}
          >
            <div className="flex items-start gap-3 min-w-0">
              <span
                aria-hidden="true"
                className={`h-8 w-8 rounded-[var(--radius-md)] shrink-0 flex items-center justify-center ${
                  isUrgent
                    ? 'bg-[var(--status-danger-soft)] text-[var(--status-danger)]'
                    : 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                }`}
              >
                {renderCategoryIcon(item.category)}
              </span>
              <button
                type="button"
                onClick={() => handleToastClick(item)}
                className="flex-1 min-w-0 text-left focus-visible:outline-2 focus-visible:outline-[var(--border-focus)] rounded-[var(--radius-sm)] cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--accent-primary)] truncate">
                    {t('notificationsUi.newNotificationPrefix')}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                    {formatNotificationRelativeTime(item.createdAtMs)}
                  </span>
                </div>
                <p className="text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)] truncate mt-0.5">
                  {item.title}
                </p>
                {item.body && (
                  <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] line-clamp-2 mt-0.5 leading-snug">
                    {item.body}
                  </p>
                )}
                {safePath && (
                  <span className="inline-block text-[11px] font-medium text-[var(--accent-primary)] mt-1">
                    {safePath}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => dismissToast(item.id)}
                aria-label={t('notificationsUi.closeToast')}
                className="h-7 w-7 shrink-0 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] inline-flex items-center justify-center transition-colors cursor-pointer"
              >
                <X size={14} aria-hidden={true} />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
