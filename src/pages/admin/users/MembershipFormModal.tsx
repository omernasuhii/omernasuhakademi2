// FILE: src/pages/admin/users/MembershipFormModal.tsx
import { useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Input,
  Modal,
  Select,
  type SelectOption,
  toast,
} from '@/components/ui';
import {
  AppError,
  PERMISSION_CATALOG,
  usersAdminService,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  MEMBERSHIP_STATUSES,
  type MembershipStatus,
  ROLE_IDS,
  type RoleId,
} from '@/lib/types/constants';
import type {
  MembershipDoc,
  OrganizationDoc,
} from '@/lib/types/domains/identity';
import {
  getMembershipStatusOptions,
  getRoleOptions,
} from './users-ui-helpers';

export interface MembershipFormModalProps {
  open: boolean;
  onClose: () => void;
  userId: string;
  membership: MembershipDoc | null;
  organizations: readonly OrganizationDoc[];
  onSaved: () => Promise<void>;
}

export function MembershipFormModal({
  open,
  onClose,
  userId,
  membership,
  organizations,
  onSaved,
}: MembershipFormModalProps) {
  const { t } = useI18nStore();
  const [orgId, setOrgId] = useState('');
  const [roleId, setRoleId] = useState<RoleId>(ROLE_IDS.STUDENT);
  const [secondaryRoles, setSecondaryRoles] = useState<RoleId[]>([]);
  const [status, setStatus] = useState<MembershipStatus>(
    MEMBERSHIP_STATUSES.ACTIVE
  );
  const [branchId, setBranchId] = useState('');
  const [classId, setClassId] = useState('');
  const [grantKeys, setGrantKeys] = useState<string[]>([]);
  const [revokeKeys, setRevokeKeys] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (membership) {
      setOrgId(membership.orgId);
      setRoleId(membership.roleId);
      setSecondaryRoles([...membership.secondaryRoleIds]);
      setStatus(membership.status);
      setBranchId(membership.branchId ?? '');
      setClassId(membership.classId ?? '');
      setGrantKeys([...(membership.permissionOverrides?.grant ?? [])]);
      setRevokeKeys([...(membership.permissionOverrides?.revoke ?? [])]);
    } else {
      setOrgId(organizations[0]?.id ?? '');
      setRoleId(ROLE_IDS.STUDENT);
      setSecondaryRoles([]);
      setStatus(MEMBERSHIP_STATUSES.ACTIVE);
      setBranchId('');
      setClassId('');
      setGrantKeys([]);
      setRevokeKeys([]);
    }
  }, [open, membership, organizations]);

  const orgOptions = useMemo<SelectOption[]>(
    () =>
      organizations.map((org) => ({
        value: org.id,
        label: `${org.name} (${org.city})`,
      })),
    [organizations]
  );

  const roleOptions = useMemo(() => getRoleOptions(t), [t]);
  const statusOptions = useMemo(() => getMembershipStatusOptions(t), [t]);

  const toggleSecondaryRole = (candidate: RoleId) => {
    if (candidate === roleId) return;
    setSecondaryRoles((prev) =>
      prev.includes(candidate)
        ? prev.filter((r) => r !== candidate)
        : [...prev, candidate]
    );
  };

  const toggleOverride = (mode: 'grant' | 'revoke', key: string) => {
    if (mode === 'grant') {
      setRevokeKeys((prev) => prev.filter((k) => k !== key));
      setGrantKeys((prev) =>
        prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
      );
    } else {
      setGrantKeys((prev) => prev.filter((k) => k !== key));
      setRevokeKeys((prev) =>
        prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
      );
    }
  };

  const handleSave = async () => {
    if (!orgId || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await usersAdminService.upsertMembership({
        orgId,
        userId,
        roleId,
        secondaryRoleIds: secondaryRoles,
        branchId: branchId || null,
        classId: classId || null,
        permissionOverrides: {
          grant: grantKeys,
          revoke: revokeKeys,
        },
        status,
      });
      toast.success(t('adminUsers.membershipSavedToast'));
      onClose();
      await onSaved();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      title={
        membership
          ? t('adminUsers.editMembershipTitle')
          : t('adminUsers.addMembershipTitle')
      }
      description={t('adminUsers.membershipModalDesc')}
      size="lg"
      footer={
        <>
          <Button variant="outline" disabled={isSubmitting} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            isSubmitting={isSubmitting}
            onClick={() => void handleSave()}
          >
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Select
            label={t('adminUsers.fieldOrganizationLabel')}
            options={orgOptions}
            value={orgId}
            disabled={Boolean(membership)}
            onChange={(e) => setOrgId(e.target.value)}
          />
          <Select
            label={t('adminUsers.fieldPrimaryRoleLabel')}
            options={roleOptions}
            value={roleId}
            onChange={(e) => setRoleId(e.target.value as RoleId)}
          />
          <Select
            label={t('common.status')}
            options={statusOptions}
            value={status}
            onChange={(e) => setStatus(e.target.value as MembershipStatus)}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label={t('adminUsers.fieldBranchIdLabel')}
            placeholder="merkez_sube"
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
          />
          <Input
            label={t('adminUsers.fieldClassIdLabel')}
            placeholder="12_mf_a"
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
          />
        </div>

        <div className="space-y-2">
          <span className="text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]">
            {t('adminUsers.secondaryRolesLabel')}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {roleOptions.map((opt) => {
              const rId = opt.value as RoleId;
              const active = secondaryRoles.includes(rId);
              return (
                <button
                  key={rId}
                  type="button"
                  disabled={rId === roleId}
                  onClick={() => toggleSecondaryRole(rId)}
                  className={`px-2.5 py-1 rounded-[var(--radius-full)] border text-[length:var(--text-xs)] cursor-pointer transition-colors disabled:opacity-40 ${
                    active
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)] font-medium'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
              {t('adminUsers.permissionOverridesTitle')}
            </span>
            <div className="flex items-center gap-2">
              <Badge tone="success" size="sm">
                +{grantKeys.length} {t('adminUsers.grantBadge')}
              </Badge>
              <Badge tone="danger" size="sm">
                -{revokeKeys.length} {t('adminUsers.revokeBadge')}
              </Badge>
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
            {PERMISSION_CATALOG.map((perm) => {
              const isGranted = grantKeys.includes(perm.key);
              const isRevoked = revokeKeys.includes(perm.key);
              return (
                <div
                  key={perm.key}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                >
                  <div className="min-w-0">
                    <div className="text-[length:var(--text-xs)] font-medium text-[var(--text-primary)] truncate">
                      {perm.label}
                    </div>
                    <div className="text-[length:var(--text-xs)] font-mono text-[var(--text-muted)]">
                      {perm.key}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant={isGranted ? 'primary' : 'outline'}
                      size="sm"
                      onClick={() => toggleOverride('grant', perm.key)}
                    >
                      +{t('adminUsers.grantAction')}
                    </Button>
                    <Button
                      variant={isRevoked ? 'danger' : 'outline'}
                      size="sm"
                      onClick={() => toggleOverride('revoke', perm.key)}
                    >
                      -{t('adminUsers.revokeAction')}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </Modal>
  );
}
