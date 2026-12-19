// FILE: src/components/academic/WeekNavigator.tsx
import React, { useMemo } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button, Card } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface WeekNavigatorProps {
  mondayDateKey: string;
  weekDateKeys: readonly string[];
  selectedDateKey: string;
  onSelectDateKey: (dateKey: string) => void;
  onPrevWeek: () => void;
  onNextWeek: () => void;
  onResetCurrentWeek: () => void;
  dayTaskCounts?: Record<string, { total: number; done: number }>;
}

function parseIsoDayMidday(dateKey: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const parsed = new Date(`${dateKey}T12:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export const WeekNavigator: React.FC<WeekNavigatorProps> = ({
  mondayDateKey,
  weekDateKeys,
  selectedDateKey,
  onSelectDateKey,
  onPrevWeek,
  onNextWeek,
  onResetCurrentWeek,
  dayTaskCounts,
}) => {
  const { t, locale, formatNumber } = useI18nStore();

  const bcp47 = useMemo(() => {
    const clean = locale.trim().toLowerCase();
    if (clean === 'tr') return 'tr-TR';
    if (clean === 'en') return 'en-US';
    return locale || 'tr-TR';
  }, [locale]);

  const weekRangeLabel = useMemo(() => {
    const firstKey = weekDateKeys[0] ?? mondayDateKey;
    const lastKey = weekDateKeys[weekDateKeys.length - 1] ?? mondayDateKey;
    const startDate = parseIsoDayMidday(firstKey);
    const endDate = parseIsoDayMidday(lastKey);
    if (!startDate || !endDate) {
      return `${firstKey} — ${lastKey}`;
    }
    const fmt = new Intl.DateTimeFormat(bcp47, {
      day: '2-digit',
      month: 'short',
    });
    const yearFmt = new Intl.DateTimeFormat(bcp47, { year: 'numeric' });
    return `${fmt.format(startDate)} – ${fmt.format(endDate)} ${yearFmt.format(endDate)}`;
  }, [weekDateKeys, mondayDateKey, bcp47]);

  const weekdayFormatter = useMemo(
    () => new Intl.DateTimeFormat(bcp47, { weekday: 'short' }),
    [bcp47]
  );

  const dayMonthFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(bcp47, {
        day: '2-digit',
        month: '2-digit',
      }),
    [bcp47]
  );

  return (
    <Card className="p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]">
            <Calendar className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <p className="text-[11px] font-medium text-[var(--text-muted)]">
              {t('academic.activeWeekRangeLabel')}
            </p>
            <p className="text-sm font-semibold text-[var(--text-primary)] tabular-nums">
              {weekRangeLabel}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={onPrevWeek}
            aria-label={t('academic.prevWeekAria')}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button variant="outline" size="sm" onClick={onResetCurrentWeek}>
            {t('academic.thisWeekBtn')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={onNextWeek}
            aria-label={t('academic.nextWeekAria')}
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {weekDateKeys.length > 0 && (
        <div
          role="tablist"
          aria-label={t('academic.weekDaysTablistAria')}
          className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7"
        >
          {weekDateKeys.map((dateKey) => {
            const parsed = parseIsoDayMidday(dateKey);
            const weekdayText = parsed
              ? weekdayFormatter.format(parsed)
              : dateKey;
            const dateText = parsed
              ? dayMonthFormatter.format(parsed)
              : dateKey;
            const isSelected = dateKey === selectedDateKey;
            const counts = dayTaskCounts?.[dateKey];

            return (
              <button
                key={dateKey}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => onSelectDateKey(dateKey)}
                className={`flex flex-col items-start rounded-[var(--radius-md)] border px-3 py-2 text-left transition-colors ${
                  isSelected
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10 text-[var(--text-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-elevated)]'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-1">
                  <span
                    className={`text-xs font-bold ${
                      isSelected
                        ? 'text-[var(--accent-primary)]'
                        : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {weekdayText}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {dateText}
                  </span>
                </div>
                {counts && (
                  <span className="mt-1 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {formatNumber(counts.done)} / {formatNumber(counts.total)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </Card>
  );
};
