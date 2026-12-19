// FILE: src/lib/services/users-admin.service.ts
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
import type {
  BillingModel,
  ContextType,
  DeliveryMode,
  FamilyLinkStatus,
  FamilyRelationType,
  LinkAccessStatus,
  LinkRequestSource,
  MembershipStatus,
  PrepaidTierCode,
  ProviderRole,
  RoleId,
  UserStatus,
} from '@/lib/types/constants';
import type {
  FamilyLinkDoc,
  FamilyPermissions,
  MembershipDoc,
  OrganizationDoc,
  PermissionOverrides,
  ProviderLinkPermissions,
  ProviderProfileDoc,
  ProviderSnapshot,
  StudentProviderLinkDoc,
  UserDoc,
  UserSnapshot,
} from '@/lib/types/domains/identity';
import type { PaginatedResult } from '@/lib/types/primitives';
import {
  buildFamilyLinkId,
  buildMembershipId,
  buildStudentProviderLinkId,
} from '@/lib/utils/ids';
import { computeChangesDiff } from '@/lib/utils/service-guards';
import { auditService } from './audit.service';
import { AppError } from './error.service';
import {
  firestoreService,
  getActiveActorContext,
  type WhereClause,
} from './firestore.service';

export interface UsersAdminMetrics {
  totalUsersCount: number;
  activeOnlineUsersCount: number;
  unverifiedProvidersCount: number;
}

export interface ListUsersFilters {
  status?: UserStatus | 'all';
  city?: string;
  isDemo?: 'all' | 'demo' | 'standard';
  includeDeleted?: boolean;
  search?: string;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface UpdateUserAdminPatch {
  firstName?: string;
  lastName?: string;
  phone?: string | null;
  city?: string;
  district?: string | null;
  status?: UserStatus;
  isDemo?: boolean;
  demoExpiresAt?: Date | null;
  defaultOrgId?: string | null;
}

export interface UpsertMembershipInput {
  orgId: string;
  userId: string;
  roleId: RoleId;
  secondaryRoleIds: RoleId[];
  branchId?: string | null;
  classId?: string | null;
  permissionOverrides: PermissionOverrides;
  status: MembershipStatus;
}

export interface ListProviderProfilesFilters {
  city?: string;
  verificationFilter?: 'all' | 'verified' | 'unverified';
  providerRole?: ProviderRole | 'all';
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface UpsertProviderProfileInput {
  providerRoles: ProviderRole[];
  city: string;
  district?: string | null;
  deliveryModes: DeliveryMode[];
  subjectIds: string[];
  levelIds: string[];
  headline?: string | null;
  bio?: string | null;
  experienceYears: number;
  displayHourlyRate?: number | null;
  displayMonthlyCoachingFee?: number | null;
  isDiscoverable: boolean;
  acceptingNewStudents: boolean;
  maxStudentCapacity: number;
}

export interface ListStudentProviderLinksFilters {
  providerRole?: ProviderRole | 'all';
  accessStatus?: LinkAccessStatus | 'all';
  contextType?: ContextType | 'all';
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface UpsertStudentProviderLinkInput {
  studentId: string;
  providerId: string;
  providerRole: ProviderRole;
  contextType: ContextType;
  orgId: string | null;
  subjectIds: string[];
  billingModel: BillingModel;
  prepaidTierCode?: PrepaidTierCode | null;
  accessStatus: LinkAccessStatus;
  currentPeriodEnd?: Date | null;
  requestSource?: LinkRequestSource;
  requestMessage?: string | null;
  permissions?: ProviderLinkPermissions;
}

export interface UpsertFamilyLinkInput {
  parentUserId: string;
  studentUserId: string;
  orgId?: string | null;
  relationType: FamilyRelationType;
  status: FamilyLinkStatus;
  permissions: FamilyPermissions;
}

function buildUserSnapshot(user: UserDoc): UserSnapshot {
  return {
    uid: user.uid,
    firstName: user.firstName,
    lastName: user.lastName,
    fullName: `${user.firstName} ${user.lastName}`.trim(),
    email: user.email,
    phone: user.phone ?? null,
    avatarUrl: user.avatarUrl ?? null,
    city: user.city,
    gradeId: user.studentProfile?.gradeId ?? null,
  };
}

function hasRoleInMembership(
  roleId: RoleId,
  secondaryRoleIds: readonly RoleId[],
  targets: readonly RoleId[]
): boolean {
  if (targets.includes(roleId)) return true;
  return secondaryRoleIds.some((r) => targets.includes(r));
}

export const usersAdminService = {
  async getUsersAdminMetrics(): Promise<UsersAdminMetrics> {
    const [totalSnap, onlineSnap, unverifiedSnap] = await Promise.all([
      getCountFromServer(
        query(collection(db, 'users'), where('isDeleted', '==', false))
      ),
      getCountFromServer(
        query(
          collection(db, 'users'),
          where('isOnline', '==', true),
          where('isDeleted', '==', false)
        )
      ),
      getCountFromServer(
        query(
          collection(db, 'provider_profiles'),
          where('isVerified', '==', false),
          where('isDeleted', '==', false)
        )
      ),
    ]);

    return {
      totalUsersCount: totalSnap.data().count,
      activeOnlineUsersCount: onlineSnap.data().count,
      unverifiedProvidersCount: unverifiedSnap.data().count,
    };
  },

  async listUsersPaginated(
    filters: ListUsersFilters = {}
  ): Promise<PaginatedResult<UserDoc, QueryDocumentSnapshot<DocumentData>>> {
    const whereClauses: WhereClause[] = [];
    const trimmedCity = filters.city?.trim() ?? '';

    if (filters.status && filters.status !== 'all') {
      whereClauses.push({ field: 'status', op: '==', value: filters.status });
    } else if (trimmedCity) {
      whereClauses.push({ field: 'city', op: '==', value: trimmedCity });
    }

    const res = await firestoreService.getPaginated('users', {
      where: whereClauses,
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      includeDeleted: Boolean(filters.includeDeleted),
      cursor: filters.cursor ?? null,
      limit: filters.limit ?? 25,
    });

    const search = filters.search?.trim().toLowerCase() ?? '';
    const filtered = res.items.filter((u) => {
      if (
        filters.status &&
        filters.status !== 'all' &&
        u.status !== filters.status
      ) {
        return false;
      }
      if (trimmedCity && u.city.toLowerCase() !== trimmedCity.toLowerCase()) {
        return false;
      }
      if (filters.isDemo === 'demo' && !u.isDemo) return false;
      if (filters.isDemo === 'standard' && u.isDemo) return false;
      if (search) {
        const hay =
          `${u.firstName} ${u.lastName} ${u.email} ${u.username} ${u.uid}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    return { ...res, items: filtered };
  },

  async updateUserProfileAdmin(
    uid: string,
    patch: UpdateUserAdminPatch
  ): Promise<void> {
    const cleanPatch: Record<string, unknown> = {};
    if (patch.firstName !== undefined) {
      cleanPatch.firstName = patch.firstName.trim();
    }
    if (patch.lastName !== undefined) {
      cleanPatch.lastName = patch.lastName.trim();
    }
    if (patch.phone !== undefined) {
      cleanPatch.phone = patch.phone?.trim() || null;
    }
    if (patch.city !== undefined) {
      cleanPatch.city = patch.city.trim();
    }
    if (patch.district !== undefined) {
      cleanPatch.district = patch.district?.trim() || null;
    }
    if (patch.status !== undefined) cleanPatch.status = patch.status;
    if (patch.isDemo !== undefined) cleanPatch.isDemo = patch.isDemo;
    if (patch.demoExpiresAt !== undefined) {
      cleanPatch.demoExpiresAt = patch.demoExpiresAt
        ? Timestamp.fromDate(patch.demoExpiresAt)
        : null;
    }
    if (patch.defaultOrgId !== undefined) {
      cleanPatch.defaultOrgId = patch.defaultOrgId || null;
    }

    await firestoreService.update('users', uid, cleanPatch);
  },

  async softDeleteUser(uid: string): Promise<void> {
    await firestoreService.softDelete('users', uid);
  },

  async restoreUser(uid: string): Promise<void> {
    await firestoreService.restore('users', uid);
  },

  async listMembershipsByUser(userId: string): Promise<MembershipDoc[]> {
    const res = await firestoreService.getPaginated('memberships', {
      where: [{ field: 'userId', op: '==', value: userId }],
      limit: 50,
    });
    return res.items;
  },

  async listMembershipsByOrg(
    orgId: string,
    roleFilter?: RoleId | 'all',
    cursor: QueryDocumentSnapshot<DocumentData> | null = null,
    limit = 25
  ): Promise<
    PaginatedResult<MembershipDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const whereClauses: WhereClause[] = [
      { field: 'orgId', op: '==', value: orgId },
    ];
    if (roleFilter && roleFilter !== 'all') {
      whereClauses.push({ field: 'roleId', op: '==', value: roleFilter });
    }
    return firestoreService.getPaginated('memberships', {
      where: whereClauses,
      cursor,
      limit,
    });
  },

  async upsertMembership(input: UpsertMembershipInput): Promise<string> {
    const actor = getActiveActorContext();
    const membershipId = buildMembershipId(input.orgId, input.userId);

    const [org, user, existingMembership, providerProfile] = await Promise.all([
      firestoreService.getById('organizations', input.orgId),
      firestoreService.getById('users', input.userId),
      firestoreService.getById('memberships', membershipId, {
        includeDeleted: true,
      }),
      firestoreService.getById('provider_profiles', input.userId),
    ]);

    if (!org) {
      throw new AppError('NOT_FOUND', 'Seçilen kurum bulunamadı.');
    }
    if (!user) {
      throw new AppError('NOT_FOUND', 'Seçilen kullanıcı bulunamadı.');
    }

    const isActive = input.status === 'active';
    const isStudentRole = hasRoleInMembership(
      input.roleId,
      input.secondaryRoleIds,
      ['student']
    );
    const isProviderRole = hasRoleInMembership(
      input.roleId,
      input.secondaryRoleIds,
      ['coach', 'private_tutor']
    );

    // 1 Aktif Dershane/Kurs Kuralı
    if (isActive && isStudentRole && org.orgType === 'institution') {
      if (user.activeCourseOrgId && user.activeCourseOrgId !== org.id) {
        throw new AppError(
          'ACTIVE_COURSE_CONFLICT',
          'Öğrencinin zaten aktif bir dershanesi/kursu mevcut. Aynı anda en fazla 1 aktif kursa bağlı olabilir.'
        );
      }
    }

    const { batch, commit } = firestoreService.createWriteBatch();
    const membershipRef = doc(db, 'memberships', membershipId);
    const cleanOverrides: PermissionOverrides = {
      grant: Array.from(new Set(input.permissionOverrides.grant ?? [])),
      revoke: Array.from(new Set(input.permissionOverrides.revoke ?? [])),
    };

    const payload = {
      id: membershipId,
      orgId: org.id,
      orgType: org.orgType,
      userId: user.uid,
      roleId: input.roleId,
      secondaryRoleIds: Array.from(
        new Set(input.secondaryRoleIds.filter((r) => r !== input.roleId))
      ),
      branchId: input.branchId?.trim() || null,
      classId: input.classId?.trim() || null,
      permissionOverrides: cleanOverrides,
      status: input.status,
      isDemo: Boolean(user.isDemo),
      expiresAt: existingMembership?.expiresAt ?? null,
      userSnapshot: buildUserSnapshot(user),
      orgSnapshot: {
        id: org.id,
        name: org.name,
        slug: org.slug,
        orgType: org.orgType,
        logoUrl: org.branding?.logoUrl ?? null,
        city: org.city,
      },
      joinedAt: existingMembership?.joinedAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
    };

    batch.set(membershipRef, payload, { merge: true });

    // Senkronizasyon 1: Öğrenci activeCourseOrgId
    if (org.orgType === 'institution') {
      const userRef = doc(db, 'users', user.uid);
      if (isActive && isStudentRole) {
        batch.update(userRef, {
          activeCourseOrgId: org.id,
          updatedAt: serverTimestamp(),
        });
      } else if (user.activeCourseOrgId === org.id) {
        batch.update(userRef, {
          activeCourseOrgId: null,
          updatedAt: serverTimestamp(),
        });
      }
    }

    // Senkronizasyon 2: Eğitimci affiliatedOrgIds
    if (providerProfile) {
      const providerRef = doc(db, 'provider_profiles', user.uid);
      const currentAffiliated = providerProfile.affiliatedOrgIds ?? [];
      const nextAffiliated =
        isActive && isProviderRole
          ? Array.from(new Set([...currentAffiliated, org.id]))
          : currentAffiliated.filter((id) => id !== org.id);

      if (
        JSON.stringify(currentAffiliated) !== JSON.stringify(nextAffiliated)
      ) {
        batch.update(providerRef, {
          affiliatedOrgIds: nextAffiliated,
          updatedAt: serverTimestamp(),
        });
      }
    }

    await commit('usersAdminService.upsertMembership');

    const diff = computeChangesDiff(
      existingMembership as Record<string, unknown> | null,
      payload as Record<string, unknown>
    );
    await auditService.record({
      orgId: org.id,
      performedBy: actor?.uid ?? null,
      actionType: 'permission_change',
      targetCollection: 'memberships',
      targetDocId: membershipId,
      changesDiff: diff,
    });

    return membershipId;
  },

  async softDeleteMembership(membershipId: string): Promise<void> {
    const actor = getActiveActorContext();
    const existing = await firestoreService.getById('memberships', membershipId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Silinecek üyelik kaydı bulunamadı.');
    }

    const [user, providerProfile] = await Promise.all([
      firestoreService.getById('users', existing.userId),
      firestoreService.getById('provider_profiles', existing.userId),
    ]);

    const { batch, commit } = firestoreService.createWriteBatch();
    batch.update(doc(db, 'memberships', membershipId), {
      isDeleted: true,
      deletedAt: serverTimestamp(),
      deletedBy: actor?.uid ?? null,
      updatedAt: serverTimestamp(),
    });

    if (user && user.activeCourseOrgId === existing.orgId) {
      batch.update(doc(db, 'users', user.uid), {
        activeCourseOrgId: null,
        updatedAt: serverTimestamp(),
      });
    }

    if (
      providerProfile &&
      providerProfile.affiliatedOrgIds.includes(existing.orgId)
    ) {
      batch.update(doc(db, 'provider_profiles', existing.userId), {
        affiliatedOrgIds: providerProfile.affiliatedOrgIds.filter(
          (id) => id !== existing.orgId
        ),
        updatedAt: serverTimestamp(),
      });
    }

    await commit('usersAdminService.softDeleteMembership');

    await auditService.record({
      orgId: existing.orgId,
      performedBy: actor?.uid ?? null,
      actionType: 'permission_change',
      targetCollection: 'memberships',
      targetDocId: membershipId,
      changesDiff: {
        isDeleted: { from: false, to: true, before: false, after: true },
      },
    });
  },

  async listProviderProfilesPaginated(
    filters: ListProviderProfilesFilters = {}
  ): Promise<
    PaginatedResult<ProviderProfileDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const trimmedCity = filters.city?.trim() ?? '';
    const whereClauses: WhereClause[] = [];
    let useUpdatedAtOrder = true;

    if (trimmedCity && filters.verificationFilter && filters.verificationFilter !== 'all') {
      whereClauses.push({ field: 'city', op: '==', value: trimmedCity });
      whereClauses.push({
        field: 'isVerified',
        op: '==',
        value: filters.verificationFilter === 'verified',
      });
      // Matches (city ASC, isVerified ASC, isDeleted ASC)
      useUpdatedAtOrder = false;
    } else if (
      filters.verificationFilter &&
      filters.verificationFilter !== 'all'
    ) {
      whereClauses.push({
        field: 'isVerified',
        op: '==',
        value: filters.verificationFilter === 'verified',
      });
    }

    const res = await firestoreService.getPaginated('provider_profiles', {
      where: whereClauses,
      ...(useUpdatedAtOrder
        ? { orderBy: [{ field: 'updatedAt', direction: 'desc' }] }
        : {}),
      cursor: filters.cursor ?? null,
      limit: filters.limit ?? 25,
    });

    const filtered = res.items.filter((p) => {
      if (trimmedCity && p.city.toLowerCase() !== trimmedCity.toLowerCase()) {
        return false;
      }
      if (
        filters.providerRole &&
        filters.providerRole !== 'all' &&
        !p.providerRoles.includes(filters.providerRole)
      ) {
        return false;
      }
      return true;
    });

    return { ...res, items: filtered };
  },

  async upsertProviderProfile(
    userId: string,
    input: UpsertProviderProfileInput
  ): Promise<string> {
    const existing = await firestoreService.getById('provider_profiles', userId, {
      includeDeleted: true,
    });
    const memberships = await this.listMembershipsByUser(userId);
    const derivedAffiliatedOrgIds = Array.from(
      new Set([
        ...(existing?.affiliatedOrgIds ?? []),
        ...memberships
          .filter(
            (m) =>
              m.status === 'active' &&
              hasRoleInMembership(m.roleId, m.secondaryRoleIds, [
                'coach',
                'private_tutor',
              ])
          )
          .map((m) => m.orgId),
      ])
    );

    if (existing) {
      await firestoreService.update('provider_profiles', userId, {
        providerRoles: input.providerRoles,
        city: input.city.trim(),
        district: input.district?.trim() || null,
        deliveryModes: input.deliveryModes,
        subjectIds: input.subjectIds,
        levelIds: input.levelIds,
        headline: input.headline?.trim() || null,
        bio: input.bio?.trim() || null,
        experienceYears: Number(input.experienceYears) || 0,
        displayHourlyRate:
          input.displayHourlyRate !== undefined && input.displayHourlyRate !== null
            ? Number(input.displayHourlyRate)
            : null,
        displayMonthlyCoachingFee:
          input.displayMonthlyCoachingFee !== undefined &&
          input.displayMonthlyCoachingFee !== null
            ? Number(input.displayMonthlyCoachingFee)
            : null,
        affiliatedOrgIds: derivedAffiliatedOrgIds,
        isDiscoverable: Boolean(input.isDiscoverable),
        acceptingNewStudents: Boolean(input.acceptingNewStudents),
        maxStudentCapacity: Number(input.maxStudentCapacity) || 0,
        isDeleted: false,
      });
      return userId;
    }

    return firestoreService.setWithId('provider_profiles', userId, {
      userId,
      providerRoles: input.providerRoles,
      city: input.city.trim(),
      district: input.district?.trim() || null,
      deliveryModes: input.deliveryModes,
      subjectIds: input.subjectIds,
      levelIds: input.levelIds,
      headline: input.headline?.trim() || null,
      bio: input.bio?.trim() || null,
      experienceYears: Number(input.experienceYears) || 0,
      displayHourlyRate:
        input.displayHourlyRate !== undefined && input.displayHourlyRate !== null
          ? Number(input.displayHourlyRate)
          : null,
      displayMonthlyCoachingFee:
        input.displayMonthlyCoachingFee !== undefined &&
        input.displayMonthlyCoachingFee !== null
          ? Number(input.displayMonthlyCoachingFee)
          : null,
      affiliatedOrgIds: derivedAffiliatedOrgIds,
      isVerified: false,
      isDiscoverable: Boolean(input.isDiscoverable),
      acceptingNewStudents: Boolean(input.acceptingNewStudents),
      maxStudentCapacity: Number(input.maxStudentCapacity) || 0,
      activeStudentCount: 0,
      avgRating: 0,
      reviewCount: 0,
    });
  },

  async setProviderVerification(
    userId: string,
    isVerified: boolean
  ): Promise<void> {
    await firestoreService.update('provider_profiles', userId, {
      isVerified,
    });
  },

  async listLinksByUser(
    userId: string,
    asRole: 'student' | 'provider'
  ): Promise<StudentProviderLinkDoc[]> {
    const field = asRole === 'student' ? 'studentId' : 'providerId';
    const res = await firestoreService.getPaginated('student_provider_links', {
      where: [{ field, op: '==', value: userId }],
      limit: 50,
    });
    return res.items;
  },

  async listAllLinksPaginated(
    filters: ListStudentProviderLinksFilters = {}
  ): Promise<
    PaginatedResult<StudentProviderLinkDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const whereClauses: WhereClause[] = [];
    let useUpdatedAtOrder = true;

    if (
      filters.providerRole &&
      filters.providerRole !== 'all' &&
      filters.accessStatus &&
      filters.accessStatus !== 'all'
    ) {
      whereClauses.push({
        field: 'providerRole',
        op: '==',
        value: filters.providerRole,
      });
      whereClauses.push({
        field: 'accessStatus',
        op: '==',
        value: filters.accessStatus,
      });
    } else {
      useUpdatedAtOrder = false;
    }

    const res = await firestoreService.getPaginated(
      'student_provider_links',
      {
        where: whereClauses,
        ...(useUpdatedAtOrder
          ? { orderBy: [{ field: 'updatedAt', direction: 'desc' }] }
          : {}),
        cursor: filters.cursor ?? null,
        limit: filters.limit ?? 25,
      }
    );

    const filtered = res.items.filter((item) => {
      if (
        filters.providerRole &&
        filters.providerRole !== 'all' &&
        item.providerRole !== filters.providerRole
      ) {
        return false;
      }
      if (
        filters.accessStatus &&
        filters.accessStatus !== 'all' &&
        item.accessStatus !== filters.accessStatus
      ) {
        return false;
      }
      if (
        filters.contextType &&
        filters.contextType !== 'all' &&
        item.contextType !== filters.contextType
      ) {
        return false;
      }
      return true;
    });

    return { ...res, items: filtered };
  },

  async upsertStudentProviderLinkAdmin(
    input: UpsertStudentProviderLinkInput
  ): Promise<string> {
    const actor = getActiveActorContext();
    if (input.studentId === input.providerId) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Öğrenci ile eğitimci aynı kullanıcı olamaz.'
      );
    }

    const contextKey =
      input.contextType === 'independent'
        ? 'independent'
        : input.orgId?.trim() || '';
    if (!contextKey) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Kurumsal bağ için geçerli bir kurum (orgId) seçilmelidir.'
      );
    }

    const linkId = buildStudentProviderLinkId(
      input.studentId,
      input.providerId,
      input.providerRole,
      contextKey
    );

    const [student, provider, providerProfile, existingLink, contextOrg] =
      await Promise.all([
        firestoreService.getById('users', input.studentId),
        firestoreService.getById('users', input.providerId),
        firestoreService.getById('provider_profiles', input.providerId),
        firestoreService.getById('student_provider_links', linkId, {
          includeDeleted: true,
        }),
        input.contextType === 'organization' && input.orgId
          ? firestoreService.getById('organizations', input.orgId)
          : Promise.resolve(null),
      ]);

    if (!student) {
      throw new AppError('NOT_FOUND', 'Öğrenci kullanıcısı bulunamadı.');
    }
    if (!provider) {
      throw new AppError('NOT_FOUND', 'Eğitimci kullanıcısı bulunamadı.');
    }

    // 1. Anti-Poaching Kontrolü
    if (input.contextType === 'independent' && student.activeCourseOrgId) {
      const courseOrg = await firestoreService.getById(
        'organizations',
        student.activeCourseOrgId
      );
      if (courseOrg?.antiPoachingEnabled) {
        const providerOrgMembership = await firestoreService.getById(
          'memberships',
          buildMembershipId(courseOrg.id, input.providerId)
        );
        const isAffiliated =
          Boolean(providerProfile?.affiliatedOrgIds.includes(courseOrg.id)) ||
          providerOrgMembership?.status === 'active';

        if (isAffiliated) {
          throw new AppError(
            'ANTI_POACHING_VIOLATION',
            `Kurum İçi Engelleme (Anti-Poaching): Bu öğrenci "${courseOrg.name}" kurumuna kayıtlı ve eğitimci de aynı kurumla ilişkili olduğu için bağımsız bağlantı açılamaz.`
          );
        }
      }
    }

    // 2. Öğrenci Tek Aktif Koç Kontrolü (private_tutor sınırsızdır)
    const isOccupyingCoachSlot =
      input.providerRole === 'coach' &&
      (input.accessStatus === 'active' ||
        input.accessStatus === 'grace_period');
    const isTerminatingCoachSlot =
      input.providerRole === 'coach' &&
      (input.accessStatus === 'ended_by_student' ||
        input.accessStatus === 'ended_by_provider' ||
        input.accessStatus === 'rejected');

    if (isOccupyingCoachSlot) {
      if (student.activeCoachId && student.activeCoachLinkId !== linkId) {
        throw new AppError(
          'ACTIVE_COACH_CONFLICT',
          'Öğrencinin zaten aktif bir koçu mevcut. Önce mevcut koçluk bağını sonlandırın.'
        );
      }
    }

    const providerSnapshot: ProviderSnapshot = {
      uid: provider.uid,
      firstName: provider.firstName,
      lastName: provider.lastName,
      fullName: `${provider.firstName} ${provider.lastName}`.trim(),
      avatarUrl: provider.avatarUrl ?? null,
      headline: providerProfile?.headline ?? null,
      city: providerProfile?.city ?? provider.city,
      providerRole: input.providerRole,
      orgId: input.contextType === 'organization' ? contextKey : null,
      orgName: contextOrg?.name ?? null,
    };

    const { batch, commit } = firestoreService.createWriteBatch();
    const linkRef = doc(db, 'student_provider_links', linkId);

    const payload = {
      id: linkId,
      studentId: student.uid,
      providerId: provider.uid,
      providerRole: input.providerRole,
      contextType: input.contextType,
      orgId: input.contextType === 'organization' ? contextKey : null,
      subjectIds: input.subjectIds,
      requestSource: input.requestSource ?? 'org_assignment',
      requestMessage: input.requestMessage?.trim() || null,
      billingModel: input.billingModel,
      prepaidTierCode: input.prepaidTierCode ?? null,
      accessStatus: input.accessStatus,
      currentPeriodStart:
        existingLink?.currentPeriodStart ??
        (isOccupyingCoachSlot ? serverTimestamp() : null),
      currentPeriodEnd: input.currentPeriodEnd
        ? Timestamp.fromDate(input.currentPeriodEnd)
        : existingLink?.currentPeriodEnd ?? null,
      gracePeriodEnd: existingLink?.gracePeriodEnd ?? null,
      lockedAt:
        input.accessStatus === 'frozen_locked' ? serverTimestamp() : null,
      lockedFeatures: existingLink?.lockedFeatures ?? [],
      lastPrepaidDeductionTxId:
        existingLink?.lastPrepaidDeductionTxId ?? null,
      permissions: input.permissions ?? {
        canViewAllExams: true,
        canViewPsychometrics: true,
        canAssignTasks: true,
        canViewOtherTutorsTasks: true,
      },
      studentSnapshot: buildUserSnapshot(student),
      providerSnapshot,
      startedAt:
        existingLink?.startedAt ??
        (isOccupyingCoachSlot ? serverTimestamp() : null),
      endedAt: isTerminatingCoachSlot ? serverTimestamp() : null,
      createdAt: existingLink?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
    };

    batch.set(linkRef, payload, { merge: true });

    if (isOccupyingCoachSlot) {
      batch.update(doc(db, 'users', student.uid), {
        activeCoachId: provider.uid,
        activeCoachOrgId:
          input.contextType === 'organization' ? contextKey : null,
        activeCoachLinkId: linkId,
        updatedAt: serverTimestamp(),
      });
    } else if (
      isTerminatingCoachSlot &&
      student.activeCoachLinkId === linkId
    ) {
      batch.update(doc(db, 'users', student.uid), {
        activeCoachId: null,
        activeCoachOrgId: null,
        activeCoachLinkId: null,
        updatedAt: serverTimestamp(),
      });
    }

    await commit('usersAdminService.upsertStudentProviderLinkAdmin');

    await auditService.record({
      orgId: input.contextType === 'organization' ? contextKey : null,
      performedBy: actor?.uid ?? null,
      actionType: 'link_status_change',
      targetCollection: 'student_provider_links',
      targetDocId: linkId,
      changesDiff: computeChangesDiff(
        existingLink as Record<string, unknown> | null,
        payload as Record<string, unknown>
      ),
    });

    return linkId;
  },

  async listFamilyLinksByUser(userId: string): Promise<FamilyLinkDoc[]> {
    const [asParent, asStudent] = await Promise.all([
      firestoreService.getPaginated('family_links', {
        where: [{ field: 'parentUserId', op: '==', value: userId }],
        limit: 25,
      }),
      firestoreService.getPaginated('family_links', {
        where: [{ field: 'studentUserId', op: '==', value: userId }],
        limit: 25,
      }),
    ]);

    const byId = new Map<string, FamilyLinkDoc>();
    for (const item of [...asParent.items, ...asStudent.items]) {
      byId.set(item.id, item);
    }
    return Array.from(byId.values());
  },

  async upsertFamilyLinkAdmin(input: UpsertFamilyLinkInput): Promise<string> {
    if (input.parentUserId === input.studentUserId) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Veli ve öğrenci aynı kullanıcı olamaz.'
      );
    }

    const linkId = buildFamilyLinkId(input.parentUserId, input.studentUserId);
    const [student, existing] = await Promise.all([
      firestoreService.getById('users', input.studentUserId),
      firestoreService.getById('family_links', linkId, {
        includeDeleted: true,
      }),
    ]);

    if (!student) {
      throw new AppError('NOT_FOUND', 'Bağlanacak öğrenci bulunamadı.');
    }

    if (existing && !existing.isDeleted) {
      await firestoreService.update('family_links', linkId, {
        orgId: input.orgId || null,
        relationType: input.relationType,
        status: input.status,
        permissions: input.permissions,
        studentSnapshot: buildUserSnapshot(student),
      });
      return linkId;
    }

    return firestoreService.setWithId('family_links', linkId, {
      parentUserId: input.parentUserId,
      studentUserId: input.studentUserId,
      orgId: input.orgId || null,
      relationType: input.relationType,
      status: input.status,
      kvkkConsent: existing?.kvkkConsent ?? { accepted: false, acceptedAt: null },
      permissions: input.permissions,
      studentSnapshot: buildUserSnapshot(student),
    });
  },

  async softDeleteFamilyLink(linkId: string): Promise<void> {
    await firestoreService.softDelete('family_links', linkId);
  },

  async listOrganizationsBrief(): Promise<OrganizationDoc[]> {
    const res = await firestoreService.getPaginated('organizations', {
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      limit: 100,
    });
    return res.items;
  },
};
