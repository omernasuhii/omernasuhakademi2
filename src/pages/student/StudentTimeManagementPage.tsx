// FILE: src/pages/student/StudentTimeManagementPage.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Award, Clock, Flame, Gauge, Timer, Watch } from 'lucide-react';
import {
  Card,
  DataStateBoundary,
  Tabs,
  toast,
  type TabItem,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { curriculumService } from '@/lib/services/curriculum.service';
import { formatIsoDateKey } from '@/lib/services/daily-program.service';
import {
  studySessionsService,
  type RecordStudySessionInput,
} from '@/lib/services/study-sessions.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useTaxonomyStore } from '@/lib/stores/taxonomyStore';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
  DailyProgramTask,
  StudySessionDoc,
} from '@/lib/types/domains/academic';
import type { StudyStatsAggregate } from '@/lib/utils/study-time';
import { resolveStudentAcademicScope } from '@/lib/utils/taxonomy-resolver';
import { ExamMetronomeCard } from './time/ExamMetronomeCard';
import { PomodoroTimerCard } from './time/PomodoroTimerCard';
import { StopwatchTimerCard } from './time/StopwatchTimerCard';
import {
  StudySessionHistoryTable,
  type SessionToolFilter,
} from './time/StudySessionHistoryTable';

type TimeToolTab = 'pomodoro' | 'stopwatch' | 'exam_metronome';

export const StudentTimeManagementPage: React.FC<PageComponentProps> = () => {
  const { t, formatNumber } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const { taxonomy } = useTaxonomyStore();
  const studentId = firebaseUser?.uid ?? '';
  const orgId = profile?.activeCourseOrgId ?? profile?.activeCoachOrgId ?? null;

  const [activeTab, setActiveTab] = useState<TimeToolTab>('pomodoro');
  const [historyFilter, setHistoryFilter] = useState<SessionToolFilter>('all');
  const [sessions, setSessions] = useState<StudySessionDoc[]>([]);
  const [stats, setStats] = useState<StudyStatsAggregate | null>(null);
  const [levels, setLevels] = useState<CurriculumLevelDoc[]>([]);
  const [subjects, setSubjects] = useState<CurriculumSubjectDoc[]>([]);
  const [todayTasks, setTodayTasks] = useState<DailyProgramTask[]>([]);
  const [cursor, setCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(
    null
  );
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!studentId) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const todayIso = formatIsoDateKey(new Date());
      const [historyPage, summaryRes, levelList, subjectList, tasksList] =
        await Promise.all([
          studySessionsService.listStudentStudySessionsPaginated(studentId, {
            toolType: historyFilter,
            limit: 25,
          }),
          studySessionsService.getRecentSessionsSummary(studentId, todayIso, 50),
          curriculumService.listLevels({ activeOnly: true }),
          curriculumService.listSubjects({ activeOnly: true }),
          studySessionsService.getTodayPublishedTasks(studentId, todayIso),
        ]);

      setSessions(historyPage.items);
      setCursor(historyPage.lastCursor);
      setHasMore(historyPage.hasMore);
      setStats(summaryRes.stats);
      setLevels(levelList);
      setSubjects(subjectList);
      setTodayTasks(tasksList);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : t('timeTools.loadError')
      );
    } finally {
      setIsLoading(false);
    }
  }, [historyFilter, studentId, t]);

  const studentScope = useMemo(
    () =>
      resolveStudentAcademicScope(taxonomy, levels, subjects, [], {
        gradeId: profile?.studentProfile?.gradeId ?? null,
        trackId: profile?.studentProfile?.trackId ?? null,
        branchCode: profile?.studentProfile?.branchCode ?? null,
        curriculumVersion: profile?.studentProfile?.curriculumVersion ?? null,
        targetExamLevelIds: profile?.studentProfile?.targetExamLevelIds ?? null,
      }),
    [taxonomy, levels, subjects, profile?.studentProfile]
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleLoadMore = async () => {
    if (!studentId || !cursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const next = await studySessionsService.listStudentStudySessionsPaginated(
        studentId,
        {
          toolType: historyFilter,
          cursor,
          limit: 25,
        }
      );
      setSessions((prev) => [...prev, ...next.items]);
      setCursor(next.lastCursor);
      setHasMore(next.hasMore);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('timeTools.loadMoreError')
      );
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleSaveSession = async (input: RecordStudySessionInput) => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const res = await studySessionsService.recordCompletedStudySession(input);
      toast.success(
        res.earnedXp > 0
          ? t('timeTools.sessionSavedWithXpToast', {
              score: formatNumber(res.focusScore),
              xp: formatNumber(res.earnedXp),
            })
          : t('timeTools.sessionSavedToast', {
              score: formatNumber(res.focusScore),
            })
      );
      await loadData();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('timeTools.saveError')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const toolTabs: TabItem<TimeToolTab>[] = [
    {
      key: 'pomodoro',
      label: t('timeTools.tabPomodoro'),
      icon: <Timer className="h-4 w-4" />,
    },
    {
      key: 'stopwatch',
      label: t('timeTools.tabStopwatch'),
      icon: <Watch className="h-4 w-4" />,
    },
    {
      key: 'exam_metronome',
      label: t('timeTools.tabMetronome'),
      icon: <Gauge className="h-4 w-4" />,
    },
  ];

  const streakCount = profile?.streakInfo?.count ?? 0;

  return (
    <div className="space-y-6">
      <DataStateBoundary
        loading={isLoading}
        error={loadError}
        onRetry={() => void loadData()}
        isEmpty={false}
      >
        <section
          aria-label={t('timeTools.kpiAriaLabel')}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <Card padding="md" className="space-y-1">
            <div className="flex items-center justify-between text-[length:var(--text-xs)] text-[var(--text-muted)]">
              <span>{t('timeTools.kpiTodayMinutes')}</span>
              <Clock className="h-4 w-4 text-[var(--accent-primary)]" />
            </div>
            <p className="text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
              {formatNumber(stats?.todayFocusMinutes ?? 0)}{' '}
              <span className="text-[length:var(--text-xs)] font-normal text-[var(--text-muted)]">
                dk
              </span>
            </p>
          </Card>

          <Card padding="md" className="space-y-1">
            <div className="flex items-center justify-between text-[length:var(--text-xs)] text-[var(--text-muted)]">
              <span>{t('timeTools.kpiWeeklyMinutes')}</span>
              <Timer className="h-4 w-4 text-[var(--status-info)]" />
            </div>
            <p className="text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
              {formatNumber(stats?.weeklyFocusMinutes ?? 0)}{' '}
              <span className="text-[length:var(--text-xs)] font-normal text-[var(--text-muted)]">
                dk
              </span>
            </p>
          </Card>

          <Card padding="md" className="space-y-1">
            <div className="flex items-center justify-between text-[length:var(--text-xs)] text-[var(--text-muted)]">
              <span>{t('timeTools.kpiStreakDays')}</span>
              <Flame className="h-4 w-4 text-[var(--status-warning)]" />
            </div>
            <p className="text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
              {formatNumber(streakCount)}{' '}
              <span className="text-[length:var(--text-xs)] font-normal text-[var(--text-muted)]">
                {t('timeTools.daysUnit')}
              </span>
            </p>
          </Card>

          <Card padding="md" className="space-y-1">
            <div className="flex items-center justify-between text-[length:var(--text-xs)] text-[var(--text-muted)]">
              <span>{t('timeTools.kpiAvgFocusScore')}</span>
              <Award className="h-4 w-4 text-[var(--status-success)]" />
            </div>
            <p className="text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
              {formatNumber(stats?.avgFocusScore ?? 0)}
              <span className="text-[length:var(--text-xs)] font-normal text-[var(--text-muted)]">
                /100
              </span>
            </p>
          </Card>
        </section>

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <Tabs
            items={toolTabs}
            activeKey={activeTab}
            onChange={setActiveTab}
            ariaLabel={t('timeTools.toolsTabsAria')}
          />
        </div>

        {activeTab === 'pomodoro' && (
          <PomodoroTimerCard
            studentId={studentId}
            orgId={orgId}
            subjects={subjects}
            todayTasks={todayTasks}
            preferredLevelHint={profile?.studentProfile?.gradeId ?? null}
            isSubmitting={isSubmitting}
            onSaveSession={handleSaveSession}
          />
        )}

        {activeTab === 'stopwatch' && (
          <StopwatchTimerCard
            studentId={studentId}
            orgId={orgId}
            subjects={subjects}
            todayTasks={todayTasks}
            preferredLevelHint={profile?.studentProfile?.gradeId ?? null}
            isSubmitting={isSubmitting}
            onSaveSession={handleSaveSession}
          />
        )}

        {activeTab === 'exam_metronome' && (
          <ExamMetronomeCard
            studentId={studentId}
            orgId={orgId}
            examLevels={studentScope.examLevels}
            studentTrackId={
              profile?.studentProfile?.trackId ??
              profile?.studentProfile?.branchCode ??
              null
            }
            tracks={taxonomy.tracks}
            isSubmitting={isSubmitting}
            onSaveSession={handleSaveSession}
          />
        )}

        <StudySessionHistoryTable
          sessions={sessions}
          subjects={subjects}
          filter={historyFilter}
          onFilterChange={setHistoryFilter}
          hasMore={hasMore}
          isLoadingMore={isLoadingMore}
          onLoadMore={() => void handleLoadMore()}
        />
      </DataStateBoundary>
    </div>
  );
};

export default StudentTimeManagementPage;
