// FILE: src/pages/coach/student/CoachStudentGoalsPage.tsx
import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Lock,
  Plus,
  Target,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  LockedState,
  toast,
} from '@/components/ui';
import { CoachStudentContextBar } from '@/components/coaching/CoachStudentContextBar';
import { GoalAddModal } from '@/components/academic';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  coachPortfolioService,
  type CoachStudent360Bundle,
} from '@/lib/services/coach-portfolio.service';
import {
  computeMonthlyGoalSummary,
  getCurrentMonthKey,
  getStudentMonthlyGoal,
  listStudentMonthlyGoalsHistory,
  saveStudentMonthlyGoal,
  shiftMonthKey,
} from '@/lib/services/monthly-goals.service';
import { curriculumService } from '@/lib/services/curriculum.service';
import {
  listEnrichedStudentBooks,
  type EnrichedStudentBook,
} from '@/lib/services/student-books.service';
import type {
  BookGoal,
  CurriculumSubjectDoc,
  MonthlyGoalDoc,
  TopicGoal,
} from '@/lib/types/domains/academic';
import { CoachMonthlyGoalsEditor } from './components/CoachMonthlyGoalsEditor';

export const CoachStudentGoalsPage: React.FC<PageComponentProps> = ({
  params,
  onNavigate,
}) => {
  const { t } = useI18nStore();
  const { firebaseUser, claims } = useAuthStore();
  const coachId = firebaseUser?.uid ?? '';
  const studentId = params.studentId ?? '';

  const [bundle, setBundle] = useState<CoachStudent360Bundle | null>(null);
  const [monthKey, setMonthKey] = useState<string>(() => getCurrentMonthKey());
  const [bookGoals, setBookGoals] = useState<BookGoal[]>([]);
  const [topicGoals, setTopicGoals] = useState<TopicGoal[]>([]);
  const [questionTargetStr, setQuestionTargetStr] = useState('');
  const [coachNoteDraft, setCoachNoteDraft] = useState('');
  const [historyList, setHistoryList] = useState<MonthlyGoalDoc[]>([]);

  const [subjects, setSubjects] = useState<CurriculumSubjectDoc[]>([]);
  const [studentBooks, setStudentBooks] = useState<EnrichedStudentBook[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [addKind, setAddKind] = useState<'book' | 'topic' | null>(null);

  const loadGoalsData = useCallback(async () => {
    if (!coachId || !studentId) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const summary = await coachPortfolioService.getCoachStudent360Summary(
        coachId,
        studentId,
        claims.isSuperAdmin
      );
      setBundle(summary);
      if (!summary.access.allowed) {
        setIsLoading(false);
        return;
      }

      const [doc, history, fetchedSubjects, booksData] = await Promise.all([
        getStudentMonthlyGoal(studentId, monthKey),
        listStudentMonthlyGoalsHistory(studentId, 6),
        curriculumService.listSubjects({ activeOnly: true }),
        listEnrichedStudentBooks(studentId),
      ]);

      setBookGoals(doc?.bookGoals ?? []);
      setTopicGoals(doc?.topicGoals ?? []);
      setQuestionTargetStr(
        doc?.questionTarget ? String(doc.questionTarget) : ''
      );
      setCoachNoteDraft(doc?.coachNote ?? '');
      setHistoryList(history);
      setSubjects(fetchedSubjects);
      setStudentBooks(booksData.enrichedBooks);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : t('coachStudentGoals.loadFailedError')
      );
    } finally {
      setIsLoading(false);
    }
  }, [coachId, studentId, claims.isSuperAdmin, monthKey, t]);

  useEffect(() => {
    void loadGoalsData();
  }, [loadGoalsData]);

  const isFrozen = Boolean(bundle?.access.isFrozen);
  const activeOrgId = bundle?.access.primaryLink?.orgId ?? null;

  const handlePersistGoals = async (
    nextBooks?: BookGoal[],
    nextTopics?: TopicGoal[]
  ) => {
    if (isFrozen) return;
    setIsSaving(true);
    try {
      const parsedQ = Number(questionTargetStr);
      const saved = await saveStudentMonthlyGoal({
        studentId,
        createdByProviderId: coachId,
        orgId: activeOrgId,
        monthKey,
        coachNote: coachNoteDraft.trim() || null,
        bookGoals: nextBooks ?? bookGoals,
        topicGoals: nextTopics ?? topicGoals,
        questionTarget:
          !Number.isNaN(parsedQ) && parsedQ > 0 ? Math.round(parsedQ) : null,
        actorId: coachId,
      });
      setBookGoals(saved.bookGoals);
      setTopicGoals(saved.topicGoals);
      setHistoryList((prev) => {
        const filtered = prev.filter((item) => item.id !== saved.id);
        return [saved, ...filtered].sort((a, b) =>
          b.monthKey.localeCompare(a.monthKey)
        );
      });
      toast.success(t('coachStudentGoals.goalsSavedSuccess'));
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('coachStudentGoals.goalsSaveFailed')
      );
    } finally {
      setIsSaving(false);
    }
  };

  const studentFullName = bundle?.student
    ? `${bundle.student.firstName} ${bundle.student.lastName}`.trim()
    : bundle?.access.primaryLink?.studentSnapshot?.fullName ?? 'Öğrenci';

  return (
    <DataStateBoundary
      loading={isLoading}
      error={loadError}
      onRetry={loadGoalsData}
      isEmpty={!bundle}
    >
      {bundle && !bundle.access.allowed ? (
        <LockedState
          decision={{ allowed: false, reason: 'role_denied' }}
          title={t('coachStudent360.accessDeniedTitle')}
          actionLabel={t('coachStudent360.backToPortfolio')}
          onAction={() => onNavigate('/koc/ogrencilerim')}
        />
      ) : bundle ? (
        <div className="space-y-6">
          <CoachStudentContextBar
            studentId={studentId}
            studentName={studentFullName}
            studentAvatarUrl={bundle.student?.avatarUrl ?? null}
            link={bundle.access.primaryLink}
            currentRoutePattern="/koc/ogrenciler/:studentId/hedefler"
            onNavigate={onNavigate}
          />

          {isFrozen && (
            <Card className="p-4 border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
                <Lock className="h-4 w-4 text-[var(--status-warning)]" />
                <span>{t('coachStudentGoals.frozenReadonlyBanner')}</span>
              </div>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => onNavigate(`/koc/ogrenciler/${studentId}/cuzdan`)}
              >
                {t('coachWeeklyProgram.goToStudentWalletCta')}
              </Button>
            </Card>
          )}

          <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-[var(--radius-md)] bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]">
                <Target className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs text-[var(--text-muted)]">
                  {t('coachStudentGoals.activeMonthPeriodLabel')}
                </p>
                <p className="text-base font-bold text-[var(--text-primary)] font-mono">
                  {monthKey}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setMonthKey(shiftMonthKey(monthKey, -1))}
                aria-label={t('academic.prevMonthAria')}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setMonthKey(shiftMonthKey(monthKey, 1))}
                aria-label={t('academic.nextMonthAria')}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isFrozen}
                onClick={() => setAddKind('book')}
              >
                <BookOpen className="h-3.5 w-3.5 mr-1" />
                {t('studentCoaching.addBookGoalBtn')}
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={isFrozen}
                onClick={() => setAddKind('topic')}
              >
                <Plus className="h-4 w-4 mr-1" />
                {t('studentCoaching.addTopicGoalBtn')}
              </Button>
            </div>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <CoachMonthlyGoalsEditor
              monthKey={monthKey}
              bookGoals={bookGoals}
              topicGoals={topicGoals}
              questionTargetStr={questionTargetStr}
              coachNoteDraft={coachNoteDraft}
              subjects={subjects}
              isFrozen={isFrozen}
              isSaving={isSaving}
              onBookGoalsChange={setBookGoals}
              onTopicGoalsChange={setTopicGoals}
              onQuestionTargetChange={setQuestionTargetStr}
              onCoachNoteChange={setCoachNoteDraft}
              onPersist={(nextB, nextT) => void handlePersistGoals(nextB, nextT)}
            />

            <Card className="p-4 space-y-3 h-fit">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {t('coachStudentGoals.historySectionTitle')}
              </h3>
              {historyList.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  {t('coachStudentGoals.emptyHistoryText')}
                </p>
              ) : (
                <div className="space-y-2">
                  {historyList.map((h) => {
                    const stats = computeMonthlyGoalSummary(h);
                    return (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => setMonthKey(h.monthKey)}
                        className="w-full flex items-center justify-between rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 px-3 py-2 text-left hover:border-[var(--accent-primary)]/40 transition-colors cursor-pointer"
                      >
                        <div>
                          <p className="text-xs font-bold font-mono text-[var(--text-primary)]">
                            {h.monthKey}
                          </p>
                          <p className="text-[11px] text-[var(--text-muted)]">
                            {stats.completedItems}/{stats.totalItems}{' '}
                            {t('studentCoaching.goalsAchievedUnit')}
                          </p>
                        </div>
                        <Badge
                          tone={
                            stats.averageProgressPct >= 100
                              ? 'success'
                              : 'neutral'
                          }
                        >
                          %{stats.averageProgressPct}
                        </Badge>
                      </button>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>

          <GoalAddModal
            open={addKind !== null}
            goalKind={addKind ?? 'topic'}
            onClose={() => setAddKind(null)}
            subjects={subjects}
            studentBooks={studentBooks}
            isSaving={isSaving}
            onAddBookGoal={async (bg) => {
              const nextBooks = [
                ...bookGoals.filter((item) => item.resourceId !== bg.resourceId),
                bg,
              ];
              setBookGoals(nextBooks);
              await handlePersistGoals(nextBooks, topicGoals);
            }}
            onAddTopicGoal={async (tg) => {
              const nextTopics = [
                ...topicGoals.filter(
                  (item) =>
                    !(
                      item.subjectId === tg.subjectId &&
                      item.topicId === tg.topicId
                    )
                ),
                tg,
              ];
              setTopicGoals(nextTopics);
              await handlePersistGoals(bookGoals, nextTopics);
            }}
          />
        </div>
      ) : null}
    </DataStateBoundary>
  );
};

export default CoachStudentGoalsPage;
