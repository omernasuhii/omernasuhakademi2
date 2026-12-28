// FILE: src/pages/student/overview/AcademicContributionGraphModal.tsx
import { useState } from 'react';
import { Flame, Snowflake } from 'lucide-react';
import { Button, Modal } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  AcademicContributionGrid,
  ContributionGridCell,
  HeatmapIntensity,
} from '@/lib/utils/student-streak-heatmap';

export interface AcademicContributionGraphModalProps {
  open: boolean;
  onClose: () => void;
  grid: AcademicContributionGrid;
  currentStreak: number;
  longestStreak: number;
}

const WEEKDAY_LABELS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'] as const;

const INTENSITY_COLOR_VAR: Record<HeatmapIntensity, string> = {
  0: 'var(--heatmap-0)',
  1: 'var(--heatmap-1)',
  2: 'var(--heatmap-2)',
  3: 'var(--heatmap-3)',
  4: 'var(--heatmap-4)',
};

function formatDateTurkish(iso: string): string {
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3) return iso;
  const dt = new Date(Date.UTC(parts[0] ?? 2026, (parts[1] ?? 1) - 1, parts[2] ?? 1));
  return new Intl.DateTimeFormat('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function AcademicContributionGraphModal({
  open,
  onClose,
  grid,
  currentStreak,
  longestStreak,
}: AcademicContributionGraphModalProps) {
  const { t } = useI18nStore();
  const [hoveredCell, setHoveredCell] = useState<ContributionGridCell | null>(null);

  const monthByWeekIdx = new Map<number, string>();
  for (const ml of grid.monthLabels) {
    monthByWeekIdx.set(ml.weekColumnIndex, ml.label);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('studentOverview.heatmapModalTitle', {
        label: grid.bounds.label,
      })}
      description={t('studentOverview.heatmapModalDesc', {
        start: formatDateTurkish(grid.bounds.startIso),
        end: formatDateTurkish(grid.bounds.endIso),
      })}
      size="xl"
      footer={
        <Button variant="primary" size="sm" onClick={onClose}>
          {t('common.close')}
        </Button>
      }
    >
      <div className="space-y-4">
        {/* Özet satırı */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)] text-[length:var(--text-xs)] text-[var(--text-secondary)] font-mono tabular-nums">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 text-[var(--text-primary)] font-semibold">
              <Flame className="h-3.5 w-3.5 text-[var(--status-warning)]" aria-hidden="true" />
              {t('studentOverview.heatmapCurrentStreak', { count: currentStreak })}
            </span>
            <span aria-hidden="true">·</span>
            <span>{t('studentOverview.heatmapLongestStreak', { count: longestStreak })}</span>
            <span aria-hidden="true">·</span>
            <span>{t('studentOverview.heatmapActiveDays', { count: grid.totalActiveDays })}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-[var(--status-info)]">
              <Snowflake className="h-3.5 w-3.5" aria-hidden="true" />
              {t('studentOverview.heatmapFrozenDays', { count: grid.totalFrozenDays })}
            </span>
          </div>

          {/* 5 Kademeli Alev Skalası + Dondurulmuş Gün Göstergesi */}
          <div className="flex items-center gap-2">
            <span>{t('studentOverview.heatmapLegendLess')}</span>
            <div className="flex items-center gap-1" aria-hidden="true">
              {([0, 1, 2, 3, 4] as const).map((lvl) => (
                <span
                  key={lvl}
                  className="h-3 w-3 rounded-[3px] block border border-[var(--border-subtle)]"
                  style={{ backgroundColor: INTENSITY_COLOR_VAR[lvl] }}
                />
              ))}
            </div>
            <span>{t('studentOverview.heatmapLegendMore')}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <span
                className="h-3 w-3 rounded-[3px] inline-block"
                style={{ backgroundColor: 'var(--heatmap-frozen)' }}
                aria-hidden="true"
              />
              <span>{t('studentOverview.heatmapLegendFrozen')}</span>
            </span>
          </div>
        </div>

        {/* Yatay Kaydırılabilir 1 Temmuz – 30 Haziran Haftalık Sütun Izgarası */}
        <div className="overflow-x-auto pb-2">
          <div className="inline-flex gap-2 min-w-max">
            {/* Sol gün etiketleri (Pzt-Paz) */}
            <div className="flex flex-col gap-1 pt-5 pr-1 text-[10px] font-mono text-[var(--text-muted)] select-none">
              {WEEKDAY_LABELS.map((dayLabel, idx) => (
                <span
                  key={dayLabel}
                  className="h-3.5 leading-[14px]"
                >
                  {idx % 2 === 0 ? dayLabel : ''}
                </span>
              ))}
            </div>

            {/* Hafta sütunları */}
            <div className="flex flex-col gap-1">
              {/* Ay başlıkları satırı */}
              <div className="flex gap-1 h-4 text-[10px] font-medium text-[var(--text-muted)] select-none">
                {grid.weeks.map((_, wIdx) => (
                  <div key={wIdx} className="w-3.5 shrink-0 overflow-visible whitespace-nowrap">
                    {monthByWeekIdx.get(wIdx) ?? ''}
                  </div>
                ))}
              </div>

              {/* 7 satır × N hafta hücreleri */}
              <div className="flex gap-1">
                {grid.weeks.map((week, wIdx) => (
                  <div key={wIdx} className="flex flex-col gap-1">
                    {week.map((cell) => {
                      if (!cell.inAcademicYear) {
                        return (
                          <span
                            key={cell.dateIso}
                            className="h-3.5 w-3.5 block opacity-0 pointer-events-none"
                            aria-hidden="true"
                          />
                        );
                      }

                      const bgColor =
                        cell.status === 'frozen'
                          ? 'var(--heatmap-frozen)'
                          : INTENSITY_COLOR_VAR[cell.intensity];

                      const cellLabel = `${formatDateTurkish(cell.dateIso)} — ${cell.completedTasks}/${cell.totalTasks} (%${cell.completionPercent})`;

                      return (
                        <button
                          key={cell.dateIso}
                          type="button"
                          onMouseEnter={() => setHoveredCell(cell)}
                          onFocus={() => setHoveredCell(cell)}
                          onMouseLeave={() => setHoveredCell(null)}
                          aria-label={cellLabel}
                          title={cellLabel}
                          className={`h-3.5 w-3.5 rounded-[3px] transition-transform duration-150 hover:scale-125 focus-visible:outline-2 focus-visible:outline-[var(--border-focus)] cursor-pointer ${
                            cell.status === 'future' ? 'opacity-35' : ''
                          }`}
                          style={{ backgroundColor: bgColor }}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Seçili / Hover Hücre Bilgi Çubuğu */}
        <div className="min-h-[44px] px-3.5 py-2.5 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-[length:var(--text-xs)]">
          {hoveredCell ? (
            <>
              <span className="font-semibold text-[var(--text-primary)]">
                {formatDateTurkish(hoveredCell.dateIso)}
              </span>
              <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                {hoveredCell.status === 'frozen'
                  ? t('studentOverview.heatmapCellFrozen', {
                      done: hoveredCell.completedTasks,
                      total: hoveredCell.totalTasks,
                      percent: hoveredCell.completionPercent,
                    })
                  : hoveredCell.totalTasks === 0
                    ? t('studentOverview.heatmapCellRest')
                    : t('studentOverview.heatmapCellDetail', {
                        done: hoveredCell.completedTasks,
                        total: hoveredCell.totalTasks,
                        percent: hoveredCell.completionPercent,
                      })}
              </span>
            </>
          ) : (
            <span className="text-[var(--text-muted)]">
              {t('studentOverview.heatmapHoverHint')}
            </span>
          )}
        </div>
      </div>
    </Modal>
  );
}
