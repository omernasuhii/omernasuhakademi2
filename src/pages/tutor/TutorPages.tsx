// FILE: src/pages/tutor/TutorPages.tsx
import type { PageComponent } from '@/lib/config/page-registry';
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

export const TutorHomeworkPage: PageComponent = () => (
  <TutorHomeworkTrackingView />
);

export const TutorExamsPage: PageComponent = () => <TutorExamResultsView />;

export const TutorParentChatPage: PageComponent = () => (
  <TutorParentCommunicationView />
);

export const TutorEarningsPage: PageComponent = () => <TutorLedgerWalletView />;

export const TutorProfileSettingsPage: PageComponent = () => (
  <TutorProfileSettingsView />
);

export default TutorOverviewPage;
