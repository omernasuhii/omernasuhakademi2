// FILE: src/pages/turnstile/TurnstilePages.tsx
import React, { useState } from 'react';
import {
  BookUser,
  ClockAlert,
  CreditCard,
  History,
  ScanLine,
} from 'lucide-react';
import { Tabs } from '@/components/ui';
import { TurnstileContextGuard } from '@/components/turnstile/TurnstileContextGuard';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { TurnstileCardsManagementView } from './TurnstileCardsManagementView';
import { TurnstileEventsDeskView } from './TurnstileEventsDeskView';
import { TurnstileInsideAttendanceView } from './TurnstileInsideAttendanceView';
import { TurnstileLiveTerminalView } from './TurnstileLiveTerminalView';
import { TurnstileLogsHistoryView } from './TurnstileLogsHistoryView';
import { TurnstileReservationsDeskView } from './TurnstileReservationsDeskView';
import { TurnstileVisitorBookView } from './TurnstileVisitorBookView';

/** 1. /danisma/canli-gecis — Evrensel Canlı QR / Kart Geçiş Ekranı */
export const TurnstileLiveTerminalPage: React.FC<PageComponentProps> = ({
  page,
}) => {
  const { t } = useI18nStore();
  const [activeTab, setActiveTab] = useState<'terminal' | 'cards' | 'history'>(
    'terminal'
  );

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
          {t(page.titleKey)}
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          {t('turnstile.pages.liveTerminalSubtitle')}
        </p>
      </header>

      <TurnstileContextGuard>
        <div className="space-y-5">
          <Tabs
            activeKey={activeTab}
            onChange={(k) =>
              setActiveTab(k as 'terminal' | 'cards' | 'history')
            }
            items={[
              {
                key: 'terminal',
                label: t('turnstile.tabs.terminal'),
                icon: <ScanLine className="h-4 w-4" />,
              },
              {
                key: 'cards',
                label: t('turnstile.tabs.cards'),
                icon: <CreditCard className="h-4 w-4" />,
              },
              {
                key: 'history',
                label: t('turnstile.tabs.history'),
                icon: <History className="h-4 w-4" />,
              },
            ]}
          />

          {activeTab === 'terminal' ? (
            <TurnstileLiveTerminalView />
          ) : activeTab === 'cards' ? (
            <TurnstileCardsManagementView />
          ) : (
            <TurnstileLogsHistoryView />
          )}
        </div>
      </TurnstileContextGuard>
    </div>
  );
};

/** 2. /danisma/yoklama-gecikme — Yoklama & Gecikme Kayıtları */
export const TurnstileAttendancePage: React.FC<PageComponentProps> = ({
  page,
}) => {
  const { t } = useI18nStore();
  const [activeTab, setActiveTab] = useState<'attendance' | 'history'>(
    'attendance'
  );

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
          {t(page.titleKey)}
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          {t('turnstile.pages.attendanceSubtitle')}
        </p>
      </header>

      <TurnstileContextGuard>
        <div className="space-y-5">
          <Tabs
            activeKey={activeTab}
            onChange={(k) => setActiveTab(k as 'attendance' | 'history')}
            items={[
              {
                key: 'attendance',
                label: t('turnstile.tabs.attendance'),
                icon: <ClockAlert className="h-4 w-4" />,
              },
              {
                key: 'history',
                label: t('turnstile.tabs.history'),
                icon: <History className="h-4 w-4" />,
              },
            ]}
          />

          {activeTab === 'attendance' ? (
            <TurnstileInsideAttendanceView />
          ) : (
            <TurnstileLogsHistoryView />
          )}
        </div>
      </TurnstileContextGuard>
    </div>
  );
};

/** 3. /danisma/rezervasyon-kontrol — Kütüphane Rezervasyon Kontrolü */
export const TurnstileReservationsControlPage: React.FC<PageComponentProps> = ({
  page,
}) => {
  const { t } = useI18nStore();

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
          {t(page.titleKey)}
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          {t('turnstile.pages.reservationsSubtitle')}
        </p>
      </header>

      <TurnstileContextGuard>
        <TurnstileReservationsDeskView />
      </TurnstileContextGuard>
    </div>
  );
};

/** 4. /danisma/etkinlik-bilet — Etkinlik Bilet Kabulü */
export const TurnstileEventsTicketPage: React.FC<PageComponentProps> = ({
  page,
}) => {
  const { t } = useI18nStore();

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
          {t(page.titleKey)}
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          {t('turnstile.pages.eventsSubtitle')}
        </p>
      </header>

      <TurnstileContextGuard>
        <TurnstileEventsDeskView />
      </TurnstileContextGuard>
    </div>
  );
};

/** 5. /danisma/ziyaretci-defteri — Ziyaretçi Defteri */
export const TurnstileVisitorBookPage: React.FC<PageComponentProps> = ({
  page,
}) => {
  const { t } = useI18nStore();
  const [activeTab, setActiveTab] = useState<'visitors' | 'cards'>('visitors');

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
          {t(page.titleKey)}
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          {t('turnstile.pages.visitorsSubtitle')}
        </p>
      </header>

      <TurnstileContextGuard>
        <div className="space-y-5">
          <Tabs
            activeKey={activeTab}
            onChange={(k) => setActiveTab(k as 'visitors' | 'cards')}
            items={[
              {
                key: 'visitors',
                label: t('turnstile.tabs.visitors'),
                icon: <BookUser className="h-4 w-4" />,
              },
              {
                key: 'cards',
                label: t('turnstile.tabs.cards'),
                icon: <CreditCard className="h-4 w-4" />,
              },
            ]}
          />

          {activeTab === 'visitors' ? (
            <TurnstileVisitorBookView />
          ) : (
            <TurnstileCardsManagementView />
          )}
        </div>
      </TurnstileContextGuard>
    </div>
  );
};
