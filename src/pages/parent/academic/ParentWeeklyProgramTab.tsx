// FILE: src/pages/parent/academic/ParentWeeklyProgramTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Eye,
  Info,
  ListChecks,
  Target,
  TrendingUp,
} from 'lucide-react';
import { WeekNavigator } from '@/components/academic/WeekNavigator';
import { Badge, Card, DataStateBoundary, EmptyState } from '@/components/ui';
import {
  formatIsoDateKey,
  getMondayOfWeek,
  shiftWeekMonday,
} from '@/lib/services/daily-program.service';
import {
  parentAcademicService,
  type ParentWeekProgramView,
} from '@/lib/services/parent-academic.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { FamilyLinkDoc } from '@/lib/types/domains/identity';

export interface ParentWeeklyProgramTabProps {
  familyLink: FamilyLinkDoc;
}

export function ParentWeeklyProgramTab({
  familyLink,
}: ParentWeeklyProgramTabProps) {
  const { t, formatNumber } = useI18nStore();
  const todayKey = useMemo(() => formatIsoDateKey(new Date()), []);
  const [mondayKey, setMondayKey] = useState<string>(() =>
    getMondayOfWeek(new Date())
  );
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);
  const [weekView, setWeekView] = useState<ParentWeekProgramView | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<unknown>(null);

  const loadWeek = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await parentAcademicService.getParentWeekProgramView(
        familyLink,
        mondayKey
      );
      setWeekView(data);
      if (!data.weekDateKeys.includes(selectedDateKey)) {
        setSelectedDateKey(
          data.weekDateKeys.includes(todayKey)
            ? todayKey
            : (data.weekDateKeys[0] ?? mondayKey)
        );
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [familyLink, mondayKey, selectedDateKey, todayKey]);

  useEffect(() => {
    void loadWeek();
  }, [loadWeek]);

  const activeDay = weekView?.daysByDateKey[selectedDateKey] ?? null;

  return (
    <div className="space-y-5">
      <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-4 py-3 flex items-start gap-3">
        <Info
          className="h-4 w-4 text-[var(--accent-primary)] shrink-0 mt-0.5"
          aria-hidden="true"
        />
        <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] leading-relaxed">
          {t('parentAcademic.weeklyReadOnlyNotice')}
        </p>
      </div>

      <WeekNavigator
        mondayDateKey={mondayKey}
        weekDateKeys={weekView?.weekDateKeys ?? []}
        selectedDateKey={selectedDateKey}
        onSelectDateKey={setSelectedDateKey}
        onPrevWeek={() => setMondayKey((prev) => shiftWeekMonday(prev, -1))}
        onNextWeek={() => setMondayKey((prev) => shiftWeekMonday(prev, 1))}
        onResetCurrentWeek={() => {
          const curMon = getMondayOfWeek(new Date());
          setMondayKey(curMon);
          setSelectedDateKey(todayKey);
        }}
        dayTaskCounts={weekView?.dayTaskCounts}
      />

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={!weekView}
        onRetry={() => void loadWeek()}
      >
        {weekView && (
          <div className="space-y-5">
            <section
              aria-label={t('parentAcademic.weeklyKpiAria')}
              className="grid grid-cols-1 gap-4 sm:grid-cols-3"
            >
              <Card className="p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-[length:var(--text-xs)] font-medium">
                    {t('parentAcademic.kpiWeeklyCompletion')}
                  </span>
                  <TrendingUp
                    className="h-4 w-4 text-[var(--accent-primary)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)]">
                  %{weekView.weeklyCompletionPct}
                </p>
                <progress
                  value={weekView.weeklyCompletionPct}
                  max={100}
                  className="h-1.5 w-full overflow-hidden rounded-full appearance-none [&::-webkit-progress-bar]:bg-[var(--bg-surface-elevated)] [&::-webkit-progress-value]:bg-[var(--accent-primary)] [&::-moz-progress-bar]:bg-[var(--accent-primary)]"
                />
              </Card>

              <Card className="p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-[length:var(--text-xs)] font-medium">
                    {t('parentAcademic.kpiWeeklyTasksRatio')}
                  </span>
                  <ListChecks
                    className="h-4 w-4 text-[var(--status-success)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)]">
                  {weekView.weeklyCompletedTasks} / {weekView.weeklyTotalTasks}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('parentAcademic.publishedTasksOnlyLabel')}
                </p>
              </Card>

              <Card className="p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-[length:var(--text-xs)] font-medium">
                    {t('parentAcademic.kpiWeeklySolvedCount')}
                  </span>
                  <Target
                    className="h-4 w-4 text-[var(--status-warning)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)]">
                  {formatNumber(weekView.weeklySolvedCount)}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('parentAcademic.weeklyTargetLabel', {
                    target: formatNumber(weekView.weeklyTargetCount),
                  })}
                </p>
              </Card>
            </section>

            <Card className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                    {t('parentAcademic.selectedDayTasksHeading', {
                      date: selectedDateKey,
                    })}
                  </h2>
                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    {activeDay && activeDay.totalCount > 0
                      ? t('parentAcademic.dayProgressSubtitle', {
                          done: activeDay.doneCount,
                          total: activeDay.totalCount,
                          pct: activeDay.completionPct,
                        })
                      : t('parentAcademic.noPublishedForSelectedDay')}
                  </p>
                </div>
                <Badge tone="neutral">
                  <span className="inline-flex items-center gap-1">
                    <Eye className="h-3 w-3" aria-hidden="true" />
                    {t('parentOverview.readOnlyModeBadge')}
                  </span>
                </Badge>
              </div>

              {!activeDay || activeDay.tasks.length === 0 ? (
                <EmptyState
                  title={t('parentAcademic.emptyDayTitle')}
                  description={t('parentAcademic.emptyDayDesc')}
                />
              ) : (
                <ul className="space-y-2.5">
                  {activeDay.tasks.map((task) => (
                    <li
                      key={task.id}
                      className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        {task.isDone ? (
                          <CheckCircle2
                            className="h-5 w-5 text-[var(--status-success)] shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                        ) : (
                          <Circle
                            className="h-5 w-5 text-[var(--text-muted)] shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                        )}
                        <div className="min-w-0 space-y-1">
                          <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                            {task.type}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {task.subjectName && (
                              <Badge tone="info">{task.subjectName}</Badge>
                            )}
                            {task.targetCount > 0 && (
                              <span className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-muted)]">
                                {t('parentAcademic.taskQuantityRatio', {
                                  done: task.completedCount,
                                  target: task.targetCount,
                                })}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <Badge tone={task.isDone ? 'success' : 'warning'} dot>
                        {task.isDone
                          ? t('parentOverview.taskDoneBadge')
                          : t('parentOverview.taskPendingBadge')}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}

              {activeDay?.publishedCoachNote && (
                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 space-y-1">
                  <p className="text-[length:var(--text-xs)] font-semibold text-[var(--text-muted)]">
                    {t('parentAcademic.publishedCoachNoteLabel')}
                  </p>
                  <p className="text-[length:var(--text-sm)] text-[var(--text-primary)] whitespace-pre-wrap">
                    {activeDay.publishedCoachNote}
                  </p>
                </div>
              )}
            </Card>
          </div>
        )}
      </DataStateBoundary>
    </div>
  );
}
