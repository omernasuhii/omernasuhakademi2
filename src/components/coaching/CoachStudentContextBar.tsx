// FILE: src/components/coaching/CoachStudentContextBar.tsx
import {
  Activity,
  ArrowLeft,
  BarChart3,
  BookOpen,
  Brain,
  Calendar,
  CalendarRange,
  Flag,
  Lock,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { Badge, Button } from '@/components/ui';
import { resolveParametricRoute } from '@/lib/config/blueprint';
import { computeCycleRemainingDays } from '@/lib/services/coach-finance.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { LINK_ACCESS_STATUSES } from '@/lib/types/constants';
import type { StudentProviderLinkDoc } from '@/lib/types/domains/identity';

export interface CoachStudentContextBarProps {
  studentId: string;
  studentName?: string | null;
  studentAvatarUrl?: string | null;
  studentSubtitle?: string | null;
  link?: StudentProviderLinkDoc | null;
  currentRoutePattern: string;
  onNavigate: (routePath: string) => void;
}

interface ContextTabDef {
  key: string;
  labelKey: string;
  routePattern: string;
  icon: typeof Activity;
  lockWhenFrozen?: boolean;
}

const CONTEXT_TABS: readonly ContextTabDef[] = [
  {
    key: 'ozet',
    labelKey: 'coachStudent360.tabOverview',
    routePattern: '/koc/ogrenciler/:studentId/ozet',
    icon: Activity,
  },
  {
    key: 'profil',
    labelKey: 'coachStudent360.tabProfile',
    routePattern: '/koc/ogrenciler/:studentId/profil',
    icon: UserCheck,
  },
  {
    key: 'program',
    labelKey: 'coachStudent360.tabProgram',
    routePattern: '/koc/ogrenciler/:studentId/haftalik-program',
    icon: CalendarRange,
    lockWhenFrozen: true,
  },
  {
    key: 'kitaplar',
    labelKey: 'coachStudent360.tabBooks',
    routePattern: '/koc/ogrenciler/:studentId/kitap-takibi',
    icon: BookOpen,
    lockWhenFrozen: true,
  },
  {
    key: 'hedefler',
    labelKey: 'coachStudent360.tabGoals',
    routePattern: '/koc/ogrenciler/:studentId/hedefler',
    icon: Flag,
    lockWhenFrozen: true,
  },
  {
    key: 'denemeler',
    labelKey: 'coachStudent360.tabExams',
    routePattern: '/koc/ogrenciler/:studentId/sinav-sonuclari',
    icon: BarChart3,
    lockWhenFrozen: true,
  },
  {
    key: 'kisilik',
    labelKey: 'coachStudent360.tabPersonality',
    routePattern: '/koc/ogrenciler/:studentId/kisilik-analizi',
    icon: Brain,
  },
  {
    key: 'randevular',
    labelKey: 'coachStudent360.tabAppointments',
    routePattern: '/koc/ogrenciler/:studentId/randevular',
    icon: Calendar,
  },
  {
    key: 'cuzdan',
    labelKey: 'coachStudent360.tabWallet',
    routePattern: '/koc/ogrenciler/:studentId/cuzdan',
    icon: Wallet,
  },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Ö';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

function getLinkBadgeTone(
  status: string | undefined
): 'success' | 'warning' | 'danger' | 'neutral' {
  switch (status) {
    case LINK_ACCESS_STATUSES.ACTIVE:
      return 'success';
    case LINK_ACCESS_STATUSES.GRACE_PERIOD:
      return 'warning';
    case LINK_ACCESS_STATUSES.FROZEN_LOCKED:
      return 'danger';
    default:
      return 'neutral';
  }
}

export function CoachStudentContextBar({
  studentId,
  studentName,
  studentAvatarUrl,
  studentSubtitle,
  link,
  currentRoutePattern,
  onNavigate,
}: CoachStudentContextBarProps) {
  const { t } = useI18nStore();

  const resolvedName =
    studentName?.trim() ||
    link?.studentSnapshot?.fullName ||
    [link?.studentSnapshot?.firstName, link?.studentSnapshot?.lastName]
      .filter(Boolean)
      .join(' ') ||
    studentId;

  const isFrozen = link?.accessStatus === LINK_ACCESS_STATUSES.FROZEN_LOCKED;
  const remainingDays = link
    ? computeCycleRemainingDays(
        link.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD
          ? link.gracePeriodEnd ?? link.currentPeriodEnd
          : link.currentPeriodEnd
      )
    : null;

  const statusLabel = link
    ? t(`coachPortfolio.status_${link.accessStatus}`)
    : t('coachStudent360.superAdminViewBadge');

  return (
    <header className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
      <div className="px-[var(--space-5)] py-[var(--space-4)] flex flex-col md:flex-row md:items-center justify-between gap-[var(--space-4)]">
        <div className="flex items-center gap-3.5 min-w-0">
          <Button
            variant="ghost"
            size="sm"
            className="whitespace-nowrap shrink-0"
            leftIcon={<ArrowLeft className="h-4 w-4" />}
            onClick={() => onNavigate('/koc/ogrencilerim')}
          >
            {t('coachStudent360.backToPortfolio')}
          </Button>

          <span
            aria-hidden="true"
            className="hidden sm:block h-6 w-px bg-[var(--border-subtle)] shrink-0"
          />

          <div className="flex items-center gap-3 min-w-0">
            {studentAvatarUrl ? (
              <img
                src={studentAvatarUrl}
                alt={resolvedName}
                className="h-10 w-10 rounded-full object-cover border border-[var(--border-subtle)] shrink-0"
              />
            ) : (
              <div className="h-10 w-10 rounded-full bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] font-semibold text-[length:var(--text-sm)] flex items-center justify-center shrink-0">
                {getInitials(resolvedName)}
              </div>
            )}
            <div className="min-w-0">
              <h1 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] truncate">
                {resolvedName}
              </h1>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate">
                {studentSubtitle ||
                  link?.studentSnapshot?.city ||
                  t('coachStudent360.studentWorkspaceSubtitle')}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0 flex-wrap">
          {link && (
            <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              {link.contextType === 'organization'
                ? link.providerSnapshot?.orgName ??
                  t('coachPortfolio.contextOrganization')
                : t('coachPortfolio.contextIndependent')}
            </span>
          )}
          <Badge tone={getLinkBadgeTone(link?.accessStatus)} size="sm" dot>
            {statusLabel}
          </Badge>
          {remainingDays !== null && link && (
            <span className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-secondary)]">
              {isFrozen
                ? t('coachPortfolio.frozenDaysLabel')
                : t('coachPortfolio.remainingDaysShort', {
                    days: remainingDays,
                  })}
            </span>
          )}
        </div>
      </div>

      <nav
        aria-label={t('coachStudent360.subTabsAriaLabel')}
        className="px-[var(--space-4)] border-t border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] flex items-center gap-1 overflow-x-auto"
      >
        {CONTEXT_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = currentRoutePattern === tab.routePattern;
          const resolvedHref = resolveParametricRoute(tab.routePattern, {
            studentId,
          });
          const showLock = isFrozen && Boolean(tab.lockWhenFrozen);

          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => onNavigate(resolvedHref)}
              aria-current={isActive ? 'page' : undefined}
              className={`px-3 py-2.5 text-[length:var(--text-xs)] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                isActive
                  ? 'border-[var(--accent-primary)] text-[var(--accent-primary)] font-semibold'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t(tab.labelKey)}</span>
              {showLock && (
                <Lock
                  className="h-3 w-3 text-[var(--status-warning)] shrink-0"
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
