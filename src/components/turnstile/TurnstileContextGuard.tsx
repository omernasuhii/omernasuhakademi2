// FILE: src/components/turnstile/TurnstileContextGuard.tsx
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import {
  Building2,
  Clock,
  RefreshCw,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  LockedState,
  SkeletonLoader,
} from '@/components/ui';
import { turnstileService } from '@/lib/services/turnstile.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useContextStore } from '@/lib/stores/context.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { ORG_TYPES } from '@/lib/types/constants';
import type { OrganizationDoc } from '@/lib/types/domains/identity';
import {
  createSuperAdminPreviewOrg,
  isSuperAdminPreviewOrgId,
} from '@/lib/utils/super-admin-preview';

export interface TurnstileGuardContextValue {
  orgId: string;
  organization: OrganizationDoc;
  isMuted: boolean;
  setIsMuted: (muted: boolean) => void;
  insideCount: number;
  refreshInsideCount: () => Promise<void>;
  refreshOrganization: () => Promise<void>;
}

const TurnstileGuardContext = createContext<TurnstileGuardContextValue | null>(
  null
);

export function useTurnstileContext(): TurnstileGuardContextValue {
  const ctx = useContext(TurnstileGuardContext);
  if (!ctx) {
    throw new Error(
      'useTurnstileContext must be used inside <TurnstileContextGuard>'
    );
  }
  return ctx;
}

export interface TurnstileContextGuardProps {
  children:
    | React.ReactNode
    | ((ctx: TurnstileGuardContextValue) => React.ReactNode);
}

function getIstanbulClockText(): string {
  return new Intl.DateTimeFormat('tr-TR', {
    timeZone: 'Europe/Istanbul',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date());
}

export const TurnstileContextGuard: React.FC<TurnstileContextGuardProps> = ({
  children,
}) => {
  const { t } = useI18nStore();
  const { firebaseUser, claims, profile } = useAuthStore();
  const { activeOrgId } = useContextStore();

  const actorUid = firebaseUser?.uid ?? profile?.uid ?? '';
  const isAdminBypass = Boolean(claims.isSuperAdmin || claims.isHqAdmin);

  const [availableOrgs, setAvailableOrgs] = useState<OrganizationDoc[]>([]);
  const [resolvedOrgId, setResolvedOrgId] = useState<string | null>(
    activeOrgId ?? profile?.defaultOrgId ?? null
  );
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [insideCount, setInsideCount] = useState<number>(0);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [clockText, setClockText] = useState<string>(getIstanbulClockText);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setClockText(getIstanbulClockText());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const refreshInsideCount = useCallback(async (targetOrg?: string) => {
    const orgToRead = targetOrg ?? resolvedOrgId;
    if (!orgToRead) return;
    try {
      const bundle = await turnstileService.getTodayAttendanceBundle(orgToRead);
      setInsideCount(bundle.currentlyInsideCount);
    } catch {
      // Kiosk özet sayacı arka planda sessizce güncellenir
    }
  }, [resolvedOrgId]);

  const loadContext = useCallback(async () => {
    if (!actorUid) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const orgs = await turnstileService
        .listAccessibleOrgsForOperator(actorUid, isAdminBypass)
        .catch(() => [] as OrganizationDoc[]);

      if (orgs.length === 0 && claims.isSuperAdmin) {
        const previewOrg = createSuperAdminPreviewOrg(
          ORG_TYPES.INSTITUTION,
          actorUid
        );
        setAvailableOrgs([previewOrg]);
        setResolvedOrgId(previewOrg.id);
        setInsideCount(0);
      } else {
        setAvailableOrgs(orgs);
        const preferredId =
          activeOrgId ?? resolvedOrgId ?? profile?.defaultOrgId ?? null;
        const matched =
          orgs.find((o) => o.id === preferredId) ?? orgs[0] ?? null;

        if (!matched) {
          setResolvedOrgId(null);
          setInsideCount(0);
        } else {
          setResolvedOrgId(matched.id);
          if (!isSuperAdminPreviewOrgId(matched.id)) {
            await refreshInsideCount(matched.id);
          } else {
            setInsideCount(0);
          }
        }
      }
    } catch (err) {
      if (claims.isSuperAdmin) {
        const previewOrg = createSuperAdminPreviewOrg(
          ORG_TYPES.INSTITUTION,
          actorUid
        );
        setAvailableOrgs([previewOrg]);
        setResolvedOrgId(previewOrg.id);
        setInsideCount(0);
      } else {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : t('turnstile.guard.errorMessage')
        );
      }
    } finally {
      setIsLoading(false);
    }
  }, [
    activeOrgId,
    actorUid,
    claims.isSuperAdmin,
    isAdminBypass,
    profile?.defaultOrgId,
    refreshInsideCount,
    resolvedOrgId,
    t,
  ]);

  useEffect(() => {
    if (activeOrgId && activeOrgId !== resolvedOrgId) {
      setResolvedOrgId(activeOrgId);
    }
  }, [activeOrgId, resolvedOrgId]);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  const organization =
    availableOrgs.find((o) => o.id === resolvedOrgId) ?? null;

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
        title={t('turnstile.guard.errorTitle')}
        onRetry={() => void loadContext()}
      />
    );
  }

  if (!organization || !resolvedOrgId) {
    return (
      <LockedState
        decision={{
          allowed: false,
          reason: 'role_denied',
          lockedFeatureKey: 'turnstile_desk',
        }}
        title={t('turnstile.guard.noOrgTitle')}
      />
    );
  }

  const contextValue: TurnstileGuardContextValue = {
    orgId: resolvedOrgId,
    organization,
    isMuted,
    setIsMuted,
    insideCount,
    refreshInsideCount: () => refreshInsideCount(resolvedOrgId),
    refreshOrganization: loadContext,
  };

  return (
    <TurnstileGuardContext.Provider value={contextValue}>
      <div className="space-y-6">
        <Card className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--accent-primary)]">
                <Building2 className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    {organization.name}
                  </h2>
                  <Badge tone="info">
                    {organization.orgType === 'library'
                      ? t('turnstile.guard.libraryBadge')
                      : t('turnstile.guard.institutionBadge')}
                  </Badge>
                  {isSuperAdminPreviewOrgId(organization.id) && (
                    <Badge tone="warning">
                      {t('common.superAdminPreviewBadge')}
                    </Badge>
                  )}
                  <Badge tone="success">
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Users className="h-3.5 w-3.5" />
                      {t('turnstile.guard.insideBadge', { count: insideCount })}
                    </span>
                  </Badge>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
                  <span>{organization.city}</span>
                  <span>•</span>
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                    <Clock className="h-3.5 w-3.5" />
                    {clockText}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {availableOrgs.length > 1 && (
                <select
                  aria-label={t('turnstile.guard.orgSwitcherAria')}
                  value={resolvedOrgId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setResolvedOrgId(nextId);
                    void refreshInsideCount(nextId);
                  }}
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
                variant={isMuted ? 'outline' : 'secondary'}
                size="sm"
                onClick={() => setIsMuted(!isMuted)}
                leftIcon={
                  isMuted ? (
                    <VolumeX className="h-3.5 w-3.5" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" />
                  )
                }
              >
                {isMuted
                  ? t('turnstile.guard.soundOff')
                  : t('turnstile.guard.soundOn')}
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadContext()}
                leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              >
                {t('common.refresh')}
              </Button>
            </div>
          </div>
        </Card>

        {typeof children === 'function' ? children(contextValue) : children}
      </div>
    </TurnstileGuardContext.Provider>
  );
};
