// FILE: src/pages/student/overview/OverviewAcademicPanelsGrid.tsx
import { useEffect, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Coffee,
  TrendingUp,
} from 'lucide-react';
import { Badge, Button, Tabs } from '@/components/ui';
import type {
  ExamChartBarPoint,
  ExamLevelChartTab,
  StudentBookPreviewItem,
} from '@/lib/services/student-overview.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { TodayTaskSummary } from '@/lib/utils/student-streak-heatmap';

export interface OverviewAcademicPanelsGridProps {
  examChartTabs: readonly ExamLevelChartTab[];
  todayTaskSummary: TodayTaskSummary;
  subjectNamesById: Record<string, string>;
  topicNamesById: Record<string, string>;
  taskTypeUnitsByCode: Record<string, string>;
  bookTracking: {
    finishedBooksCount: number;
    totalTrackedBooksCount: number;
    previewBooks: readonly StudentBookPreviewItem[];
    hasMoreBooks: boolean;
  };
  generalStats: {
    finishedBooksCount: number;
    solvedExamsCount: number;
    completedTasksCount: number;
    totalTasksCount: number;
    todaySuccessRatePercent: number;
  };
  onNavigate: (path: string) => void;
}

function formatShortExamDate(iso: string): string {
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}.${parts[1]}`;
}

export function OverviewAcademicPanelsGrid({
  examChartTabs,
  todayTaskSummary,
  subjectNamesById,
  topicNamesById,
  taskTypeUnitsByCode,
  bookTracking,
  generalStats,
  onNavigate,
}: OverviewAcademicPanelsGridProps) {
  const { t } = useI18nStore();
  const [selectedLevelId, setSelectedLevelId] = useState<string>(
    examChartTabs[0]?.levelId ?? ''
  );
  const [activeBarPoint, setActiveBarPoint] = useState<ExamChartBarPoint | null>(null);

  useEffect(() => {
    if (
      examChartTabs.length > 0 &&
      !examChartTabs.some((tab) => tab.levelId === selectedLevelId)
    ) {
      setSelectedLevelId(examChartTabs[0]?.levelId ?? '');
      setActiveBarPoint(null);
    }
  }, [examChartTabs, selectedLevelId]);

  const activeTab =
    examChartTabs.find((tab) => tab.levelId === selectedLevelId) ??
    examChartTabs[0] ??
    null;

  const points = activeTab?.points ?? [];
  const maxAbsNet = Math.max(
    10,
    ...points.map((pt) => Math.max(0, pt.net))
  );

  return (
    <section
      aria-label={t('studentOverview.academicGridAria')}
      className="grid grid-cols-1 lg:grid-cols-2 gap-[var(--space-5)]"
    >
      {/* PANEL 1 (Sol Üst): Dinamik Kademeli Net Gelişimi Grafiği */}
      <article className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-5)] flex flex-col justify-between gap-4">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <TrendingUp
                className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                {t('studentOverview.netProgressTitle')}
              </h2>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {activeTab && activeTab.averageNet !== null && (
                <span className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-secondary)]">
                  {t('studentOverview.avgNetLabel', {
                    net: activeTab.averageNet.toFixed(2),
                  })}
                </span>
              )}
              <button
                type="button"
                onClick={() => onNavigate('/ogrenci/denemeler')}
                className="text-[length:var(--text-xs)] font-semibold text-[var(--accent-primary)] hover:underline whitespace-nowrap cursor-pointer"
              >
                {t('studentOverview.allCta')}
              </button>
            </div>
          </div>

          {examChartTabs.length > 0 && (
            <Tabs
              ariaLabel={t('studentOverview.examLevelTabsAria')}
              activeKey={activeTab?.levelId ?? ''}
              onChange={(key) => {
                setSelectedLevelId(key);
                setActiveBarPoint(null);
              }}
              items={examChartTabs.map((tab) => ({
                key: tab.levelId,
                label: tab.label,
              }))}
            />
          )}
        </div>

        {points.length === 0 ? (
          <div className="py-8 text-center space-y-2.5">
            <BarChart3
              className="h-8 w-8 mx-auto text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
              {t('studentOverview.emptyExamsTitle')}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] max-w-xs mx-auto">
              {t('studentOverview.emptyChartDesc')}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onNavigate('/ogrenci/denemeler')}
            >
              {t('studentOverview.addExamCta')}
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Etkileşimli Tooltip Çubuğu */}
            <div className="min-h-[34px] px-3 py-1.5 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[length:var(--text-xs)]">
              {activeBarPoint ? (
                <>
                  <span className="font-medium text-[var(--text-primary)] truncate">
                    {activeBarPoint.examName} · {activeBarPoint.examDate}
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-[var(--accent-primary)] whitespace-nowrap shrink-0">
                    {activeBarPoint.net.toFixed(2)} {t('studentOverview.netUnit')}
                  </span>
                </>
              ) : (
                <span className="text-[var(--text-muted)]">
                  {t('studentOverview.chartHoverHint', {
                    count: points.length,
                  })}
                </span>
              )}
            </div>

            {/* Sütun Grafiği (Son 8 Deneme) */}
            <div
              role="img"
              aria-label={t('studentOverview.netChartAria')}
              className="h-44 pt-4 pb-1 px-1 flex items-end justify-between gap-2 border-b border-[var(--border-subtle)]"
            >
              {points.map((pt) => {
                const clampedNet = Math.max(0, pt.net);
                const heightPct = Math.max(8, Math.round((clampedNet / maxAbsNet) * 100));
                const isSelected = activeBarPoint?.id === pt.id;

                return (
                  <button
                    key={pt.id}
                    type="button"
                    onMouseEnter={() => setActiveBarPoint(pt)}
                    onFocus={() => setActiveBarPoint(pt)}
                    onClick={() => setActiveBarPoint(pt)}
                    aria-label={`${pt.examName} (${pt.examDate}): ${pt.net.toFixed(2)} ${t('studentOverview.netUnit')}`}
                    className="flex-1 h-full flex flex-col items-center justify-end gap-1.5 group cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--border-focus)] rounded-[var(--radius-sm)]"
                  >
                    <span className="text-[11px] font-mono tabular-nums font-semibold text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]">
                      {pt.net.toFixed(1)}
                    </span>
                    <div className="w-full max-w-[36px] flex-1 flex items-end">
                      <div
                        className={`w-full rounded-t-[var(--radius-sm)] transition-opacity duration-150 ${
                          isSelected
                            ? 'bg-[var(--accent-primary)] opacity-100'
                            : 'bg-[var(--accent-primary)]/75 group-hover:opacity-100'
                        }`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <span className="text-[10px] font-mono tabular-nums text-[var(--text-muted)] whitespace-nowrap">
                      {formatShortExamDate(pt.examDate)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </article>

      {/* PANEL 2 (Sağ Üst): Bugünün Görevleri */}
      <article className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-5)] flex flex-col justify-between gap-4">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <ClipboardCheck
                className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                {t('studentOverview.todayTasksTitle')}
              </h2>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <span className="text-[length:var(--text-xs)] font-mono tabular-nums font-semibold text-[var(--text-secondary)]">
                {todayTaskSummary.completedCount} / {todayTaskSummary.totalCount}
              </span>
              <button
                type="button"
                onClick={() => onNavigate('/ogrenci/kocluk')}
                className="text-[length:var(--text-xs)] font-semibold text-[var(--accent-primary)] hover:underline whitespace-nowrap cursor-pointer"
              >
                {t('studentOverview.goToCoachingCta')}
              </button>
            </div>
          </div>

          {!todayTaskSummary.isPublished || todayTaskSummary.totalCount === 0 ? (
            <div className="py-8 text-center space-y-2">
              <Coffee
                className="h-8 w-8 mx-auto text-[var(--accent-primary)]"
                aria-hidden="true"
              />
              <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {t('studentOverview.restDayTitle')}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] max-w-xs mx-auto">
                {t('studentOverview.restDayDesc')}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)] max-h-[264px] overflow-y-auto pr-1">
              {todayTaskSummary.items.map(({ task, badgeState }) => {
                const subjectName =
                  (task.subjectId && subjectNamesById[task.subjectId]) ||
                  t('studentOverview.generalSubjectLabel');
                const topicName =
                  (task.topicId && topicNamesById[task.topicId]) ||
                  task.title ||
                  '';
                const unitLabel =
                  task.unitLabel ||
                  taskTypeUnitsByCode[task.taskTypeCode || task.type] ||
                  '';

                return (
                  <li
                    key={task.id}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">
                        {subjectName}
                        {topicName ? ` · ${topicName}` : ''}
                      </p>
                      <p className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-muted)]">
                        {task.targetCount > 0
                          ? `${task.completedCount} / ${task.targetCount} ${unitLabel}`.trim()
                          : unitLabel || t('studentOverview.taskGoalFallback')}
                      </p>
                    </div>

                    <div className="shrink-0">
                      {badgeState === 'awaiting_result' ? (
                        <Badge tone="warning" size="sm">
                          {t('studentOverview.taskStatusAwaitingResult')}
                        </Badge>
                      ) : badgeState === 'completed' ? (
                        <span className="inline-flex items-center gap-1 text-[length:var(--text-xs)] font-semibold text-[var(--status-success)] whitespace-nowrap">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t('studentOverview.taskStatusCompleted')}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[length:var(--text-xs)] text-[var(--text-muted)] whitespace-nowrap">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t('studentOverview.taskStatusPending')}</span>
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </article>

      {/* PANEL 3 (Sol Alt): Kitap Takibi */}
      <article className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-5)] flex flex-col justify-between gap-4">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <BookOpen
                className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                {t('studentOverview.bookTrackingTitle')}
              </h2>
            </div>

            <span className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-secondary)] shrink-0">
              {t('studentOverview.finishedBooksCountLabel', {
                count: bookTracking.finishedBooksCount,
              })}
            </span>
          </div>

          {bookTracking.previewBooks.length === 0 ? (
            <div className="py-6 text-center space-y-2.5">
              <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                {t('studentOverview.emptyBooksTitle')}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {t('studentOverview.emptyBooksDesc')}
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => onNavigate('/ogrenci/kitaplarim')}
              >
                {t('studentOverview.goToBooksCta')}
              </Button>
            </div>
          ) : (
            <ul className="space-y-3">
              {bookTracking.previewBooks.map((book) => (
                <li key={book.id} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[length:var(--text-sm)]">
                    <div className="min-w-0">
                      <p className="font-medium text-[var(--text-primary)] truncate">
                        {book.title}
                      </p>
                      <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate">
                        {book.subjectName}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)] shrink-0">
                      %{book.completionPercentage}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-[var(--radius-full)] bg-[var(--bg-surface-elevated)] overflow-hidden">
                    <div
                      className="h-full rounded-[var(--radius-full)] bg-[var(--accent-primary)]"
                      style={{ width: `${book.completionPercentage}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {bookTracking.hasMoreBooks && (
          <div className="pt-2 border-t border-[var(--border-subtle)] flex justify-end">
            <Button
              variant="ghost"
              size="sm"
              rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
              onClick={() => onNavigate('/ogrenci/kitaplarim')}
            >
              {t('studentOverview.viewAllBooksCta')}
            </Button>
          </div>
        )}
      </article>

      {/* PANEL 4 (Sağ Alt): Genel İstatistikler (2x2 Mini Kart) */}
      <article className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-5)] flex flex-col justify-between gap-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
            {t('studentOverview.generalStatsTitle')}
          </h2>
          <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {t('studentOverview.generalStatsSubtitle')}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 flex-1">
          <div className="p-3.5 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] flex flex-col justify-between gap-1">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('studentOverview.statFinishedBooks')}
            </span>
            <p className="text-[length:var(--text-2xl)] font-semibold font-mono tabular-nums text-[var(--text-primary)]">
              {generalStats.finishedBooksCount}
            </p>
          </div>

          <div className="p-3.5 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] flex flex-col justify-between gap-1">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('studentOverview.statSolvedExams')}
            </span>
            <p className="text-[length:var(--text-2xl)] font-semibold font-mono tabular-nums text-[var(--text-primary)]">
              {generalStats.solvedExamsCount}
            </p>
          </div>

          <div className="p-3.5 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] flex flex-col justify-between gap-1">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('studentOverview.statCompletedTasks')}
            </span>
            <p className="text-[length:var(--text-2xl)] font-semibold font-mono tabular-nums text-[var(--text-primary)]">
              {generalStats.completedTasksCount} / {generalStats.totalTasksCount}
            </p>
          </div>

          <div className="p-3.5 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] flex flex-col justify-between gap-1">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('studentOverview.statTodaySuccess')}
            </span>
            <p className="text-[length:var(--text-2xl)] font-semibold font-mono tabular-nums text-[var(--accent-primary)]">
              %{generalStats.todaySuccessRatePercent}
            </p>
          </div>
        </div>
      </article>
    </section>
  );
}
