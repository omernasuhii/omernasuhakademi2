// FILE: src/pages/parent/academic/ParentMonthlyGoalsTab.tsx
import { useCallback, useEffect, useState } from 'react';
import {
  BookMarked,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Target,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  EmptyState,
} from '@/components/ui';
import {
  getCurrentMonthKey,
  shiftMonthKey,
} from '@/lib/services/monthly-goals.service';
import {
  parentAcademicService,
  type ParentMonthlyGoalsView,
} from '@/lib/services/parent-academic.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { FamilyLinkDoc } from '@/lib/types/domains/identity';

export interface ParentMonthlyGoalsTabProps {
  familyLink: FamilyLinkDoc;
}

export function ParentMonthlyGoalsTab({
  familyLink,
}: ParentMonthlyGoalsTabProps) {
  const { t, formatNumber } = useI18nStore();
  const [monthKey, setMonthKey] = useState<string>(() => getCurrentMonthKey());
  const [view, setView] = useState<ParentMonthlyGoalsView | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<unknown>(null);

  const loadMonth = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await parentAcademicService.getParentMonthlyGoalsView(
        familyLink,
        monthKey
      );
      setView(data);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [familyLink, monthKey]);

  useEffect(() => {
    void loadMonth();
  }, [loadMonth]);

  return (
    <div className="space-y-5">
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
            {t('studentCoaching.activeMonthLabel')}
          </p>
          <p className="text-[length:var(--text-lg)] font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {monthKey}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={t('academic.prevMonthAria')}
            onClick={() => setMonthKey((prev) => shiftMonthKey(prev, -1))}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setMonthKey(getCurrentMonthKey())}
          >
            {t('parentAcademic.thisMonthBtn')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={t('academic.nextMonthAria')}
            onClick={() => setMonthKey((prev) => shiftMonthKey(prev, 1))}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </Card>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={!view}
        onRetry={() => void loadMonth()}
      >
        {view && (
          <div className="space-y-5">
            {view.studentProfile && (
              <Card className="p-4 flex flex-wrap items-center justify-between gap-3 border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                    <GraduationCap className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                      {t('parentAcademic.academicTargetHeader')}
                    </p>
                    <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] truncate">
                      {[
                        view.studentProfile.targetUniversity,
                        view.studentProfile.targetDepartment,
                      ]
                        .filter(Boolean)
                        .join(' — ') || t('parentAcademic.noUniversityTarget')}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {typeof view.studentProfile.targetTyt === 'number' && (
                    <Badge tone="info">
                      TYT: {view.studentProfile.targetTyt}
                    </Badge>
                  )}
                  {typeof view.studentProfile.targetAyt === 'number' && (
                    <Badge tone="info">
                      AYT: {view.studentProfile.targetAyt}
                    </Badge>
                  )}
                </div>
              </Card>
            )}

            <Card className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                    {t('studentCoaching.monthlyGoalProgressTitle')}
                  </h2>
                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    {view.summary.completedItems} / {view.summary.totalItems}{' '}
                    {t('studentCoaching.goalsAchievedUnit')}
                  </p>
                </div>
                <span className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--accent-primary)]">
                  %{view.summary.averageProgressPct}
                </span>
              </div>
              <progress
                value={view.summary.averageProgressPct}
                max={100}
                className="h-2 w-full overflow-hidden rounded-full appearance-none [&::-webkit-progress-bar]:bg-[var(--bg-surface-elevated)] [&::-webkit-progress-value]:bg-[var(--accent-primary)] [&::-moz-progress-bar]:bg-[var(--accent-primary)]"
              />
              {view.goal?.coachNote && (
                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 space-y-1">
                  <p className="text-[length:var(--text-xs)] font-semibold text-[var(--text-muted)]">
                    {t('studentCoaching.coachMonthlyNoteTitle')}
                  </p>
                  <p className="text-[length:var(--text-sm)] text-[var(--text-primary)] whitespace-pre-wrap">
                    {view.goal.coachNote}
                  </p>
                </div>
              )}
            </Card>

            {!view.goal ||
            (view.goal.bookGoals.length === 0 &&
              view.goal.topicGoals.length === 0) ? (
              <Card className="p-6">
                <EmptyState
                  title={t('studentCoaching.emptyMonthlyGoalsTitle')}
                  description={t('parentAcademic.emptyMonthlyGoalsDesc')}
                />
              </Card>
            ) : (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <Card className="p-5 space-y-3">
                  <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] flex items-center gap-2">
                    <BookMarked
                      className="h-4 w-4 text-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                    {t('studentCoaching.bookGoalsSectionTitle')}
                  </h3>
                  {view.goal.bookGoals.length === 0 ? (
                    <p className="text-[length:var(--text-sm)] text-[var(--text-muted)]">
                      {t('parentAcademic.noBookGoalsForMonth')}
                    </p>
                  ) : (
                    <ul className="space-y-2.5">
                      {view.goal.bookGoals.map((bg, idx) => {
                        const pct =
                          bg.targetCompletionPercent > 0
                            ? Math.min(
                                100,
                                Math.round(
                                  (bg.currentCompletionPercent /
                                    bg.targetCompletionPercent) *
                                    100
                                )
                              )
                            : 0;
                        return (
                          <li
                            key={`${bg.resourceId}_${idx}`}
                            className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">
                                {bg.title || bg.resourceId}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-muted)]">
                                  %{bg.currentCompletionPercent} / %
                                  {bg.targetCompletionPercent}
                                </span>
                                {bg.isDone && (
                                  <CheckCircle2
                                    className="h-4 w-4 text-[var(--status-success)]"
                                    aria-hidden="true"
                                  />
                                )}
                              </div>
                            </div>
                            <progress
                              value={bg.isDone ? 100 : pct}
                              max={100}
                              className="h-1.5 w-full overflow-hidden rounded-full appearance-none [&::-webkit-progress-bar]:bg-[var(--bg-surface-elevated)] [&::-webkit-progress-value]:bg-[var(--status-success)] [&::-moz-progress-bar]:bg-[var(--status-success)]"
                            />
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Card>

                <Card className="p-5 space-y-3">
                  <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] flex items-center gap-2">
                    <Target
                      className="h-4 w-4 text-[var(--status-warning)]"
                      aria-hidden="true"
                    />
                    {t('studentCoaching.topicGoalsSectionTitle')}
                  </h3>
                  {view.goal.topicGoals.length === 0 ? (
                    <p className="text-[length:var(--text-sm)] text-[var(--text-muted)]">
                      {t('parentAcademic.noTopicGoalsForMonth')}
                    </p>
                  ) : (
                    <ul className="space-y-2.5">
                      {view.goal.topicGoals.map((tg, idx) => {
                        const pct =
                          tg.targetQuestions > 0
                            ? Math.min(
                                100,
                                Math.round(
                                  (tg.solvedQuestions / tg.targetQuestions) *
                                    100
                                )
                              )
                            : 0;
                        return (
                          <li
                            key={`${tg.topicId}_${idx}`}
                            className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">
                                  {tg.topicName || tg.topicId}
                                </p>
                                {tg.subjectId && (
                                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                                    {view.subjectsById[tg.subjectId] ??
                                      tg.subjectId}
                                  </p>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-muted)]">
                                  {formatNumber(tg.solvedQuestions)} /{' '}
                                  {formatNumber(tg.targetQuestions)}
                                </span>
                                {tg.isDone && (
                                  <CheckCircle2
                                    className="h-4 w-4 text-[var(--status-success)]"
                                    aria-hidden="true"
                                  />
                                )}
                              </div>
                            </div>
                            <progress
                              value={tg.isDone ? 100 : pct}
                              max={100}
                              className="h-1.5 w-full overflow-hidden rounded-full appearance-none [&::-webkit-progress-bar]:bg-[var(--bg-surface-elevated)] [&::-webkit-progress-value]:bg-[var(--accent-primary)] [&::-moz-progress-bar]:bg-[var(--accent-primary)]"
                            />
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Card>
              </div>
            )}
          </div>
        )}
      </DataStateBoundary>
    </div>
  );
}
