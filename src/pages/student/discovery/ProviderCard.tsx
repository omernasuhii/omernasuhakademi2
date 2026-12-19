// FILE: src/pages/student/discovery/ProviderCard.tsx
import { MapPin, ShieldAlert, Star, UserCheck } from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui';
import type { DiscoverableProviderItem } from '@/lib/services/discovery.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { LINK_ACCESS_STATUSES } from '@/lib/types/constants';

export interface ProviderCardProps {
  item: DiscoverableProviderItem;
  subjectNameMap: Map<string, string>;
  hasOtherActiveCoach: boolean;
  onInspect: (item: DiscoverableProviderItem) => void;
}

export function ProviderCard({
  item,
  subjectNameMap,
  hasOtherActiveCoach,
  onInspect,
}: ProviderCardProps) {
  const { t, formatCurrency, formatNumber } = useI18nStore();
  const { profile, displayName, avatarUrl, existingLink, isAntiPoachingBlocked } = item;

  const isCoachRole = profile.providerRoles.includes('coach');
  const displayPrice =
    isCoachRole && profile.displayMonthlyCoachingFee != null
      ? `${formatCurrency(profile.displayMonthlyCoachingFee)} / ay`
      : profile.displayHourlyRate != null
        ? `${formatCurrency(profile.displayHourlyRate)} / saat`
        : t('studentDiscovery.feeUponRequest');

  const subjectLabels = profile.subjectIds
    .slice(0, 3)
    .map((id) => subjectNameMap.get(id) ?? id)
    .join(' · ');

  const statusTone =
    existingLink?.accessStatus === LINK_ACCESS_STATUSES.ACTIVE
      ? 'success'
      : existingLink?.accessStatus === LINK_ACCESS_STATUSES.PENDING_APPROVAL
        ? 'warning'
        : existingLink?.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD
          ? 'warning'
          : 'neutral';

  const statusLabel = existingLink
    ? t(`studentDiscovery.linkStatus_${existingLink.accessStatus}`, {
        defaultValue: existingLink.accessStatus,
      })
    : null;

  const capacityFull =
    profile.maxStudentCapacity > 0 &&
    profile.activeStudentCount >= profile.maxStudentCapacity;

  const blockedByCoachRule =
    isCoachRole &&
    hasOtherActiveCoach &&
    existingLink?.accessStatus !== LINK_ACCESS_STATUSES.ACTIVE;

  return (
    <Card className="p-5 flex flex-col justify-between gap-4 border border-[var(--border-subtle)] hover:border-[var(--border-strong)] transition-colors">
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                className="h-11 w-11 rounded-[var(--radius-full)] object-cover border border-[var(--border-subtle)] shrink-0"
              />
            ) : (
              <div className="h-11 w-11 rounded-[var(--radius-full)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center font-semibold text-sm shrink-0">
                {displayName.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate">
                {displayName}
              </h3>
              <p className="text-xs text-[var(--text-muted)] flex items-center gap-1 truncate">
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {profile.city}
                  {profile.district ? ` / ${profile.district}` : ''}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-col items-end gap-1 shrink-0">
            {profile.isVerified && (
              <Badge tone="success">
                <UserCheck className="h-3 w-3 mr-1" aria-hidden="true" />
                {t('studentDiscovery.verifiedBadge')}
              </Badge>
            )}
            {statusLabel && <Badge tone={statusTone}>{statusLabel}</Badge>}
          </div>
        </div>

        {profile.headline && (
          <p className="text-xs font-medium text-[var(--text-secondary)] line-clamp-2">
            {profile.headline}
          </p>
        )}

        <div className="text-xs text-[var(--text-muted)] space-y-1">
          <div>
            {profile.deliveryModes
              .map((m) =>
                m === 'online'
                  ? t('studentDiscovery.modeOnline')
                  : t('studentDiscovery.modeInPerson')
              )
              .join(' · ')}{' '}
            · {formatNumber(profile.experienceYears)}{' '}
            {t('studentDiscovery.yearsExpSuffix')}
          </div>
          {subjectLabels && <div className="truncate">{subjectLabels}</div>}
        </div>

        {isAntiPoachingBlocked && (
          <div className="rounded-[var(--radius-md)] border border-[var(--status-warning)] bg-[var(--status-warning-soft)] px-3 py-2 text-xs text-[var(--text-primary)] flex items-start gap-2">
            <ShieldAlert
              className="h-4 w-4 shrink-0 text-[var(--status-warning)] mt-0.5"
              aria-hidden="true"
            />
            <span>{t('studentDiscovery.antiPoachingCardWarning')}</span>
          </div>
        )}
      </div>

      <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3">
        <div>
          <div className="font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
            {displayPrice}
          </div>
          <div className="text-xs text-[var(--text-muted)] flex items-center gap-1 tabular-nums">
            <Star className="h-3.5 w-3.5 text-[var(--status-warning)]" aria-hidden="true" />
            <span>
              {profile.avgRating > 0 ? profile.avgRating.toFixed(1) : '5.0'} (
              {formatNumber(profile.reviewCount)})
            </span>
          </div>
        </div>

        <Button
          variant={isAntiPoachingBlocked || blockedByCoachRule ? 'outline' : 'primary'}
          size="sm"
          disabled={!profile.acceptingNewStudents || capacityFull}
          onClick={() => onInspect(item)}
        >
          {!profile.acceptingNewStudents || capacityFull
            ? t('studentDiscovery.capacityFullCta')
            : t('studentDiscovery.inspectAndSelectCta')}
        </Button>
      </div>
    </Card>
  );
}
