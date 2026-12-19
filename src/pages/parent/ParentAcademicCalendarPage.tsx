// FILE: src/pages/parent/ParentAcademicCalendarPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, ShieldCheck, Ticket } from 'lucide-react';
import { ParentObservationGuard } from '@/components/parent/ParentObservationGuard';
import {
  Badge,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  Select,
  SkeletonLoader,
  Tabs,
  type ColumnDef,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  parentAttendanceEventsService,
  type ParentAcademicCalendarItem,
} from '@/lib/services/parent-attendance-events.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { ParentEventsObservationView } from './attendance/ParentEventsObservationView';

interface OfficialCalendarSectionProps {
  parentUid: string;
  studentId: string;
  studentName: string;
}

function OfficialCalendarSection({
  parentUid,
  studentId,
  studentName,
}: OfficialCalendarSectionProps) {
  const { t } = useI18nStore();
  const [items, setItems] = useState<ParentAcademicCalendarItem[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadCalendar = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const list =
        await parentAttendanceEventsService.listParentAcademicCalendar(
          parentUid,
          studentId
        );
      setItems(list);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : t('parentRemaining.calendarError')
      );
    } finally {
      setLoading(false);
    }
  }, [parentUid, studentId, t]);

  useEffect(() => {
    void loadCalendar();
  }, [loadCalendar]);

  const categories = useMemo(() => {
    const unique = Array.from(
      new Set(items.map((item) => item.category).filter(Boolean))
    );
    return [
      { value: 'all', label: t('parentRemaining.allCategories') },
      ...unique.map((cat) => ({ value: cat, label: cat })),
    ];
  }, [items, t]);

  const filtered = useMemo(() => {
    if (categoryFilter === 'all') return items;
    return items.filter((item) => item.category === categoryFilter);
  }, [items, categoryFilter]);

  const columns = useMemo<ColumnDef<ParentAcademicCalendarItem>[]>(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    return [
      {
        key: 'dates',
        label: t('parentRemaining.colDateRange'),
        render: (row) => (
          <div className="space-y-0.5">
            <p className="font-medium text-[var(--text-primary)]">
              {row.startDate === row.endDate
                ? row.startDate
                : `${row.startDate} — ${row.endDate}`}
            </p>
            <Badge
              tone={row.endDate >= todayIso ? 'info' : 'neutral'}
              dot
            >
              {row.endDate >= todayIso
                ? t('parentRemaining.upcomingBadge')
                : t('parentRemaining.pastBadge')}
            </Badge>
          </div>
        ),
      },
      {
        key: 'title',
        label: t('parentRemaining.colCalendarTitle'),
        render: (row) => (
          <div className="space-y-0.5">
            <p className="font-semibold text-[var(--text-primary)]">
              {row.title}
            </p>
            {row.description && (
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {row.description}
              </p>
            )}
          </div>
        ),
      },
      {
        key: 'category',
        label: t('parentRemaining.colCategory'),
        render: (row) => <Badge tone="neutral">{row.category}</Badge>,
      },
    ];
  }, [t]);

  if (loading) {
    return <SkeletonLoader variant="card" count={2} />;
  }

  if (errorMsg) {
    return (
      <ErrorState
        title={t('parentRemaining.calendarErrorTitle')}
        error={errorMsg}
        onRetry={() => void loadCalendar()}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-4 py-3 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
        <ShieldCheck
          className="h-4 w-4 text-[var(--status-success)] shrink-0"
          aria-hidden="true"
        />
        <span>
          {t('parentRemaining.calendarReadOnlyNotice', { studentName })}
        </span>
      </div>

      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
              {t('parentRemaining.calendarTableTitle')}
            </h2>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('parentRemaining.calendarTableSubtitle')}
            </p>
          </div>
          <Select
            aria-label={t('parentRemaining.filterCategoryAria')}
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            options={categories}
          />
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<CalendarDays className="h-8 w-8" />}
            title={t('parentRemaining.calendarEmptyTitle')}
            description={t('parentRemaining.calendarEmptyDesc')}
          />
        ) : (
          <DataTable
            columns={columns}
            data={filtered}
            getRowKey={(row) => row.id}
            ariaLabel={t('parentRemaining.calendarTableAria')}
          />
        )}
      </Card>
    </div>
  );
}

export default function ParentAcademicCalendarPage({
  page,
  onNavigate,
}: PageComponentProps) {
  const { t } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const parentUid = firebaseUser?.uid ?? profile?.uid ?? '';
  const [activeTab, setActiveTab] = useState<string>('calendar');

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[length:var(--text-2xl)] font-bold tracking-tight text-[var(--text-primary)]">
          {t(page.titleKey)}
        </h1>
        <p className="mt-1 text-[length:var(--text-sm)] text-[var(--text-muted)]">
          {t('parentRemaining.calendarPageSubtitle')}
        </p>
      </header>

      <ParentObservationGuard onNavigate={onNavigate}>
        {({ studentId, studentName }) => (
          <div className="space-y-5">
            <Tabs
              activeKey={activeTab}
              onChange={setActiveTab}
              ariaLabel={t('parentRemaining.calendarTabsAria')}
              items={[
                {
                  key: 'calendar',
                  label: t('parentRemaining.tabOfficialCalendar'),
                  icon: <CalendarDays className="h-4 w-4" />,
                },
                {
                  key: 'events',
                  label: t('parentRemaining.tabChildEvents'),
                  icon: <Ticket className="h-4 w-4" />,
                },
              ]}
            />

            {activeTab === 'calendar' ? (
              <OfficialCalendarSection
                parentUid={parentUid}
                studentId={studentId}
                studentName={studentName}
              />
            ) : (
              <ParentEventsObservationView
                parentUid={parentUid}
                studentId={studentId}
                studentName={studentName}
              />
            )}
          </div>
        )}
      </ParentObservationGuard>
    </div>
  );
}
