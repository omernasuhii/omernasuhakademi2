// FILE: src/pages/hq/organizations/org-ui-helpers.ts
import type { BadgeTone, SelectOption } from '@/components/ui';
import {
  ORG_STATUSES,
  ORG_TYPES,
  type OrgType,
  SUBSCRIPTION_PLAN_CODES,
} from '@/lib/types/constants';
import type { OrgEnabledModules } from '@/lib/types/domains/identity';
import { toIsoDateKey } from '@/lib/utils/date';

export function getOrgTypeOptions(
  t: (key: string) => string,
  includeAll = false
): SelectOption[] {
  const base: SelectOption[] = [
    { value: ORG_TYPES.INSTITUTION, label: t('hqOrganizations.typeInstitution') },
    {
      value: ORG_TYPES.COACHING_OFFICE,
      label: t('hqOrganizations.typeCoachingOffice'),
    },
    { value: ORG_TYPES.LIBRARY, label: t('hqOrganizations.typeLibrary') },
    { value: ORG_TYPES.BOOKSTORE, label: t('hqOrganizations.typeBookstore') },
    { value: ORG_TYPES.PUBLISHER, label: t('hqOrganizations.typePublisher') },
    { value: ORG_TYPES.HQ, label: t('hqOrganizations.typeHq') },
  ];
  return includeAll
    ? [{ value: 'all', label: t('hqOrganizations.filterAllTypes') }, ...base]
    : base;
}

export function getOrgTypeTone(orgType: string): BadgeTone {
  switch (orgType) {
    case ORG_TYPES.INSTITUTION:
      return 'accent';
    case ORG_TYPES.COACHING_OFFICE:
      return 'info';
    case ORG_TYPES.LIBRARY:
      return 'success';
    case ORG_TYPES.BOOKSTORE:
    case ORG_TYPES.PUBLISHER:
      return 'warning';
    default:
      return 'neutral';
  }
}

export function getOrgStatusOptions(
  t: (key: string) => string,
  includeAll = false
): SelectOption[] {
  const base: SelectOption[] = [
    { value: ORG_STATUSES.ACTIVE, label: t('common.active') },
    { value: ORG_STATUSES.PENDING, label: t('common.pending') },
    { value: ORG_STATUSES.TRIAL, label: t('hqOrganizations.statusTrial') },
    { value: ORG_STATUSES.SUSPENDED, label: t('hqOrganizations.statusSuspended') },
  ];
  return includeAll
    ? [{ value: 'all', label: t('hqOrganizations.filterAllStatuses') }, ...base]
    : base;
}

export function getOrgStatusTone(status: string): BadgeTone {
  switch (status) {
    case ORG_STATUSES.ACTIVE:
      return 'success';
    case ORG_STATUSES.TRIAL:
      return 'info';
    case ORG_STATUSES.PENDING:
      return 'warning';
    case ORG_STATUSES.SUSPENDED:
      return 'danger';
    default:
      return 'neutral';
  }
}

export function getSubscriptionPlanOptions(
  t: (key: string) => string
): SelectOption[] {
  return [
    {
      value: SUBSCRIPTION_PLAN_CODES.INSTITUTION_100,
      label: t('hqOrganizations.planInstitution100'),
    },
    {
      value: SUBSCRIPTION_PLAN_CODES.LIBRARY_PRO,
      label: t('hqOrganizations.planLibraryPro'),
    },
    {
      value: SUBSCRIPTION_PLAN_CODES.STORE_STANDARD,
      label: t('hqOrganizations.planStoreStandard'),
    },
    {
      value: SUBSCRIPTION_PLAN_CODES.TUTOR_25,
      label: t('hqOrganizations.planTutor25'),
    },
    {
      value: SUBSCRIPTION_PLAN_CODES.TUTOR_10,
      label: t('hqOrganizations.planTutor10'),
    },
  ];
}

export function getPlanQuotaDefaults(planCode: string): {
  activeStudentQuota: number;
  productQuota: number;
  seatQuota: number;
  aiQuestionQuota: number;
} {
  switch (planCode) {
    case SUBSCRIPTION_PLAN_CODES.INSTITUTION_100:
      return {
        activeStudentQuota: 100,
        productQuota: 20,
        seatQuota: 0,
        aiQuestionQuota: 2500,
      };
    case SUBSCRIPTION_PLAN_CODES.LIBRARY_PRO:
      return {
        activeStudentQuota: 0,
        productQuota: 10,
        seatQuota: 120,
        aiQuestionQuota: 500,
      };
    case SUBSCRIPTION_PLAN_CODES.STORE_STANDARD:
      return {
        activeStudentQuota: 0,
        productQuota: 500,
        seatQuota: 0,
        aiQuestionQuota: 200,
      };
    case SUBSCRIPTION_PLAN_CODES.TUTOR_25:
      return {
        activeStudentQuota: 25,
        productQuota: 0,
        seatQuota: 0,
        aiQuestionQuota: 500,
      };
    default:
      return {
        activeStudentQuota: 10,
        productQuota: 0,
        seatQuota: 0,
        aiQuestionQuota: 200,
      };
  }
}

export function getSubscriptionStatusOptions(
  t: (key: string) => string
): SelectOption[] {
  return [
    { value: 'active', label: t('common.active') },
    { value: 'past_due', label: t('hqOrganizations.subPastDue') },
    { value: 'cancelled', label: t('hqOrganizations.subCancelled') },
    { value: 'expired', label: t('hqOrganizations.subExpired') },
  ];
}

export function getSubscriptionStatusTone(status: string): BadgeTone {
  switch (status) {
    case 'active':
      return 'success';
    case 'past_due':
      return 'warning';
    case 'cancelled':
    case 'expired':
      return 'danger';
    default:
      return 'neutral';
  }
}

export interface ModuleFlagMeta {
  key: string;
  labelKey: string;
}

export const ORG_MODULE_FLAGS: readonly ModuleFlagMeta[] = [
  { key: 'coaching', labelKey: 'hqOrganizations.modCoaching' },
  { key: 'privateTutoring', labelKey: 'hqOrganizations.modPrivateTutoring' },
  { key: 'onlineCourses', labelKey: 'hqOrganizations.modOnlineCourses' },
  { key: 'events', labelKey: 'hqOrganizations.modEvents' },
  { key: 'librarySeats', labelKey: 'hqOrganizations.modLibrarySeats' },
  { key: 'aiSolver', labelKey: 'hqOrganizations.modAiSolver' },
  { key: 'community', labelKey: 'hqOrganizations.modCommunity' },
  { key: 'store', labelKey: 'hqOrganizations.modStore' },
  { key: 'turnstile', labelKey: 'hqOrganizations.modTurnstile' },
];

export function defaultEnabledModulesForType(
  orgType: OrgType
): OrgEnabledModules {
  return {
    coaching:
      orgType === ORG_TYPES.INSTITUTION ||
      orgType === ORG_TYPES.COACHING_OFFICE,
    privateTutoring: orgType === ORG_TYPES.INSTITUTION,
    onlineCourses:
      orgType === ORG_TYPES.INSTITUTION || orgType === ORG_TYPES.PUBLISHER,
    events: orgType === ORG_TYPES.INSTITUTION || orgType === ORG_TYPES.LIBRARY,
    librarySeats: orgType === ORG_TYPES.LIBRARY,
    aiSolver:
      orgType === ORG_TYPES.INSTITUTION ||
      orgType === ORG_TYPES.COACHING_OFFICE,
    community: true,
    store: orgType === ORG_TYPES.BOOKSTORE || orgType === ORG_TYPES.PUBLISHER,
    turnstile:
      orgType === ORG_TYPES.INSTITUTION || orgType === ORG_TYPES.LIBRARY,
  };
}

export function defaultQuotaWindowDates(): {
  startsAt: string;
  endsAt: string;
} {
  const start = new Date();
  const end = new Date(start.getTime() + 30 * 24 * 60 * 60 * 1000);
  return {
    startsAt: toIsoDateKey(start),
    endsAt: toIsoDateKey(end),
  };
}
