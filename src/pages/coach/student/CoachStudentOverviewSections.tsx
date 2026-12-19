// FILE: src/pages/coach/student/CoachStudentOverviewSections.tsx
import {
  AlertTriangle,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  Flame,
} from 'lucide-react';
import { Badge, Button, EmptyState } from '@/components/ui';
import type { CoachStudent360Bundle } from '@/lib/services/coach-portfolio.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { RiskAlertDoc } from '@/lib/types/domains/system';

export interface CoachStudentOverviewSectionsProps {
  bundle: CoachStudent360Bundle;
  onSelectRisk: (alert: RiskAlertDoc) => void;
}

export function CoachStudentOverviewSections({
  bundle,
  onSelectRisk,
}: CoachStudentOverviewSectionsProps) {
  const { t } = useI18nStore();

  return (
    <div className="space-y-[var(--space-5)]">
      {/* 4 KPI Kartı */}
      <section
        aria-label={t('coachStudent360.kpiAria')}
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-[var(--space-4)]"
      >
        <article className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-4)] space-y-1.5">
          <p className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
            {t('coachStudent360.kpiWeeklyCompliance')}
          </p>
          <p className="text-[length:var(--text-2xl)] font-semibold font-mono tabular-nums text-[var(--text-primary)]">
            %{bundle.weeklyComplianceScore}
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            {t('coachStudent360.last7DaysLabel')}
          </p>
        </article>

        <article className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-4)] space-y-1.5">
          <p className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
            {t('coachStudent360.kpiNetDelta')}
          </p>
          <p className="text-[length:var(--text-2xl)] font-semibold font-mono tabular-nums text-[var(--text-primary)]">
            {bundle.monthlyNetDelta !== null
              ? `${bundle.monthlyNetDelta >= 0 ? '+' : ''}${bundle.monthlyNetDelta.toFixed(2)}`
              : '—'}
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] truncate">
            {bundle.recentExams[0]?.examName ?? t('studentOverview.noExamYet')}
          </p>
        </article>

        <article className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-4)] space-y-1.5">
          <p className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
            {t('studentOverview.kpiStreakXp')}
          </p>
          <p className="text-[length:var(--text-2xl)] font-semibold font-mono tabular-nums text-[var(--text-primary)] flex items-center gap-2">
            <Flame
              className="h-5 w-5 text-[var(--status-warning)] shrink-0"
              aria-hidden="true"
            />
            <span>
              {t('studentOverview.streakDays', {
                count: bundle.student?.streakInfo?.count ?? 0,
              })}
            </span>
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] font-mono tabular-nums">
            {(bundle.student?.xp ?? 0).toLocaleString('tr-TR')} XP
          </p>
        </article>

        <article className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-[var(--space-4)] space-y-1.5">
          <p className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
            {t('coachStudent360.kpiOpenRisks')}
          </p>
          <p className="text-[length:var(--text-2xl)] font-semibold font-mono tabular-nums text-[var(--text-primary)]">
            {bundle.openRiskAlerts.length}
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            {bundle.student?.studentProfile?.targetTyt
              ? t('studentOverview.targetTytLabel', {
                  net: bundle.student.studentProfile.targetTyt,
                })
              : t('coachStudent360.riskMonitorLabel')}
          </p>
        </article>
      </section>

      {/* 7 Günlük Program Nabzı */}
      <section className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
        <header className="px-[var(--space-5)] py-[var(--space-3)] border-b border-[var(--border-subtle)] flex items-center gap-2">
          <CheckCircle2
            className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
            aria-hidden="true"
          />
          <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
            {t('coachStudent360.weeklyPulseTitle')}
          </h2>
        </header>
        <div className="p-[var(--space-4)] grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
          {bundle.dailyPulse.map((day) => (
            <div
              key={day.dateKey}
              className="rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] p-2.5 space-y-1.5"
            >
              <p className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-muted)]">
                {day.dateKey.slice(5)}
              </p>
              <p className="text-[length:var(--text-base)] font-semibold font-mono tabular-nums text-[var(--text-primary)]">
                {day.isPublished ? `%${day.completionRate}` : '—'}
              </p>
              <p className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-secondary)]">
                {day.isPublished
                  ? `${day.completedTasks}/${day.totalTasks}`
                  : t('coachStudent360.unpublishedDay')}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Denemeler & Randevular */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-[var(--space-5)]">
        <section className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
          <header className="px-[var(--space-5)] py-[var(--space-3)] border-b border-[var(--border-subtle)] flex items-center gap-2">
            <BarChart3
              className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
              aria-hidden="true"
            />
            <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
              {t('studentOverview.recentExamsSectionTitle')}
            </h2>
          </header>
          <div className="p-[var(--space-4)]">
            {bundle.recentExams.length === 0 ? (
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] py-3 text-center">
                {t('studentOverview.emptyExamsDesc')}
              </p>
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
                      <p className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-muted)]">
                        {exam.examDate} · {exam.examType}
                      </p>
                    </div>
                    <span className="text-[length:var(--text-sm)] font-semibold font-mono tabular-nums text-[var(--text-primary)]">
                      {exam.totalNet.toFixed(2)} {t('studentOverview.netUnit')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
          <header className="px-[var(--space-5)] py-[var(--space-3)] border-b border-[var(--border-subtle)] flex items-center gap-2">
            <CalendarClock
              className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
              aria-hidden="true"
            />
            <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
              {t('studentOverview.upcomingAppointmentsTitle')}
            </h2>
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
                    className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <span className="text-[length:var(--text-xs)] font-mono tabular-nums font-medium text-[var(--text-primary)]">
                      {appt.appointmentDate} · {appt.startTime}–{appt.endTime}
                    </span>
                    <Badge tone={appt.isOnline ? 'info' : 'neutral'} size="sm">
                      {appt.isOnline
                        ? t('studentOverview.onlineLabel')
                        : t('studentOverview.inPersonLabel')}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      {/* Açık Risk Uyarıları */}
      <section className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
        <header className="px-[var(--space-5)] py-[var(--space-3)] border-b border-[var(--border-subtle)] flex items-center gap-2">
          <AlertTriangle
            className="h-4 w-4 text-[var(--status-danger)] shrink-0"
            aria-hidden="true"
          />
          <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
            {t('coachOverview.riskAlertsSectionTitle')}
          </h2>
        </header>
        <div className="p-[var(--space-4)]">
          {bundle.openRiskAlerts.length === 0 ? (
            <EmptyState
              title={t('coachOverview.emptyRisksTitle')}
              description={t('coachOverview.emptyRisksDesc')}
            />
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {bundle.openRiskAlerts.map((alert) => (
                <li
                  key={alert.id}
                  className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <Badge
                        tone={
                          alert.severity === 'critical' ||
                          alert.severity === 'high'
                            ? 'danger'
                            : 'warning'
                        }
                        size="sm"
                      >
                        {alert.severity}
                      </Badge>
                      <span className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                        {alert.title}
                      </span>
                    </div>
                    <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                      {alert.summary}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="whitespace-nowrap shrink-0"
                    onClick={() => onSelectRisk(alert)}
                  >
                    {t('coachOverview.interveneCta')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
