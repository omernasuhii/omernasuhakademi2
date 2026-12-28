// FILE: src/pages/admin/users/ProviderProfilesTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { CheckCircle2, Edit3, Plus, ShieldAlert } from 'lucide-react';
import {
  Badge,
  Button,
  CitySelect,
  type ColumnDef,
  ConfirmModal,
  DataStateBoundary,
  DataTable,
  Select,
  toast,
} from '@/components/ui';
import { useUserNamesMap } from '@/lib/hooks/useUserNamesMap';
import { AppError, resolveUserLabel, usersAdminService } from '@/lib/services';
import { callReviewCoachApprovalAdmin } from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { ProviderRole } from '@/lib/types/constants';
import type { ProviderProfileDoc } from '@/lib/types/domains/identity';
import { ProviderProfileModal } from './ProviderProfileModal';
import { getProviderRoleOptions } from './users-ui-helpers';

export interface ProviderProfilesTabProps {
  onDataChanged: () => Promise<void>;
}

export function ProviderProfilesTab({ onDataChanged }: ProviderProfilesTabProps) {
  const { t } = useI18nStore();
  const [verificationFilter, setVerificationFilter] = useState<
    'all' | 'verified' | 'unverified'
  >('all');
  const [city, setCity] = useState('');
  const [roleFilter, setRoleFilter] = useState<ProviderRole | 'all'>('all');

  const [profiles, setProfiles] = useState<ProviderProfileDoc[]>([]);
  const [cursor, setCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingProfile, setEditingProfile] =
    useState<ProviderProfileDoc | null>(null);
  const [verifyingTarget, setVerifyingTarget] = useState<{
    profile: ProviderProfileDoc;
    nextVerified: boolean;
  } | null>(null);
  const [isMutating, setIsMutating] = useState(false);

  const providerUserIds = useMemo(() => profiles.map((p) => p.userId), [profiles]);
  const userNamesMap = useUserNamesMap(providerUserIds);

  const fetchProfiles = useCallback(
    async (
      append = false,
      nextCursor: QueryDocumentSnapshot<DocumentData> | null = null
    ) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await usersAdminService.listProviderProfilesPaginated({
          verificationFilter,
          city,
          providerRole: roleFilter,
          cursor: nextCursor,
          limit: 25,
        });
        setProfiles((prev) => (append ? [...prev, ...res.items] : res.items));
        setCursor(res.lastCursor);
        setHasMore(res.hasMore);
      } catch (err) {
        setError(
          err instanceof AppError ? err.message : t('errors.unknown_error')
        );
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [verificationFilter, city, roleFilter, t]
  );

  useEffect(() => {
    void fetchProfiles(false, null);
  }, [fetchProfiles]);

  const handleConfirmVerify = async () => {
    if (!verifyingTarget || isMutating) return;
    setIsMutating(true);
    try {
      await callReviewCoachApprovalAdmin({
        targetUid: verifyingTarget.profile.userId,
        decision: verifyingTarget.nextVerified ? 'approved' : 'rejected',
      });
      toast.success(t('adminUsers.providerVerificationUpdatedToast'));
      setVerifyingTarget(null);
      await fetchProfiles(false, null);
      await onDataChanged();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsMutating(false);
    }
  };

  const verificationOptions = useMemo(
    () => [
      { value: 'all', label: t('adminUsers.filterAllVerification') },
      { value: 'unverified', label: t('adminUsers.filterUnverifiedOnly') },
      { value: 'verified', label: t('adminUsers.filterVerifiedOnly') },
    ],
    [t]
  );
  const roleOptions = useMemo(() => getProviderRoleOptions(t, true), [t]);

  const columns: ColumnDef<ProviderProfileDoc>[] = [
    {
      key: 'userId',
      label: t('adminUsers.colProvider'),
      render: (p) => {
        const displayName = resolveUserLabel(p.userId, userNamesMap, p.headline || 'Eğitimci');
        return (
          <div className="min-w-0 space-y-1">
            <div className="font-medium text-[var(--text-primary)] truncate">
              {displayName}
            </div>
            {p.headline && p.headline !== displayName && (
              <div className="text-[length:var(--text-xs)] text-[var(--text-secondary)] truncate">
                {p.headline}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-1">
              {p.providerRoles.map((role) => (
                <Badge key={role} tone="accent" size="sm">
                  {role}
                </Badge>
              ))}
              {p.coachCode && (
                <Badge tone="info" size="sm">
                  {t('adminUsers.coachCodeBadgeLabel')}: {p.coachCode}
                </Badge>
              )}
            </div>
          </div>
        );
      },
    },
    {
      key: 'city',
      label: t('adminUsers.colCity'),
      render: (p) => (
        <div className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          <div>
            {p.city}
            {p.district ? ` / ${p.district}` : ''}
          </div>
          <div className="text-[var(--text-muted)]">
            {p.deliveryModes.join(', ')}
          </div>
        </div>
      ),
    },
    {
      key: 'capacity',
      label: t('adminUsers.colCapacity'),
      render: (p) => (
        <div className="space-y-1 min-w-[110px]">
          <div className="text-[length:var(--text-xs)] font-medium text-[var(--text-primary)]">
            {p.activeStudentCount} / {p.maxStudentCapacity}
          </div>
          <progress
            value={p.activeStudentCount}
            max={Math.max(p.maxStudentCapacity, 1)}
            className="w-full h-1.5 rounded-[var(--radius-full)] overflow-hidden accent-[var(--accent-primary)]"
          />
        </div>
      ),
    },
    {
      key: 'affiliatedOrgIds',
      label: t('adminUsers.colAffiliatedOrgs'),
      render: (p) => (
        <Badge tone={p.affiliatedOrgIds.length > 0 ? 'info' : 'neutral'} size="sm">
          {p.affiliatedOrgIds.length} {t('adminUsers.orgCountUnit')}
        </Badge>
      ),
    },
    {
      key: 'isVerified',
      label: t('adminUsers.colVerification'),
      render: (p) => (
        <Badge tone={p.isVerified ? 'success' : 'warning'} size="sm">
          {p.isVerified
            ? t('adminUsers.verifiedBadge')
            : t('adminUsers.unverifiedBadge')}
        </Badge>
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (p) => (
        <div className="inline-flex items-center gap-1.5">
          <Button
            size="sm"
            variant={p.isVerified ? 'outline' : 'primary'}
            leftIcon={
              p.isVerified ? (
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              )
            }
            onClick={() =>
              setVerifyingTarget({ profile: p, nextVerified: !p.isVerified })
            }
          >
            {p.isVerified
              ? t('adminUsers.revokeVerifyAction')
              : t('adminUsers.approveVerifyAction')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Edit3 className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => {
              setEditingProfile(p);
              setModalOpen(true);
            }}
          >
            {t('common.edit')}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1 min-w-[260px]">
          <Select
            label={t('adminUsers.colVerification')}
            options={verificationOptions}
            value={verificationFilter}
            onChange={(e) =>
              setVerificationFilter(
                e.target.value as 'all' | 'verified' | 'unverified'
              )
            }
          />
          <CitySelect
            filterMode
            label={t('adminUsers.fieldCityLabel')}
            value={city}
            onChange={(e) => setCity(e.target.value)}
          />
          <Select
            label={t('adminUsers.fieldProviderRoleLabel')}
            options={roleOptions}
            value={roleFilter}
            onChange={(e) =>
              setRoleFilter(e.target.value as ProviderRole | 'all')
            }
          />
        </div>

        <Button
          variant="primary"
          leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
          onClick={() => {
            setEditingProfile(null);
            setModalOpen(true);
          }}
        >
          {t('adminUsers.createProviderBtn')}
        </Button>
      </div>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={profiles.length === 0}
        emptyTitle={t('adminUsers.emptyProvidersTitle')}
        emptyDescription={t('adminUsers.emptyProvidersDesc')}
        onRetry={() => void fetchProfiles(false, null)}
      >
        <DataTable
          columns={columns}
          data={profiles}
          getRowKey={(p) => p.id}
          hasMore={hasMore}
          isLoadingMore={loadingMore}
          onLoadMore={() => void fetchProfiles(true, cursor)}
        />
      </DataStateBoundary>

      <ProviderProfileModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        profile={editingProfile}
        onSaved={async () => {
          await fetchProfiles(false, null);
          await onDataChanged();
        }}
      />

      <ConfirmModal
        open={Boolean(verifyingTarget)}
        onClose={() => setVerifyingTarget(null)}
        onConfirm={() => void handleConfirmVerify()}
        title={t('adminUsers.verifyProviderTitle')}
        description={t('adminUsers.verifyProviderDesc')}
        tone={verifyingTarget?.nextVerified ? 'primary' : 'danger'}
        isSubmitting={isMutating}
      />
    </div>
  );
}
