// FILE: src/lib/services/organizations-hq.service.ts
import {
  collection,
  doc,
  type DocumentData,
  getCountFromServer,
  query,
  type QueryDocumentSnapshot,
  serverTimestamp,
  Timestamp,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import {
  ORG_TYPES,
  ROLE_IDS,
  SUBSCRIBER_TYPES,
  SUBSCRIPTION_BILLING_TYPES,
  type OrgStatus,
  type OrgType,
  type RoleId,
  type SubscriptionPlanCode,
} from '@/lib/types/constants';
import type { SubscriptionDoc } from '@/lib/types/domains/commerce';
import type {
  OrganizationDoc,
  OrgBranding,
  OrgContact,
  OrgEnabledModules,
  OrgFinancialConfig,
  OrgLicense,
} from '@/lib/types/domains/identity';
import type { ISODateString, PaginatedResult } from '@/lib/types/primitives';
import { buildMembershipId } from '@/lib/utils/ids';
import { computeChangesDiff } from '@/lib/utils/service-guards';
import { auditService } from './audit.service';
import { AppError } from './error.service';
import {
  firestoreService,
  getActiveActorContext,
  type WhereClause,
} from './firestore.service';

export interface OrganizationsHqMetrics {
  activeOrgsCount: number;
  pendingOrgApprovalsCount: number;
  expiringContracts30d: number;
  activeOrgsByType: Record<string, number>;
}

export interface ListOrganizationsFilters {
  orgType?: OrgType | 'all';
  status?: OrgStatus | 'all';
  city?: string;
  isDiscoverable?: boolean | 'all';
  search?: string;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface OrgQuotaSubscriptionInput {
  id?: string;
  planCode: SubscriptionPlanCode | string;
  status: 'active' | 'past_due' | 'cancelled' | 'expired';
  activeStudentQuota: number;
  productQuota: number;
  seatQuota: number;
  aiQuestionQuota: number;
  autoRenew: boolean;
  startsAt: ISODateString;
  endsAt: ISODateString;
}

export interface CreateOrganizationInput {
  slug: string;
  name: string;
  orgType: OrgType;
  status: OrgStatus;
  ownerUserId: string;
  parentOrgId?: string | null;
  city: string;
  district?: string | null;
  geoLat?: number | null;
  geoLng?: number | null;
  isDiscoverable: boolean;
  shipsNationwide: boolean;
  antiPoachingEnabled: boolean;
  branding: OrgBranding;
  contact: OrgContact;
  enabledModules: OrgEnabledModules;
  financialConfig: OrgFinancialConfig;
  initialSubscription?: OrgQuotaSubscriptionInput | null;
}

export type UpdateOrganizationPatch = Partial<
  Omit<CreateOrganizationInput, 'initialSubscription'>
>;

function mapOrgTypeToOwnerRole(orgType: OrgType): RoleId {
  switch (orgType) {
    case ORG_TYPES.INSTITUTION:
      return ROLE_IDS.INSTITUTION_ADMIN;
    case ORG_TYPES.LIBRARY:
      return ROLE_IDS.LIBRARY_ADMIN;
    case ORG_TYPES.BOOKSTORE:
      return ROLE_IDS.STORE_ADMIN;
    case ORG_TYPES.PUBLISHER:
      return ROLE_IDS.PUBLISHER;
    case ORG_TYPES.HQ:
      return ROLE_IDS.HQ_ADMIN;
    case ORG_TYPES.COACHING_OFFICE:
      return ROLE_IDS.COACH;
    default:
      return ROLE_IDS.INSTITUTION_ADMIN;
  }
}

export function slugifyOrgName(name: string): string {
  const trMap: Record<string, string> = {
    ç: 'c',
    Ç: 'c',
    ğ: 'g',
    Ğ: 'g',
    ı: 'i',
    İ: 'i',
    ö: 'o',
    Ö: 'o',
    ş: 's',
    Ş: 's',
    ü: 'u',
    Ü: 'u',
  };
  return name
    .trim()
    .split('')
    .map((ch) => trMap[ch] ?? ch)
    .join('')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function buildLicenseFromQuota(
  quota: OrgQuotaSubscriptionInput,
  currentActiveStudentCount = 0
): OrgLicense {
  return {
    planId: quota.planCode,
    maxStudents: Number(quota.activeStudentQuota) || 0,
    activeStudentCount: currentActiveStudentCount,
    maxProducts: Number(quota.productQuota) || 0,
    maxSeats: Number(quota.seatQuota) || 0,
    aiMonthlyQuota: Number(quota.aiQuestionQuota) || 0,
    expiresAt: quota.endsAt,
  };
}

export const organizationsHqService = {
  async getOrganizationsHqMetrics(): Promise<OrganizationsHqMetrics> {
    const in30Days = Timestamp.fromDate(
      new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
    );

    const [pendingSnap, expiringSnap, activeOrgsPage] = await Promise.all([
      getCountFromServer(
        query(
          collection(db, 'organizations'),
          where('status', '==', 'pending'),
          where('isDeleted', '==', false)
        )
      ),
      getCountFromServer(
        query(
          collection(db, 'subscriptions'),
          where('subscriberType', '==', SUBSCRIBER_TYPES.ORGANIZATION),
          where('status', '==', 'active'),
          where('endsAt', '<=', in30Days)
        )
      ),
      firestoreService.getPaginated('organizations', {
        where: [{ field: 'status', op: '==', value: 'active' }],
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: 100,
      }),
    ]);

    const activeOrgsByType: Record<string, number> = {};
    for (const org of activeOrgsPage.items) {
      activeOrgsByType[org.orgType] = (activeOrgsByType[org.orgType] ?? 0) + 1;
    }

    return {
      activeOrgsCount: activeOrgsPage.items.length,
      pendingOrgApprovalsCount: pendingSnap.data().count,
      expiringContracts30d: expiringSnap.data().count,
      activeOrgsByType,
    };
  },

  async listOrganizationsPaginated(
    filters: ListOrganizationsFilters = {}
  ): Promise<
    PaginatedResult<OrganizationDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const whereClauses: WhereClause[] = [];

    if (
      filters.orgType &&
      filters.orgType !== 'all' &&
      filters.status &&
      filters.status !== 'all'
    ) {
      whereClauses.push({ field: 'orgType', op: '==', value: filters.orgType });
      whereClauses.push({ field: 'status', op: '==', value: filters.status });
    } else if (filters.status && filters.status !== 'all') {
      whereClauses.push({ field: 'status', op: '==', value: filters.status });
    }

    const res = await firestoreService.getPaginated('organizations', {
      where: whereClauses,
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      cursor: filters.cursor ?? null,
      limit: filters.limit ?? 25,
    });

    const trimmedCity = filters.city?.trim().toLowerCase() ?? '';
    const search = filters.search?.trim().toLowerCase() ?? '';

    const filtered = res.items.filter((org) => {
      if (
        filters.orgType &&
        filters.orgType !== 'all' &&
        org.orgType !== filters.orgType
      ) {
        return false;
      }
      if (
        filters.status &&
        filters.status !== 'all' &&
        org.status !== filters.status
      ) {
        return false;
      }
      if (trimmedCity && org.city.toLowerCase() !== trimmedCity) {
        return false;
      }
      if (
        filters.isDiscoverable !== undefined &&
        filters.isDiscoverable !== 'all' &&
        org.isDiscoverable !== filters.isDiscoverable
      ) {
        return false;
      }
      if (search) {
        const hay = `${org.name} ${org.slug} ${org.city}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    return { ...res, items: filtered };
  },

  async checkOrgSlugUnique(
    slug: string,
    excludeId?: string
  ): Promise<{ available: boolean; conflictingOrg: OrganizationDoc | null }> {
    const cleanSlug = slug.trim().toLowerCase();
    if (!cleanSlug) {
      return { available: false, conflictingOrg: null };
    }
    const res = await firestoreService.getPaginated('organizations', {
      where: [{ field: 'slug', op: '==', value: cleanSlug }],
      limit: 5,
    });
    const conflict = res.items.find((o) => o.id !== excludeId) ?? null;
    return { available: conflict === null, conflictingOrg: conflict };
  },

  async createOrganization(input: CreateOrganizationInput): Promise<string> {
    const actor = getActiveActorContext();
    const cleanSlug = slugifyOrgName(input.slug || input.name);
    if (!cleanSlug || cleanSlug.length < 3) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Kurum slug değeri en az 3 karakter olmalıdır.'
      );
    }
    if (!input.name.trim() || !input.ownerUserId.trim()) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Kurum adı ve sahip kullanıcı ID’si zorunludur.'
      );
    }

    const uniqueness = await this.checkOrgSlugUnique(cleanSlug);
    if (!uniqueness.available) {
      throw new AppError(
        'ALREADY_EXISTS',
        `Bu slug (${cleanSlug}) başka bir aktif kurumda kayıtlı.`
      );
    }

    const ownerUser = await firestoreService.getById(
      'users',
      input.ownerUserId.trim()
    );
    if (!ownerUser) {
      throw new AppError('NOT_FOUND', 'Kurum sahibi kullanıcı bulunamadı.');
    }

    const orgRef = doc(collection(db, 'organizations'));
    const orgId = orgRef.id;
    const ownerRole = mapOrgTypeToOwnerRole(input.orgType);
    const membershipId = buildMembershipId(orgId, ownerUser.uid);

    const license: OrgLicense = input.initialSubscription
      ? buildLicenseFromQuota(input.initialSubscription, 0)
      : { activeStudentCount: 0 };

    const { batch, commit } = firestoreService.createWriteBatch();

    const orgPayload = {
      id: orgId,
      slug: cleanSlug,
      name: input.name.trim(),
      orgType: input.orgType,
      status: input.status,
      ownerUserId: ownerUser.uid,
      parentOrgId: input.parentOrgId?.trim() || null,
      city: input.city.trim() || 'Aksaray',
      district: input.district?.trim() || null,
      geoLat: input.geoLat ?? null,
      geoLng: input.geoLng ?? null,
      isDiscoverable: Boolean(input.isDiscoverable),
      shipsNationwide: Boolean(input.shipsNationwide),
      antiPoachingEnabled: Boolean(input.antiPoachingEnabled),
      branding: input.branding,
      contact: input.contact,
      enabledModules: input.enabledModules,
      license,
      financialConfig: input.financialConfig,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
    };

    batch.set(orgRef, orgPayload);

    batch.set(doc(db, 'memberships', membershipId), {
      id: membershipId,
      orgId,
      orgType: input.orgType,
      userId: ownerUser.uid,
      roleId: ownerRole,
      secondaryRoleIds: [],
      branchId: null,
      classId: null,
      permissionOverrides: { grant: [], revoke: [] },
      status: 'active',
      isDemo: Boolean(ownerUser.isDemo),
      expiresAt: null,
      userSnapshot: {
        uid: ownerUser.uid,
        firstName: ownerUser.firstName,
        lastName: ownerUser.lastName,
        fullName: `${ownerUser.firstName} ${ownerUser.lastName}`.trim(),
        email: ownerUser.email,
        phone: ownerUser.phone ?? null,
        avatarUrl: ownerUser.avatarUrl ?? null,
        city: ownerUser.city,
      },
      orgSnapshot: {
        id: orgId,
        name: input.name.trim(),
        slug: cleanSlug,
        orgType: input.orgType,
        logoUrl: input.branding.logoUrl ?? null,
        city: input.city.trim() || 'Aksaray',
      },
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
    });

    if (input.initialSubscription) {
      const subRef = doc(collection(db, 'subscriptions'));
      batch.set(subRef, {
        id: subRef.id,
        subscriberType: SUBSCRIBER_TYPES.ORGANIZATION,
        billingType: SUBSCRIPTION_BILLING_TYPES.MONTHLY_QUOTA,
        userId: null,
        orgId,
        planCode: input.initialSubscription.planCode,
        status: input.initialSubscription.status,
        activeStudentQuota: Number(input.initialSubscription.activeStudentQuota) || 0,
        productQuota: Number(input.initialSubscription.productQuota) || 0,
        seatQuota: Number(input.initialSubscription.seatQuota) || 0,
        aiQuestionQuota: Number(input.initialSubscription.aiQuestionQuota) || 0,
        aiQuestionUsed: 0,
        autoRenew: Boolean(input.initialSubscription.autoRenew),
        startsAt: Timestamp.fromDate(new Date(input.initialSubscription.startsAt)),
        endsAt: Timestamp.fromDate(new Date(input.initialSubscription.endsAt)),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await commit('organizationsHqService.createOrganization');

    await auditService.record({
      orgId,
      performedBy: actor?.uid ?? null,
      actionType: 'create',
      targetCollection: 'organizations',
      targetDocId: orgId,
      changesDiff: computeChangesDiff(null, orgPayload as Record<string, unknown>),
    });

    return orgId;
  },

  async updateOrganization(
    orgId: string,
    patch: UpdateOrganizationPatch
  ): Promise<void> {
    const existing = await firestoreService.getById('organizations', orgId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Güncellenecek kurum bulunamadı.');
    }

    const nextSlug =
      patch.slug !== undefined ? slugifyOrgName(patch.slug) : existing.slug;
    if (nextSlug !== existing.slug) {
      const uniqueness = await this.checkOrgSlugUnique(nextSlug, orgId);
      if (!uniqueness.available) {
        throw new AppError(
          'ALREADY_EXISTS',
          `Bu slug (${nextSlug}) başka bir aktif kurumda kayıtlı.`
        );
      }
    }

    await firestoreService.update('organizations', orgId, {
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      ...(patch.slug !== undefined ? { slug: nextSlug } : {}),
      ...(patch.orgType !== undefined ? { orgType: patch.orgType } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.parentOrgId !== undefined
        ? { parentOrgId: patch.parentOrgId?.trim() || null }
        : {}),
      ...(patch.city !== undefined ? { city: patch.city.trim() } : {}),
      ...(patch.district !== undefined
        ? { district: patch.district?.trim() || null }
        : {}),
      ...(patch.geoLat !== undefined ? { geoLat: patch.geoLat } : {}),
      ...(patch.geoLng !== undefined ? { geoLng: patch.geoLng } : {}),
      ...(patch.isDiscoverable !== undefined
        ? { isDiscoverable: patch.isDiscoverable }
        : {}),
      ...(patch.shipsNationwide !== undefined
        ? { shipsNationwide: patch.shipsNationwide }
        : {}),
      ...(patch.antiPoachingEnabled !== undefined
        ? { antiPoachingEnabled: patch.antiPoachingEnabled }
        : {}),
      ...(patch.branding !== undefined ? { branding: patch.branding } : {}),
      ...(patch.contact !== undefined ? { contact: patch.contact } : {}),
      ...(patch.enabledModules !== undefined
        ? { enabledModules: patch.enabledModules }
        : {}),
      ...(patch.financialConfig !== undefined
        ? { financialConfig: patch.financialConfig }
        : {}),
    });
  },

  async softDeleteOrganization(orgId: string): Promise<void> {
    await firestoreService.softDelete('organizations', orgId);
  },

  async restoreOrganization(orgId: string): Promise<void> {
    await firestoreService.restore('organizations', orgId);
  },

  async listOrgSubscriptions(orgId: string): Promise<SubscriptionDoc[]> {
    const res = await firestoreService.getPaginated('subscriptions', {
      where: [{ field: 'orgId', op: '==', value: orgId }],
      orderBy: [{ field: 'endsAt', direction: 'desc' }],
      limit: 25,
    });
    return res.items;
  },

  async upsertOrgQuotaSubscription(
    orgId: string,
    input: OrgQuotaSubscriptionInput
  ): Promise<string> {
    const actor = getActiveActorContext();
    const org = await firestoreService.getById('organizations', orgId);
    if (!org) {
      throw new AppError('NOT_FOUND', 'Kurum bulunamadı.');
    }

    const subRef = input.id
      ? doc(db, 'subscriptions', input.id)
      : doc(collection(db, 'subscriptions'));
    const existingSub = input.id
      ? await firestoreService.getById('subscriptions', input.id)
      : null;

    const { batch, commit } = firestoreService.createWriteBatch();

    const subPayload = {
      id: subRef.id,
      subscriberType: SUBSCRIBER_TYPES.ORGANIZATION,
      billingType: SUBSCRIPTION_BILLING_TYPES.MONTHLY_QUOTA,
      userId: null,
      orgId,
      planCode: input.planCode,
      status: input.status,
      activeStudentQuota: Number(input.activeStudentQuota) || 0,
      productQuota: Number(input.productQuota) || 0,
      seatQuota: Number(input.seatQuota) || 0,
      aiQuestionQuota: Number(input.aiQuestionQuota) || 0,
      aiQuestionUsed: existingSub?.aiQuestionUsed ?? 0,
      autoRenew: Boolean(input.autoRenew),
      startsAt: Timestamp.fromDate(new Date(input.startsAt)),
      endsAt: Timestamp.fromDate(new Date(input.endsAt)),
      createdAt: existingSub?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(subRef, subPayload, { merge: true });

    const nextLicense = buildLicenseFromQuota(
      input,
      org.license?.activeStudentCount ?? 0
    );
    batch.update(doc(db, 'organizations', orgId), {
      license: nextLicense,
      updatedAt: serverTimestamp(),
    });

    await commit('organizationsHqService.upsertOrgQuotaSubscription');

    await auditService.record({
      orgId,
      performedBy: actor?.uid ?? null,
      actionType: input.id ? 'update' : 'create',
      targetCollection: 'subscriptions',
      targetDocId: subRef.id,
      changesDiff: computeChangesDiff(
        existingSub as Record<string, unknown> | null,
        subPayload as Record<string, unknown>
      ),
    });

    return subRef.id;
  },
};
