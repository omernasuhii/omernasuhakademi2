// FILE: src/components/program/StudentStreakBanner.tsx
import React from 'react';
import { CheckCircle2, Flame, Hourglass, ShieldCheck, Snowflake } from 'lucide-react';
import type { LiveWeeklyProgramBlock, StudentStreakSnapshot } from '@/lib/services/weekly-program.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { WeightedDayMetrics } from '@/lib/utils/program-calculations';

export interface StudentStreakBannerProps {
  streak: StudentStreakSnapshot | null;
  todayMetrics: WeightedDayMetrics | null;
  awaitingExamBlocks: readonly LiveWeeklyProgramBlock[];
  isReadOnly: boolean;
  onSelectAwaitingExam?: (block: LiveWeeklyProgramBlock) => void;
}

const STREAK_THRESHOLD_PERCENT = 85;

export const StudentStreakBanner: React.FC<StudentStreakBannerProps> = ({
  streak, todayMetrics, awaitingExamBlocks, isReadOnly, onSelectAwaitingExam,
}) => {
  const { t } = useI18nStore();

  const hasStreak = streak !== null;
  const hasToday = todayMetrics !== null;
  const hasAwaitingExams = awaitingExamBlocks.length > 0;
  if (!hasStreak && !hasToday && !hasAwaitingExams) return null;

  const pct = todayMetrics ? Math.min(100, Math.max(0, todayMetrics.weightedCompletionPercent)) : 0;
  const remainingPct = Math.max(0.1, Math.round((STREAK_THRESHOLD_PERCENT - pct) * 10) / 10);
  const firstAwaitingExam = awaitingExamBlocks[0] ?? null;

  return (
    <section
      aria-label={t('weeklyProgram.streak.todayProgressLabel')}
      className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 shadow-[var(--shadow-xs)] print:hidden"
    >
      {/* Sol Grup: Canlı Seri & Dondurma Hakkı (yalnızca streak okunabildiyse) */}
      {streak && (
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--status-warning-soft)] text-[var(--status-warning)]">
              <Flame className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="leading-tight">
              <p className="text-xs font-bold text-[var(--text-primary)] tabular-nums">
                {t('weeklyProgram.streak.currentStreakLabel', { days: streak.currentStreak })}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                {t('weeklyProgram.streak.longestStreakLabel', { days: streak.longestStreak })}
              </p>
            </div>
          </div>

          <span
            title={t('weeklyProgram.streak.freezeEarnHint')}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] tabular-nums"
          >
            <Snowflake className="h-3.5 w-3.5 shrink-0 text-[var(--status-info)]" aria-hidden="true" />
            <span>{t('weeklyProgram.streak.freezeStockLabel', { count: streak.streakFreezeCount })}</span>
          </span>
        </div>
      )}

      {/* Orta Grup: Bugünün %85 Ağırlıklı Seri Çubuğu */}
      {todayMetrics && (
        <div className="flex min-w-[220px] flex-1 flex-col gap-1.5">
          {!todayMetrics.hasActiveTasks ? (
            <div className="inline-flex w-fit items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2.5 py-1 text-xs text-[var(--text-secondary)]">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
              <span>{t('weeklyProgram.streak.restDayNotice')}</span>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                  {t('weeklyProgram.streak.todayProgressLabel')}: %{pct}
                </span>
                {todayMetrics.meetsStreakThreshold ? (
                  <span className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--status-success-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--status-success)]">
                    <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>{t('weeklyProgram.streak.thresholdMetBadge')}</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--accent-primary-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-primary)] tabular-nums">
                    <span>{t('weeklyProgram.streak.thresholdRemainingBadge', { remaining: remainingPct })}</span>
                  </span>
                )}
              </div>

              <div className="relative h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface-elevated)]">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    todayMetrics.meetsStreakThreshold ? 'bg-[var(--status-success)]' : 'bg-[var(--accent-primary)]'
                  }`}
                  style={{ width: `${pct}%` }}
                />
                <span
                  aria-hidden="true"
                  title="%85"
                  className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[var(--text-primary)]/70"
                  style={{ left: `${STREAK_THRESHOLD_PERCENT}%` }}
                />
              </div>
            </>
          )}
        </div>
      )}

      {/* Sağ Grup: Sonuç Bekleyen Deneme Uyarı Hapı */}
      {hasAwaitingExams && (
        <div className="shrink-0">
          {!isReadOnly && firstAwaitingExam && onSelectAwaitingExam ? (
            <button
              type="button"
              onClick={() => onSelectAwaitingExam(firstAwaitingExam)}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--status-warning)]/50 bg-[var(--status-warning-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--status-warning)] transition-opacity hover:opacity-90 tabular-nums"
            >
              <Hourglass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t('weeklyProgram.streak.awaitingExamsBadge', { count: awaitingExamBlocks.length })}</span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--status-warning)]/40 bg-[var(--status-warning-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--status-warning)] tabular-nums">
              <Hourglass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t('weeklyProgram.streak.awaitingExamsBadge', { count: awaitingExamBlocks.length })}</span>
            </span>
          )}
        </div>
      )}
    </section>
  );
};
