// FILE: src/pages/hq/organizations/OrgDetailDrawer.tsx
import { useCallback, useEffect, useState } from 'react';
import { CreditCard, Plus, ShieldCheck, Users } from 'lucide-react';
import {
  Badge,
  Button,
  DataStateBoundary,
  Drawer,
  EmptyState,
  Tabs,
} from '@/components/ui';
import {
  AppError,
  organizationsHqService,
  usersAdminService,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { SubscriptionDoc } from '@/lib/types/domains/commerce';
import type { MembershipDoc, OrganizationDoc } from '@/lib/types/domains/identity';
import { formatDateTr } from '@/lib/utils/date';
import {
  formatOrgTypeLabel,
  formatPlanCodeLabel,
  formatRoleLabel,
  formatStatusLabel,
} from '@/lib/utils/display-labels';
import { OrgSubscriptionModal } from './OrgSubscriptionModal';
import {
  getOrgStatusTone,
  getOrgTypeTone,
  getSubscriptionStatusTone,
  ORG_MODULE_FLAGS,
} from './org-ui-helpers';

type OrgDrawerTab = 'summary' | 'memberships' | 'subscriptions';

export interface OrgDetailDrawerProps {
  organization: OrganizationDoc | null;
  onClose: () => void;
  onOrgUpdated: () => Promise<void>;
}

export function OrgDetailDrawer({
  organization,
  onClose,
  onOrgUpdated,
}: OrgDetailDrawerProps) {
  const { t } = useI18nStore();
  const [activeTab, setActiveTab] = useState<OrgDrawerTab>('summary');
  const [memberships, setMemberships] = useState<MembershipDoc[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionDoc[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [subModalOpen, setSubModalOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<SubscriptionDoc | null>(null);

  const loadDetails = useCallback(
    async (orgId: string) => {
      setLoading(true);
      setError(null);
      try {
        const [memPage, subs] = await Promise.all([
          usersAdminService.listMembershipsByOrg(orgId, 'all', null, 50),
          organizationsHqService.listOrgSubscriptions(orgId),
        ]);
        setMemberships(memPage.items);
        setSubscriptions(subs);
      } catch (err) {
        setError(
          err instanceof AppError ? err.message : t('errors.unknown_error')
        );
      } finally {
        setLoading(false);
      }
    },
    [t]
  );

  useEffect(() => {
    if (!organization) return;
    setActiveTab('summary');
    void loadDetails(organization.id);
  }, [organization, loadDetails]);

  return (
    <>
      <Drawer
        open={Boolean(organization)}
        onClose={onClose}
        widthClassName="max-w-2xl"
        title={organization?.name ?? ''}
        description={
          organization
            ? `${organization.slug} • ${organization.city}${
                organization.district ? ` / ${organization.district}` : ''
              }`
            : ''
        }
      >
        {organization && (
          <div className="space-y-4">
            <Tabs<OrgDrawerTab>
              activeKey={activeTab}
              onChange={setActiveTab}
              items={[
                { key: 'summary', label: t('hqOrganizations.drawerTabSummary') },
                {
                  key: 'memberships',
                  label: t('hqOrganizations.drawerTabMembers'),
                  icon: <Users className="h-3.5 w-3.5" aria-hidden="true" />,
                  badgeCount: memberships.length,
                },
                {
                  key: 'subscriptions',
                  label: t('hqOrganizations.drawerTabSubscriptions'),
                  icon: <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />,
                  badgeCount: subscriptions.length,
                },
              ]}
            />

            {activeTab === 'summary' && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  <Badge tone={getOrgTypeTone(organization.orgType)} size="sm">
                    {formatOrgTypeLabel(organization.orgType)}
                  </Badge>
                  <Badge tone={getOrgStatusTone(organization.status)} size="sm">
                    {formatStatusLabel(organization.status)}
                  </Badge>
                  {organization.antiPoachingEnabled && (
                    <Badge tone="info" size="sm">
                      <ShieldCheck className="h-3 w-3 mr-1" aria-hidden="true" />
                      {t('hqOrganizations.antiPoachingShort')}
                    </Badge>
                  )}
                  {organization.isDiscoverable && (
                    <Badge tone="success" size="sm">
                      {t('hqOrganizations.discoverableBadge')}
                    </Badge>
                  )}
                </div>

                <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-2">
                  <div className="text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]">
                    {t('hqOrganizations.activeLicenseSummary')}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[length:var(--text-xs)]">
                    <div>
                      <div className="text-[var(--text-muted)]">
                        {t('hqOrganizations.fieldPlanCodeLabel')}
                      </div>
                      <div className="font-semibold text-[var(--text-primary)]">
                        {organization.license?.planId
                          ? formatPlanCodeLabel(organization.license.planId)
                          : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--text-muted)]">
                        {t('hqOrganizations.fieldStudentQuotaLabel')}
                      </div>
                      <div className="font-semibold text-[var(--text-primary)]">
                        {organization.license?.activeStudentCount ?? 0} /{' '}
                        {organization.license?.maxStudents ?? 0}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--text-muted)]">
                        {t('hqOrganizations.fieldSeatQuotaLabel')}
                      </div>
                      <div className="font-semibold text-[var(--text-primary)]">
                        {organization.license?.maxSeats ?? 0}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--text-muted)]">
                        {t('hqOrganizations.fieldProductQuotaLabel')}
                      </div>
                      <div className="font-semibold text-[var(--text-primary)]">
                        {organization.license?.maxProducts ?? 0}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]">
                    {t('hqOrganizations.enabledModulesTitle')}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {ORG_MODULE_FLAGS.map((mod) => {
                      const active = Boolean(organization.enabledModules[mod.key]);
                      return (
                        <Badge
                          key={mod.key}
                          tone={active ? 'success' : 'neutral'}
                          size="sm"
                        >
                          {t(mod.labelKey)}
                        </Badge>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {activeTab !== 'summary' && (
              <DataStateBoundary
                loading={loading}
                error={error}
                isEmpty={false}
                onRetry={() => void loadDetails(organization.id)}
              >
                {activeTab === 'memberships' && (
                  <div className="space-y-2">
                    {memberships.length === 0 ? (
                      <EmptyState
                        title={t('hqOrganizations.emptyMembersTitle')}
                        description={t('hqOrganizations.emptyMembersDesc')}
                      />
                    ) : (
                      memberships.map((m) => (
                        <div
                          key={m.id}
                          className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">
                              {m.userSnapshot?.fullName || 'Kurum Üyesi'}
                            </div>
                            <div className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate">
                              {m.userSnapshot?.email || '—'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <Badge tone="accent" size="sm">
                              {formatRoleLabel(m.roleId)}
                            </Badge>
                            <Badge
                              tone={m.status === 'active' ? 'success' : 'warning'}
                              size="sm"
                            >
                              {formatStatusLabel(m.status)}
                            </Badge>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {activeTab === 'subscriptions' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                        {t('hqOrganizations.subNoPhysicalDeleteNote')}
                      </span>
                      <Button
                        size="sm"
                        variant="primary"
                        leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                        onClick={() => {
                          setEditingSub(null);
                          setSubModalOpen(true);
                        }}
                      >
                        {t('hqOrganizations.createSubBtn')}
                      </Button>
                    </div>

                    {subscriptions.length === 0 ? (
                      <EmptyState
                        title={t('hqOrganizations.emptySubsTitle')}
                        description={t('hqOrganizations.emptySubsDesc')}
                      />
                    ) : (
                      <div className="space-y-2">
                        {subscriptions.map((sub) => (
                          <div
                            key={sub.id}
                            className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-start justify-between gap-2"
                          >
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                                  {formatPlanCodeLabel(sub.planCode)}
                                </span>
                                <Badge
                                  tone={getSubscriptionStatusTone(sub.status)}
                                  size="sm"
                                >
                                  {formatStatusLabel(sub.status)}
                                </Badge>
                              </div>
                              <div className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                                {t('hqOrganizations.fieldStudentQuotaLabel')}:{' '}
                                {sub.activeStudentQuota} •{' '}
                                {t('hqOrganizations.fieldSeatQuotaLabel')}:{' '}
                                {sub.seatQuota} •{' '}
                                {t('hqOrganizations.fieldProductQuotaLabel')}:{' '}
                                {sub.productQuota}
                              </div>
                              <div className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                                {sub.startsAt?.toDate
                                  ? formatDateTr(sub.startsAt.toDate())
                                  : '—'}{' '}
                                →{' '}
                                {sub.endsAt?.toDate
                                  ? formatDateTr(sub.endsAt.toDate())
                                  : '—'}
                              </div>
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setEditingSub(sub);
                                setSubModalOpen(true);
                              }}
                            >
                              {t('common.edit')}
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </DataStateBoundary>
            )}
          </div>
        )}
      </Drawer>

      {organization && (
        <OrgSubscriptionModal
          open={subModalOpen}
          onClose={() => setSubModalOpen(false)}
          orgId={organization.id}
          subscription={editingSub}
          onSaved={async () => {
            await loadDetails(organization.id);
            await onOrgUpdated();
          }}
        />
      )}
    </>
  );
}
