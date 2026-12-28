// FILE: src/lib/utils/notification-listener-guard.ts
import { getIstanbulTimeParts } from './firestore-safe';

export type NotificationCategory =
  | 'system'
  | 'program'
  | 'exam'
  | 'appointment'
  | 'payment'
  | 'chat'
  | 'announcement'
  | 'reminder';

export interface UserNotificationItem {
  id: string;
  userId: string;
  title: string;
  body: string;
  category: NotificationCategory;
  read: boolean;
  urgent?: boolean;
  actionUrl?: string | null;
  createdAtMs: number;
  readAtMs?: number | null;
  isDeleted?: boolean;
}

export interface NotificationChangeEvent {
  type: 'added' | 'modified' | 'removed';
  id: string;
  read?: boolean;
}

export interface EvaluateNotificationToastParams {
  hasReceivedInitialSnapshot: boolean;
  previousSeenIds: ReadonlySet<string>;
  items: readonly UserNotificationItem[];
  changes?: readonly NotificationChangeEvent[];
  nowMs?: number;
  isInQuietHours?: boolean;
  maxBatchToasts?: number;
}

export interface EvaluateNotificationToastResult {
  nextHasReceivedInitialSnapshot: boolean;
  nextSeenIds: Set<string>;
  toastsToTrigger: UserNotificationItem[];
}

const VALID_CATEGORIES = new Set<string>([
  'system', 'program', 'exam', 'appointment', 'payment', 'chat', 'announcement', 'reminder',
]);

const DEFAULT_MAX_BATCH_TOASTS = 2;

export function normalizeNotificationCategory(rawCategory: unknown): NotificationCategory {
  if (typeof rawCategory !== 'string') return 'system';
  const normalized = rawCategory.trim().toLowerCase();
  if (VALID_CATEGORIES.has(normalized)) return normalized as NotificationCategory;
  if (normalized.includes('program') || normalized.includes('task') || normalized.includes('coach')) return 'program';
  if (normalized.includes('exam') || normalized.includes('report') || normalized.includes('analysis')) return 'exam';
  if (normalized.includes('appointment') || normalized.includes('booking') || normalized.includes('turnstile')) return 'appointment';
  if (normalized.includes('payment') || normalized.includes('wallet') || normalized.includes('subscription')) return 'payment';
  if (normalized.includes('chat') || normalized.includes('message')) return 'chat';
  if (normalized.includes('announcement')) return 'announcement';
  if (normalized.includes('reminder')) return 'reminder';
  return 'system';
}

export function sanitizeNotificationActionUrl(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512 || /[\u0000-\u001f\u007f\\]/.test(trimmed)) return null;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('http://') ||
    lower.startsWith('https://') ||
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    trimmed.startsWith('//')
  ) {
    return null;
  }
  return trimmed.startsWith('/') ? trimmed : null;
}

export function isWithinQuietHours(nowMs: number = Date.now()): boolean {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const { hour } = getIstanbulTimeParts(safeNow);
  return hour >= 23 || hour < 7;
}

export function evaluateInitialLoadAndSelectToasts(
  params: EvaluateNotificationToastParams
): EvaluateNotificationToastResult {
  const {
    hasReceivedInitialSnapshot,
    previousSeenIds,
    items,
    changes,
    nowMs = Date.now(),
    isInQuietHours,
    maxBatchToasts = DEFAULT_MAX_BATCH_TOASTS,
  } = params;

  const nextSeenIds = new Set<string>(previousSeenIds);
  const addedChangeIds = new Set<string>();

  if (changes) {
    for (const change of changes) {
      if (change.type === 'added') addedChangeIds.add(change.id);
      if (change.type !== 'removed') nextSeenIds.add(change.id);
    }
  }
  for (const item of items) {
    if (item.id) nextSeenIds.add(item.id);
  }

  if (!hasReceivedInitialSnapshot) {
    return { nextHasReceivedInitialSnapshot: true, nextSeenIds, toastsToTrigger: [] };
  }

  const quietNow = isInQuietHours ?? isWithinQuietHours(nowMs);
  const safeLimit = Number.isFinite(maxBatchToasts) ? Math.max(0, Math.trunc(maxBatchToasts)) : DEFAULT_MAX_BATCH_TOASTS;
  if (safeLimit === 0) {
    return { nextHasReceivedInitialSnapshot: true, nextSeenIds, toastsToTrigger: [] };
  }

  const candidates = items.filter((item) => {
    if (!item.id || item.isDeleted === true || item.read || previousSeenIds.has(item.id)) return false;
    if (changes && !addedChangeIds.has(item.id)) return false;
    if (quietNow && item.urgent !== true) return false;
    return true;
  });

  const sorted = [...candidates].sort((a, b) => b.createdAtMs - a.createdAtMs);
  return { nextHasReceivedInitialSnapshot: true, nextSeenIds, toastsToTrigger: sorted.slice(0, safeLimit) };
}

export function formatNotificationBadgeCount(unreadCount: number): string | null {
  if (!Number.isFinite(unreadCount) || unreadCount <= 0) return null;
  const normalized = Math.trunc(unreadCount);
  if (normalized <= 0) return null;
  return normalized > 9 ? '9+' : String(normalized);
}

export function formatNotificationRelativeTime(createdAtMs: number, nowMs: number = Date.now()): string {
  if (!Number.isFinite(createdAtMs) || createdAtMs <= 0) return 'Az önce';
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const diffMinutes = Math.floor(Math.max(0, safeNow - createdAtMs) / 60_000);
  if (diffMinutes < 1) return 'Az önce';
  if (diffMinutes < 60) return `${diffMinutes} dk önce`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} sa önce`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Dün';
  if (diffDays < 7) return `${diffDays} gün önce`;
  return new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' }).format(new Date(createdAtMs));
}
