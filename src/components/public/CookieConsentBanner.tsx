// FILE: src/components/public/CookieConsentBanner.tsx
import { useEffect, useState } from 'react';
import { Cookie } from 'lucide-react';
import { Button } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';

export const COOKIE_CONSENT_STORAGE_KEY = 'focuson_cookie_consent_v1';

export type CookieConsentChoice = 'essential_only' | 'all_accepted';

interface StoredCookieConsent {
  choice: CookieConsentChoice;
  updatedAtIso: string;
}

function readStoredConsent(): StoredCookieConsent | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<StoredCookieConsent>;
    if (
      parsed.choice === 'essential_only' ||
      parsed.choice === 'all_accepted'
    ) {
      return {
        choice: parsed.choice,
        updatedAtIso:
          typeof parsed.updatedAtIso === 'string'
            ? parsed.updatedAtIso
            : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export interface CookieConsentBannerProps {
  onNavigate: (path: string) => void;
}

export function CookieConsentBanner({ onNavigate }: CookieConsentBannerProps) {
  const { t } = useI18nStore();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const existing = readStoredConsent();
    setVisible(!existing);
  }, []);

  const persistChoice = (choice: CookieConsentChoice) => {
    if (typeof window !== 'undefined') {
      try {
        const payload: StoredCookieConsent = {
          choice,
          updatedAtIso: new Date().toISOString(),
        };
        window.localStorage.setItem(
          COOKIE_CONSENT_STORAGE_KEY,
          JSON.stringify(payload)
        );
      } catch {
        // Tarayıcı depolama kısıtlıysa banner'ı yine de kapat
      }
    }
    setVisible(false);
  };

  if (!visible) {
    return null;
  }

  return (
    <aside
      role="region"
      aria-label={t('cookieConsent.regionAria')}
      className="print:hidden fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-md z-[var(--z-sticky)] rounded-[var(--radius-xl)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-lg)]"
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]">
          <Cookie className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
            {t('cookieConsent.title')}
          </h2>
          <p className="mt-1 text-[length:var(--text-xs)] leading-relaxed text-[var(--text-secondary)]">
            {t('cookieConsent.description')}{' '}
            <button
              type="button"
              onClick={() => onNavigate('/yasal/cerez-politikasi')}
              className="font-semibold text-[var(--accent-primary)] underline-offset-2 hover:underline cursor-pointer"
            >
              {t('cookieConsent.policyLink')}
            </button>
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => persistChoice('essential_only')}
            >
              {t('cookieConsent.essentialOnlyCta')}
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => persistChoice('all_accepted')}
            >
              {t('cookieConsent.acceptAllCta')}
            </Button>
          </div>
        </div>
      </div>
    </aside>
  );
}

export default CookieConsentBanner;
