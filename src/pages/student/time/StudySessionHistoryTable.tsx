// FILE: src/pages/student/time/StudySessionHistoryTable.tsx
import { Clock } from 'lucide-react';
import {
  Badge,
  Card,
  DataTable,
  Tabs,
  type ColumnDef,
  type TabItem,
} from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { STUDY_TOOL_TYPES, type StudyToolType } from '@/lib/types/constants';
import type {
  CurriculumSubjectDoc,
  StudySessionDoc,
} from '@/lib/types/domains/academic';
import {
  extractSessionMetadataNumbers,
  formatDurationClock,
} from '@/lib/utils/study-time';

export type SessionToolFilter = StudyToolType | 'all';

export interface StudySessionHistoryTableProps {
  sessions: readonly StudySessionDoc[];
  subjects: readonly CurriculumSubjectDoc[];
  filter: SessionToolFilter;
  onFilterChange: (next: SessionToolFilter) => void;
  hasMore: boolean;
  isLoadingMore: boolean;
  onLoadMore: () => void;
}

export function StudySessionHistoryTable({
  sessions,
  subjects,
  filter,
  onFilterChange,
  hasMore,
  isLoadingMore,
  onLoadMore,
}: StudySessionHistoryTableProps) {
  const { t, formatDate, formatNumber } = useI18nStore();

  const subjectMap = new Map(subjects.map((sub) => [sub.id, sub.name]));

  const filterTabs: TabItem<SessionToolFilter>[] = [
    { key: 'all', label: t('common.all') },
    { key: STUDY_TOOL_TYPES.POMODORO, label: t('timeTools.tabPomodoro') },
    { key: STUDY_TOOL_TYPES.STOPWATCH, label: t('timeTools.tabStopwatch') },
    {
      key: STUDY_TOOL_TYPES.EXAM_METRONOME,
      label: t('timeTools.tabMetronome'),
    },
  ];

  const columns: ColumnDef<StudySessionDoc>[] = [
    {
      key: 'sessionDate',
      label: t('timeTools.colDate'),
      render: (row) => (
        <span className="text-[length:var(--text-xs)] text-[var(--text-primary)] whitespace-nowrap">
          {row.createdAt?.toDate
            ? formatDate(row.createdAt.toDate())
            : row.sessionDate}
        </span>
      ),
    },
    {
      key: 'toolType',
      label: t('timeTools.colToolType'),
      render: (row) => (
        <Badge
          tone={
            row.toolType === STUDY_TOOL_TYPES.POMODORO
              ? 'accent'
              : row.toolType === STUDY_TOOL_TYPES.EXAM_METRONOME
                ? 'warning'
                : 'neutral'
          }
          size="sm"
        >
          {t(`timeTools.tool_${row.toolType}`)}
        </Badge>
      ),
    },
    {
      key: 'subjectId',
      label: t('timeTools.colSubject'),
      render: (row) => (
        <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          {row.subjectId
            ? subjectMap.get(row.subjectId) ?? row.subjectId
            : '—'}
        </span>
      ),
    },
    {
      key: 'durationSeconds',
      label: t('timeTools.colDuration'),
      render: (row) => (
        <span className="font-mono tabular-nums text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
          {formatDurationClock(row.durationSeconds)}
        </span>
      ),
    },
    {
      key: 'distractions',
      label: t('timeTools.colDistractions'),
      render: (row) => {
        const meta = extractSessionMetadataNumbers(row.metadata);
        return (
          <span className="tabular-nums text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            {formatNumber(meta.distractionCount)}
          </span>
        );
      },
    },
    {
      key: 'focusScore',
      label: t('timeTools.colFocusScore'),
      render: (row) => (
        <Badge
          tone={
            (row.focusScore ?? 0) >= 80
              ? 'success'
              : (row.focusScore ?? 0) >= 50
                ? 'warning'
                : 'danger'
          }
          size="sm"
        >
          {row.focusScore !== null
            ? `${formatNumber(row.focusScore)}/100`
            : '—'}
        </Badge>
      ),
    },
  ];

  return (
    <Card padding="lg" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-[var(--accent-primary)]" />
          <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
            {t('timeTools.historyTitle')}
          </h3>
        </div>

        <Tabs
          items={filterTabs}
          activeKey={filter}
          onChange={onFilterChange}
          ariaLabel={t('timeTools.historyFilterAria')}
        />
      </div>

      <DataTable
        data={[...sessions]}
        columns={columns}
        getRowKey={(row) => row.id}
        emptyTitle={t('timeTools.historyEmptyTitle')}
        emptyDescription={t('timeTools.historyEmptyDesc')}
        hasMore={hasMore}
        isLoadingMore={isLoadingMore}
        onLoadMore={onLoadMore}
      />
    </Card>
  );
}
