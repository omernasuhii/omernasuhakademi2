// FILE: src/pages/student/StudentCoachingHubPage.tsx
import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, CalendarCheck2, Sparkles, Target } from 'lucide-react';
import { Badge, DataStateBoundary, Tabs } from '@/components/ui';
import { CoachingStatusBanner } from '@/components/coaching/CoachingStatusBanner';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  studentDashboardService,
  type StudentOverviewBundle,
} from '@/lib/services/student-dashboard.service';
import { curriculumService } from '@/lib/services/curriculum.service';
import {
  listEnrichedStudentBooks,
  type EnrichedStudentBook,
} from '@/lib/services/student-books.service';
import type {
  CurriculumSubjectDoc,
  CurriculumTaskTypeDoc,
  CurriculumTopicDoc,
} from '@/lib/types/domains/academic';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';
import { StudentWeeklyTasksTab } from './coaching/StudentWeeklyTasksTab';
import { StudentBooksTab } from './coaching/StudentBooksTab';
import { StudentMonthlyGoalsTab } from './coaching/StudentMonthlyGoalsTab';

export const StudentCoachingHubPage: React.FC<PageComponentProps> = ({
  onNavigate,
}) => {
  const { t } = useI18nStore();
  const { firebaseUser } = useAuthStore();
  const studentId = firebaseUser?.uid ?? '';

  const [activeTab, setActiveTab] = useState<'tasks' | 'books' | 'goals'>(
    'tasks'
  );
  const [bundle, setBundle] = useState<StudentOverviewBundle | null>(null);
  const [subjects, setSubjects] = useState<CurriculumSubjectDoc[]>([]);
  const [topicsBySubject, setTopicsBySubject] = useState<
    Record<string, CurriculumTopicDoc[]>
  >({});
  const [taskTypes, setTaskTypes] = useState<CurriculumTaskTypeDoc[]>([]);
  const [books, setBooks] = useState<EnrichedStudentBook[]>([]);
  const [catalogResources, setCatalogResources] = useState<
    ResourceCatalogDoc[]
  >([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadHubData = useCallback(async () => {
    if (!studentId) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const [overview, fetchedSubjects, fetchedTaskTypes, booksData] =
        await Promise.all([
          studentDashboardService.getStudentOverviewBundle(studentId),
          curriculumService.listSubjects({ activeOnly: true }),
          curriculumService.listTaskTypes({ activeOnly: true }),
          listEnrichedStudentBooks(studentId),
        ]);

      setBundle(overview);
      setSubjects(fetchedSubjects);
      setTaskTypes(fetchedTaskTypes);
      setBooks(booksData.enrichedBooks);
      setCatalogResources(booksData.catalogResources);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : t('studentCoaching.hubLoadFailedError')
      );
    } finally {
      setIsLoading(false);
    }
  }, [studentId, t]);

  useEffect(() => {
    void loadHubData();
  }, [loadHubData]);

  const handleLoadTopicsForSubject = useCallback(
    async (subjectId: string): Promise<CurriculumTopicDoc[]> => {
      if (topicsBySubject[subjectId]) {
        return topicsBySubject[subjectId];
      }
      const subject = subjects.find((s) => s.id === subjectId);
      const levelId = subject?.levelIds[0] ?? '';
      const page = await curriculumService.listTopicsPaginated({
        levelId,
        subjectId,
        activeOnly: true,
        limit: 100,
      });
      setTopicsBySubject((prev) => ({
        ...prev,
        [subjectId]: page.items,
      }));
      return page.items;
    },
    [subjects, topicsBySubject]
  );

  const activeCoachLink = bundle?.coachBanner.activeLink ?? null;
  const activeOrgId =
    activeCoachLink?.orgId ?? bundle?.student?.activeCourseOrgId ?? null;
  const isCoachingFrozen = bundle?.coachBanner.mode === 'frozen_locked';

  const tabItems = [
    {
      key: 'tasks' as const,
      label: t('studentCoaching.tabWeeklyTasks'),
      icon: <CalendarCheck2 className="h-4 w-4" />,
    },
    {
      key: 'books' as const,
      label: `${t('studentCoaching.tabBooks')} (${books.length})`,
      icon: <BookOpen className="h-4 w-4" />,
    },
    {
      key: 'goals' as const,
      label: t('studentCoaching.tabMonthlyGoals'),
      icon: <Target className="h-4 w-4" />,
    },
  ];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
              {t('studentCoaching.pageTitle')}
            </h1>
            <Badge tone="accent">
              <Sparkles className="h-3 w-3 mr-1" />
              {t('studentCoaching.freeSelfStudyBadge')}
            </Badge>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-[var(--text-muted)]">
            {t('studentCoaching.pageSubtitle')}
          </p>
        </div>
      </header>

      <DataStateBoundary
        loading={isLoading}
        error={loadError}
        onRetry={loadHubData}
        isEmpty={false}
      >
        {bundle && (
          <CoachingStatusBanner
            bannerState={bundle.coachBanner}
            onNavigate={onNavigate}
            onLinkEnded={loadHubData}
          />
        )}

        <Tabs
          items={tabItems}
          activeKey={activeTab}
          onChange={(k) => setActiveTab(k)}
        />

        <div className="pt-1">
          {activeTab === 'tasks' && (
            <StudentWeeklyTasksTab
              studentId={studentId}
              orgId={activeOrgId}
              isCoachingFrozen={isCoachingFrozen}
              subjects={subjects}
              topicsBySubject={topicsBySubject}
              onLoadTopicsForSubject={async (subId) => {
                await handleLoadTopicsForSubject(subId);
              }}
              taskTypes={taskTypes}
              studentBooks={books}
            />
          )}

          {activeTab === 'books' && (
            <StudentBooksTab
              studentId={studentId}
              orgId={activeOrgId}
              books={books}
              catalogResources={catalogResources}
              onBooksChange={setBooks}
              subjects={subjects}
              topicsBySubject={topicsBySubject}
              onLoadTopicsForSubject={handleLoadTopicsForSubject}
            />
          )}

          {activeTab === 'goals' && (
            <StudentMonthlyGoalsTab
              studentId={studentId}
              coachId={activeCoachLink?.providerId ?? null}
              orgId={activeOrgId}
              subjects={subjects}
              studentBooks={books}
            />
          )}
        </div>
      </DataStateBoundary>
    </div>
  );
};

export default StudentCoachingHubPage;
