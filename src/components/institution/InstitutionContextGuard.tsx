// FILE: src/components/institution/InstitutionContextGuard.tsx
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import {
  Building2,
  MapPin,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Users,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  LockedState,
  SkeletonLoader,
} from '@/components/ui';
import { firestoreService } from '@/lib/services/firestore.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useContextStore } from '@/lib/stores/context.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { ORG_TYPES } from '@/lib/types/constants';
import type {
  MembershipDoc,
  OrgEnabledModules,
  OrganizationDoc,
} from '@/lib/types/domains/identity';
import {
  createSuperAdminPreviewOrg,
  isSuperAdminPreviewOrgId,
} from '@/lib/utils/super-admin-preview';

export interface InstitutionGuardContextValue {
  orgId: string;
  organization: OrganizationDoc;
  activeStudentSeatsUsed: number;
  refreshOrganization: () => Promise<void>;
}

const InstitutionGuardContext =
  createContext<InstitutionGuardContextValue | null>(null);

export function useInstitutionContext(): InstitutionGuardContextValue {
  const ctx = useContext(InstitutionGuardContext);
  if (!ctx) {
    throw new Error(
      'useInstitutionContext must be used inside <InstitutionContextGuard>'
    );
  }
  return ctx;
}

export interface InstitutionContextGuardProps {
  requiredModule?: keyof OrgEnabledModules;
  children:
    | React.ReactNode
    | ((ctx: InstitutionGuardContextValue) => React.ReactNode);
}

export const InstitutionContextGuard: React.FC<
  InstitutionContextGuardProps
> = ({ requiredModule, children }) => {
  const { t } = useI18nStore();
  const { firebaseUser, claims, profile } = useAuthStore();
  const { activeOrgId } = useContextStore();
  const isSuperAdmin = Boolean(claims.isSuperAdmin);
  const actorUid = firebaseUser?.uid ?? profile?.uid ?? 'super_admin';

  const [resolvedOrgId, setResolvedOrgId] = useState<string | null>(
    activeOrgId ?? profile?.defaultOrgId ?? profile?.activeCourseOrgId ?? null
  );
  const [organization, setOrganization] = useState<OrganizationDoc | null>(
    null
  );
  const [availableOrgs, setAvailableOrgs] = useState<OrganizationDoc[]>([]);
  const [activeStudentSeatsUsed, setActiveStudentSeatsUsed] =
    useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadOrganizationContext = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      let targetOrgId =
        activeOrgId ??
        resolvedOrgId ??
        profile?.defaultOrgId ??
        profile?.activeCourseOrgId ??
        null;

      const orgsPage = await firestoreService
        .getPaginated('organizations', {
          where: [{ field: 'orgType', op: '==', value: 'institution' }],
          limit: 20,
          enforceActiveOrg: false,
        })
        .catch(() => ({
          items: [] as OrganizationDoc[],
          nextCursor: null,
          lastCursor: null,
          hasMore: false,
        }));

      const activeInstOrgs = orgsPage.items.filter((o) => !o.isDeleted);
      setAvailableOrgs(activeInstOrgs);

      if (!targetOrgId && activeInstOrgs.length > 0) {
        targetOrgId = activeInstOrgs[0].id;
      }

      if (!targetOrgId) {
        if (isSuperAdmin) {
          const previewOrg = createSuperAdminPreviewOrg(
            ORG_TYPES.INSTITUTION,
            actorUid
          );
          setAvailableOrgs([previewOrg]);
          setResolvedOrgId(previewOrg.id);
          setOrganization(previewOrg);
          setActiveStudentSeatsUsed(0);
        } else {
          setOrganization(null);
          setResolvedOrgId(null);
        }
        setIsLoading(false);
        return;
      }

      if (isSuperAdminPreviewOrgId(targetOrgId)) {
        const previewOrg = createSuperAdminPreviewOrg(
          ORG_TYPES.INSTITUTION,
          actorUid
        );
        setAvailableOrgs((prev) => (prev.length > 0 ? prev : [previewOrg]));
        setResolvedOrgId(previewOrg.id);
        setOrganization(previewOrg);
        setActiveStudentSeatsUsed(0);
        setIsLoading(false);
        return;
      }

      const [orgDoc, studentMembersPage] = await Promise.all([
        firestoreService.getById('organizations', targetOrgId),
        firestoreService
          .getPaginated('memberships', {
            where: [
              { field: 'orgId', op: '==', value: targetOrgId },
              { field: 'roleId', op: '==', value: 'student' },
            ],
            limit: 100,
            enforceActiveOrg: false,
          })
          .catch(() => ({
            items: [] as MembershipDoc[],
            nextCursor: null,
            lastCursor: null,
            hasMore: false,
          })),
      ]);

      if (!orgDoc && activeInstOrgs.length > 0) {
        const fallbackOrg = activeInstOrgs[0];
        setResolvedOrgId(fallbackOrg.id);
        setOrganization(fallbackOrg);
      } else if (!orgDoc && isSuperAdmin) {
        const previewOrg = createSuperAdminPreviewOrg(
          ORG_TYPES.INSTITUTION,
          actorUid
        );
        setAvailableOrgs([previewOrg]);
        setResolvedOrgId(previewOrg.id);
        setOrganization(previewOrg);
      } else {
        setResolvedOrgId(orgDoc ? orgDoc.id : targetOrgId);
        setOrganization(orgDoc);
      }

      const activeSeats = studentMembersPage.items.filter(
        (m: MembershipDoc) => !m.isDeleted && m.status === 'active'
      ).length;
      setActiveStudentSeatsUsed(activeSeats);
    } catch (err) {
      if (isSuperAdmin) {
        const previewOrg = createSuperAdminPreviewOrg(
          ORG_TYPES.INSTITUTION,
          actorUid
        );
        setAvailableOrgs([previewOrg]);
        setResolvedOrgId(previewOrg.id);
        setOrganization(previewOrg);
        setActiveStudentSeatsUsed(0);
      } else {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Kurum bağlamı yüklenirken bir hata oluştu.'
        );
      }
    } finally {
      setIsLoading(false);
    }
  }, [
    activeOrgId,
    actorUid,
    isSuperAdmin,
    profile?.activeCourseOrgId,
    profile?.defaultOrgId,
    resolvedOrgId,
  ]);

  useEffect(() => {
    if (activeOrgId && activeOrgId !== resolvedOrgId) {
      setResolvedOrgId(activeOrgId);
    }
  }, [activeOrgId, resolvedOrgId]);

  useEffect(() => {
    void loadOrganizationContext();
  }, [loadOrganizationContext]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <SkeletonLoader variant="card" count={2} />
      </div>
    );
  }

  if (errorMessage) {
    return (
      <ErrorState
        error={errorMessage}
        title={t('institution.guard.errorTitle')}
        onRetry={() => void loadOrganizationContext()}
      />
    );
  }

  if (!resolvedOrgId || !organization) {
    return (
      <LockedState
        decision={{
          allowed: false,
          reason: 'role_denied',
          lockedFeatureKey: 'institution_context',
        }}
        title={t('institution.guard.noOrgTitle')}
      />
    );
  }

  if (organization.status === 'suspended' && !isSuperAdmin) {
    return (
      <LockedState
        decision={{
          allowed: false,
          reason: 'subscription_frozen_locked',
          lockedFeatureKey: organization.name,
        }}
        title={t('institution.guard.suspendedTitle')}
      />
    );
  }

  if (
    !isSuperAdmin &&
    requiredModule &&
    organization.enabledModules?.[String(requiredModule)] === false
  ) {
    return (
      <LockedState
        decision={{
          allowed: false,
          reason: 'module_disabled',
          lockedFeatureKey: String(requiredModule),
        }}
        title={t('institution.guard.moduleLockedTitle')}
      />
    );
  }

  const maxStudents = organization.license?.maxStudents || 100;
  const seatPercent = Math.min(
    100,
    Math.round((activeStudentSeatsUsed / Math.max(1, maxStudents)) * 100)
  );

  const contextValue: InstitutionGuardContextValue = {
    orgId: resolvedOrgId,
    organization,
    activeStudentSeatsUsed,
    refreshOrganization: loadOrganizationContext,
  };

  return (
    <InstitutionGuardContext.Provider value={contextValue}>
      <div className="space-y-6">
        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--accent-primary)]">
                {organization.branding?.logoUrl ? (
                  <img
                    src={organization.branding.logoUrl}
                    alt={organization.name}
                    className="h-10 w-10 rounded-lg object-contain"
                  />
                ) : (
                  <Building2 className="h-6 w-6" />
                )}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    {organization.name}
                  </h2>
                  <Badge tone="info">
                    {(organization.license?.planId || 'ENTERPRISE').toUpperCase()}
                  </Badge>
                  {organization.antiPoachingEnabled ? (
                    <Badge tone="success">
                      <span className="inline-flex items-center gap-1">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        {t('institution.guard.antiPoachingOn')}
                      </span>
                    </Badge>
                  ) : (
                    <Badge tone="warning">
                      <span className="inline-flex items-center gap-1">
                        <ShieldOff className="h-3.5 w-3.5" />
                        {t('institution.guard.antiPoachingOff')}
                      </span>
                    </Badge>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" />
                    {organization.city}
                    {organization.district ? ` / ${organization.district}` : ''}
                  </span>
                  <span>•</span>
                  <span>Kurum Kodu: {organization.slug || organization.id}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <div className="min-w-[220px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                    <Users className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                    {t('institution.guard.seatUsageLabel')}
                  </span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {activeStudentSeatsUsed} / {maxStudents} (%{seatPercent})
                  </span>
                </div>
                <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
                  <div
                    className={`h-full rounded-full transition-all ${
                      seatPercent >= 95
                        ? 'bg-[var(--status-danger)]'
                        : seatPercent >= 80
                          ? 'bg-[var(--status-warning)]'
                          : 'bg-[var(--status-success)]'
                    }`}
                    style={{ width: `${seatPercent}%` }}
                  />
                </div>
              </div>

              {(claims.isSuperAdmin || availableOrgs.length > 1) &&
                availableOrgs.length > 0 && (
                  <select
                    aria-label="Aktif Kurum Seçici"
                    value={resolvedOrgId}
                    onChange={(e) => setResolvedOrgId(e.target.value)}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] focus:outline-none"
                  >
                    {availableOrgs.map((orgItem) => (
                      <option key={orgItem.id} value={orgItem.id}>
                        {orgItem.name} ({orgItem.city})
                      </option>
                    ))}
                  </select>
                )}

              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadOrganizationContext()}
                leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              >
                {t('common.refresh')}
              </Button>
            </div>
          </div>
        </Card>

        {typeof children === 'function' ? children(contextValue) : children}
      </div>
    </InstitutionGuardContext.Provider>
  );
};
