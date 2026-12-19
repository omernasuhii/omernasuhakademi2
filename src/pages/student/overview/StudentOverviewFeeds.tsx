// FILE: src/pages/student/overview/StudentOverviewFeeds.tsx
import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Circle,
  FileCheck2,
  Megaphone,
} from 'lucide-react';
import { Badge, Button, EmptyState } from '@/components/ui';
import type { StudentOverviewBundle } from '@/lib/services/student-dashboard.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface StudentOverviewFeedsProps {
  bundle: StudentOverviewBundle;
  onNavigate: (routePath: string) => void;
}

export function StudentOverviewFeeds({
  bundle,
  onNavigate,
}: StudentOverviewFeedsProps) {
  const { t } = useI18nStore();

  const publishedTasks =
    bundle.todayProgram?.isPublished && Array.isArray(bundle.todayProgram.tasks)
      ? bundle.todayProgram.tasks
      : [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-[var(--space-5)]">
      {/* Sol 2 Sütun: Bugünkü Görevler & Son Denemeler */}
      <div className="lg:col-span-2 space-y-[var(--space-5)]">
        <section className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
          <header className="px-[var(--space-5)] py-[var(--space-3)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <BookOpen
                className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] truncate">
                {t('studentOverview.todayTasksSectionTitle')}
              </h2>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="whitespace-nowrap shrink-0"
              rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
              onClick={() => onNavigate('/ogrenci/kocluk')}
            >
              {t('studentOverview.goToCoachingCta')}
            </Button>
          </header>

          <div className="p-[var(--space-4)]">
            {publishedTasks.length === 0 ? (
              <EmptyState
                title={t('studentOverview.emptyTasksTitle')}
                description={t('studentOverview.emptyTasksDesc')}
                actionLabel={t('studentOverview.startStudyCta')}
                onAction={() => onNavigate('/ogrenci/zaman-yonetimi')}
              />
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {publishedTasks.map((task) => (
                  <li
                    key={task.id}
                    className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {task.isDone ? (
                        <CheckCircle2
                          className="h-4 w-4 text-[var(--status-success)] shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <Circle
                          className="h-4 w-4 text-[var(--text-muted)] shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      <p
                        className={`text-[length:var(--text-sm)] truncate ${
                          task.isDone
                            ? 'line-through text-[var(--text-muted)]'
                            : 'text-[var(--text-primary)] font-medium'
                        }`}
                      >
                        {task.type}
                        {task.subjectId ? ` · ${task.subjectId}` : ''}
                      </p>
                    </div>
                    <span className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-secondary)] shrink-0">
                      {task.completedCount} / {task.targetCount}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
          <header className="px-[var(--space-5)] py-[var(--space-3)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <FileCheck2
                className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] truncate">
                {t('studentOverview.recentExamsSectionTitle')}
              </h2>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="whitespace-nowrap shrink-0"
              rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
              onClick={() => onNavigate('/ogrenci/denemeler')}
            >
              {t('studentOverview.viewAllExamsCta')}
            </Button>
          </header>

          <div className="p-[var(--space-4)]">
            {bundle.recentExams.length === 0 ? (
              <EmptyState
                title={t('studentOverview.emptyExamsTitle')}
                description={t('studentOverview.emptyExamsDesc')}
                actionLabel={t('studentOverview.addExamCta')}
                onAction={() => onNavigate('/ogrenci/denemeler')}
              />
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {bundle.recentExams.map((exam) => (
                  <li
                    key={exam.id}
                    className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">
                        {exam.examName}
                      </p>
                      <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] font-mono tabular-nums">
                        {exam.examDate} · {exam.examType}
                      </p>
                    </div>
                    <span className="text-[length:var(--text-sm)] font-semibold font-mono tabular-nums text-[var(--text-primary)] shrink-0">
                      {exam.totalNet.toFixed(2)}{' '}
                      <span className="text-[length:var(--text-xs)] font-normal text-[var(--text-muted)]">
                        {t('studentOverview.netUnit')}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      {/* Sağ Sütun: Yaklaşan Randevular & Duyurular */}
      <div className="space-y-[var(--space-5)]">
        <section className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
          <header className="px-[var(--space-5)] py-[var(--space-3)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <CalendarClock
                className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] truncate">
                {t('studentOverview.upcomingAppointmentsTitle')}
              </h2>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="whitespace-nowrap shrink-0"
              onClick={() => onNavigate('/ogrenci/randevular')}
            >
              {t('studentOverview.allCta')}
            </Button>
          </header>

          <div className="p-[var(--space-4)]">
            {bundle.upcomingAppointments.length === 0 ? (
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] py-3 text-center">
                {t('studentOverview.emptyAppointmentsDesc')}
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {bundle.upcomingAppointments.map((appt) => (
                  <li
                    key={appt.id}
                    className="py-2.5 first:pt-0 last:pb-0 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[length:var(--text-xs)] font-mono tabular-nums font-semibold text-[var(--text-primary)]">
                        {appt.appointmentDate} · {appt.startTime}–
                        {appt.endTime}
                      </span>
                      <Badge
                        tone={appt.isOnline ? 'info' : 'neutral'}
                        size="sm"
                      >
                        {appt.isOnline
                          ? t('studentOverview.onlineLabel')
                          : t('studentOverview.inPersonLabel')}
                      </Badge>
                    </div>
                    <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                      {appt.providerRole} · {appt.status}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
          <header className="px-[var(--space-5)] py-[var(--space-3)] border-b border-[var(--border-subtle)] flex items-center gap-2">
            <Megaphone
              className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
              aria-hidden="true"
            />
            <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] truncate">
              {t('studentOverview.announcementsTitle')}
            </h2>
          </header>
          <div className="p-[var(--space-4)]">
            {bundle.announcements.length === 0 ? (
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] py-3 text-center">
                {t('studentOverview.emptyAnnouncementsDesc')}
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {bundle.announcements.map((ann) => (
                  <li
                    key={ann.id}
                    className="py-2.5 first:pt-0 last:pb-0 space-y-1"
                  >
                    <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                      {ann.title}
                    </p>
                    {ann.summary && (
                      <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] line-clamp-2">
                        {ann.summary}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
