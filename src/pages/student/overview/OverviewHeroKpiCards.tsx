// FILE: src/pages/student/overview/OverviewHeroKpiCards.tsx
import { useState } from 'react';
import {
  Building2,
  CalendarDays,
  Flame,
  Info,
  ShieldCheck,
  Sparkles,
  Target,
  Wallet,
  Zap,
} from 'lucide-react';
import { Button, Modal } from '@/components/ui';
import type { SecretStreakStatus, UserDoc } from '@/lib/types/domains/identity';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  STREAK_FREEZE_EARN_INTERVAL_DAYS,
  STREAK_MAX_FREEZE_COUNT,
  STREAK_MIN_COMPLETION_PERCENT,
  type XpRuleItem,
} from '@/lib/utils/student-streak-heatmap';

export interface OverviewHeroKpiCardsProps {
  student: UserDoc | null;
  firstName: string;
  hideBillingAndSubscriptions: boolean;
  sponsoredByOrgName: string | null;
  currentStreak: number;
  longestStreak: number;
  freezeCount: number;
  secretStreak: SecretStreakStatus;
  xpTotal: number;
  xpRules: readonly XpRuleItem[];
  onOpenContributionModal: () => void;
  onNavigate: (path: string) => void;
}

function formatTryCurrency(amount: number): string {
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: 'TRY',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
}

export function OverviewHeroKpiCards({
  student,
  firstName,
  hideBillingAndSubscriptions,
  sponsoredByOrgName,
  currentStreak,
  longestStreak,
  freezeCount,
  secretStreak,
  xpTotal,
  xpRules,
  onOpenContributionModal,
  onNavigate,
}: OverviewHeroKpiCardsProps) {
  const { t } = useI18nStore();
  const [xpModalOpen, setXpModalOpen] = useState(false);
  const [streakModalOpen, setStreakModalOpen] = useState(false);

  const profile = student?.studentProfile;
  const targetUni = profile?.targetUniversity?.trim() || '';
  const targetDept = profile?.targetDepartment?.trim() || '';
  const hasGoal = Boolean(targetUni || targetDept);
  const walletBalance = Number(student?.walletBalance ?? 0) || 0;

  return (
    <>
      <section
        aria-label={t('studentOverview.kpiSectionAria')}
        className="space-y-[var(--space-4)]"
      >
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <h1 className="text-[length:var(--text-2xl)] font-semibold tracking-tight text-[var(--text-primary)] [text-wrap:balance]">
              {t('studentOverview.welcomeTitle', { name: firstName })}
            </h1>
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
              {[student?.city, profile?.branchCode, sponsoredByOrgName]
                .filter(Boolean)
                .join(' · ') || t('studentOverview.subtitleFallback')}
            </p>
          </div>
        </header>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-[var(--space-4)]">
          {/* 1. Hedefler Kartı */}
          <article className="rounded-[var(--radius-lg)] bg-[var(--bg-glass)] backdrop-blur-[var(--glass-blur)] border border-[var(--border-subtle)] p-[var(--space-4)] flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                {t('studentOverview.kpiGoalsTitle')}
              </span>
              <Target
                className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
                aria-hidden="true"
              />
            </div>

            {hasGoal ? (
              <div className="space-y-1 min-w-0">
                <p className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] truncate">
                  {targetUni || targetDept}
                </p>
                {targetUni && targetDept && (
                  <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] truncate">
                    {targetDept}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
                  {t('studentOverview.noGoalYet')}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('/ogrenci/profil')}
                  className="text-[length:var(--text-xs)] font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  {t('studentOverview.setGoalCta')}
                </button>
              </div>
            )}
          </article>

          {/* 2. Bakiye (Bireysel) / Kurum Sponsorluk (Kurumsal) */}
          {hideBillingAndSubscriptions ? (
            <article className="rounded-[var(--radius-lg)] bg-[var(--bg-glass)] backdrop-blur-[var(--glass-blur)] border border-[var(--border-subtle)] p-[var(--space-4)] flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                  {t('studentOverview.kpiOrgAccessTitle')}
                </span>
                <Building2
                  className="h-4 w-4 text-[var(--accent-secondary)] shrink-0"
                  aria-hidden="true"
                />
              </div>
              <div className="space-y-1 min-w-0">
                <p className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] truncate">
                  {sponsoredByOrgName || t('studentOverview.orgDefaultName')}
                </p>
                <p className="text-[length:var(--text-xs)] font-medium text-[var(--status-success)]">
                  {t('studentOverview.orgSponsoredLabel')}
                </p>
              </div>
            </article>
          ) : (
            <article className="rounded-[var(--radius-lg)] bg-[var(--bg-glass)] backdrop-blur-[var(--glass-blur)] border border-[var(--border-subtle)] p-[var(--space-4)] flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                  {t('studentOverview.kpiWalletTitle')}
                </span>
                <Wallet
                  className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
                  aria-hidden="true"
                />
              </div>
              <div className="space-y-1">
                <p className="text-[length:var(--text-2xl)] font-semibold font-mono tabular-nums text-[var(--text-primary)]">
                  {formatTryCurrency(walletBalance)}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('/ogrenci/abonelikler')}
                  className="text-[length:var(--text-xs)] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  {t('studentOverview.viewSubscriptionsLink')}
                </button>
              </div>
            </article>
          )}

          {/* 3. Kazanılan XP Kartı */}
          <article className="rounded-[var(--radius-lg)] bg-[var(--bg-glass)] backdrop-blur-[var(--glass-blur)] border border-[var(--border-subtle)] p-[var(--space-4)] flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                {t('studentOverview.kpiXpTitle')}
              </span>
              <button
                type="button"
                onClick={() => setXpModalOpen(true)}
                aria-label={t('studentOverview.xpInfoAria')}
                className="h-7 w-7 rounded-[var(--radius-sm)] inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
              >
                <Info className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="space-y-1">
              <p className="text-[length:var(--text-2xl)] font-semibold font-mono tabular-nums text-[var(--text-primary)] flex items-center gap-1.5">
                <Zap
                  className="h-5 w-5 text-[var(--accent-warm)] shrink-0"
                  aria-hidden="true"
                />
                <span>{xpTotal.toLocaleString('tr-TR')} XP</span>
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {t('studentOverview.xpSubtitle')}
              </p>
            </div>
          </article>

          {/* 4. Aktif Seri Kartı (Tıklanınca Akademik Isı Haritası Modalı Açılır) */}
          <article className="relative rounded-[var(--radius-lg)] bg-[var(--bg-glass)] backdrop-blur-[var(--glass-blur)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] transition-colors p-[var(--space-4)] flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                {t('studentOverview.kpiStreakTitle')}
              </span>
              <div className="flex items-center gap-1.5">
                {secretStreak.isActive && (
                  <span className="inline-flex items-center gap-1 text-[length:var(--text-xs)] font-semibold text-[var(--accent-warm)] whitespace-nowrap">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('studentOverview.secretStreakActiveBadge')}</span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setStreakModalOpen(true);
                  }}
                  aria-label={t('studentOverview.streakInfoAria')}
                  className="h-7 w-7 rounded-[var(--radius-sm)] inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                >
                  <Info className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenContributionModal}
              className="text-left space-y-1 w-full cursor-pointer group focus-visible:outline-2 focus-visible:outline-[var(--border-focus)] rounded-[var(--radius-sm)]"
            >
              <p className="text-[length:var(--text-2xl)] font-semibold font-mono tabular-nums text-[var(--text-primary)] flex items-center gap-1.5">
                <Flame
                  className="h-5 w-5 text-[var(--status-warning)] shrink-0"
                  aria-hidden="true"
                />
                <span>
                  {t('studentOverview.streakDays', { count: currentStreak })}
                </span>
              </p>
              <div className="flex items-center justify-between gap-2 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                <span className="font-mono tabular-nums">
                  {t('studentOverview.freezeRightsShort', {
                    count: freezeCount,
                    max: STREAK_MAX_FREEZE_COUNT,
                  })}
                </span>
                <span className="inline-flex items-center gap-1 text-[var(--accent-primary)] font-medium group-hover:underline whitespace-nowrap">
                  <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('studentOverview.openHeatmapCta')}</span>
                </span>
              </div>
            </button>
          </article>
        </div>
      </section>

      {/* XP Sistemi Bilgi Modalı */}
      <Modal
        open={xpModalOpen}
        onClose={() => setXpModalOpen(false)}
        title={t('studentOverview.xpModalTitle')}
        description={t('studentOverview.xpModalDesc')}
        size="md"
        footer={
          <Button variant="primary" size="sm" onClick={() => setXpModalOpen(false)}>
            {t('common.close')}
          </Button>
        }
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between py-2.5 px-3.5 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)]">
            <span className="text-[length:var(--text-sm)] font-medium text-[var(--text-secondary)]">
              {t('studentOverview.xpModalCurrentTotal')}
            </span>
            <span className="text-[length:var(--text-lg)] font-semibold font-mono tabular-nums text-[var(--accent-warm)]">
              {xpTotal.toLocaleString('tr-TR')} XP
            </span>
          </div>

          <ul className="divide-y divide-[var(--border-subtle)]">
            {xpRules.map((rule) => (
              <li
                key={rule.key}
                className="py-3 flex items-start justify-between gap-4"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                    {rule.label}
                  </p>
                  {rule.description && (
                    <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                      {rule.description}
                    </p>
                  )}
                </div>
                <span className="text-[length:var(--text-sm)] font-semibold font-mono tabular-nums text-[var(--accent-primary)] whitespace-nowrap shrink-0">
                  {rule.xpText}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </Modal>

      {/* Seri, Dondurma ve Gizli Seri Bilgi Modalı */}
      <Modal
        open={streakModalOpen}
        onClose={() => setStreakModalOpen(false)}
        title={t('studentOverview.streakModalTitle')}
        description={t('studentOverview.streakModalDesc')}
        size="md"
        footer={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setStreakModalOpen(false);
                onOpenContributionModal();
              }}
            >
              {t('studentOverview.openHeatmapCta')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setStreakModalOpen(false)}
            >
              {t('common.close')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)]">
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('studentOverview.streakModalCurrent')}
              </p>
              <p className="text-[length:var(--text-xl)] font-semibold font-mono tabular-nums text-[var(--text-primary)]">
                {currentStreak}
              </p>
            </div>
            <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)]">
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('studentOverview.streakModalLongest')}
              </p>
              <p className="text-[length:var(--text-xl)] font-semibold font-mono tabular-nums text-[var(--text-primary)]">
                {longestStreak}
              </p>
            </div>
            <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)]">
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {t('studentOverview.streakModalFreeze')}
              </p>
              <p className="text-[length:var(--text-xl)] font-semibold font-mono tabular-nums text-[var(--status-info)]">
                {freezeCount} / {STREAK_MAX_FREEZE_COUNT}
              </p>
            </div>
          </div>

          <div className="space-y-2.5 text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            <p className="flex items-start gap-2">
              <Flame
                className="h-4 w-4 text-[var(--status-warning)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>
                {t('studentOverview.streakRuleDaily85', {
                  percent: STREAK_MIN_COMPLETION_PERCENT,
                })}
              </span>
            </p>
            <p className="flex items-start gap-2">
              <ShieldCheck
                className="h-4 w-4 text-[var(--status-info)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>
                {t('studentOverview.streakRuleFreeze', {
                  interval: STREAK_FREEZE_EARN_INTERVAL_DAYS,
                  max: STREAK_MAX_FREEZE_COUNT,
                })}
              </span>
            </p>
          </div>

          <div className="p-3.5 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                <Sparkles
                  className="h-4 w-4 text-[var(--accent-warm)]"
                  aria-hidden="true"
                />
                <span>{t('studentOverview.secretStreakTitle')}</span>
              </span>
              <span
                className={`text-[length:var(--text-xs)] font-semibold ${
                  secretStreak.isActive
                    ? 'text-[var(--status-success)]'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                {secretStreak.isActive
                  ? t('studentOverview.secretStreakActiveBadge')
                  : t('studentOverview.secretStreakInactiveBadge')}
              </span>
            </div>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              {t('studentOverview.secretStreakRuleDesc')}
            </p>
            <div className="flex items-center gap-4 text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-primary)] pt-1">
              <span>
                {t('studentOverview.secretStreakExamProgress', {
                  count: Math.min(1, secretStreak.weeklyExamCount),
                })}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {t('studentOverview.secretStreakAiProgress', {
                  count: Math.min(1, secretStreak.weeklyAiQuestionCount),
                })}
              </span>
            </div>
          </div>
        </div>
      </Modal>
    </>
  );
}
