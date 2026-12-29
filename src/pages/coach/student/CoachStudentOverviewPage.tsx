// FILE: src/pages/coach/student/CoachStudentOverviewPage.tsx
import { useCallback, useEffect, useState } from 'react';
import { ClipboardPlus, Lock } from 'lucide-react';
import { CoachStudentContextBar } from '@/components/coaching';
import { CoachStudentDataEntryDrawer } from '@/components/coaching/CoachStudentDataEntryDrawer';
import { Button, DataStateBoundary, LockedState } from '@/components/ui';
import { resolveParametricRoute } from '@/lib/config/blueprint';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  coachPortfolioService,
  type CoachStudent360Bundle,
} from '@/lib/services/coach-portfolio.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { RiskAlertDoc } from '@/lib/types/domains/system';
import { RiskInterventionModal } from '../overview/RiskInterventionModal';
import { CoachStudentOverviewSections } from './CoachStudentOverviewSections';

export function CoachStudentOverviewPage({
  params,
  onNavigate,
}: PageComponentProps) {
  const { firebaseUser, claims } = useAuthStore();
  const { t } = useI18nStore();

  const coachId = firebaseUser?.uid ?? null;
  const studentId = params.studentId ?? '';

  const [bundle, setBundle] = useState<CoachStudent360Bundle | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedRisk, setSelectedRisk] = useState<RiskAlertDoc | null>(null);
  const [isDataEntryOpen, setIsDataEntryOpen] = useState(false);

  const loadSummary = useCallback(async (): Promise<void> => {
    if (!coachId || !studentId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await coachPortfolioService.getCoachStudent360Summary(
        coachId,
        studentId,
        claims.isSuperAdmin
      );
      setBundle(data);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : t('coachStudent360.loadError')
      );
    } finally {
      setIsLoading(false);
    }
  }, [coachId, studentId, claims.isSuperAdmin, t]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const studentFullName = bundle?.student
    ? [bundle.student.firstName, bundle.student.lastName]
        .filter(Boolean)
        .join(' ') || bundle.student.username
    : bundle?.access.primaryLink?.studentSnapshot?.fullName ?? 'Öğrenci';

  return (
    <div className="max-w-[var(--container-max)] mx-auto space-y-[var(--space-5)]">
      <DataStateBoundary
        loading={isLoading}
        error={errorMessage}
        isEmpty={!bundle}
        onRetry={() => void loadSummary()}
      >
        {bundle && !bundle.access.allowed ? (
          <LockedState
            decision={{
              allowed: false,
              reason: 'role_denied',
            }}
            title={t('coachStudent360.accessDeniedTitle')}
            actionLabel={t('coachStudent360.backToPortfolio')}
            onAction={() => onNavigate('/koc/ogrencilerim')}
          />
        ) : bundle ? (
          <div className="space-y-[var(--space-5)]">
            <CoachStudentContextBar
              studentId={studentId}
              studentName={studentFullName}
              studentAvatarUrl={bundle.student?.avatarUrl ?? null}
              studentSubtitle={[
                bundle.student?.city,
                bundle.student?.studentProfile?.branchCode,
                bundle.student?.studentProfile?.targetUniversity,
              ]
                .filter(Boolean)
                .join(' · ')}
              link={bundle.access.primaryLink}
              currentRoutePattern="/koc/ogrenciler/:studentId/ozet"
              onNavigate={onNavigate}
            />

            {bundle.access.isFrozen && (
              <div className="rounded-[var(--radius-lg)] bg-[var(--status-danger-soft)]/35 border border-[var(--status-danger)]/40 px-[var(--space-5)] py-[var(--space-3)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Lock
                    className="h-4 w-4 text-[var(--status-danger)] shrink-0"
                    aria-hidden="true"
                  />
                  <p className="text-[length:var(--text-xs)] text-[var(--text-primary)]">
                    {t('coachStudent360.frozenPeriodNotice')}
                  </p>
                </div>
                <Button
                  variant="danger"
                  size="sm"
                  className="whitespace-nowrap shrink-0"
                  onClick={() =>
                    onNavigate(
                      resolveParametricRoute('/koc/ogrenciler/:studentId/cuzdan', {
                        studentId,
                      })
                    )
                  }
                >
                  {t('coachStudent360.renewPeriodCta')}
                </Button>
              </div>
            )}

            {!bundle.access.isFrozen && coachId && (
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => setIsDataEntryOpen(true)}
                >
                  <ClipboardPlus className="h-4 w-4 mr-1.5" aria-hidden="true" />
                  {t('coachDataEntry.openDrawerBtn')}
                </Button>
              </div>
            )}

            <CoachStudentOverviewSections
              bundle={bundle}
              onSelectRisk={setSelectedRisk}
            />
          </div>
        ) : null}
      </DataStateBoundary>

      <RiskInterventionModal
        alert={selectedRisk}
        actorUid={coachId}
        onClose={() => setSelectedRisk(null)}
        onSuccess={loadSummary}
      />

      {coachId && bundle?.access.allowed && !bundle.access.isFrozen && (
        <CoachStudentDataEntryDrawer
          isOpen={isDataEntryOpen}
          studentId={studentId}
          studentName={studentFullName}
          orgId={bundle.access.primaryLink?.orgId ?? null}
          coachId={coachId}
          onClose={() => setIsDataEntryOpen(false)}
          onDataChanged={loadSummary}
        />
      )}
    </div>
  );
}

export default CoachStudentOverviewPage;
