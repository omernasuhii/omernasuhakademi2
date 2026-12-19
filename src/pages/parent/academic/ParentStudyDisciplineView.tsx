// FILE: src/pages/parent/academic/ParentStudyDisciplineView.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Clock,
  Flame,
  Gauge,
  Timer,
} from 'lucide-react';
import {
  Badge,
  Card,
  DataStateBoundary,
  DataTable,
  Select,
  type ColumnDef,
} from '@/components/ui';
import {
  parentAcademicService,
  type ParentStudyDisciplineBundle,
} from '@/lib/services/parent-academic.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { STUDY_TOOL_TYPES, type StudyToolType } from '@/lib/types/constants';
import type { StudySessionDoc } from '@/lib/types/domains/academic';
import type { FamilyLinkDoc } from '@/lib/types/domains/identity';
import {
  extractSessionMetadataNumbers,
  formatDurationClock,
} from '@/lib/utils/study-time';

export interface ParentStudyDisciplineViewProps {
  familyLink: FamilyLinkDoc;
}

export function ParentStudyDisciplineView({
  familyLink,
}: ParentStudyDisciplineViewProps) {
  const { t, formatNumber } = useI18nStore();
  const [modeFilter, setModeFilter] = useState<StudyToolType | 'all'>('all');
  const [bundle, setBundle] = useState<ParentStudyDisciplineBundle | null>(
    null
  );
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<unknown>(null);

  const loadDiscipline = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await parentAcademicService.getParentStudyDisciplineBundle(
        familyLink,
        {
          mode: modeFilter,
          limit: 20,
        }
      );
      setBundle(data);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [familyLink, modeFilter]);

  useEffect(() => {
    void loadDiscipline();
  }, [loadDiscipline]);

  const handleLoadMore = async (): Promise<void> => {
    if (!bundle?.sessionsPage.lastCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await parentAcademicService.getParentStudyDisciplineBundle(
        familyLink,
        {
          mode: modeFilter,
          cursor: bundle.sessionsPage.lastCursor,
          limit: 20,
        }
      );
      setBundle((prev) =>
        prev
          ? {
              ...next,
              sessionsPage: {
                ...next.sessionsPage,
                items: [
                  ...prev.sessionsPage.items,
                  ...next.sessionsPage.items,
                ],
              },
            }
          : next
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const columns = useMemo<ColumnDef<StudySessionDoc>[]>(
    () => [
      {
        key: 'date',
        label: t('timeTools.colDate'),
        render: (row) => (
          <span className="font-mono text-[length:var(--text-xs)] tabular-nums text-[var(--text-secondary)]">
            {row.sessionDate}
          </span>
        ),
      },
      {
        key: 'toolType',
        label: t('timeTools.colToolType'),
        render: (row) => (
          <Badge tone="info">{t(`timeTools.tool_${row.toolType}`)}</Badge>
        ),
      },
      {
        key: 'subject',
        label: t('timeTools.colSubject'),
        render: (row) =>
          row.subjectId
            ? (bundle?.subjectsById[row.subjectId] ?? row.subjectId)
            : '—',
      },
      {
        key: 'duration',
        label: t('parentStudyTime.colPlannedVsActual'),
        align: 'right',
        render: (row) => {
          const meta = extractSessionMetadataNumbers(row.metadata);
          return (
            <span className="font-mono text-[length:var(--text-xs)] tabular-nums text-[var(--text-primary)]">
              {formatDurationClock(row.durationSeconds)}
              {meta.plannedMinutes > 0
                ? ` / ${meta.plannedMinutes} dk`
                : ''}
            </span>
          );
        },
      },
      {
        key: 'distractions',
        label: t('timeTools.colDistractions'),
        align: 'right',
        render: (row) => {
          const meta = extractSessionMetadataNumbers(row.metadata);
          return (
            <span className="font-mono text-[length:var(--text-xs)] tabular-nums text-[var(--text-secondary)]">
              {meta.distractionCount}
            </span>
          );
        },
      },
      {
        key: 'focusScore',
        label: t('timeTools.colFocusScore'),
        align: 'right',
        render: (row) => {
          const score =
            typeof row.focusScore === 'number' ? row.focusScore : null;
          if (score === null) return '—';
          return (
            <Badge
              tone={
                score >= 80 ? 'success' : score >= 55 ? 'warning' : 'danger'
              }
            >
              {score} / 100
            </Badge>
          );
        },
      },
    ],
    [t, bundle?.subjectsById]
  );

  return (
    <div className="space-y-5">
      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={!bundle}
        onRetry={() => void loadDiscipline()}
      >
        {bundle && (
          <div className="space-y-5">
            <section
              aria-label={t('parentStudyTime.kpiAria')}
              className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
            >
              <Card className="p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-[length:var(--text-xs)] font-medium">
                    {t('timeTools.kpiTodayMinutes')}
                  </span>
                  <Clock
                    className="h-4 w-4 text-[var(--accent-primary)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)]">
                  {formatNumber(bundle.stats.todayFocusMinutes)} dk
                </p>
              </Card>

              <Card className="p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-[length:var(--text-xs)] font-medium">
                    {t('timeTools.kpiWeeklyMinutes')}
                  </span>
                  <Timer
                    className="h-4 w-4 text-[var(--status-success)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)]">
                  {formatNumber(bundle.stats.weeklyFocusMinutes)} dk
                </p>
              </Card>

              <Card className="p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-[length:var(--text-xs)] font-medium">
                    {t('timeTools.kpiStreakDays')}
                  </span>
                  <Flame
                    className="h-4 w-4 text-[var(--status-warning)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)]">
                  {bundle.streakInfo.count ?? 0} {t('timeTools.daysUnit')}
                </p>
                {bundle.streakInfo.lastActivityDate && (
                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    {t('parentStudyTime.lastActivityDateLabel', {
                      date: bundle.streakInfo.lastActivityDate,
                    })}
                  </p>
                )}
              </Card>

              <Card className="p-4 space-y-1.5">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span className="text-[length:var(--text-xs)] font-medium">
                    {t('timeTools.kpiAvgFocusScore')}
                  </span>
                  <Gauge
                    className="h-4 w-4 text-[var(--accent-primary)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-[length:var(--text-2xl)] font-bold font-mono tabular-nums text-[var(--text-primary)]">
                  {bundle.stats.avgFocusScore} / 100
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('parentStudyTime.totalDistractionsMeta', {
                    count: bundle.stats.distractionCountTotal,
                  })}
                </p>
              </Card>
            </section>

            <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[length:var(--text-xs)] font-semibold text-[var(--text-muted)]">
                <Activity className="h-4 w-4" aria-hidden="true" />
                <span>{t('parentStudyTime.modeDistributionTitle')}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="info">
                  {t('timeTools.tool_pomodoro')}:{' '}
                  {bundle.stats.byToolType[STUDY_TOOL_TYPES.POMODORO].count} (
                  {bundle.stats.byToolType[STUDY_TOOL_TYPES.POMODORO].minutes}{' '}
                  dk)
                </Badge>
                <Badge tone="neutral">
                  {t('timeTools.tool_stopwatch')}:{' '}
                  {bundle.stats.byToolType[STUDY_TOOL_TYPES.STOPWATCH].count} (
                  {bundle.stats.byToolType[STUDY_TOOL_TYPES.STOPWATCH].minutes}{' '}
                  dk)
                </Badge>
                <Badge tone="warning">
                  {t('timeTools.tool_exam_metronome')}:{' '}
                  {
                    bundle.stats.byToolType[STUDY_TOOL_TYPES.EXAM_METRONOME]
                      .count
                  }{' '}
                  (
                  {
                    bundle.stats.byToolType[STUDY_TOOL_TYPES.EXAM_METRONOME]
                      .minutes
                  }{' '}
                  dk)
                </Badge>
              </div>
            </Card>

            <Card className="p-5 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                  {t('timeTools.historyTitle')}
                </h2>
                <div className="w-56">
                  <Select
                    aria-label={t('timeTools.historyFilterAria')}
                    value={modeFilter}
                    onChange={(e) =>
                      setModeFilter(e.target.value as StudyToolType | 'all')
                    }
                    options={[
                      {
                        value: 'all',
                        label: t('parentStudyTime.filterAllModes'),
                      },
                      {
                        value: STUDY_TOOL_TYPES.POMODORO,
                        label: t('timeTools.tool_pomodoro'),
                      },
                      {
                        value: STUDY_TOOL_TYPES.STOPWATCH,
                        label: t('timeTools.tool_stopwatch'),
                      },
                      {
                        value: STUDY_TOOL_TYPES.EXAM_METRONOME,
                        label: t('timeTools.tool_exam_metronome'),
                      },
                    ]}
                  />
                </div>
              </div>

              <DataTable
                columns={columns}
                data={bundle.sessionsPage.items}
                getRowKey={(row) => row.id}
                ariaLabel={t('parentStudyTime.sessionsTableAria')}
                emptyTitle={t('parentStudyTime.emptySessionsTitle')}
                emptyDescription={t('parentStudyTime.emptySessionsDesc')}
                hasMore={bundle.sessionsPage.hasMore}
                isLoadingMore={loadingMore}
                onLoadMore={() => void handleLoadMore()}
              />
            </Card>
          </div>
        )}
      </DataStateBoundary>
    </div>
  );
}
