// FILE: src/pages/student/profile/StudentConnectionsCard.tsx
import { type FormEvent, useMemo, useState } from 'react';
import { Building2, KeyRound, LogOut, UserCheck, Users } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  FormField,
  Input,
  toast,
} from '@/components/ui';
import {
  callDisconnectStudentCoachingOrOrg,
  callResolveAndConnectByCode,
} from '@/lib/services/functions-client.service';
import { authStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { LINK_ACCESS_STATUSES } from '@/lib/types/constants';
import type {
  MembershipDoc,
  OrganizationDoc,
  StudentProviderLinkDoc,
  UserDoc,
} from '@/lib/types/domains/identity';
import { resolveStudentCoachingScenario } from '@/lib/utils/access-gate-rules';
import { isGenericProviderLabel } from '@/lib/utils/provider-display-name';

export interface StudentConnectionsCardProps {
  user: UserDoc | null;
  activeMemberships: MembershipDoc[];
  activeCourseOrg: OrganizationDoc | null;
  activeCoachOrg: OrganizationDoc | null;
  activeCoachLink: StudentProviderLinkDoc | null;
  activeTutorLinks: StudentProviderLinkDoc[];
  onUpdated: () => Promise<void>;
}

export function StudentConnectionsCard({
  user,
  activeMemberships,
  activeCourseOrg,
  activeCoachOrg,
  activeCoachLink,
  activeTutorLinks,
  onUpdated,
}: StudentConnectionsCardProps) {
  const { t } = useI18nStore();

  const [code, setCode] = useState<string>('');
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [disconnectTarget, setDisconnectTarget] = useState<
    'coaching' | 'course_org' | null
  >(null);
  const [isDisconnecting, setIsDisconnecting] = useState<boolean>(false);

  const scenario = useMemo(
    () => resolveStudentCoachingScenario(user),
    [user]
  );

  const courseMembership = useMemo(
    () =>
      activeMemberships.find(
        (m) =>
          m.orgId === user?.activeCourseOrgId &&
          m.membershipScope !== 'coaching_only'
      ) ?? null,
    [activeMemberships, user?.activeCourseOrgId]
  );

  const coachMembership = useMemo(
    () =>
      activeMemberships.find((m) => m.orgId === user?.activeCoachOrgId) ?? null,
    [activeMemberships, user?.activeCoachOrgId]
  );

  const courseOrgName =
    activeCourseOrg?.name ||
    courseMembership?.orgSnapshot?.name ||
    (user?.activeCourseOrgId ? t('studentProfile.activeCourseOrgLabel') : null);

  const coachOrgName =
    activeCoachOrg?.name ||
    coachMembership?.orgSnapshot?.name ||
    activeCoachLink?.providerSnapshot?.orgName ||
    (user?.activeCoachOrgId ? t('relationModel.defaultCoachOrgLabel') : null);

  const isSameOrgCoaching =
    Boolean(user?.activeCoachOrgId) &&
    user?.activeCoachOrgId === user?.activeCourseOrgId;

  const awaitingOrgCoachAssignment =
    Boolean(user?.activeCoachOrgId) && !user?.activeCoachId;

  const canLeaveCoaching =
    Boolean(user?.activeCoachId || user?.activeCoachOrgId) && !isSameOrgCoaching;

  const canLeaveCourseOrg = Boolean(user?.activeCourseOrgId);

  const coachSourceBadge = useMemo(() => {
    if (scenario === 'same_org_coaching') {
      return {
        tone: 'success' as const,
        label: t('relationModel.sourceSameOrgBadge', {
          orgName: coachOrgName || t('relationModel.defaultCoachOrgLabel'),
        }),
      };
    }
    if (
      scenario === 'external_org_coaching_only' ||
      scenario === 'dual_org_split'
    ) {
      return {
        tone: 'info' as const,
        label: t('relationModel.sourceExternalOrgBadge', {
          orgName: coachOrgName || t('relationModel.defaultCoachOrgLabel'),
        }),
      };
    }
    if (
      scenario === 'independent_no_org' ||
      scenario === 'org_with_independent_coach'
    ) {
      return {
        tone: 'info' as const,
        label: t('relationModel.sourceIndependentBadge'),
      };
    }
    return null;
  }, [scenario, coachOrgName, t]);

  const handleConnect = async (e: FormEvent) => {
    e.preventDefault();
    const clean = code.trim();
    if (!clean || isConnecting) return;
    setIsConnecting(true);
    try {
      const res = await callResolveAndConnectByCode({ code: clean });
      await authStore.reloadProfile();
      await onUpdated();
      setCode('');
      if (res.awaitingCoachAssignment) {
        toast.success(
          t('relationModel.connectedAwaitingOrgCoachToast', {
            orgName: res.targetName || clean.toUpperCase(),
          })
        );
      } else {
        toast.success(
          t('studentProfile.connectedByCodeToast', {
            target: res.targetName || clean.toUpperCase(),
          })
        );
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.defaultMessage')
      );
    } finally {
      setIsConnecting(false);
    }
  };

  const handleConfirmDisconnect = async () => {
    if (!disconnectTarget || isDisconnecting) return;
    setIsDisconnecting(true);
    try {
      await callDisconnectStudentCoachingOrOrg({ target: disconnectTarget });
      await authStore.reloadProfile();
      await onUpdated();
      toast.success(
        disconnectTarget === 'course_org'
          ? t('relationModel.leaveCourseOrgSuccessToast')
          : t('studentProfile.disconnectCoachSuccessToast')
      );
      setDisconnectTarget(null);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.defaultMessage')
      );
    } finally {
      setIsDisconnecting(false);
    }
  };

  const resolvedCoachName = !isGenericProviderLabel(
    activeCoachLink?.providerSnapshot?.fullName
  )
    ? activeCoachLink?.providerSnapshot?.fullName
    : user?.activeCoachId
      ? t('studentProfile.activeCoachLabel')
      : null;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold text-[var(--text-primary)]">
          {t('studentProfile.bindingsCardTitle')}
        </h2>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          {t('studentProfile.bindingsCardSubtitle')}
        </p>
      </div>

      {/* 1. Dershane / Okul Kurumu */}
      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
            <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
            {t('relationModel.courseOrgSectionLabel')}
          </span>
          <Badge tone={user?.activeCourseOrgId ? 'success' : 'neutral'} size="sm">
            {user?.activeCourseOrgId
              ? t('common.active')
              : t('relationModel.independentStudentBadge')}
          </Badge>
        </div>
        <div className="text-sm font-semibold text-[var(--text-primary)]">
          {courseOrgName || t('relationModel.independentStudentLabel')}
        </div>
        {canLeaveCourseOrg && (
          <div className="pt-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full text-[var(--status-danger)]"
              leftIcon={<LogOut className="h-3.5 w-3.5" />}
              onClick={() => setDisconnectTarget('course_org')}
            >
              {t('relationModel.leaveCourseOrgCta')}
            </Button>
          </div>
        )}
      </div>

      {/* 2. Akademik Koçluk */}
      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {t('relationModel.academicCoachingSectionLabel')}
          </span>
          <Badge
            size="sm"
            tone={
              awaitingOrgCoachAssignment
                ? 'warning'
                : activeCoachLink?.accessStatus === LINK_ACCESS_STATUSES.ACTIVE
                  ? 'success'
                  : activeCoachLink?.accessStatus ===
                      LINK_ACCESS_STATUSES.GRACE_PERIOD
                    ? 'warning'
                    : activeCoachLink?.accessStatus ===
                        LINK_ACCESS_STATUSES.FROZEN_LOCKED
                      ? 'danger'
                      : 'neutral'
            }
          >
            {awaitingOrgCoachAssignment
              ? t('relationModel.awaitingCoachBadge')
              : activeCoachLink
                ? t(`coachPortfolio.status_${activeCoachLink.accessStatus}`)
                : t('studentProfile.notLinkedBadge')}
          </Badge>
        </div>

        <div className="text-sm font-semibold text-[var(--text-primary)]">
          {awaitingOrgCoachAssignment
            ? t('relationModel.awaitingOrgCoachAssignmentMsg', {
                orgName: coachOrgName || t('relationModel.defaultCoachOrgLabel'),
              })
            : resolvedCoachName || t('studentProfile.noActiveCoach')}
        </div>

        {coachSourceBadge && (
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={coachSourceBadge.tone} size="sm">
              {coachSourceBadge.label}
            </Badge>
          </div>
        )}

        {isSameOrgCoaching && (
          <p className="text-xs text-[var(--text-muted)]">
            {t('relationModel.orgManagedCoachCannotSelfLeaveHint')}
          </p>
        )}

        {canLeaveCoaching && (
          <div className="pt-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full text-[var(--status-danger)]"
              leftIcon={<LogOut className="h-3.5 w-3.5" />}
              onClick={() => setDisconnectTarget('coaching')}
            >
              {t('relationModel.leaveCoachingCta')}
            </Button>
          </div>
        )}
      </div>

      {/* 3. Özel Ders Hocaları */}
      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            {t('studentProfile.activeTutorsLabel')}
          </span>
          <span className="font-mono text-sm font-bold tabular-nums text-[var(--text-primary)]">
            {activeTutorLinks.length}
          </span>
        </div>
        {activeTutorLinks.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {activeTutorLinks.map((tutorLink) => {
              const tutorLabel = !isGenericProviderLabel(
                tutorLink.providerSnapshot?.fullName
              )
                ? tutorLink.providerSnapshot?.fullName
                : t('studentProfile.activeTutorsLabel');
              return (
                <Badge key={tutorLink.id} tone="neutral" size="sm">
                  {tutorLabel}
                </Badge>
              );
            })}
          </div>
        ) : (
          <div className="mt-1 text-xs text-[var(--text-muted)]">
            {t('studentProfile.activeTutorsHint')}
          </div>
        )}
      </div>

      {/* 4. Birleşik Kod Giriş Kutusu (KOC / KKOC / KRM / SNF / DERS) */}
      <Card className="space-y-3 p-4 border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
        <div>
          <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
            <KeyRound className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            {t('studentProfile.connectionCodeTitle')}
          </h3>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {t('relationModel.unifiedCodeHint')}
          </p>
        </div>

        <form onSubmit={(e) => void handleConnect(e)} className="space-y-2.5">
          <FormField label={t('studentProfile.connectionCodeInputLabel')}>
            <Input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder={t('relationModel.unifiedCodePlaceholder')}
              className="font-mono uppercase tracking-wider"
              maxLength={32}
            />
          </FormField>
          <Button
            type="submit"
            size="sm"
            className="w-full"
            isSubmitting={isConnecting}
            disabled={!code.trim()}
          >
            {t('studentProfile.connectByCodeCta')}
          </Button>
        </form>
      </Card>

      <ConfirmModal
        open={disconnectTarget !== null}
        onClose={() => setDisconnectTarget(null)}
        onConfirm={() => void handleConfirmDisconnect()}
        title={
          disconnectTarget === 'course_org'
            ? t('relationModel.leaveCourseOrgConfirmTitle')
            : t('studentProfile.disconnectCoachConfirmTitle')
        }
        description={
          disconnectTarget === 'course_org'
            ? t('relationModel.leaveCourseOrgConfirmDesc')
            : t('studentProfile.disconnectCoachConfirmDesc')
        }
        tone="danger"
        isSubmitting={isDisconnecting}
      />
    </div>
  );
}
