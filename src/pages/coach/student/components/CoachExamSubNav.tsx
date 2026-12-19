// FILE: src/pages/coach/student/components/CoachExamSubNav.tsx
import React from 'react';
import { BarChart3, ClipboardList, Flame } from 'lucide-react';
import { Tabs } from '@/components/ui';
import { resolveParametricRoute } from '@/lib/config/blueprint';
import { useI18nStore } from '@/lib/stores/i18n.store';

export type CoachExamSubTabKey = 'results' | 'analyses' | 'deep';

export interface CoachExamSubNavProps {
  studentId: string;
  activeTab: CoachExamSubTabKey;
  onNavigate: (routePath: string) => void;
}

const ROUTE_BY_TAB: Record<CoachExamSubTabKey, string> = {
  results: '/koc/ogrenciler/:studentId/sinav-sonuclari',
  analyses: '/koc/ogrenciler/:studentId/sinav-analizleri',
  deep: '/koc/ogrenciler/:studentId/derin-analiz',
};

export const CoachExamSubNav: React.FC<CoachExamSubNavProps> = ({
  studentId,
  activeTab,
  onNavigate,
}) => {
  const { t } = useI18nStore();

  const items = [
    {
      key: 'results' as const,
      label: t('coachExams.subTabResults'),
      icon: <BarChart3 className="h-4 w-4" />,
    },
    {
      key: 'analyses' as const,
      label: t('coachExams.subTabAnalyses'),
      icon: <ClipboardList className="h-4 w-4" />,
    },
    {
      key: 'deep' as const,
      label: t('coachExams.subTabDeep'),
      icon: <Flame className="h-4 w-4" />,
    },
  ];

  return (
    <Tabs
      items={items}
      activeKey={activeTab}
      onChange={(nextTab) => {
        if (nextTab === activeTab) return;
        onNavigate(resolveParametricRoute(ROUTE_BY_TAB[nextTab], { studentId }));
      }}
      ariaLabel={t('coachExams.subNavAriaLabel')}
    />
  );
};
