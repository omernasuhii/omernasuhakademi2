// FILE: src/pages/admin/users/users-ui-helpers.ts
import type { BadgeTone, SelectOption } from '@/components/ui';
import {
  BILLING_MODELS,
  CONTEXT_TYPES,
  DELIVERY_MODES,
  FAMILY_LINK_STATUSES,
  FAMILY_RELATION_TYPES,
  LINK_ACCESS_STATUSES,
  MEMBERSHIP_STATUSES,
  PROVIDER_ROLES,
  ROLE_IDS,
  USER_STATUSES,
} from '@/lib/types/constants';

export function getUserStatusOptions(
  t: (key: string) => string,
  includeAll = false
): SelectOption[] {
  const base: SelectOption[] = [
    { value: USER_STATUSES.ACTIVE, label: t('common.active') },
    {
      value: USER_STATUSES.PENDING_APPROVAL,
      label: t('adminUsers.statusPendingApproval'),
    },
    { value: USER_STATUSES.SUSPENDED, label: t('adminUsers.statusSuspended') },
  ];
  return includeAll
    ? [{ value: 'all', label: t('adminUsers.filterAllStatuses') }, ...base]
    : base;
}

export function getUserStatusTone(status: string): BadgeTone {
  switch (status) {
    case USER_STATUSES.ACTIVE:
      return 'success';
    case USER_STATUSES.PENDING_APPROVAL:
      return 'warning';
    case USER_STATUSES.SUSPENDED:
      return 'danger';
    default:
      return 'neutral';
  }
}

export function getRoleOptions(t: (key: string) => string): SelectOption[] {
  return [
    { value: ROLE_IDS.STUDENT, label: t('adminUsers.roleStudent') },
    { value: ROLE_IDS.COACH, label: t('adminUsers.roleCoach') },
    { value: ROLE_IDS.PRIVATE_TUTOR, label: t('adminUsers.rolePrivateTutor') },
    { value: ROLE_IDS.PARENT, label: t('adminUsers.roleParent') },
    {
      value: ROLE_IDS.INSTITUTION_ADMIN,
      label: t('adminUsers.roleInstitutionAdmin'),
    },
    { value: ROLE_IDS.LIBRARY_ADMIN, label: t('adminUsers.roleLibraryAdmin') },
    { value: ROLE_IDS.STORE_ADMIN, label: t('adminUsers.roleStoreAdmin') },
    { value: ROLE_IDS.PUBLISHER, label: t('adminUsers.rolePublisher') },
    {
      value: ROLE_IDS.TURNSTILE_DESK,
      label: t('adminUsers.roleTurnstileDesk'),
    },
    { value: ROLE_IDS.HQ_ADMIN, label: t('adminUsers.roleHqAdmin') },
  ];
}

export function getMembershipStatusOptions(
  t: (key: string) => string
): SelectOption[] {
  return [
    { value: MEMBERSHIP_STATUSES.ACTIVE, label: t('common.active') },
    { value: MEMBERSHIP_STATUSES.INVITED, label: t('adminUsers.memberInvited') },
    {
      value: MEMBERSHIP_STATUSES.SUSPENDED,
      label: t('adminUsers.statusSuspended'),
    },
    { value: MEMBERSHIP_STATUSES.EXPIRED, label: t('adminUsers.memberExpired') },
  ];
}

export function getProviderRoleOptions(
  t: (key: string) => string,
  includeAll = false
): SelectOption[] {
  const base: SelectOption[] = [
    { value: PROVIDER_ROLES.COACH, label: t('adminUsers.roleCoach') },
    {
      value: PROVIDER_ROLES.PRIVATE_TUTOR,
      label: t('adminUsers.rolePrivateTutor'),
    },
  ];
  return includeAll
    ? [{ value: 'all', label: t('adminUsers.filterAllProviderRoles') }, ...base]
    : base;
}

export function getContextTypeOptions(
  t: (key: string) => string,
  includeAll = false
): SelectOption[] {
  const base: SelectOption[] = [
    {
      value: CONTEXT_TYPES.ORGANIZATION,
      label: t('adminUsers.contextOrganization'),
    },
    {
      value: CONTEXT_TYPES.INDEPENDENT,
      label: t('adminUsers.contextIndependent'),
    },
  ];
  return includeAll
    ? [{ value: 'all', label: t('adminUsers.filterAllContexts') }, ...base]
    : base;
}

export function getLinkAccessStatusOptions(
  t: (key: string) => string,
  includeAll = false
): SelectOption[] {
  const base: SelectOption[] = [
    { value: LINK_ACCESS_STATUSES.ACTIVE, label: t('common.active') },
    {
      value: LINK_ACCESS_STATUSES.PENDING_APPROVAL,
      label: t('adminUsers.statusPendingApproval'),
    },
    {
      value: LINK_ACCESS_STATUSES.GRACE_PERIOD,
      label: t('adminUsers.linkGracePeriod'),
    },
    {
      value: LINK_ACCESS_STATUSES.FROZEN_LOCKED,
      label: t('adminUsers.linkFrozenLocked'),
    },
    {
      value: LINK_ACCESS_STATUSES.ENDED_BY_STUDENT,
      label: t('adminUsers.linkEndedStudent'),
    },
    {
      value: LINK_ACCESS_STATUSES.ENDED_BY_PROVIDER,
      label: t('adminUsers.linkEndedProvider'),
    },
    { value: LINK_ACCESS_STATUSES.REJECTED, label: t('adminUsers.linkRejected') },
  ];
  return includeAll
    ? [{ value: 'all', label: t('adminUsers.filterAllStatuses') }, ...base]
    : base;
}

export function getLinkAccessStatusTone(status: string): BadgeTone {
  switch (status) {
    case LINK_ACCESS_STATUSES.ACTIVE:
      return 'success';
    case LINK_ACCESS_STATUSES.GRACE_PERIOD:
    case LINK_ACCESS_STATUSES.PENDING_APPROVAL:
      return 'warning';
    case LINK_ACCESS_STATUSES.FROZEN_LOCKED:
    case LINK_ACCESS_STATUSES.REJECTED:
      return 'danger';
    default:
      return 'neutral';
  }
}

export function getBillingModelOptions(
  t: (key: string) => string
): SelectOption[] {
  return [
    {
      value: BILLING_MODELS.ORG_SEAT_LICENSE,
      label: t('adminUsers.billingOrgSeat'),
    },
    {
      value: BILLING_MODELS.PREPAID_28D_PER_STUDENT,
      label: t('adminUsers.billingPrepaid28d'),
    },
    {
      value: BILLING_MODELS.PROVIDER_QUOTA_SLOT,
      label: t('adminUsers.billingProviderQuota'),
    },
  ];
}

export function getFamilyRelationOptions(
  t: (key: string) => string
): SelectOption[] {
  return [
    { value: FAMILY_RELATION_TYPES.MOTHER, label: t('adminUsers.relMother') },
    { value: FAMILY_RELATION_TYPES.FATHER, label: t('adminUsers.relFather') },
    {
      value: FAMILY_RELATION_TYPES.GUARDIAN,
      label: t('adminUsers.relGuardian'),
    },
  ];
}

export function getFamilyLinkStatusOptions(
  t: (key: string) => string
): SelectOption[] {
  return [
    { value: FAMILY_LINK_STATUSES.ACTIVE, label: t('common.active') },
    { value: FAMILY_LINK_STATUSES.PENDING, label: t('common.pending') },
    { value: FAMILY_LINK_STATUSES.REVOKED, label: t('adminUsers.statusRevoked') },
  ];
}

export function getDeliveryModeOptions(
  t: (key: string) => string
): Array<{ value: 'in_person' | 'online'; label: string }> {
  return [
    { value: DELIVERY_MODES.IN_PERSON, label: t('adminUsers.deliveryInPerson') },
    { value: DELIVERY_MODES.ONLINE, label: t('adminUsers.deliveryOnline') },
  ];
}
