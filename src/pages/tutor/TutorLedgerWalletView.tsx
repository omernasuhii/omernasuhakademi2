// FILE: src/pages/tutor/TutorLedgerWalletView.tsx
import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, Wallet } from 'lucide-react';
import { PersonalLedgerTab } from '@/pages/coach/wallet/PersonalLedgerTab';
import {
  Badge,
  Card,
  DataStateBoundary,
} from '@/components/ui';
import { privateTutorService } from '@/lib/services/private-tutor.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  formatPlanCodeLabel,
  formatStatusLabel,
} from '@/lib/utils/display-labels';
import type { SubscriptionDoc } from '@/lib/types/domains/commerce';

export function TutorLedgerWalletView() {
  const { t, formatDateTime, formatNumber } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const tutorUid = firebaseUser?.uid ?? profile?.uid ?? '';

  const [subs, setSubs] = useState<SubscriptionDoc[]>([]);
  const [activeCount, setActiveCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const loadQuota = useCallback(async () => {
    if (!tutorUid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [subList, studentsRes] = await Promise.all([
        privateTutorService.listTutorSubscriptions(tutorUid),
        privateTutorService.listTutorStudentsWithQuestionCounts(
          tutorUid,
          'all',
          40
        ),
      ]);
      setSubs(subList);
      setActiveCount(studentsRes.activeCount);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [tutorUid]);

  useEffect(() => {
    void loadQuota();
  }, [loadQuota]);

  const activeSub = subs.find((s) => s.status === 'active') ?? subs[0] ?? null;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
          <Wallet className="h-5 w-5 text-[var(--accent-primary)]" />
          <span>{t('privateTutor.ledgerTitle')}</span>
        </h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          {t('privateTutor.ledgerSubtitle')}
        </p>
      </header>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={false}
        onRetry={() => void loadQuota()}
      >
        <Card className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <ShieldCheck className="h-4 w-4 text-[var(--accent-primary)]" />
              <span>{t('privateTutor.monthlyQuotaPlanHeading')}</span>
            </div>
            {activeSub ? (
              <p className="text-xs text-[var(--text-muted)]">
                {t('privateTutor.quotaPlanDesc', {
                  planCode: formatPlanCodeLabel(activeSub.planCode),
                  quota: formatNumber(activeSub.activeStudentQuota),
                  active: formatNumber(activeCount),
                })}
                {activeSub.endsAt
                  ? ` · ${t('privateTutor.quotaEndsAtLabel')}: ${formatDateTime(activeSub.endsAt)}`
                  : ''}
              </p>
            ) : (
              <p className="text-xs text-[var(--text-muted)]">
                {t('privateTutor.noActiveQuotaSubMsg')}
              </p>
            )}
          </div>

          <Badge tone={activeSub?.status === 'active' ? 'success' : 'warning'}>
            {activeSub?.status
              ? formatStatusLabel(activeSub.status)
              : formatPlanCodeLabel('free_slot')}
          </Badge>
        </Card>
      </DataStateBoundary>

      {tutorUid && <PersonalLedgerTab providerId={tutorUid} />}
    </div>
  );
}
