// FILE: src/lib/services/presence.service.ts
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import type { UserDoc } from '@/lib/types/domains/identity';
import type { FirestoreTimestamp } from '@/lib/types/primitives';

const HEARTBEAT_INTERVAL_MS = 90_000;
const ONLINE_FRESHNESS_MS = 3 * 60_000;

interface ActiveSessionState {
  uid: string | null;
  startedAtMs: number;
  lastHeartbeatMs: number;
  timerId: number | null;
  cleanupListeners: (() => void) | null;
}

const sessionState: ActiveSessionState = {
  uid: null,
  startedAtMs: 0,
  lastHeartbeatMs: 0,
  timerId: null,
  cleanupListeners: null,
};

async function writePresenceDoc(uid: string, isOnline: boolean): Promise<void> {
  if (!uid) return;
  try {
    await updateDoc(doc(db, 'users', uid), {
      isOnline,
      lastSeenAt: serverTimestamp(),
    });
    sessionState.lastHeartbeatMs = Date.now();
  } catch {
    // Sessiz koruma: ağ kopukluğunda veya yetki sınırlamasında uygulamayı kilitlemez
  }
}

export function isUserRecentlyOnline(
  user: Pick<UserDoc, 'isOnline' | 'lastSeenAt'> | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!user || !user.isOnline) return false;
  const ts = user.lastSeenAt;
  if (!ts || typeof ts.toMillis !== 'function') {
    return true;
  }
  return nowMs - ts.toMillis() <= ONLINE_FRESHNESS_MS;
}

export function formatLastSeenRelative(
  lastSeenAt: FirestoreTimestamp | null | undefined,
  isOnline?: boolean,
  nowMs = Date.now()
): string {
  if (isOnline && (!lastSeenAt || (typeof lastSeenAt.toMillis === 'function' && nowMs - lastSeenAt.toMillis() <= ONLINE_FRESHNESS_MS))) {
    return 'Çevrimiçi';
  }
  if (!lastSeenAt || typeof lastSeenAt.toMillis !== 'function') {
    return 'Bilinmiyor';
  }
  const diffMin = Math.max(0, Math.floor((nowMs - lastSeenAt.toMillis()) / 60_000));
  if (diffMin < 1) return 'Az önce';
  if (diffMin < 60) return `${diffMin} dk önce`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} sa önce`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} gün önce`;
}

export const presenceService = {
  start(uid: string): void {
    if (!uid || typeof window === 'undefined') return;
    if (sessionState.uid === uid && sessionState.timerId !== null) {
      return;
    }

    this.stop(false);
    sessionState.uid = uid;
    sessionState.startedAtMs = Date.now();

    void writePresenceDoc(uid, true);

    const handleVisibilityChange = () => {
      if (!sessionState.uid) return;
      if (document.visibilityState === 'visible') {
        void writePresenceDoc(sessionState.uid, true);
      } else {
        void writePresenceDoc(sessionState.uid, false);
      }
    };

    const handlePageHide = () => {
      if (!sessionState.uid) return;
      void writePresenceDoc(sessionState.uid, false);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);

    sessionState.cleanupListeners = () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
    };

    sessionState.timerId = window.setInterval(() => {
      if (
        sessionState.uid &&
        document.visibilityState === 'visible' &&
        navigator.onLine
      ) {
        void writePresenceDoc(sessionState.uid, true);
      }
    }, HEARTBEAT_INTERVAL_MS);
  },

  stop(markOffline = true): void {
    const prevUid = sessionState.uid;
    if (sessionState.timerId !== null && typeof window !== 'undefined') {
      window.clearInterval(sessionState.timerId);
    }
    sessionState.cleanupListeners?.();
    sessionState.timerId = null;
    sessionState.cleanupListeners = null;
    sessionState.uid = null;
    sessionState.startedAtMs = 0;

    if (markOffline && prevUid) {
      void writePresenceDoc(prevUid, false);
    }
  },
};

export const sessionTracker = {
  getActiveSessionUid(): string | null {
    return sessionState.uid;
  },

  getActiveSessionMinutes(nowMs = Date.now()): number {
    if (!sessionState.uid || !sessionState.startedAtMs) return 0;
    return Math.max(0, Math.floor((nowMs - sessionState.startedAtMs) / 60_000));
  },

  getLastHeartbeatMs(): number {
    return sessionState.lastHeartbeatMs;
  },
};
