// FILE: src/components/program/WeeklyProgramRecentHistoryStrip.tsx
import React from 'react';
import { History } from 'lucide-react';
import type { RecentWeeklyProgramMeta } from '@/lib/services/weekly-program.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { formatWeekRangeLabel } from './WeeklyProgramHeader';
import { formatMinutesCompact } from './WeeklyProgramKpiBar';

export interface WeeklyProgramRecentHistoryStripProps {
  recentWeeks: readonly RecentWeeklyProgramMeta[];
  activeWeekStartIso: string;
  isLoading: boolean;
  onSelectWeek: (weekStartIso: string) => void;
}

const SKELETON_COUNT = 4;

function resolveBarColor(percent: number): string {
  if (percent >= 80) return 'var(--status-success)';
  if (percent >= 45) return 'var(--accent-primary)';
  return 'var(--status-warning)';
}

export const WeeklyProgramRecentHistoryStrip: React.FC<
  WeeklyProgramRecentHistoryStripProps
> = ({ recentWeeks, activeWeekStartIso, isLoading, onSelectWeek }) => {
  const { t } = useI18nStore();

  if (!isLoading && recentWeeks.length === 0) return null;

  return (
    <section className="flex flex-col gap-2.5 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <History
            className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
            aria-hidden="true"
          />
          <h3 className="truncate text-xs font-semibold text-[var(--text-primary)]">
            {t('weeklyProgram.history.title')}
          </h3>
        </div>
        {recentWeeks.length > 0 && (
          <span className="shrink-0 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
            {t('weeklyProgram.history.weeksCount', {
              count: recentWeeks.length,
            })}
          </span>
        )}
      </div>

      <div className="flex gap-2.5 overflow-x-auto pb-1 min-w-0">
        {isLoading && recentWeeks.length === 0
          ? Array.from({ length: SKELETON_COUNT }).map((_, idx) => (
              <div
                key={`hist-skel-${idx}`}
                className="flex min-w-[162px] flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-2.5 animate-pulse"
              >
                <div className="h-3.5 w-24 rounded bg-[var(--bg-surface-hover)]" />
                <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-hover)]" />
                <div className="h-3 w-20 rounded bg-[var(--bg-surface-hover)]" />
              </div>
            ))
          : recentWeeks.map((week) => {
              const isActive = week.weekStartIso === activeWeekStartIso;
              const pct = Math.min(
                100,
                Math.max(0, Math.round(week.blockCompletionPercent))
              );
              const rangeLabel = formatWeekRangeLabel(
                week.weekStartIso,
                week.weekEndIso
              );
              const durationText = formatMinutesCompact(
                week.actualMinutes > 0 ? week.actualMinutes : week.plannedMinutes
              );

              return (
                <button
                  key={week.id || week.weekStartIso}
                  type="button"
                  aria-pressed={isActive}
                  aria-label={t('weeklyProgram.history.selectWeekAria', {
                    range: rangeLabel,
                  })}
                  onClick={() => onSelectWeek(week.weekStartIso)}
                  className={`flex min-w-[162px] max-w-[196px] shrink-0 flex-col gap-1.5 rounded-[var(--radius-md)] border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] ${
                    isActive
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <span className="truncate text-[11px] font-semibold text-[var(--text-primary)]">
                      {rangeLabel}
                    </span>
                    <span className="shrink-0 text-[10px] font-medium text-[var(--text-muted)] tabular-nums">
                      {week.isoWeekKey}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-canvas)]">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: resolveBarColor(pct),
                        }}
                      />
                    </div>
                    <span className="shrink-0 text-[11px] font-bold text-[var(--text-primary)] tabular-nums">
                      %{pct}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-1.5 text-[10px] text-[var(--text-muted)] tabular-nums">
                    <span className="truncate">
                      {t('weeklyProgram.history.blocksSummary', {
                        completed: week.completedBlocks,
                        total: week.totalBlocks,
                      })}
                    </span>
                    <span className="shrink-0">
                      {durationText}
                      {week.targetQuestions > 0
                        ? ` · ${week.completedQuestions}/${week.targetQuestions}`
                        : ''}
                    </span>
                  </div>
                </button>
              );
            })}
      </div>
    </section>
  );
};
