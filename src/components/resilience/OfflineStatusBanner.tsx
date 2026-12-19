// FILE: src/components/resilience/OfflineStatusBanner.tsx
import { useEffect, useRef, useState } from 'react';
import { Wifi, WifiOff } from 'lucide-react';
import { useI18nStore } from '@/lib/stores/i18n.store';

type ConnectivityState = 'online' | 'offline' | 'reconnected';

const RECONNECTED_BANNER_DURATION_MS = 4_000;

export function OfflineStatusBanner() {
  const { t } = useI18nStore();
  const [status, setStatus] = useState<ConnectivityState>(() => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return 'offline';
    }
    return 'online';
  });

  const wasOfflineRef = useRef<boolean>(status === 'offline');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const clearHideTimer = () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const handleOffline = () => {
      clearHideTimer();
      wasOfflineRef.current = true;
      setStatus('offline');
    };

    const handleOnline = () => {
      if (!wasOfflineRef.current) {
        setStatus('online');
        return;
      }
      wasOfflineRef.current = false;
      setStatus('reconnected');
      clearHideTimer();
      timerRef.current = setTimeout(() => {
        setStatus('online');
        timerRef.current = null;
      }, RECONNECTED_BANNER_DURATION_MS);
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    return () => {
      clearHideTimer();
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  if (status === 'online') {
    return null;
  }

  const isOffline = status === 'offline';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`sticky top-0 z-[var(--z-toast)] w-full border-b px-[var(--space-4)] py-2.5 text-center transition-colors ${
        isOffline
          ? 'bg-[var(--status-warning-soft)] border-[var(--status-warning)]/40 text-[var(--text-primary)]'
          : 'bg-[var(--status-success-soft)] border-[var(--status-success)]/40 text-[var(--text-primary)]'
      }`}
    >
      <div className="max-w-[var(--container-max)] mx-auto flex items-center justify-center gap-2 text-[length:var(--text-xs)] sm:text-[length:var(--text-sm)] font-medium">
        {isOffline ? (
          <WifiOff
            className="h-4 w-4 shrink-0 text-[var(--status-warning)]"
            aria-hidden="true"
          />
        ) : (
          <Wifi
            className="h-4 w-4 shrink-0 text-[var(--status-success)]"
            aria-hidden="true"
          />
        )}
        <span>
          {isOffline
            ? t('resilience.offlineBannerMessage')
            : t('resilience.reconnectedBannerMessage')}
        </span>
      </div>
    </div>
  );
}
