// FILE: src/lib/services/notifications.service.ts
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection, limit, onSnapshot, query, where, type DocumentData, type Unsubscribe,
} from 'firebase/firestore';
import { app, db } from '@/lib/infra/firebase';
import { errorService } from '@/lib/services/error.service';
import { callSaveUserFcmToken } from '@/lib/services/functions-client.service';
import { safeSortByDateDesc, safeTimestampToMs } from '@/lib/utils/firestore-safe';
import {
  evaluateInitialLoadAndSelectToasts,
  normalizeNotificationCategory,
  sanitizeNotificationActionUrl,
  type NotificationChangeEvent,
  type UserNotificationItem,
} from '@/lib/utils/notification-listener-guard';

export type BrowserPushSupportState = 'unsupported' | 'default' | 'granted' | 'denied';

export type RegisterWebPushTokenResult =
  | { ok: true; deviceId: string }
  | { ok: false; reason: 'unsupported' | 'denied' | 'missing_vapid_key' | 'token_unavailable' | 'server_error' };

export interface LiveNotificationsSnapshotState {
  items: UserNotificationItem[];
  isLoading: boolean;
  error: string | null;
}

interface NotificationSubscriber {
  onState: (state: LiveNotificationsSnapshotState) => void;
  onNewArrivals?: (newItems: UserNotificationItem[]) => void;
}

interface NotificationChannel {
  uid: string;
  subscribers: Set<NotificationSubscriber>;
  items: UserNotificationItem[];
  isLoading: boolean;
  error: string | null;
  hasReceivedInitialSnapshot: boolean;
  seenIds: Set<string>;
  unsubscribe: Unsubscribe | null;
}

const NOTIFICATIONS_QUERY_LIMIT = 30;
const channels = new Map<string, NotificationChannel>();

function mapNotificationDoc(docId: string, data: DocumentData, fallbackUserId: string): UserNotificationItem {
  const rawBody = typeof data['message'] === 'string'
    ? data['message']
    : (typeof data['body'] === 'string' ? data['body'] : '');
  const rawActionUrl = typeof data['actionLink'] === 'string'
    ? data['actionLink']
    : (typeof data['actionUrl'] === 'string' ? data['actionUrl'] : null);
  const rawPriority = typeof data['priority'] === 'string' ? data['priority'].toLowerCase() : '';
  const urgent = data['urgent'] === true || data['isUrgent'] === true || rawPriority === 'urgent' || rawPriority === 'high';

  return {
    id: docId,
    userId: typeof data['userId'] === 'string' ? data['userId'] : fallbackUserId,
    title: typeof data['title'] === 'string' ? data['title'] : '',
    body: rawBody,
    category: normalizeNotificationCategory(data['category'] ?? data['notifType']),
    read: Boolean(data['isRead'] ?? data['read']),
    urgent,
    actionUrl: sanitizeNotificationActionUrl(rawActionUrl),
    createdAtMs: safeTimestampToMs(data['createdAt'], 0),
    readAtMs: data['readAt'] ? safeTimestampToMs(data['readAt'], 0) || null : null,
    isDeleted: data['isDeleted'] === true,
  };
}

function broadcastChannelState(channel: NotificationChannel): void {
  const payload: LiveNotificationsSnapshotState = {
    items: channel.items,
    isLoading: channel.isLoading,
    error: channel.error,
  };
  for (const sub of channel.subscribers) sub.onState(payload);
}

function createNotificationChannel(uid: string): NotificationChannel {
  const channel: NotificationChannel = {
    uid,
    subscribers: new Set<NotificationSubscriber>(),
    items: [],
    isLoading: true,
    error: null,
    hasReceivedInitialSnapshot: false,
    seenIds: new Set<string>(),
    unsubscribe: null,
  };

  const notificationsQuery = query(
    collection(db, 'notifications'),
    where('userId', '==', uid),
    limit(NOTIFICATIONS_QUERY_LIMIT)
  );

  channel.unsubscribe = onSnapshot(
    notificationsQuery,
    (snapshot) => {
      const mapped = snapshot.docs
        .map((snapDoc) => mapNotificationDoc(snapDoc.id, snapDoc.data(), uid))
        .filter((item) => item.isDeleted !== true);
      const sorted = safeSortByDateDesc(mapped, (item) => item.createdAtMs);
      const changes: NotificationChangeEvent[] = snapshot.docChanges().map((change) => ({
        type: change.type,
        id: change.doc.id,
        read: Boolean(change.doc.data()['isRead'] ?? change.doc.data()['read']),
      }));

      const guardResult = evaluateInitialLoadAndSelectToasts({
        hasReceivedInitialSnapshot: channel.hasReceivedInitialSnapshot,
        previousSeenIds: channel.seenIds,
        items: sorted,
        changes,
      });

      channel.hasReceivedInitialSnapshot = guardResult.nextHasReceivedInitialSnapshot;
      channel.seenIds = guardResult.nextSeenIds;
      channel.items = sorted;
      channel.isLoading = false;
      channel.error = null;
      broadcastChannelState(channel);

      if (guardResult.toastsToTrigger.length > 0) {
        for (const sub of channel.subscribers) sub.onNewArrivals?.(guardResult.toastsToTrigger);
      }
    },
    (err) => {
      channel.isLoading = false;
      channel.error = err.message || 'Bildirimler dinlenemedi.';
      broadcastChannelState(channel);
      void errorService.capture(err, {
        source: 'client',
        severity: 'warning',
        operation: 'subscribeUserNotifications',
      });
    }
  );

  return channel;
}

export function subscribeUserNotifications(uid: string, subscriber: NotificationSubscriber): () => void {
  let channel = channels.get(uid);
  if (!channel) {
    channel = createNotificationChannel(uid);
    channels.set(uid, channel);
  }
  channel.subscribers.add(subscriber);
  subscriber.onState({ items: channel.items, isLoading: channel.isLoading, error: channel.error });

  return () => {
    const activeChannel = channels.get(uid);
    if (!activeChannel) return;
    activeChannel.subscribers.delete(subscriber);
    if (activeChannel.subscribers.size === 0) {
      activeChannel.unsubscribe?.();
      activeChannel.unsubscribe = null;
      channels.delete(uid);
    }
  };
}

export function useLiveUserNotifications(
  uid: string | null | undefined,
  onNewArrivals?: (newItems: UserNotificationItem[]) => void
) {
  const onNewArrivalsRef = useRef(onNewArrivals);
  onNewArrivalsRef.current = onNewArrivals;
  const [state, setState] = useState<LiveNotificationsSnapshotState>({
    items: [], isLoading: Boolean(uid), error: null,
  });

  useEffect(() => {
    if (!uid) {
      setState({ items: [], isLoading: false, error: null });
      return;
    }
    setState((prev) => ({ ...prev, isLoading: true, error: null }));
    return subscribeUserNotifications(uid, {
      onState: setState,
      onNewArrivals: (arrivals) => onNewArrivalsRef.current?.(arrivals),
    });
  }, [uid]);

  const unreadCount = useMemo(() => state.items.filter((item) => !item.read).length, [state.items]);
  return { items: state.items, unreadCount, isLoading: state.isLoading, error: state.error };
}

export function getBrowserPushSupportState(): BrowserPushSupportState {
  if (
    typeof window === 'undefined' ||
    typeof Notification === 'undefined' ||
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator)
  ) {
    return 'unsupported';
  }
  const perm = Notification.permission;
  return perm === 'granted' || perm === 'denied' ? perm : 'default';
}

export async function requestAndRegisterWebPushToken(): Promise<RegisterWebPushTokenResult> {
  if (getBrowserPushSupportState() === 'unsupported') return { ok: false, reason: 'unsupported' };
  let permission: NotificationPermission = Notification.permission;
  if (permission === 'default') {
    try { permission = await Notification.requestPermission(); } catch { return { ok: false, reason: 'denied' }; }
  }
  if (permission !== 'granted') return { ok: false, reason: 'denied' };

  const vapidKey = (import.meta.env as Record<string, string | undefined>).VITE_FIREBASE_VAPID_KEY?.trim();
  if (!vapidKey) return { ok: false, reason: 'missing_vapid_key' };

  try {
    const messagingMod = await import('firebase/messaging');
    if (!(await messagingMod.isSupported())) return { ok: false, reason: 'unsupported' };
    const token = await messagingMod.getToken(messagingMod.getMessaging(app), { vapidKey });
    if (!token) return { ok: false, reason: 'token_unavailable' };
    const res = await callSaveUserFcmToken({
      token, platform: 'web', deviceLabel: navigator.platform || 'Web', userAgent: navigator.userAgent,
    });
    return { ok: true, deviceId: res.deviceId };
  } catch (err) {
    void errorService.capture(err, { source: 'client', severity: 'warning', operation: 'requestAndRegisterWebPushToken' });
    return { ok: false, reason: 'server_error' };
  }
}
