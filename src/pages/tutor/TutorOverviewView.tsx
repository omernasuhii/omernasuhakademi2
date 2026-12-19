// FILE: src/pages/tutor/TutorOverviewView.tsx
import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  CheckSquare,
  GraduationCap,
  HelpCircle,
  MessageCircle,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
} from '@/components/ui';
import {
  privateTutorService,
  type TutorOverviewBundle,
} from '@/lib/services/private-tutor.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface TutorOverviewViewProps {
  onNavigate: (routePath: string) => void;
}

export function TutorOverviewView({ onNavigate }: TutorOverviewViewProps) {
  const { t, formatCurrency, formatNumber } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const tutorUid = firebaseUser?.uid ?? profile?.uid ?? '';

  const [bundle, setBundle] = useState<TutorOverviewBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const loadData = useCallback(async () => {
    if (!tutorUid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await privateTutorService.getTutorOverviewBundle(tutorUid);
      setBundle(data);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [tutorUid]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const quotaPct =
    bundle && bundle.studentQuotaLimit > 0
      ? Math.min(
          100,
          Math.round(
            (bundle.activeStudentsCount / bundle.studentQuotaLimit) * 100
          )
        )
      : 0;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
            <GraduationCap className="h-5 w-5 text-[var(--accent-primary)]" />
            <span>{t('privateTutor.overviewTitle')}</span>
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {t('privateTutor.overviewSubtitle')}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onNavigate('/ogretmen/ders-takvimi')}
          >
            <CalendarDays className="h-4 w-4 mr-1.5" />
            {t('privateTutor.navScheduleCta')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => onNavigate('/ogretmen/profil-ayarlari')}
          >
            <BookOpen className="h-4 w-4 mr-1.5" />
            {t('privateTutor.navCourseStudioCta')}
          </Button>
        </div>
      </header>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={!bundle}
        onRetry={() => void loadData()}
      >
        {bundle && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card className="p-4">
                <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                  <span>{t('privateTutor.kpiActiveQuota')}</span>
                  <Users className="h-4 w-4 text-[var(--accent-primary)]" />
                </div>
                <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                  {formatNumber(bundle.activeStudentsCount)} /{' '}
                  {formatNumber(bundle.studentQuotaLimit)}
                </div>
                <progress
                  value={quotaPct}
                  max={100}
                  className="mt-2 h-1.5 w-full overflow-hidden rounded-full accent-[var(--accent-primary)]"
                />
                <div className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
                  {t('privateTutor.remainingSlotsLabel', {
                    count: formatNumber(bundle.remainingQuotaSlots),
                  })}
                  {bundle.pendingRequestsCount > 0 &&
                    ` · ${formatNumber(bundle.pendingRequestsCount)} ${t('privateTutor.pendingReqShort')}`}
                </div>
              </Card>

              <Card className="p-4">
                <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                  <span>{t('privateTutor.kpiOpenQuestions')}</span>
                  <HelpCircle className="h-4 w-4 text-[var(--status-warning)]" />
                </div>
                <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[var(--status-warning)]">
                  {formatNumber(bundle.openQuestions.length)}
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/ogretmen/soru-havuzu')}
                  className="mt-2 text-xs font-medium text-[var(--accent-primary)] hover:underline"
                >
                  {t('privateTutor.goToQuestionVaultCta')}
                </button>
              </Card>

              <Card className="p-4">
                <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                  <span>{t('privateTutor.kpiTodayLessons')}</span>
                  <CalendarDays className="h-4 w-4 text-[var(--status-info)]" />
                </div>
                <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                  {formatNumber(bundle.todayLessons.length)}
                </div>
                <div className="mt-2 text-xs text-[var(--text-muted)] tabular-nums">
                  {t('privateTutor.publishedCoursesShort', {
                    count: formatNumber(bundle.publishedCoursesCount),
                  })}
                </div>
              </Card>

              <Card className="p-4">
                <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                  <span>{t('privateTutor.kpiMonthlyCollections')}</span>
                  <Wallet className="h-4 w-4 text-[var(--status-success)]" />
                </div>
                <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[var(--status-success)]">
                  {formatCurrency(bundle.ledgerSummary.totalCollectedAmount)}
                </div>
                <div className="mt-2 text-xs text-[var(--text-muted)] tabular-nums">
                  {t('privateTutor.remainingReceivableShort')}:{' '}
                  {formatCurrency(bundle.ledgerSummary.totalRemainingReceivable)}
                </div>
              </Card>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <Card className="p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    {t('privateTutor.todayLessonsHeading')}
                  </h2>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onNavigate('/ogretmen/ders-takvimi')}
                  >
                    {t('common.viewAll')}
                  </Button>
                </div>

                {bundle.todayLessons.length === 0 ? (
                  <p className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] p-4 text-xs text-[var(--text-muted)]">
                    {t('privateTutor.noTodayLessonsMsg')}
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {bundle.todayLessons.slice(0, 6).map((appt) => (
                      <li
                        key={appt.id}
                        className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5"
                      >
                        <div>
                          <div className="text-sm font-medium text-[var(--text-primary)]">
                            {bundle.studentNameMap[appt.studentId] ??
                              appt.studentId}
                          </div>
                          <div className="font-mono text-xs text-[var(--text-muted)] tabular-nums">
                            {appt.startTime} - {appt.endTime} ·{' '}
                            {appt.isOnline
                              ? t('privateTutor.onlineLabel')
                              : t('privateTutor.inPersonLabel')}
                          </div>
                        </div>
                        <Badge
                          tone={
                            appt.status === 'confirmed'
                              ? 'success'
                              : appt.status === 'pending'
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          {appt.status}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <Card className="p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    {t('privateTutor.openQuestionsHeading')}
                  </h2>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onNavigate('/ogretmen/soru-havuzu')}
                  >
                    {t('common.viewAll')}
                  </Button>
                </div>

                {bundle.openQuestions.length === 0 ? (
                  <p className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] p-4 text-xs text-[var(--text-muted)]">
                    {t('privateTutor.noOpenQuestionsMsg')}
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {bundle.openQuestions.slice(0, 5).map((q) => (
                      <li
                        key={q.id}
                        className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                            {bundle.studentNameMap[q.studentId] ?? q.studentId}
                          </div>
                          <div className="text-xs text-[var(--text-muted)] truncate">
                            {q.questionText || t('privateTutor.photoQuestionLabel')}
                          </div>
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onNavigate('/ogretmen/soru-havuzu')}
                        >
                          {t('privateTutor.answerQuestionCta')}
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>

            <Card className="p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onNavigate('/ogretmen/ogrenciler')}
                >
                  <Users className="h-4 w-4 mr-1.5" />
                  {t('privateTutor.quickStudents')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onNavigate('/ogretmen/odev-takibi')}
                >
                  <CheckSquare className="h-4 w-4 mr-1.5" />
                  {t('privateTutor.quickHomework')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onNavigate('/ogretmen/deneme-sonuclari')}
                >
                  <BarChart3 className="h-4 w-4 mr-1.5" />
                  {t('privateTutor.quickExams')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onNavigate('/ogretmen/veli-iletisimi')}
                >
                  <MessageCircle className="h-4 w-4 mr-1.5" />
                  {t('privateTutor.quickParentChat')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onNavigate('/ogretmen/kazanc-takibi')}
                >
                  <Wallet className="h-4 w-4 mr-1.5" />
                  {t('privateTutor.quickLedger')}
                </Button>
              </div>
            </Card>
          </div>
        )}
      </DataStateBoundary>
    </div>
  );
}
