// FILE: src/components/student/StudentFamilyRequestsCard.tsx
import { useState } from 'react';
import { Check, ShieldCheck, Trash2, X } from 'lucide-react';
import { Badge, Button, ConfirmModal, Switch, toast } from '@/components/ui';
import {
  callRespondToFamilyLink,
  callRevokeFamilyLink,
} from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { FAMILY_LINK_STATUSES } from '@/lib/types/constants';
import type {
  FamilyLinkDoc,
  FamilyPermissions,
} from '@/lib/types/domains/identity';

export interface StudentFamilyRequestsCardProps {
  familyLinks: FamilyLinkDoc[];
  onUpdated: () => void | Promise<void>;
}

const PERMISSION_KEYS: ReadonlyArray<keyof FamilyPermissions> = [
  'canViewPrograms',
  'canViewExams',
  'canViewTurnstileLogs',
  'canViewPsychologyReports',
  'canManagePayments',
];

function getDefaultPerms(link: FamilyLinkDoc): Required<FamilyPermissions> {
  return {
    canViewPrograms: link.permissions?.canViewPrograms ?? true,
    canViewExams: link.permissions?.canViewExams ?? true,
    canViewTurnstileLogs: link.permissions?.canViewTurnstileLogs ?? true,
    canViewPsychologyReports:
      link.permissions?.canViewPsychologyReports ?? false,
    canManagePayments: link.permissions?.canManagePayments ?? false,
  };
}

export function StudentFamilyRequestsCard({
  familyLinks,
  onUpdated,
}: StudentFamilyRequestsCardProps) {
  const { t } = useI18nStore();
  const [draftPermsByLinkId, setDraftPermsByLinkId] = useState<
    Record<string, Required<FamilyPermissions>>
  >({});
  const [submittingLinkId, setSubmittingLinkId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    mode: 'reject' | 'revoke';
    link: FamilyLinkDoc;
  } | null>(null);

  const visibleLinks = familyLinks.filter(
    (link) =>
      link.isDeleted === false &&
      (link.status === FAMILY_LINK_STATUSES.PENDING ||
        link.status === FAMILY_LINK_STATUSES.ACTIVE)
  );

  const pendingLinks = visibleLinks.filter(
    (link) => link.status === FAMILY_LINK_STATUSES.PENDING
  );
  const activeLinks = visibleLinks.filter(
    (link) => link.status === FAMILY_LINK_STATUSES.ACTIVE
  );

  const getRelationLabel = (relationType: string): string => {
    if (relationType === 'mother') return t('parentCommon.relationMother');
    if (relationType === 'father') return t('parentCommon.relationFather');
    return t('parentCommon.relationGuardian');
  };

  const getPermissionLabel = (key: keyof FamilyPermissions): string => {
    switch (key) {
      case 'canViewPrograms':
        return t('parentCommon.permPrograms');
      case 'canViewExams':
        return t('parentCommon.permExams');
      case 'canViewTurnstileLogs':
        return t('parentCommon.permTurnstile');
      case 'canViewPsychologyReports':
        return t('parentCommon.permPsychology');
      case 'canManagePayments':
        return t('parentCommon.permPayments');
    }
  };

  const getDraftPerms = (link: FamilyLinkDoc): Required<FamilyPermissions> =>
    draftPermsByLinkId[link.id] ?? getDefaultPerms(link);

  const toggleDraftPerm = (
    link: FamilyLinkDoc,
    key: keyof FamilyPermissions,
    nextVal: boolean
  ): void => {
    setDraftPermsByLinkId((prev) => ({
      ...prev,
      [link.id]: {
        ...getDefaultPerms(link),
        ...(prev[link.id] ?? {}),
        [key]: nextVal,
      },
    }));
  };

  const handleApprove = async (link: FamilyLinkDoc): Promise<void> => {
    setSubmittingLinkId(link.id);
    try {
      await callRespondToFamilyLink({
        linkId: link.id,
        decision: 'approve',
        permissions: getDraftPerms(link),
      });
      toast.success(t('studentProfile.familyRequestApprovedToast'));
      await onUpdated();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.defaultMessage')
      );
    } finally {
      setSubmittingLinkId(null);
    }
  };

  const handleConfirmRejectOrRevoke = async (): Promise<void> => {
    if (!confirmAction) return;
    const { mode, link } = confirmAction;
    setSubmittingLinkId(link.id);
    try {
      if (mode === 'reject') {
        await callRespondToFamilyLink({
          linkId: link.id,
          decision: 'reject',
        });
        toast.success(t('studentProfile.familyRequestRejectedToast'));
      } else {
        await callRevokeFamilyLink({ linkId: link.id });
        toast.success(t('studentProfile.familyLinkRevokedToast'));
      }
      setConfirmAction(null);
      await onUpdated();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.defaultMessage')
      );
    } finally {
      setSubmittingLinkId(null);
    }
  };

  return (
    <>
      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[var(--text-muted)]">
            {t('studentProfile.familyLinkLabel')}
          </span>
          <Badge
            tone={
              pendingLinks.length > 0
                ? 'warning'
                : activeLinks.length > 0
                  ? 'success'
                  : 'neutral'
            }
          >
            {pendingLinks.length > 0
              ? t('studentProfile.familyPendingCountBadge', {
                  count: pendingLinks.length,
                })
              : activeLinks.length > 0
                ? t('studentProfile.familyActiveCountBadge', {
                    count: activeLinks.length,
                  })
                : t('studentProfile.notLinkedBadge')}
          </Badge>
        </div>

        {visibleLinks.length === 0 && (
          <p className="text-xs text-[var(--text-muted)]">
            {t('studentProfile.noFamilyLink')}
          </p>
        )}

        {pendingLinks.length > 0 && (
          <div className="space-y-2.5 pt-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--status-warning)]">
              {t('studentProfile.incomingFamilyRequestsTitle')}
            </p>
            {pendingLinks.map((link) => {
              const perms = getDraftPerms(link);
              const busy = submittingLinkId === link.id;
              return (
                <div
                  key={link.id}
                  className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {getRelationLabel(link.relationType)}
                    </span>
                    <Badge tone="warning">
                      {t('parentCommon.statusPendingShort')}
                    </Badge>
                  </div>

                  <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-2">
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {t('studentProfile.familyPermissionsHint')}
                    </p>
                    {PERMISSION_KEYS.map((key) => (
                      <Switch
                        key={key}
                        checked={perms[key]}
                        disabled={busy}
                        label={getPermissionLabel(key)}
                        onChange={(val) => toggleDraftPerm(link, key, val)}
                      />
                    ))}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      className="flex-1"
                      isSubmitting={busy}
                      leftIcon={<Check className="h-3.5 w-3.5" />}
                      onClick={() => void handleApprove(link)}
                    >
                      {t('studentProfile.approveFamilyCta')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      leftIcon={<X className="h-3.5 w-3.5" />}
                      onClick={() => setConfirmAction({ mode: 'reject', link })}
                    >
                      {t('studentProfile.rejectFamilyCta')}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {activeLinks.length > 0 && (
          <div className="space-y-2 pt-1">
            {activeLinks.map((link) => {
              const busy = submittingLinkId === link.id;
              const kvkkOk = link.kvkkConsent?.accepted === true;
              return (
                <div
                  key={link.id}
                  className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <ShieldCheck
                        className="h-3.5 w-3.5 text-[var(--status-success)] shrink-0"
                        aria-hidden="true"
                      />
                      <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                        {getRelationLabel(link.relationType)}
                      </span>
                    </div>
                    <Badge tone={kvkkOk ? 'success' : 'warning'}>
                      {kvkkOk
                        ? t('parentCommon.kvkkApprovedBadge')
                        : t('parentCommon.kvkkPendingBadge')}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap gap-1">
                    {PERMISSION_KEYS.filter(
                      (k) => link.permissions?.[k] === true
                    ).map((k) => (
                      <Badge key={k} tone="neutral">
                        {getPermissionLabel(k)}
                      </Badge>
                    ))}
                  </div>

                  <div className="flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                      onClick={() => setConfirmAction({ mode: 'revoke', link })}
                    >
                      {t('studentProfile.revokeFamilyCta')}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmModal
        open={confirmAction !== null}
        onClose={() => setConfirmAction(null)}
        onConfirm={handleConfirmRejectOrRevoke}
        tone="danger"
        isSubmitting={submittingLinkId !== null}
        title={
          confirmAction?.mode === 'reject'
            ? t('studentProfile.rejectFamilyConfirmTitle')
            : t('studentProfile.revokeFamilyConfirmTitle')
        }
        description={
          confirmAction?.mode === 'reject'
            ? t('studentProfile.rejectFamilyConfirmDesc')
            : t('studentProfile.revokeFamilyConfirmDesc')
        }
        confirmLabel={
          confirmAction?.mode === 'reject'
            ? t('studentProfile.rejectFamilyCta')
            : t('studentProfile.revokeFamilyCta')
        }
      />
    </>
  );
}
