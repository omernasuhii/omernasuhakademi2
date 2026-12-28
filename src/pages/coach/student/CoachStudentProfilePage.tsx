// FILE: src/pages/coach/student/CoachStudentProfilePage.tsx
import { useCallback, useEffect, useState } from 'react';
import { CoachStudentContextBar } from '@/components/coaching';
import {
  ConfirmModal,
  DataStateBoundary,
  LockedState,
  toast,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  coachPortfolioService,
  type CoachStudentProfileBundle,
} from '@/lib/services/coach-portfolio.service';
import { callEndProviderLink } from '@/lib/services/functions-client.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { CoachStudentProfileSections } from './CoachStudentProfileSections';

export function CoachStudentProfilePage({
  params,
  onNavigate,
}: PageComponentProps) {
  const { firebaseUser, claims } = useAuthStore();
  const { t } = useI18nStore();

  const coachId = firebaseUser?.uid ?? null;
  const studentId = params.studentId ?? '';

  const [bundle, setBundle] = useState<CoachStudentProfileBundle | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [endConfirmOpen, setEndConfirmOpen] = useState(false);
  const [isEnding, setIsEnding] = useState(false);

  const loadProfile = useCallback(async (): Promise<void> => {
    if (!coachId || !studentId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await coachPortfolioService.getCoachStudentProfileBundle(
        coachId,
        studentId,
        claims.isSuperAdmin
      );
      setBundle(data);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : t('coachStudentProfile.loadError')
      );
    } finally {
      setIsLoading(false);
    }
  }, [coachId, studentId, claims.isSuperAdmin, t]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const handleEndLink = async (): Promise<void> => {
    const linkId = bundle?.access.primaryLink?.id;
    if (!linkId) {
      return;
    }
    setIsEnding(true);
    try {
      await callEndProviderLink({ linkId });
      toast.success(t('coachStudentProfile.linkEndedToast'));
      setEndConfirmOpen(false);
      onNavigate('/koc/ogrencilerim');
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('coachStudentProfile.linkEndError')
      );
    } finally {
      setIsEnding(false);
    }
  };

  const student = bundle?.student ?? null;
  const primaryLink = bundle?.access.primaryLink ?? null;
  const fullName = student
    ? [student.firstName, student.lastName].filter(Boolean).join(' ') ||
      student.username
    : primaryLink?.studentSnapshot?.fullName ?? 'Öğrenci';

  return (
    <div className="max-w-[var(--container-max)] mx-auto space-y-[var(--space-5)]">
      <DataStateBoundary
        loading={isLoading}
        error={errorMessage}
        isEmpty={!bundle}
        onRetry={() => void loadProfile()}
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
              studentName={fullName}
              studentAvatarUrl={student?.avatarUrl ?? null}
              studentSubtitle={[
                student?.city,
                student?.studentProfile?.branchCode,
              ]
                .filter(Boolean)
                .join(' · ')}
              link={primaryLink}
              currentRoutePattern="/koc/ogrenciler/:studentId/profil"
              onNavigate={onNavigate}
            />

            <CoachStudentProfileSections
              studentId={studentId}
              fullName={fullName}
              bundle={bundle}
              onNavigate={onNavigate}
              onRequestEndLink={() => setEndConfirmOpen(true)}
            />
          </div>
        ) : null}
      </DataStateBoundary>

      <ConfirmModal
        open={endConfirmOpen}
        onClose={() => setEndConfirmOpen(false)}
        onConfirm={handleEndLink}
        title={t('coachStudentProfile.endConfirmTitle')}
        description={t('coachStudentProfile.endConfirmDesc')}
        confirmLabel={t('coachStudentProfile.endLinkCta')}
        tone="danger"
        isSubmitting={isEnding}
      />
    </div>
  );
}

export default CoachStudentProfilePage;
