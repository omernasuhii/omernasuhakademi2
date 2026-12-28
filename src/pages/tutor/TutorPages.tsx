// FILE: src/pages/tutor/TutorPages.tsx
import { useState } from 'react';
import { CalendarDays, ClipboardCheck } from 'lucide-react';
import { WeeklyProgramStudioView } from '@/components/program/WeeklyProgramStudioView';
import { Tabs } from '@/components/ui';
import type { PageComponent } from '@/lib/config/page-registry';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { TutorExamResultsView } from './TutorExamResultsView';
import { TutorHomeworkTrackingView } from './TutorHomeworkTrackingView';
import { TutorLedgerWalletView } from './TutorLedgerWalletView';
import { TutorOverviewView } from './TutorOverviewView';
import { TutorParentCommunicationView } from './TutorParentCommunicationView';
import { TutorProfileSettingsView } from './TutorProfileSettingsView';
import { TutorQuestionVaultView } from './TutorQuestionVaultView';
import { TutorScheduleServicesView } from './TutorScheduleServicesView';
import { TutorStudentsRequestsView } from './TutorStudentsRequestsView';

export const TutorOverviewPage: PageComponent = ({ onNavigate }) => (
  <TutorOverviewView onNavigate={onNavigate} />
);

export const TutorSchedulePage: PageComponent = ({ onNavigate }) => (
  <TutorScheduleServicesView onNavigate={onNavigate} />
);

export const TutorStudentsPage: PageComponent = ({ onNavigate }) => (
  <TutorStudentsRequestsView onNavigate={onNavigate} />
);

export const TutorQuestionVaultPage: PageComponent = () => (
  <TutorQuestionVaultView />
);

export const TutorHomeworkPage: PageComponent = () => {
  const { t } = useI18nStore();
  const [activeTab, setActiveTab] = useState<'program' | 'homework'>('program');

  return (
    <div className="space-y-4">
      <Tabs<'program' | 'homework'>
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          {
            key: 'program',
            label: t('weeklyProgram.studio.tabWeeklyProgram'),
            icon: <CalendarDays className="h-4 w-4" aria-hidden="true" />,
          },
          {
            key: 'homework',
            label: t('weeklyProgram.studio.tabTutorHomework'),
            icon: <ClipboardCheck className="h-4 w-4" aria-hidden="true" />,
          },
        ]}
      />
      {activeTab === 'program' ? (
        <WeeklyProgramStudioView />
      ) : (
        <TutorHomeworkTrackingView />
      )}
    </div>
  );
};

export const TutorExamsPage: PageComponent = () => <TutorExamResultsView />;

export const TutorParentChatPage: PageComponent = () => (
  <TutorParentCommunicationView />
);

export const TutorEarningsPage: PageComponent = () => <TutorLedgerWalletView />;

export const TutorProfileSettingsPage: PageComponent = () => (
  <TutorProfileSettingsView />
);

export default TutorOverviewPage;
