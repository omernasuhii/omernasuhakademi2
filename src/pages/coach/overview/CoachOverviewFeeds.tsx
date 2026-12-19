// FILE: src/pages/coach/overview/CoachOverviewFeeds.tsx
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  GraduationCap,
  Megaphone,
  UserPlus,
  Wallet,
} from 'lucide-react';
import { Badge, Button, EmptyState } from '@/components/ui';
import type { CoachOverviewBundle } from '@/lib/services/coach-portfolio.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { RiskAlertDoc } from '@/lib/types/domains/system';

export interface CoachOverviewFeedsProps {
  bundle: CoachOverviewBundle;
  onNavigate: (routePath: string) => void;
  onOpenStudentOverview: (studentId: string) => void;
  onSelectRisk: (alert: RiskAlertDoc) => void;
}

export function CoachOverviewFeeds({
  bundle,
  onNavigate,
  onOpenStudentOverview,
  onSelectRisk,
}: CoachOverviewFeedsProps) {
  const { t } = useI18nStore();

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-[var(--space-5)]">
      {/* Sol 2 Sütun: Risk Uyarıları & Yaklaşan Randevular */}
      <div className="lg:col-span-2 space-y-[var(--space-5)]">
        <section className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
          <header className="px-[var(--space-5)] py-[var(--space-3)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle
                className="h-4 w-4 text-[var(--status-danger)] shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] truncate">
                {t('coachOverview.riskAlertsSectionTitle')}
              </h2>
            </div>
            <Badge
              tone={bundle.openRiskAlerts.length > 0 ? 'danger' : 'neutral'}
              size="sm"
            >
              {bundle.openRiskAlertsCount}
            </Badge>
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
                      <div className="flex items-center gap-2 flex-wrap">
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
                        <button
                          type="button"
                          onClick={() => onOpenStudentOverview(alert.targetId)}
                          className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] hover:text-[var(--accent-primary)] cursor-pointer truncate"
                        >
                          {alert.targetName}
                        </button>
                      </div>
                      <p className="text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)]">
                        {alert.title}
                      </p>
                      <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] line-clamp-2">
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

        <section className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
          <header className="px-[var(--space-5)] py-[var(--space-3)] border-b border-[var(--border-subtle)] flex items-center gap-2">
            <CalendarClock
              className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
              aria-hidden="true"
            />
            <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] truncate">
              {t('coachOverview.appointmentsSectionTitle')}
            </h2>
          </header>

          <div className="p-[var(--space-4)]">
            {bundle.upcomingAppointments.length === 0 ? (
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] py-3 text-center">
                {t('coachOverview.emptyAppointmentsDesc')}
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {bundle.upcomingAppointments.map((appt) => (
                  <li
                    key={appt.id}
                    className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenStudentOverview(appt.studentId)}
                        className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] cursor-pointer truncate block"
                      >
                        {bundle.studentNameMap[appt.studentId] ??
                          appt.studentId}
                      </button>
                      <p className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-muted)]">
                        {appt.appointmentDate} · {appt.startTime}–
                        {appt.endTime} ·{' '}
                        {appt.contextType === 'organization'
                          ? t('coachPortfolio.contextOrganization')
                          : t('coachPortfolio.contextIndependent')}
                      </p>
                    </div>
                    <Badge
                      tone={appt.isOnline ? 'info' : 'neutral'}
                      size="sm"
                    >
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

      {/* Sağ Sütun: Hızlı İşlemler & Duyurular */}
      <div className="space-y-[var(--space-5)]">
        <section className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
          <header className="px-[var(--space-5)] py-[var(--space-3)] border-b border-[var(--border-subtle)]">
            <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
              {t('coachOverview.quickActionsTitle')}
            </h2>
          </header>
          <div className="p-[var(--space-3)] flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => onNavigate('/koc/talepler')}
              className="w-full px-3 py-2.5 rounded-[var(--radius-md)] hover:bg-[var(--bg-surface-hover)] flex items-center justify-between text-left transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2.5 text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                <UserPlus
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
                {t('coachOverview.qaRequests')}
              </span>
              <span className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-muted)]">
                {bundle.pendingApprovalCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('/koc/ogrencilerim')}
              className="w-full px-3 py-2.5 rounded-[var(--radius-md)] hover:bg-[var(--bg-surface-hover)] flex items-center justify-between text-left transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2.5 text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                <GraduationCap
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
                {t('coachOverview.qaPortfolio')}
              </span>
              <ArrowRight
                className="h-3.5 w-3.5 text-[var(--text-muted)]"
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('/koc/cuzdan-kazanc')}
              className="w-full px-3 py-2.5 rounded-[var(--radius-md)] hover:bg-[var(--bg-surface-hover)] flex items-center justify-between text-left transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2.5 text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                <Wallet
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
                {t('coachOverview.qaWallet')}
              </span>
              <ArrowRight
                className="h-3.5 w-3.5 text-[var(--text-muted)]"
                aria-hidden="true"
              />
            </button>
          </div>
        </section>

        <section className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
          <header className="px-[var(--space-5)] py-[var(--space-3)] border-b border-[var(--border-subtle)] flex items-center gap-2">
            <Megaphone
              className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
              aria-hidden="true"
            />
            <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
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
