// FILE: src/pages/parent/ParentAppointmentsPage.tsx
import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, MessageCircle } from 'lucide-react';
import { ParentObservationGuard } from '@/components/parent';
import { DataStateBoundary, Tabs } from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  parentCommunicationService,
  type ChildActiveCoachSummary,
} from '@/lib/services/parent-communication.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { FamilyLinkDoc } from '@/lib/types/domains/identity';
import { ParentCoachChatPanel } from './communication/ParentCoachChatPanel';
import { ParentMeetingBookingPanel } from './communication/ParentMeetingBookingPanel';

type CommunicationTabKey = 'meetings' | 'chat';

interface ParentCommunicationWorkspaceProps {
  familyLink: FamilyLinkDoc;
  studentName: string;
}

const ParentCommunicationWorkspace: React.FC<
  ParentCommunicationWorkspaceProps
> = ({ familyLink, studentName }) => {
  const { t } = useI18nStore();
  const [activeTab, setActiveTab] = useState<CommunicationTabKey>('meetings');
  const [coachSummary, setCoachSummary] =
    useState<ChildActiveCoachSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<unknown>(null);

  const loadCoach = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const summary =
        await parentCommunicationService.getChildActiveCoachSummary(familyLink);
      setCoachSummary(summary);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [familyLink]);

  useEffect(() => {
    void loadCoach();
  }, [loadCoach]);

  return (
    <DataStateBoundary
      loading={loading}
      error={error}
      isEmpty={false}
      onRetry={() => void loadCoach()}
    >
      <div className="space-y-5">
        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          ariaLabel={t('parentCommunication.tabsAria')}
          items={[
            {
              key: 'meetings',
              label: t('parentCommunication.tabMeetings'),
              icon: <CalendarClock className="h-4 w-4" />,
            },
            {
              key: 'chat',
              label: t('parentCommunication.tabCoachChat'),
              icon: <MessageCircle className="h-4 w-4" />,
            },
          ]}
        />

        {activeTab === 'meetings' ? (
          <ParentMeetingBookingPanel
            key={`meetings_${familyLink.id}_${coachSummary?.coachId ?? 'none'}`}
            familyLink={familyLink}
            studentName={studentName}
            coachSummary={coachSummary}
          />
        ) : (
          <ParentCoachChatPanel
            key={`chat_${familyLink.id}_${coachSummary?.coachId ?? 'none'}`}
            familyLink={familyLink}
            studentName={studentName}
            coachSummary={coachSummary}
          />
        )}
      </div>
    </DataStateBoundary>
  );
};

export default function ParentAppointmentsPage({
  page,
  onNavigate,
}: PageComponentProps) {
  const { t } = useI18nStore();

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[length:var(--text-2xl)] font-bold tracking-tight text-[var(--text-primary)]">
          {t(page.titleKey)}
        </h1>
        <p className="mt-1 text-[length:var(--text-sm)] text-[var(--text-muted)]">
          {t('parentCommunication.pageSubtitle')}
        </p>
      </header>

      <ParentObservationGuard onNavigate={onNavigate}>
        {({ familyLink, studentName }) => (
          <ParentCommunicationWorkspace
            key={`comm_${familyLink.id}`}
            familyLink={familyLink}
            studentName={studentName}
          />
        )}
      </ParentObservationGuard>
    </div>
  );
}
