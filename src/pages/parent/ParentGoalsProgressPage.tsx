// FILE: src/pages/parent/ParentGoalsProgressPage.tsx
import { useState } from 'react';
import { BookOpen, Target } from 'lucide-react';
import { ParentObservationGuard } from '@/components/parent';
import { Tabs } from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { ParentBooksTab } from './academic/ParentBooksTab';
import { ParentMonthlyGoalsTab } from './academic/ParentMonthlyGoalsTab';

type GoalsProgressTabKey = 'books' | 'goals';

export default function ParentGoalsProgressPage({
  page,
  onNavigate,
}: PageComponentProps) {
  const { t } = useI18nStore();
  const [activeTab, setActiveTab] = useState<GoalsProgressTabKey>('books');

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[length:var(--text-2xl)] font-bold tracking-tight text-[var(--text-primary)]">
          {t(page.titleKey)}
        </h1>
        <p className="mt-1 text-[length:var(--text-sm)] text-[var(--text-muted)]">
          {t('parentAcademic.goalsProgressPageSubtitle')}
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
              ariaLabel={t('parentAcademic.goalsProgressTabsAria')}
              items={[
                {
                  key: 'books',
                  label: t('parentAcademic.tabBooksTracking'),
                  icon: <BookOpen className="h-4 w-4" />,
                },
                {
                  key: 'goals',
                  label: t('parentAcademic.tabMonthlyGoals'),
                  icon: <Target className="h-4 w-4" />,
                },
              ]}
            />

            {activeTab === 'books' ? (
              <ParentBooksTab
                key={`books_${familyLink.id}`}
                familyLink={familyLink}
              />
            ) : (
              <ParentMonthlyGoalsTab
                key={`goals_${familyLink.id}`}
                familyLink={familyLink}
              />
            )}
          </div>
        )}
      </ParentObservationGuard>
    </div>
  );
}
