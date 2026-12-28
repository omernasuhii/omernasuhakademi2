// FILE: src/pages/student/overview/OverviewTopAlertsBar.tsx
import { useState } from 'react';
import { AlertOctagon, AlertTriangle, ArrowRight, Bell, X } from 'lucide-react';
import { Button } from '@/components/ui';
import { studentOverviewService } from '@/lib/services/student-overview.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { toast } from '@/lib/stores/toast.store';

export interface OverviewTopAlertsBarProps {
  uid: string;
  pendingExamWarningsCount: number;
  overdueExamPenaltyCount: number;
  onNavigate: (path: string) => void;
}

function getInitialNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

export function OverviewTopAlertsBar({
  uid,
  pendingExamWarningsCount,
  overdueExamPenaltyCount,
  onNavigate,
}: OverviewTopAlertsBarProps) {
  const { t } = useI18nStore();

  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(
    getInitialNotificationPermission
  );
  const [dismissedPrompt, setDismissedPrompt] = useState(false);
  const [isRequestingPermission, setIsRequestingPermission] = useState(false);

  const showNotificationBanner =
    permission !== 'granted' && permission !== 'unsupported' && !dismissedPrompt;

  const handleEnableNotifications = async (): Promise<void> => {
    setIsRequestingPermission(true);
    try {
      const result =
        await studentOverviewService.requestBrowserNotificationPermissionAndRegister(uid);
      setPermission(result);
      if (result === 'granted') {
        toast.success(t('studentOverview.notifEnabledDesc'), {
          title: t('studentOverview.notifEnabledTitle'),
        });
      } else if (result === 'denied') {
        toast.warning(t('studentOverview.notifDeniedDesc'), {
          title: t('studentOverview.notifDeniedTitle'),
        });
      }
    } catch {
      toast.error(t('studentOverview.notifErrorTitle'));
    } finally {
      setIsRequestingPermission(false);
    }
  };

  if (
    !showNotificationBanner &&
    pendingExamWarningsCount <= 0 &&
    overdueExamPenaltyCount <= 0
  ) {
    return null;
  }

  return (
    <section
      aria-label={t('studentOverview.alertsSectionAria')}
      className="space-y-[var(--space-3)]"
    >
      {showNotificationBanner && (
        <div
          role="region"
          aria-label={t('studentOverview.notifBannerTitle')}
          className="rounded-[var(--radius-lg)] bg-[var(--bg-glass)] backdrop-blur-[var(--glass-blur)] border border-[var(--border-subtle)] px-[var(--space-4)] py-[var(--space-3)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="h-9 w-9 shrink-0 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center">
              <Bell className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {t('studentOverview.notifBannerTitle')}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {t('studentOverview.notifBannerDesc')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="primary"
              size="sm"
              className="whitespace-nowrap shrink-0"
              isSubmitting={isRequestingPermission}
              onClick={() => void handleEnableNotifications()}
            >
              {t('studentOverview.notifBannerCta')}
            </Button>
            <button
              type="button"
              onClick={() => setDismissedPrompt(true)}
              aria-label={t('common.close')}
              className="h-8 w-8 rounded-[var(--radius-sm)] inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {overdueExamPenaltyCount > 0 && (
        <div
          role="alert"
          className="rounded-[var(--radius-lg)] bg-[var(--status-danger-soft)] border border-[var(--status-danger)]/35 px-[var(--space-4)] py-[var(--space-3)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="h-9 w-9 shrink-0 rounded-[var(--radius-md)] bg-[var(--status-danger)]/15 text-[var(--status-danger)] flex items-center justify-center">
              <AlertOctagon className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {t('studentOverview.overdueExamAlertTitle', {
                  count: overdueExamPenaltyCount,
                })}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {t('studentOverview.overdueExamAlertDesc')}
              </p>
            </div>
          </div>

          <Button
            variant="danger"
            size="sm"
            className="whitespace-nowrap shrink-0"
            rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
            onClick={() => onNavigate('/ogrenci/denemeler')}
          >
            {t('studentOverview.goToExamsCta')}
          </Button>
        </div>
      )}

      {pendingExamWarningsCount > 0 && (
        <div
          role="status"
          className="rounded-[var(--radius-lg)] bg-[var(--status-warning-soft)] border border-[var(--status-warning)]/35 px-[var(--space-4)] py-[var(--space-3)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="h-9 w-9 shrink-0 rounded-[var(--radius-md)] bg-[var(--status-warning)]/15 text-[var(--status-warning)] flex items-center justify-center">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                {t('studentOverview.pendingExamWarningTitle', {
                  count: pendingExamWarningsCount,
                })}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {t('studentOverview.pendingExamWarningDesc')}
              </p>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            className="whitespace-nowrap shrink-0"
            rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
            onClick={() => onNavigate('/ogrenci/denemeler')}
          >
            {t('studentOverview.goToExamsCta')}
          </Button>
        </div>
      )}
    </section>
  );
}
