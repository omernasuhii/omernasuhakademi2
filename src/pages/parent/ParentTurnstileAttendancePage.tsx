// FILE: src/pages/parent/ParentTurnstileAttendancePage.tsx
import { useState } from 'react';
import { DoorOpen, Ticket } from 'lucide-react';
import { ParentObservationGuard } from '@/components/parent/ParentObservationGuard';
import { Tabs } from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { ParentAttendanceTurnstileView } from './attendance/ParentAttendanceTurnstileView';
import { ParentEventsObservationView } from './attendance/ParentEventsObservationView';

export default function ParentTurnstileAttendancePage({
  page,
  onNavigate,
}: PageComponentProps) {
  const { t } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const parentUid = firebaseUser?.uid ?? profile?.uid ?? '';
  const [activeTab, setActiveTab] = useState<string>('turnstile');

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[length:var(--text-2xl)] font-bold tracking-tight text-[var(--text-primary)]">
          {t(page.titleKey)}
        </h1>
        <p className="mt-1 text-[length:var(--text-sm)] text-[var(--text-muted)]">
          {t('parentAttendance.pageSubtitle')}
        </p>
      </header>

      <ParentObservationGuard
        requiredPermission="canViewTurnstileLogs"
        onNavigate={onNavigate}
      >
        {({ studentId, studentName }) => (
          <div className="space-y-5">
            <Tabs
              activeKey={activeTab}
              onChange={setActiveTab}
              ariaLabel={t('parentAttendance.pageTabsAria')}
              items={[
                {
                  key: 'turnstile',
                  label: t('parentAttendance.tabTurnstile'),
                  icon: <DoorOpen className="h-4 w-4" />,
                },
                {
                  key: 'events',
                  label: t('parentAttendance.tabEvents'),
                  icon: <Ticket className="h-4 w-4" />,
                },
              ]}
            />

            {activeTab === 'turnstile' ? (
              <ParentAttendanceTurnstileView
                parentUid={parentUid}
                studentId={studentId}
                studentName={studentName}
              />
            ) : (
              <ParentEventsObservationView
                parentUid={parentUid}
                studentId={studentId}
                studentName={studentName}
              />
            )}
          </div>
        )}
      </ParentObservationGuard>
    </div>
  );
}
