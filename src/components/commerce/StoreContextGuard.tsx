// FILE: src/components/commerce/StoreContextGuard.tsx
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { MapPin, RefreshCw, Store, Truck } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  LockedState,
  SkeletonLoader,
} from '@/components/ui';
import { storeAdminService } from '@/lib/services/store-admin.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useContextStore } from '@/lib/stores/context.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { ORG_TYPES } from '@/lib/types/constants';
import type {
  OrgEnabledModules,
  OrganizationDoc,
} from '@/lib/types/domains/identity';
import { createSuperAdminPreviewOrg } from '@/lib/utils/super-admin-preview';

export interface StoreGuardContextValue {
  orgId: string;
  organization: OrganizationDoc;
  refreshOrganization: () => Promise<void>;
}

const StoreGuardContext = createContext<StoreGuardContextValue | null>(null);

export function useStoreContext(): StoreGuardContextValue {
  const ctx = useContext(StoreGuardContext);
  if (!ctx) {
    throw new Error(
      'useStoreContext must be used inside <StoreContextGuard>'
    );
  }
  return ctx;
}

export interface StoreContextGuardProps {
  requiredModule?: keyof OrgEnabledModules;
  children:
    | React.ReactNode
    | ((ctx: StoreGuardContextValue) => React.ReactNode);
}

export const StoreContextGuard: React.FC<StoreContextGuardProps> = ({
  requiredModule,
  children,
}) => {
  const { t } = useI18nStore();
  const { firebaseUser, claims, profile } = useAuthStore();
  const { activeOrgId } = useContextStore();
  const isSuperAdmin = Boolean(claims.isSuperAdmin);
  const actorUid = firebaseUser?.uid ?? profile?.uid ?? 'super_admin';

  const [resolvedOrgId, setResolvedOrgId] = useState<string | null>(
    activeOrgId ?? profile?.defaultOrgId ?? null
  );
  const [organization, setOrganization] = useState<OrganizationDoc | null>(null);
  const [availableOrgs, setAvailableOrgs] = useState<OrganizationDoc[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadStoreContext = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      let targetOrgId =
        activeOrgId ?? resolvedOrgId ?? profile?.defaultOrgId ?? null;

      const storeOrgs = await storeAdminService
        .listStoreOrgs()
        .catch(() => [] as OrganizationDoc[]);
      setAvailableOrgs(storeOrgs);

      let orgDoc: OrganizationDoc | null = null;
      if (targetOrgId) {
        orgDoc = await storeAdminService
          .getStoreOrg(targetOrgId)
          .catch(() => null);
      }
      if (!orgDoc && storeOrgs.length > 0) {
        orgDoc = storeOrgs[0];
        targetOrgId = orgDoc.id;
      }

      if (!orgDoc || !targetOrgId) {
        if (isSuperAdmin) {
          const previewOrg = createSuperAdminPreviewOrg(
            ORG_TYPES.BOOKSTORE,
            actorUid
          );
          setAvailableOrgs([previewOrg]);
          setResolvedOrgId(previewOrg.id);
          setOrganization(previewOrg);
        } else {
          setOrganization(null);
          setResolvedOrgId(null);
        }
        setIsLoading(false);
        return;
      }

      setResolvedOrgId(orgDoc.id);
      setOrganization(orgDoc);
    } catch (err) {
      if (isSuperAdmin) {
        const previewOrg = createSuperAdminPreviewOrg(
          ORG_TYPES.BOOKSTORE,
          actorUid
        );
        setAvailableOrgs([previewOrg]);
        setResolvedOrgId(previewOrg.id);
        setOrganization(previewOrg);
      } else {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : t('storeAdmin.guard.errorMessage')
        );
      }
    } finally {
      setIsLoading(false);
    }
  }, [activeOrgId, actorUid, isSuperAdmin, profile?.defaultOrgId, resolvedOrgId, t]);

  useEffect(() => {
    if (activeOrgId && activeOrgId !== resolvedOrgId) {
      setResolvedOrgId(activeOrgId);
    }
  }, [activeOrgId, resolvedOrgId]);

  useEffect(() => {
    void loadStoreContext();
  }, [loadStoreContext]);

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
        title={t('storeAdmin.guard.errorTitle')}
        onRetry={() => void loadStoreContext()}
      />
    );
  }

  if (!resolvedOrgId || !organization) {
    return (
      <LockedState
        decision={{
          allowed: false,
          reason: 'role_denied',
          lockedFeatureKey: 'store_context',
        }}
        title={t('storeAdmin.guard.noOrgTitle')}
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
        title={t('storeAdmin.guard.suspendedTitle')}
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
        title={t('storeAdmin.guard.moduleLockedTitle')}
      />
    );
  }

  const contextValue: StoreGuardContextValue = {
    orgId: resolvedOrgId,
    organization,
    refreshOrganization: loadStoreContext,
  };

  return (
    <StoreGuardContext.Provider value={contextValue}>
      <div className="space-y-6">
        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--accent-primary)]">
                {organization.branding?.logoUrl ? (
                  <img
                    src={organization.branding.logoUrl}
                    alt={organization.name}
                    referrerPolicy="no-referrer"
                    className="h-10 w-10 rounded-lg object-cover"
                  />
                ) : (
                  <Store className="h-6 w-6" aria-hidden="true" />
                )}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    {organization.name}
                  </h2>
                  <Badge
                    tone={organization.isDiscoverable ? 'success' : 'neutral'}
                    size="sm"
                  >
                    {organization.isDiscoverable
                      ? t('storeAdmin.guard.discoverableBadge')
                      : t('storeAdmin.guard.hiddenBadge')}
                  </Badge>
                  <Badge tone="info" size="sm">
                    <span className="inline-flex items-center gap-1">
                      <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                      {organization.shipsNationwide
                        ? t('storeAdmin.guard.nationwideBadge')
                        : t('storeAdmin.guard.cityOnlyBadge', {
                            city: organization.city,
                          })}
                    </span>
                  </Badge>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                    {organization.city}
                    {organization.district ? ` / ${organization.district}` : ''}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {t('storeAdmin.guard.planLabel')}:{' '}
                    {(organization.license?.planId || 'STORE').toUpperCase()}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {(claims.isSuperAdmin || availableOrgs.length > 1) &&
                availableOrgs.length > 0 && (
                  <select
                    aria-label={t('storeAdmin.guard.switcherAria')}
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
                onClick={() => void loadStoreContext()}
                leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              >
                {t('common.refresh')}
              </Button>
            </div>
          </div>
        </Card>

        {typeof children === 'function' ? children(contextValue) : children}
      </div>
    </StoreGuardContext.Provider>
  );
};
