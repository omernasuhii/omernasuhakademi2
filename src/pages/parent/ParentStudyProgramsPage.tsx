// FILE: src/pages/parent/ParentStudyProgramsPage.tsx
import { useState } from 'react';
import { ClipboardList, Timer } from 'lucide-react';
import { ParentObservationGuard } from '@/components/parent';
import { Tabs } from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { WeeklyProgramStudioView } from '@/components/program/WeeklyProgramStudioView';
import { ParentStudyDisciplineView } from './academic/ParentStudyDisciplineView';

type StudyProgramsTabKey = 'weekly' | 'discipline';

export default function ParentStudyProgramsPage({
  page,
  onNavigate,
}: PageComponentProps) {
  const { t } = useI18nStore();
  const [activeTab, setActiveTab] = useState<StudyProgramsTabKey>('weekly');

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[length:var(--text-2xl)] font-bold tracking-tight text-[var(--text-primary)]">
          {t(page.titleKey)}
        </h1>
        <p className="mt-1 text-[length:var(--text-sm)] text-[var(--text-muted)]">
          {t('parentAcademic.studyProgramsPageSubtitle')}
        </p>
      </header>

      <ParentObservationGuard
        requiredPermission="canViewPrograms"
        onNavigate={onNavigate}
      >
        {({ familyLink }) => (
          <div className="space-y-5">
            <Tabs
              activeKey={activeTab}
              onChange={setActiveTab}
              ariaLabel={t('parentAcademic.studyProgramsTabsAria')}
              items={[
                {
                  key: 'weekly',
                  label: t('parentAcademic.tabWeeklyProgram'),
                  icon: <ClipboardList className="h-4 w-4" />,
                },
                {
                  key: 'discipline',
                  label: t('parentAcademic.tabStudyDiscipline'),
                  icon: <Timer className="h-4 w-4" />,
                },
              ]}
            />

            {activeTab === 'weekly' ? (
              <WeeklyProgramStudioView
                key={`weekly_${familyLink.id}`}
                explicitStudentUid={familyLink.studentUserId}
              />
            ) : (
              <ParentStudyDisciplineView
                key={`discipline_${familyLink.id}`}
                familyLink={familyLink}
              />
            )}
          </div>
        )}
      </ParentObservationGuard>
    </div>
  );
}
