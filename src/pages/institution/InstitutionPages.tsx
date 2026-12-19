// FILE: src/pages/institution/InstitutionPages.tsx
import type { PageComponent } from '@/lib/config/page-registry';
import { InstitutionAnalyticsOperationsView } from './InstitutionAnalyticsOperationsView';
import { InstitutionExamsCalendarView } from './InstitutionExamsCalendarView';
import { InstitutionOverviewView } from './InstitutionOverviewView';
import { InstitutionSettingsLicenseView } from './InstitutionSettingsLicenseView';
import { InstitutionStaffView } from './InstitutionStaffView';
import { InstitutionStudentsView } from './InstitutionStudentsView';

export const InstitutionOverviewPage: PageComponent = ({ onNavigate }) => (
  <InstitutionOverviewView defaultFocus="overview" onNavigate={onNavigate} />
);

export const InstitutionCampusReportPage: PageComponent = ({ onNavigate }) => (
  <InstitutionOverviewView
    defaultFocus="campus_report"
    onNavigate={onNavigate}
  />
);

export const InstitutionBranchesClassesPage: PageComponent = () => (
  <InstitutionStudentsView defaultTab="branches_classes" />
);

export const InstitutionStudentPoolPage: PageComponent = () => (
  <InstitutionStudentsView defaultTab="students" />
);

export const InstitutionEventsPage: PageComponent = () => (
  <InstitutionExamsCalendarView
    defaultTab="calendar_events"
    requiredModule="events"
  />
);

export const InstitutionCoachAssignmentsPage: PageComponent = () => (
  <InstitutionStaffView />
);

export const InstitutionGuidanceSessionsPage: PageComponent = () => (
  <InstitutionAnalyticsOperationsView mode="guidance_sessions" />
);

export const InstitutionRiskPoolPage: PageComponent = () => (
  <InstitutionAnalyticsOperationsView mode="risk_pool" />
);

export const InstitutionBulkMockExamsPage: PageComponent = () => (
  <InstitutionExamsCalendarView defaultTab="mock_exams" />
);

export const InstitutionAiPredictionsPage: PageComponent = () => (
  <InstitutionAnalyticsOperationsView
    mode="ai_predictions"
    requiredModule="aiSolver"
  />
);

export const InstitutionLicenseSeatsPage: PageComponent = () => (
  <InstitutionSettingsLicenseView defaultFocus="license" />
);

export const InstitutionSatisfactionPage: PageComponent = () => (
  <InstitutionAnalyticsOperationsView mode="satisfaction" />
);

export const InstitutionProfileSettingsPage: PageComponent = () => (
  <InstitutionSettingsLicenseView defaultFocus="profile" />
);

export default InstitutionOverviewPage;
