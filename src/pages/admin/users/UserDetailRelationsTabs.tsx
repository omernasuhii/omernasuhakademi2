// FILE: src/pages/admin/users/UserDetailRelationsTabs.tsx
import { useMemo } from 'react';
import { Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { Badge, Button, EmptyState } from '@/components/ui';
import { useUserNamesMap } from '@/lib/hooks/useUserNamesMap';
import { resolveUserLabel } from '@/lib/services/user-directory.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  FamilyLinkDoc,
  MembershipDoc,
  OrganizationDoc,
  StudentProviderLinkDoc,
} from '@/lib/types/domains/identity';
import { formatDateTr } from '@/lib/utils/date';
import { getLinkAccessStatusTone } from './users-ui-helpers';

export interface UserMembershipsSectionProps {
  memberships: readonly MembershipDoc[];
  orgMap: ReadonlyMap<string, OrganizationDoc>;
  onAdd: () => void;
  onEdit: (m: MembershipDoc) => void;
  onDelete: (m: MembershipDoc) => void;
}

export function UserMembershipsSection({
  memberships,
  orgMap,
  onAdd,
  onEdit,
  onDelete,
}: UserMembershipsSectionProps) {
  const { t } = useI18nStore();

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          {t('adminUsers.membershipsTabHint')}
        </p>
        <Button
          size="sm"
          variant="primary"
          leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={onAdd}
        >
          {t('adminUsers.addMembershipBtn')}
        </Button>
      </div>

      {memberships.length === 0 ? (
        <EmptyState
          title={t('adminUsers.noMembershipsTitle')}
          description={t('adminUsers.noMembershipsDesc')}
        />
      ) : (
        <div className="space-y-2">
          {memberships.map((m) => {
            const orgName =
              orgMap.get(m.orgId)?.name ?? m.orgSnapshot?.name ?? m.orgId;
            const grantCount = m.permissionOverrides?.grant?.length ?? 0;
            const revokeCount = m.permissionOverrides?.revoke?.length ?? 0;
            return (
              <div
                key={m.id}
                className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] truncate">
                      {orgName}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <Badge tone="accent" size="sm">
                        {m.roleId}
                      </Badge>
                      <Badge
                        tone={m.status === 'active' ? 'success' : 'warning'}
                        size="sm"
                      >
                        {m.status}
                      </Badge>
                      {grantCount > 0 && (
                        <Badge tone="success" size="sm">
                          +{grantCount}
                        </Badge>
                      )}
                      {revokeCount > 0 && (
                        <Badge tone="danger" size="sm">
                          -{revokeCount}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onEdit(m)}
                    >
                      {t('common.edit')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={t('common.delete')}
                      onClick={() => onDelete(m)}
                    >
                      <Trash2
                        className="h-3.5 w-3.5 text-[var(--status-danger)]"
                        aria-hidden="true"
                      />
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export interface UserLinksSectionProps {
  studentLinks: readonly StudentProviderLinkDoc[];
  providerLinks: readonly StudentProviderLinkDoc[];
  onAddLink: () => void;
}

export function UserLinksSection({
  studentLinks,
  providerLinks,
  onAddLink,
}: UserLinksSectionProps) {
  const { t } = useI18nStore();
  const linkUids = useMemo(
    () => [
      ...studentLinks.map((l) => l.providerId),
      ...providerLinks.map((l) => l.studentId),
    ],
    [studentLinks, providerLinks]
  );
  const userNamesMap = useUserNamesMap(linkUids);
  const combined = [
    ...studentLinks.map((l) => ({ dir: 'student' as const, link: l })),
    ...providerLinks.map((l) => ({ dir: 'provider' as const, link: l })),
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          {t('adminUsers.linksTabHint')}
        </p>
        <Button
          size="sm"
          variant="primary"
          leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={onAddLink}
        >
          {t('adminUsers.addProviderLinkBtn')}
        </Button>
      </div>

      {combined.length === 0 ? (
        <EmptyState
          title={t('adminUsers.noLinksTitle')}
          description={t('adminUsers.noLinksDesc')}
        />
      ) : (
        <div className="space-y-2">
          {combined.map(({ dir, link }) => (
            <div
              key={`${dir}_${link.id}`}
              className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">
                  {dir === 'student'
                    ? `${t('adminUsers.asStudentLabel')}: ${link.providerSnapshot?.fullName || resolveUserLabel(link.providerId, userNamesMap, 'Eğitimci')}`
                    : `${t('adminUsers.asProviderLabel')}: ${link.studentSnapshot?.fullName || resolveUserLabel(link.studentId, userNamesMap, 'Öğrenci')}`}
                </span>
                <Badge tone={getLinkAccessStatusTone(link.accessStatus)} size="sm">
                  {link.accessStatus}
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                <Badge tone="neutral" size="sm">
                  {link.providerRole}
                </Badge>
                <Badge tone="info" size="sm">
                  {link.contextType}
                </Badge>
                {link.providerSnapshot?.orgName && (
                  <span>{link.providerSnapshot.orgName}</span>
                )}
                <span>• {link.billingModel}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export interface UserFamilySectionProps {
  familyLinks: readonly FamilyLinkDoc[];
  onAddFamilyLink: () => void;
  onDeleteFamilyLink: (link: FamilyLinkDoc) => void;
}

export function UserFamilySection({
  familyLinks,
  onAddFamilyLink,
  onDeleteFamilyLink,
}: UserFamilySectionProps) {
  const { t } = useI18nStore();
  const familyUids = useMemo(
    () => familyLinks.flatMap((fl) => [fl.parentUserId, fl.studentUserId]),
    [familyLinks]
  );
  const userNamesMap = useUserNamesMap(familyUids);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          {t('adminUsers.familyTabHint')}
        </p>
        <Button
          size="sm"
          variant="primary"
          leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={onAddFamilyLink}
        >
          {t('adminUsers.addFamilyLinkBtn')}
        </Button>
      </div>

      {familyLinks.length === 0 ? (
        <EmptyState
          title={t('adminUsers.noFamilyLinksTitle')}
          description={t('adminUsers.noFamilyLinksDesc')}
        />
      ) : (
        <div className="space-y-2">
          {familyLinks.map((fl) => (
            <div
              key={fl.id}
              className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <div className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">
                    {fl.studentSnapshot?.fullName ||
                      resolveUserLabel(fl.studentUserId, userNamesMap, 'Öğrenci')}
                  </div>
                  <div className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    {resolveUserLabel(fl.parentUserId, userNamesMap, 'Veli')} →{' '}
                    {fl.studentSnapshot?.fullName ||
                      resolveUserLabel(fl.studentUserId, userNamesMap, 'Öğrenci')}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('common.delete')}
                  onClick={() => onDeleteFamilyLink(fl)}
                >
                  <Trash2
                    className="h-3.5 w-3.5 text-[var(--status-danger)]"
                    aria-hidden="true"
                  />
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone="neutral" size="sm">
                  {fl.relationType}
                </Badge>
                <Badge
                  tone={fl.status === 'active' ? 'success' : 'warning'}
                  size="sm"
                >
                  {fl.status}
                </Badge>
                <Badge
                  tone={fl.kvkkConsent?.accepted ? 'success' : 'warning'}
                  size="sm"
                >
                  <ShieldCheck className="h-3 w-3 mr-1" aria-hidden="true" />
                  {fl.kvkkConsent?.accepted
                    ? `${t('adminUsers.kvkkAccepted')} (${
                        fl.kvkkConsent.acceptedAt
                          ? formatDateTr(fl.kvkkConsent.acceptedAt)
                          : ''
                      })`
                    : t('adminUsers.kvkkPending')}
                </Badge>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
