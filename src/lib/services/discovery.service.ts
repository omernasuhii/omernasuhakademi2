// FILE: src/lib/services/discovery.service.ts
import {
  collection,
  limit as firestoreLimit,
  onSnapshot,
  orderBy,
  query,
  type DocumentData,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import {
  LINK_ACCESS_STATUSES,
  ORG_STATUSES,
  type DeliveryMode,
  type LinkAccessStatus,
  type OrgType,
  type ProviderRole,
} from '@/lib/types/constants';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
} from '@/lib/types/domains/academic';
import type {
  ConversationDoc,
  ConversationMessageDoc,
  ProviderScheduleDoc,
  ServiceDoc,
} from '@/lib/types/domains/engagement';
import type {
  OrganizationDoc,
  ProviderProfileDoc,
  StudentProviderLinkDoc,
  UserDoc,
} from '@/lib/types/domains/identity';
import type { PaginatedResult } from '@/lib/types/primitives';
import {
  enrichLinksWithRealProviderNames,
  isGenericProviderLabel,
  resolveBestProviderDisplayName,
} from '@/lib/utils/provider-display-name';
import { firestoreService, type WhereClause } from './firestore.service';
import { callGetPublicProviderDisplayBatch } from './functions-client.service';

export interface StudentDiscoveryContext {
  student: UserDoc | null;
  activeCourseOrg: OrganizationDoc | null;
  activeCoachOrg: OrganizationDoc | null;
  antiPoachingActive: boolean;
  blockExternalCoachingCodes: boolean;
  existingLinks: StudentProviderLinkDoc[];
  activeCoachLink: StudentProviderLinkDoc | null;
  levels: CurriculumLevelDoc[];
  subjects: CurriculumSubjectDoc[];
}

export interface DiscoveryProviderFilters {
  city?: string;
  district?: string;
  role?: ProviderRole | 'all';
  deliveryMode?: DeliveryMode | 'all';
  levelId?: string | 'all';
  verifiedOnly?: boolean;
  searchText?: string;
  limit?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}

export interface DiscoverableProviderItem {
  profile: ProviderProfileDoc;
  displayName: string;
  avatarUrl: string | null;
  affiliatedOrgNames: string[];
  isAntiPoachingBlocked: boolean;
  blockingOrgName: string | null;
  existingLink: StudentProviderLinkDoc | null;
}

export interface DiscoveryOrgFilters {
  city?: string;
  orgType?: OrgType | 'all';
  searchText?: string;
  limit?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}

export interface ProviderDetailBundle {
  profile: ProviderProfileDoc;
  displayName: string;
  avatarUrl: string | null;
  services: ServiceDoc[];
  independentSchedule: ProviderScheduleDoc | null;
  existingLink: StudentProviderLinkDoc | null;
  conversation: ConversationDoc | null;
  isAntiPoachingBlocked: boolean;
  blockingOrgName: string | null;
}

function isMissingIndexError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return msg.includes('index') || msg.includes('failed_precondition');
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? '').trim().toLocaleLowerCase('tr-TR');
}

class DiscoveryService {
  async getStudentDiscoveryContext(
    studentUid: string
  ): Promise<StudentDiscoveryContext> {
    const [student, linksResult, levelsResult, subjectsResult] = await Promise.all([
      firestoreService.getById('users', studentUid),
      firestoreService.getPaginated('student_provider_links', {
        where: [{ field: 'studentId', op: '==', value: studentUid }],
        limit: 30,
      }),
      firestoreService.getPaginated('curriculum_levels', {
        where: [{ field: 'isActive', op: '==', value: true }],
        orderBy: [{ field: 'sortOrder', direction: 'asc' }],
        limit: 25,
      }),
      firestoreService.getPaginated('curriculum_subjects', {
        where: [{ field: 'isActive', op: '==', value: true }],
        orderBy: [{ field: 'sortOrder', direction: 'asc' }],
        limit: 60,
      }),
    ]);

    const courseOrgId = student?.activeCourseOrgId?.trim() || null;
    const coachOrgId = student?.activeCoachOrgId?.trim() || null;

    const [activeCourseOrg, fetchedCoachOrg] = await Promise.all([
      courseOrgId
        ? firestoreService.getById('organizations', courseOrgId).catch(() => null)
        : Promise.resolve(null),
      coachOrgId && coachOrgId !== courseOrgId
        ? firestoreService.getById('organizations', coachOrgId).catch(() => null)
        : Promise.resolve(null),
    ]);
    const activeCoachOrg =
      coachOrgId && coachOrgId === courseOrgId ? activeCourseOrg : fetchedCoachOrg;

    const enrichedLinks = await enrichLinksWithRealProviderNames(
      linksResult.items
    );

    const activeCoachLink =
      enrichedLinks.find(
        (l) =>
          l.providerRole === 'coach' &&
          (l.accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
            l.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD)
      ) ?? null;

    return {
      student,
      activeCourseOrg,
      activeCoachOrg,
      antiPoachingActive: Boolean(
        activeCourseOrg?.antiPoachingEnabled || activeCoachOrg?.antiPoachingEnabled
      ),
      blockExternalCoachingCodes: Boolean(
        activeCourseOrg?.uiPolicy?.blockExternalCoachingCodes
      ),
      existingLinks: enrichedLinks,
      activeCoachLink,
      levels: levelsResult.items,
      subjects: subjectsResult.items,
    };
  }

  async listDiscoverableProvidersPaginated(
    filters: DiscoveryProviderFilters,
    studentContext: StudentDiscoveryContext
  ): Promise<
    PaginatedResult<DiscoverableProviderItem, QueryDocumentSnapshot<DocumentData>>
  > {
    const safeLimit = filters.limit ?? 12;
    const whereClauses: WhereClause[] = [
      { field: 'isDiscoverable', op: '==', value: true },
    ];
    if (filters.city && filters.city.trim()) {
      whereClauses.push({ field: 'city', op: '==', value: filters.city.trim() });
    }

    let rawPage: PaginatedResult<
      ProviderProfileDoc,
      QueryDocumentSnapshot<DocumentData>
    >;
    try {
      rawPage = await firestoreService.getPaginated('provider_profiles', {
        where: whereClauses,
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch (err) {
      if (isMissingIndexError(err) && filters.city) {
        rawPage = await firestoreService.getPaginated('provider_profiles', {
          where: [{ field: 'isDiscoverable', op: '==', value: true }],
          limit: Math.min(safeLimit * 3, 45),
          cursor: filters.cursor ?? null,
        });
      } else {
        throw err;
      }
    }

    const existingByProvider = new Map<string, StudentProviderLinkDoc>();
    for (const link of studentContext.existingLinks) {
      const prev = existingByProvider.get(link.providerId);
      if (!prev || link.accessStatus === 'active' || link.accessStatus === 'pending_approval') {
        existingByProvider.set(link.providerId, link);
      }
    }

    const missingNameIds = rawPage.items
      .filter((p) => {
        const snapName = existingByProvider.get(p.userId)?.providerSnapshot?.fullName;
        return isGenericProviderLabel(snapName) && isGenericProviderLabel(p.displayName);
      })
      .map((p) => p.userId);

    const publicNamesMap = await callGetPublicProviderDisplayBatch(missingNameIds);

    const orgsPage = await firestoreService
      .getPaginated('organizations', {
        where: [
          { field: 'status', op: '==', value: ORG_STATUSES.ACTIVE },
          { field: 'isDiscoverable', op: '==', value: true },
        ],
        limit: 50,
      })
      .catch(() => ({
        items: [] as OrganizationDoc[],
        nextCursor: null,
        lastCursor: null,
        hasMore: false,
      }));

    const orgNameMap = new Map<string, string>();
    for (const org of orgsPage.items) {
      orgNameMap.set(org.id, org.name);
    }
    if (studentContext.activeCourseOrg) {
      orgNameMap.set(
        studentContext.activeCourseOrg.id,
        studentContext.activeCourseOrg.name
      );
    }
    if (studentContext.activeCoachOrg) {
      orgNameMap.set(
        studentContext.activeCoachOrg.id,
        studentContext.activeCoachOrg.name
      );
    }

    const antiPoachingOrgs: OrganizationDoc[] = [
      studentContext.activeCourseOrg,
      studentContext.activeCoachOrg,
    ].filter(
      (org, idx, arr): org is OrganizationDoc =>
        Boolean(org?.antiPoachingEnabled) &&
        arr.findIndex((o) => o?.id === org?.id) === idx
    );

    const cityNorm = normalizeText(filters.city);
    const districtNorm = normalizeText(filters.district);
    const searchNorm = normalizeText(filters.searchText);

    const enriched: DiscoverableProviderItem[] = [];
    for (const profile of rawPage.items) {
      if (cityNorm && normalizeText(profile.city) !== cityNorm) {
        continue;
      }
      if (districtNorm && !normalizeText(profile.district).includes(districtNorm)) {
        continue;
      }
      if (
        filters.role &&
        filters.role !== 'all' &&
        !profile.providerRoles.includes(filters.role)
      ) {
        continue;
      }
      if (
        filters.deliveryMode &&
        filters.deliveryMode !== 'all' &&
        !profile.deliveryModes.includes(filters.deliveryMode)
      ) {
        continue;
      }
      if (
        filters.levelId &&
        filters.levelId !== 'all' &&
        !profile.levelIds.includes(filters.levelId)
      ) {
        continue;
      }
      if (filters.verifiedOnly && !profile.isVerified) {
        continue;
      }

      const link = existingByProvider.get(profile.userId) ?? null;
      const publicSummary = publicNamesMap[profile.userId];
      const displayName = resolveBestProviderDisplayName({
        profile,
        snapshot: link?.providerSnapshot ?? null,
        publicFullName: publicSummary?.fullName ?? null,
        role: profile.providerRoles?.[0] ?? null,
      });
      const avatarUrl =
        link?.providerSnapshot?.avatarUrl ??
        publicSummary?.avatarUrl ??
        profile.avatarUrl ??
        null;

      if (searchNorm) {
        const haystack = normalizeText(
          `${displayName} ${profile.headline ?? ''} ${profile.bio ?? ''} ${profile.city} ${profile.district ?? ''}`
        );
        if (!haystack.includes(searchNorm)) {
          continue;
        }
      }

      const blockingOrg =
        antiPoachingOrgs.find((org) =>
          profile.affiliatedOrgIds.includes(org.id)
        ) ?? null;
      const isAntiPoachingBlocked = Boolean(blockingOrg);

      enriched.push({
        profile,
        displayName,
        avatarUrl,
        affiliatedOrgNames: profile.affiliatedOrgIds.map(
          (id) => orgNameMap.get(id) ?? id
        ),
        isAntiPoachingBlocked,
        blockingOrgName: blockingOrg?.name ?? null,
        existingLink: link,
      });
    }

    return {
      items: enriched,
      nextCursor: rawPage.nextCursor,
      lastCursor: rawPage.lastCursor,
      hasMore: rawPage.hasMore,
    };
  }

  async listDiscoverableOrganizationsPaginated(
    filters: DiscoveryOrgFilters
  ): Promise<
    PaginatedResult<OrganizationDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const safeLimit = filters.limit ?? 12;
    const whereClauses: WhereClause[] = [
      { field: 'status', op: '==', value: ORG_STATUSES.ACTIVE },
      { field: 'isDiscoverable', op: '==', value: true },
    ];
    if (filters.city && filters.city.trim()) {
      whereClauses.push({ field: 'city', op: '==', value: filters.city.trim() });
    }
    if (filters.orgType && filters.orgType !== 'all') {
      whereClauses.push({ field: 'orgType', op: '==', value: filters.orgType });
    }

    let rawPage: PaginatedResult<
      OrganizationDoc,
      QueryDocumentSnapshot<DocumentData>
    >;
    try {
      rawPage = await firestoreService.getPaginated('organizations', {
        where: whereClauses,
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch (err) {
      if (isMissingIndexError(err)) {
        rawPage = await firestoreService.getPaginated('organizations', {
          where: [
            { field: 'status', op: '==', value: ORG_STATUSES.ACTIVE },
            { field: 'isDiscoverable', op: '==', value: true },
          ],
          limit: Math.min(safeLimit * 3, 45),
          cursor: filters.cursor ?? null,
        });
      } else {
        throw err;
      }
    }

    const cityNorm = normalizeText(filters.city);
    const searchNorm = normalizeText(filters.searchText);

    const filtered = rawPage.items.filter((org) => {
      if (cityNorm && normalizeText(org.city) !== cityNorm) return false;
      if (filters.orgType && filters.orgType !== 'all' && org.orgType !== filters.orgType) {
        return false;
      }
      if (searchNorm) {
        const haystack = normalizeText(
          `${org.name} ${org.city} ${org.district ?? ''}`
        );
        if (!haystack.includes(searchNorm)) return false;
      }
      return true;
    });

    return {
      items: filtered,
      nextCursor: rawPage.nextCursor,
      lastCursor: rawPage.lastCursor,
      hasMore: rawPage.hasMore,
    };
  }

  async getProviderDetailBundle(
    item: DiscoverableProviderItem,
    studentUid: string
  ): Promise<ProviderDetailBundle> {
    const providerId = item.profile.userId;
    const scheduleId = `independent_${providerId}`;
    const convId = item.existingLink
      ? `discovery_${item.existingLink.id}`
      : null;

    const [servicesRes, scheduleDoc, convDoc] = await Promise.all([
      firestoreService
        .getPaginated('services', {
          where: [
            { field: 'ownerProviderId', op: '==', value: providerId },
            { field: 'isActive', op: '==', value: true },
          ],
          limit: 20,
        })
        .catch(() => ({ items: [] as ServiceDoc[] })),
      firestoreService.getById('provider_schedules', scheduleId).catch(() => null),
      convId
        ? firestoreService.getById('conversations', convId).catch(() => null)
        : Promise.resolve(null),
    ]);

    // Eğer bağ henüz yoksa ya da deterministik ID ile sohbet varsa yine kontrol et
    const resolvedConv =
      convDoc ??
      (item.existingLink
        ? await firestoreService
            .getById('conversations', `discovery_${item.existingLink.id}`)
            .catch(() => null)
        : null);

    // Eğer sohbet varsa karşı tarafın bilgisi buradan da güncellenebilir
    const rawConvName = resolvedConv?.participantMeta?.[providerId]?.fullName ?? null;
    const convName =
      rawConvName && !isGenericProviderLabel(rawConvName)
        ? rawConvName.trim()
        : item.displayName;
    const convAvatar =
      resolvedConv?.participantMeta?.[providerId]?.avatarUrl ?? item.avatarUrl;

    void studentUid;

    return {
      profile: item.profile,
      displayName: convName,
      avatarUrl: convAvatar,
      services: servicesRes.items,
      independentSchedule: scheduleDoc,
      existingLink: item.existingLink,
      conversation: resolvedConv,
      isAntiPoachingBlocked: item.isAntiPoachingBlocked,
      blockingOrgName: item.blockingOrgName,
    };
  }

  async listCoachIncomingRequestsPaginated(
    providerUid: string,
    statusFilter: LinkAccessStatus | 'all',
    limitCount = 20,
    cursor: QueryDocumentSnapshot<DocumentData> | null = null
  ): Promise<
    PaginatedResult<StudentProviderLinkDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const whereClauses: WhereClause[] = [
      { field: 'providerId', op: '==', value: providerUid },
    ];
    if (statusFilter !== 'all') {
      whereClauses.push({ field: 'accessStatus', op: '==', value: statusFilter });
    }

    try {
      return await firestoreService.getPaginated('student_provider_links', {
        where: whereClauses,
        orderBy: [{ field: 'updatedAt', direction: 'desc' }],
        limit: limitCount,
        cursor,
      });
    } catch (err) {
      if (isMissingIndexError(err)) {
        const fallback = await firestoreService.getPaginated(
          'student_provider_links',
          {
            where: [{ field: 'providerId', op: '==', value: providerUid }],
            limit: Math.min(limitCount * 3, 60),
            cursor,
          }
        );
        const filtered =
          statusFilter === 'all'
            ? fallback.items
            : fallback.items.filter((i) => i.accessStatus === statusFilter);
        return {
          items: filtered.slice(0, limitCount),
          nextCursor: fallback.nextCursor,
          lastCursor: fallback.lastCursor,
          hasMore: fallback.hasMore,
        };
      }
      throw err;
    }
  }

  async listCoachConversationsMap(
    providerUid: string
  ): Promise<Map<string, ConversationDoc>> {
    const res = await firestoreService
      .getPaginated('conversations', {
        where: [
          { field: 'participantIds', op: 'array-contains', value: providerUid },
        ],
        limit: 50,
      })
      .catch(() => ({ items: [] as ConversationDoc[] }));

    const map = new Map<string, ConversationDoc>();
    for (const conv of res.items) {
      map.set(conv.id, conv);
    }
    return map;
  }

  subscribeConversationMessages(
    conversationId: string,
    onMessages: (messages: ConversationMessageDoc[]) => void,
    onError: (error: Error) => void
  ): Unsubscribe {
    const q = query(
      collection(db, 'conversations', conversationId, 'messages'),
      orderBy('createdAt', 'asc'),
      firestoreLimit(100)
    );

    return onSnapshot(
      q,
      (snapshot) => {
        const items: ConversationMessageDoc[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ConversationMessageDoc, 'id'>),
        }));
        onMessages(items);
      },
      (err) => {
        onError(err instanceof Error ? err : new Error(String(err)));
      }
    );
  }
}

export const discoveryService = new DiscoveryService();
