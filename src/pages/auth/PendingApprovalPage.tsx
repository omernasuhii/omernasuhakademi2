// FILE: src/pages/auth/PendingApprovalPage.tsx
import { useEffect, useState } from 'react';
import {
  Clock,
  Gift,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { SeoHead } from '@/components/seo/SeoHead';
import { Badge, Button, toast } from '@/components/ui';
import { db } from '@/lib/infra/firebase';
import { signOutAndClearStores } from '@/lib/services/auth-onboarding.service';
import { authStore, useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { USER_APPROVAL_STATUSES } from '@/lib/types/constants';
import { getDefaultRouteForProfile } from '@/lib/utils/access-gate-rules';
import { AuthShellLayout } from './AuthShellLayout';

export interface PendingApprovalPageProps {
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
}

export function PendingApprovalPage({
  onNavigate,
}: PendingApprovalPageProps) {
  const { t } = useI18nStore();
  const authState = useAuthStore();
  const profile = authState.profile;
  const isRejected =
    profile?.approvalStatus === USER_APPROVAL_STATUSES.REJECTED;

  const [coachCode, setCoachCode] = useState<string>('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  useEffect(() => {
    const uid = authState.firebaseUser?.uid;
    if (!uid) return;
    let cancelled = false;
    void getDoc(doc(db, 'provider_profiles', uid))
      .then((snap) => {
        if (!cancelled && snap.exists()) {
          const code = snap.data()?.coachCode;
          if (typeof code === 'string') setCoachCode(code);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authState.firebaseUser?.uid]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await authStore.reloadProfile();
      const updated = authStore.getState().profile;
      if (updated?.approvalStatus === USER_APPROVAL_STATUSES.APPROVED) {
        toast.success('Eğitimci hesabınız onaylandı! Panele yönlendiriliyorsunuz.');
        onNavigate(getDefaultRouteForProfile(updated), { replace: true });
      } else {
        toast.info('Başvurunuz halen yönetici incelemesinde görünüyor.');
      }
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleSignOut = async () => {
    setIsSigningOut(true);
    try {
      await signOutAndClearStores();
      onNavigate('/giris', { replace: true });
    } finally {
      setIsSigningOut(false);
    }
  };

  return (
    <AuthShellLayout>
      <SeoHead
        title="Başvuru Onay Durumu | FocusON Akademi"
        description="Eğitimci başvurusu onay durumu."
        pathname="/onay-bekleniyor"
        robotsOverride="noindex, nofollow"
      />
      <div className="flex flex-col gap-5">
        <div className="flex items-start gap-3">
          <div
            className={`h-11 w-11 shrink-0 rounded-[var(--radius-md)] flex items-center justify-center ${
              isRejected
                ? 'bg-[var(--status-danger-soft)] text-[var(--status-danger)]'
                : 'bg-[var(--status-warning-soft)] text-[var(--status-warning)]'
            }`}
          >
            {isRejected ? (
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Clock className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          <div className="flex flex-col gap-1">
            <h2 className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)]">
              {isRejected
                ? t('pendingApproval.rejectedTitle')
                : t('pendingApproval.pendingTitle')}
            </h2>
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] leading-relaxed">
              {isRejected
                ? t('pendingApproval.rejectedDesc')
                : t('pendingApproval.pendingDesc')}
            </p>
          </div>
        </div>

        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('pendingApproval.bonusLabel')}
            </span>
            <Badge tone="success" size="sm">
              <Gift className="h-3.5 w-3.5 mr-1 inline" aria-hidden="true" />
              {t('pendingApproval.bonusValue')}
            </Badge>
          </div>

          {coachCode && (
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('pendingApproval.coachCodeLabel')}
              </span>
              <span className="font-mono font-bold text-[length:var(--text-sm)] text-[var(--accent-primary)]">
                {coachCode}
              </span>
            </div>
          )}

          {profile?.referralCode && (
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('pendingApproval.referralCodeLabel')}
              </span>
              <span className="font-mono font-semibold text-[length:var(--text-sm)] text-[var(--text-primary)]">
                {profile.referralCode}
              </span>
            </div>
          )}
        </div>

        <div className="rounded-[var(--radius-md)] border border-[var(--accent-primary)]/25 bg-[var(--accent-primary-soft)] px-3.5 py-3 flex items-start gap-2.5 text-[length:var(--text-xs)] text-[var(--text-primary)]">
          <Sparkles
            className="h-4 w-4 text-[var(--accent-primary)] shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <span>
            Onaylandıktan sonra cüzdanınızdaki 1.500 TL Hoş Geldin Hediyesi ile
            öğrenci aktivasyonlarını hemen başlatabilirsiniz. Sabit ücret veya
            ders saati tanımlamanız gerekmez.
          </span>
        </div>

        <div className="flex flex-col gap-2.5">
          <Button
            type="button"
            variant="primary"
            size="lg"
            fullWidth
            onClick={handleRefresh}
            loading={isRefreshing}
            disabled={isSigningOut}
            leftIcon={<RefreshCw className="h-4 w-4" />}
          >
            {t('pendingApproval.refreshStatusCta')}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="md"
            fullWidth
            onClick={handleSignOut}
            loading={isSigningOut}
            disabled={isRefreshing}
            leftIcon={<LogOut className="h-4 w-4" />}
          >
            {t('pendingApproval.signOutCta')}
          </Button>
        </div>
      </div>
    </AuthShellLayout>
  );
}
