// FILE: src/components/exams/NetTrendChartCard.tsx
import React, { useMemo, useState } from 'react';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { Card, Select } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  CurriculumSubjectDoc,
  ExamResultDoc,
} from '@/lib/types/domains/academic';
import { buildNetTrendSeries } from '@/lib/utils/exam-analytics';

export interface NetTrendChartCardProps {
  exams: readonly ExamResultDoc[];
  subjects: readonly CurriculumSubjectDoc[];
  title?: string;
}

const CHART_WIDTH = 640;
const CHART_HEIGHT = 210;
const PAD_LEFT = 42;
const PAD_RIGHT = 20;
const PAD_TOP = 18;
const PAD_BOTTOM = 30;

export const NetTrendChartCard: React.FC<NetTrendChartCardProps> = ({
  exams,
  subjects,
  title,
}) => {
  const { t } = useI18nStore();
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('all');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const subjectNameById = useMemo(
    () => new Map(subjects.map((s) => [s.id, s.name])),
    [subjects]
  );

  const availableSubjects = useMemo(() => {
    const ids = new Set<string>();
    for (const exam of exams) {
      for (const sid of Object.keys(exam.scores ?? {})) {
        ids.add(sid);
      }
    }
    return Array.from(ids).map((id) => ({
      value: id,
      label: subjectNameById.get(id) ?? id,
    }));
  }, [exams, subjectNameById]);

  const subjectOptions = useMemo(
    () => [
      { value: 'all', label: t('exams.totalNetLabel') },
      ...availableSubjects,
    ],
    [availableSubjects, t]
  );

  const series = useMemo(
    () => buildNetTrendSeries(exams, selectedSubjectId),
    [exams, selectedSubjectId]
  );

  const chartGeometry = useMemo(() => {
    if (series.length === 0) return null;
    const nets = series.map((p) => p.net);
    const rawMin = Math.min(...nets);
    const rawMax = Math.max(...nets);
    const span = Math.max(4, rawMax - rawMin);
    const minVal = Math.floor(rawMin - span * 0.15);
    const maxVal = Math.ceil(rawMax + span * 0.15);
    const innerW = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
    const innerH = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

    const coords = series.map((point, index) => {
      const x =
        series.length === 1
          ? PAD_LEFT + innerW / 2
          : PAD_LEFT + (index / (series.length - 1)) * innerW;
      const ratio = (point.net - minVal) / Math.max(1, maxVal - minVal);
      const y = PAD_TOP + innerH - ratio * innerH;
      const avgRatio = (point.movingAvg3 - minVal) / Math.max(1, maxVal - minVal);
      const avgY = PAD_TOP + innerH - avgRatio * innerH;
      return { ...point, x, y, avgY };
    });

    const linePath = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');

    const avgPath = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.avgY.toFixed(1)}`)
      .join(' ');

    const areaPath =
      coords.length > 1
        ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(PAD_TOP + innerH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(PAD_TOP + innerH).toFixed(1)} Z`
        : '';

    const yTicks = [0, 0.5, 1].map((tRatio) => {
      const val = Math.round((minVal + tRatio * (maxVal - minVal)) * 10) / 10;
      const y = PAD_TOP + innerH - tRatio * innerH;
      return { val, y };
    });

    return { coords, linePath, avgPath, areaPath, yTicks };
  }, [series]);

  const activePoint =
    hoveredIdx !== null && series[hoveredIdx]
      ? series[hoveredIdx]
      : series[series.length - 1] ?? null;

  return (
    <Card className="p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
        <div>
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            {title ?? t('exams.netTrendTitle')}
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            {t('exams.netTrendSubtitle')}
          </p>
        </div>
        <div className="w-full sm:w-56">
          <Select
            aria-label={t('exams.subjectFilterLabel')}
            value={selectedSubjectId}
            onChange={(e) => {
              setSelectedSubjectId(e.target.value);
              setHoveredIdx(null);
            }}
            options={subjectOptions}
          />
        </div>
      </div>

      {series.length === 0 || !chartGeometry ? (
        <div className="py-10 text-center text-sm text-[var(--text-muted)] border border-dashed border-[var(--border-subtle)] rounded-[var(--radius-md)]">
          {t('exams.noTrendDataText')}
        </div>
      ) : (
        <div className="space-y-3">
          {activePoint && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-semibold text-[var(--text-primary)] truncate">
                  {activePoint.examName}
                </span>
                <span className="text-[var(--text-muted)] font-mono tabular-nums">
                  {activePoint.examDate}
                </span>
              </div>
              <div className="flex items-center gap-4 font-mono tabular-nums">
                <span className="font-semibold text-[var(--text-primary)]">
                  {activePoint.net.toFixed(2)} {t('exams.netUnit')}
                </span>
                <span className="text-[var(--text-muted)]">
                  {t('exams.movingAvgShort')}: {activePoint.movingAvg3.toFixed(2)}
                </span>
                {activePoint.deltaFromPrev !== null && (
                  <span
                    className={`inline-flex items-center gap-1 font-medium ${
                      activePoint.deltaFromPrev >= 0
                        ? 'text-[var(--status-success)]'
                        : 'text-[var(--status-danger)]'
                    }`}
                  >
                    {activePoint.deltaFromPrev >= 0 ? (
                      <TrendingUp className="h-3.5 w-3.5" />
                    ) : (
                      <TrendingDown className="h-3.5 w-3.5" />
                    )}
                    {activePoint.deltaFromPrev >= 0 ? '+' : ''}
                    {activePoint.deltaFromPrev.toFixed(2)}
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
              className="w-full min-w-[440px] h-52 select-none"
              role="img"
              aria-label={t('exams.netTrendTitle')}
            >
              <defs>
                <linearGradient id="examNetAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor="var(--accent-primary)"
                    stopOpacity="0.24"
                  />
                  <stop
                    offset="100%"
                    stopColor="var(--accent-primary)"
                    stopOpacity="0.01"
                  />
                </linearGradient>
              </defs>

              {chartGeometry.yTicks.map((tick, idx) => (
                <g key={idx}>
                  <line
                    x1={PAD_LEFT}
                    y1={tick.y}
                    x2={CHART_WIDTH - PAD_RIGHT}
                    y2={tick.y}
                    stroke="var(--border-subtle)"
                    strokeDasharray="3 3"
                    strokeWidth="1"
                  />
                  <text
                    x={PAD_LEFT - 8}
                    y={tick.y + 4}
                    textAnchor="end"
                    fontSize="11"
                    fill="var(--text-muted)"
                    className="font-mono"
                  >
                    {tick.val}
                  </text>
                </g>
              ))}

              {chartGeometry.areaPath && (
                <path d={chartGeometry.areaPath} fill="url(#examNetAreaGrad)" />
              )}

              {chartGeometry.coords.length > 1 && (
                <>
                  <path
                    d={chartGeometry.avgPath}
                    fill="none"
                    stroke="var(--text-muted)"
                    strokeWidth="1.5"
                    strokeDasharray="4 4"
                    opacity="0.7"
                  />
                  <path
                    d={chartGeometry.linePath}
                    fill="none"
                    stroke="var(--accent-primary)"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </>
              )}

              {chartGeometry.coords.map((pt, idx) => {
                const isSelected =
                  hoveredIdx === idx ||
                  (hoveredIdx === null && idx === chartGeometry.coords.length - 1);
                return (
                  <g
                    key={pt.examId}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onClick={() => setHoveredIdx(idx)}
                  >
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isSelected ? 6 : 4}
                      fill="var(--bg-surface)"
                      stroke="var(--accent-primary)"
                      strokeWidth={isSelected ? 3 : 2}
                    />
                    <text
                      x={pt.x}
                      y={CHART_HEIGHT - 8}
                      textAnchor="middle"
                      fontSize="10"
                      fill="var(--text-muted)"
                      className="font-mono"
                    >
                      {pt.examDate.slice(5)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      )}
    </Card>
  );
};
