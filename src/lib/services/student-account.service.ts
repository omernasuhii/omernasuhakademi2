// FILE: src/lib/services/student-account.service.ts
import {
  collection,
  doc,
  type DocumentData,
  getCountFromServer,
  query,
  type QueryDocumentSnapshot,
  Timestamp,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import { authStore } from '@/lib/stores/auth.store';
import { i18nStore } from '@/lib/stores/i18n.store';
import {
  BUSINESS_DEFAULTS,
  DEVICE_PLATFORMS,
  FAMILY_LINK_STATUSES,
  LINK_ACCESS_STATUSES,
  MEMBERSHIP_STATUSES,
  PROVIDER_ROLES,
  SUBSCRIBER_TYPES,
  SUBSCRIPTION_BILLING_TYPES,
  SUBSCRIPTION_PLAN_CODES,
} from '@/lib/types/constants';
import type { CurriculumLevelDoc } from '@/lib/types/domains/academic';
import type {
  SubscriptionDoc,
  WalletDoc,
  WalletTransactionDoc,
} from '@/lib/types/domains/commerce';
import type {
  FamilyLinkDoc,
  MembershipDoc,
  OrganizationDoc,
  StudentProfile,
  StudentProviderLinkDoc,
  UserDeviceDoc,
  UserDoc,
} from '@/lib/types/domains/identity';
import type { NotificationDoc } from '@/lib/types/domains/system';
import type { PaginatedResult } from '@/lib/types/primitives';
import { enrichLinksWithRealProviderNames } from '@/lib/utils/provider-display-name';
import { AppError } from './error.service';
import { firestoreService, type WhereClause } from './firestore.service';
import {
  AVATAR_ALLOWED_MIMES,
  AVATAR_MAX_BYTES,
  uploadMediaAsset,
  type UploadMediaAssetResult,
} from './media-upload.service';

export interface StudentProfileBundle {
  user: UserDoc | null;
  profileCompletionPercent: number;
  activeMemberships: MembershipDoc[];
  activeCourseOrg: OrganizationDoc | null;
  activeCoachOrg: OrganizationDoc | null;
  activeCoachLink: StudentProviderLinkDoc | null;
  activeTutorLinks: StudentProviderLinkDoc[];
  activeTutorsCount: number;
  familyLinks: FamilyLinkDoc[];
  totalSuccessfulReferrals: number;
  curriculumLevels: CurriculumLevelDoc[];
}

export interface UpdateStudentProfilePatch {
  firstName?: string;
  lastName?: string;
  phone?: string | null;
  city?: string;
  district?: string | null;
  avatarUrl?: string | null;
  studentProfile?: StudentProfile | null;
}

export interface UpdateUserPreferencesPatch {
  locale?: string;
  completedTours?: Record<string, boolean>;
}

export interface ListStudentNotificationsOptions {
  unreadOnly?: boolean;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface StudentEntitlementsBundle {
  subscription: SubscriptionDoc;
  isDefaultFreeEntitlement: boolean;
  aiQuotaUsagePercent: number;
  activeCoachLink: StudentProviderLinkDoc | null;
  remainingCoachPeriodDays: number | null;
  wallet: WalletDoc | null;
  bonusTransactions: WalletTransactionDoc[];
}

function isMissingIndexError(err: unknown): boolean {
  if (err instanceof AppError) {
    return (
      err.code === 'FAILED_PRECONDITION' ||
      err.message.toLowerCase().includes('index')
    );
  }
  if (err instanceof Error) {
    return err.message.toLowerCase().includes('index');
  }
  return false;
}

/**
 * Saf Fonksiyon: Öğrencinin temel profil ve akademik hedef doluluk yüzdesini (0-100%) hesaplar.
 */
export function calculateProfileCompletionPercent(
  userDoc: UserDoc | null | undefined
): number {
  if (!userDoc) return 0;

  let score = 0;

  const hasName =
    Boolean(userDoc.firstName?.trim()) && Boolean(userDoc.lastName?.trim());
  if (hasName) score += 20;

  if (Boolean(userDoc.phone?.trim())) score += 15;

  const hasLocation =
    Boolean(userDoc.city?.trim()) && Boolean(userDoc.district?.trim());
  if (hasLocation) score += 20;

  if (Boolean(userDoc.avatarUrl?.trim())) score += 10;

  const sp = userDoc.studentProfile;
  if (
    Boolean(sp?.gradeId?.trim()) &&
    (Boolean(sp?.trackId?.trim()) || Boolean(sp?.branchCode?.trim()))
  ) {
    score += 20;
  }

  const hasAcademicTarget =
    Boolean(sp?.targetUniversity?.trim()) ||
    Boolean(sp?.targetDepartment?.trim()) ||
    (typeof sp?.targetTyt === 'number' && sp.targetTyt > 0) ||
    (typeof sp?.targetAyt === 'number' && sp.targetAyt > 0);
  if (hasAcademicTarget) score += 15;

  return Math.min(100, Math.max(0, score));
}

/**
 * Saf Fonksiyon: Aktif koçluk bağının kalan dönem gün sayısını hesaplar.
 */
export function calculateRemainingCoachPeriodDays(
  link: StudentProviderLinkDoc | null | undefined
): number | null {
  if (!link) return null;
  const targetTs = link.currentPeriodEnd ?? link.gracePeriodEnd ?? null;
  if (!targetTs || typeof targetTs.toMillis !== 'function') return null;

  const diffMs = targetTs.toMillis() - Date.now();
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / 86_400_000);
}

/**
 * Saf Fonksiyon: AI soru kotası kullanım yüzdesini (0-100%) hesaplar.
 */
export function calculateAiQuotaUsagePercent(
  sub: Pick<SubscriptionDoc, 'aiQuestionQuota' | 'aiQuestionUsed'> | null | undefined
): number {
  if (!sub || !Number.isFinite(sub.aiQuestionQuota) || sub.aiQuestionQuota <= 0) {
    return 0;
  }
  const used = Math.max(0, sub.aiQuestionUsed || 0);
  return Math.min(100, Math.round((used / sub.aiQuestionQuota) * 100));
}

function buildDefaultStudentEntitlement(uid: string): SubscriptionDoc {
  const now = Timestamp.now();
  const nextMonth = Timestamp.fromMillis(Date.now() + 30 * 86_400_000);
  return {
    id: `free_entitlement_${uid}`,
    subscriberType: SUBSCRIBER_TYPES.STUDENT_ENTITLEMENT,
    billingType: SUBSCRIPTION_BILLING_TYPES.SPONSORED_FREE,
    userId: uid,
    orgId: null,
    planCode: SUBSCRIPTION_PLAN_CODES.STUDENT_FREE,
    status: 'active',
    activeStudentQuota: 0,
    productQuota: 0,
    seatQuota: 0,
    aiQuestionQuota: BUSINESS_DEFAULTS.FREE_STUDENT_DEFAULT_AI_QUOTA,
    aiQuestionUsed: 0,
    autoRenew: true,
    startsAt: now,
    endsAt: nextMonth,
    createdAt: now,
    updatedAt: now,
  };
}

class StudentAccountService {
  // =========================================================================
  // 1. ÖĞRENCİ PROFİLİ & AKADEMİK HEDEF (/ogrenci/profilim)
  // =========================================================================

  async getStudentProfileBundle(uid: string): Promise<StudentProfileBundle> {
    const cleanUid = uid.trim();
    if (!cleanUid) {
      throw new AppError('INVALID_ARGUMENT', 'Geçerli bir kullanıcı kimliği gerekli.');
    }

    const countSuccessfulReferrals = async (): Promise<number> => {
      try {
        const q = query(
          collection(db, 'referrals'),
          where('referrerUserId', '==', cleanUid),
          where('status', '==', 'rewarded')
        );
        const snap = await getCountFromServer(q);
        return snap.data().count;
      } catch {
        try {
          const fallback = await firestoreService.getPaginated('referrals', {
            where: [{ field: 'referrerUserId', op: '==', value: cleanUid }],
            limit: 50,
          });
          return fallback.items.filter(
            (r) => r.status === 'rewarded' || r.status === 'completed'
          ).length;
        } catch {
          return 0;
        }
      }
    };

    const [
      user,
      membershipsPage,
      linksPage,
      familyPage,
      totalSuccessfulReferrals,
      levelsPage,
    ] = await Promise.all([
      firestoreService.getById('users', cleanUid).catch(() => null),
      firestoreService
        .getPaginated('memberships', {
          where: [
            { field: 'userId', op: '==', value: cleanUid },
            { field: 'status', op: '==', value: MEMBERSHIP_STATUSES.ACTIVE },
          ],
          limit: 25,
        })
        .catch(() => ({ items: [] as MembershipDoc[] })),
      firestoreService
        .getPaginated('student_provider_links', {
          where: [{ field: 'studentId', op: '==', value: cleanUid }],
          limit: 50,
        })
        .catch(() => ({ items: [] as StudentProviderLinkDoc[] })),
      firestoreService
        .getPaginated('family_links', {
          where: [{ field: 'studentUserId', op: '==', value: cleanUid }],
          limit: 15,
        })
        .catch(() => ({ items: [] as FamilyLinkDoc[] })),
      countSuccessfulReferrals(),
      firestoreService
        .getPaginated('curriculum_levels', {
          where: [{ field: 'isActive', op: '==', value: true }],
          orderBy: [{ field: 'sortOrder', direction: 'asc' }],
          limit: 25,
        })
        .catch(() => ({ items: [] as CurriculumLevelDoc[] })),
    ]);

    const activeStatuses = new Set<string>([
      LINK_ACCESS_STATUSES.ACTIVE,
      LINK_ACCESS_STATUSES.GRACE_PERIOD,
      LINK_ACCESS_STATUSES.FROZEN_LOCKED,
      LINK_ACCESS_STATUSES.PENDING_APPROVAL,
    ]);

    const rawActiveLinks = linksPage.items.filter((l) =>
      activeStatuses.has(l.accessStatus)
    );
    const activeLinks = await enrichLinksWithRealProviderNames(rawActiveLinks);

    const activeCoachLink =
      activeLinks.find((l) => l.providerRole === PROVIDER_ROLES.COACH) ?? null;

    const activeTutorLinks = activeLinks.filter(
      (l) =>
        l.providerRole === PROVIDER_ROLES.PRIVATE_TUTOR &&
        (l.accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
          l.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD)
    );

    const activeFamilyLinks = familyPage.items.filter(
      (fl) => fl.status !== FAMILY_LINK_STATUSES.REVOKED
    );

    const courseOrgId = user?.activeCourseOrgId ?? null;
    const coachOrgId = user?.activeCoachOrgId ?? null;

    const [activeCourseOrg, activeCoachOrg] = await Promise.all([
      courseOrgId
        ? firestoreService.getById('organizations', courseOrgId).catch(() => null)
        : Promise.resolve(null),
      coachOrgId
        ? coachOrgId === courseOrgId
          ? Promise.resolve(null)
          : firestoreService.getById('organizations', coachOrgId).catch(() => null)
        : Promise.resolve(null),
    ]);

    const resolvedCoachOrg =
      coachOrgId && coachOrgId === courseOrgId ? activeCourseOrg : activeCoachOrg;

    return {
      user,
      profileCompletionPercent: calculateProfileCompletionPercent(user),
      activeMemberships: membershipsPage.items,
      activeCourseOrg,
      activeCoachOrg: resolvedCoachOrg,
      activeCoachLink,
      activeTutorLinks,
      activeTutorsCount: activeTutorLinks.length,
      familyLinks: activeFamilyLinks,
      totalSuccessfulReferrals,
      curriculumLevels: levelsPage.items,
    };
  }

  async updateStudentProfile(
    uid: string,
    patch: UpdateStudentProfilePatch
  ): Promise<UserDoc | null> {
    const cleanUid = uid.trim();
    if (!cleanUid) {
      throw new AppError('INVALID_ARGUMENT', 'Kullanıcı kimliği eksik.');
    }

    const safePayload: Partial<UserDoc> = {};

    if (patch.firstName !== undefined) {
      const cleanFirst = patch.firstName.trim();
      if (cleanFirst.length < 1 || cleanFirst.length > 80) {
        throw new AppError(
          'INVALID_ARGUMENT',
          'Ad alanı 1 ile 80 karakter arasında olmalıdır.'
        );
      }
      safePayload.firstName = cleanFirst;
    }

    if (patch.lastName !== undefined) {
      const cleanLast = patch.lastName.trim();
      if (cleanLast.length < 1 || cleanLast.length > 80) {
        throw new AppError(
          'INVALID_ARGUMENT',
          'Soyad alanı 1 ile 80 karakter arasında olmalıdır.'
        );
      }
      safePayload.lastName = cleanLast;
    }

    if (patch.phone !== undefined) {
      const cleanPhone = patch.phone?.trim() ?? '';
      safePayload.phone = cleanPhone.length > 0 ? cleanPhone.slice(0, 32) : null;
    }

    if (patch.city !== undefined) {
      const cleanCity = patch.city.trim();
      if (cleanCity.length < 2 || cleanCity.length > 64) {
        throw new AppError(
          'INVALID_ARGUMENT',
          'Şehir adı en az 2 karakter olmalıdır.'
        );
      }
      safePayload.city = cleanCity;
    }

    if (patch.district !== undefined) {
      const cleanDistrict = patch.district?.trim() ?? '';
      safePayload.district =
        cleanDistrict.length > 0 ? cleanDistrict.slice(0, 64) : null;
    }

    if (patch.avatarUrl !== undefined) {
      const cleanAvatar = patch.avatarUrl?.trim() ?? '';
      safePayload.avatarUrl =
        cleanAvatar.length > 0 ? cleanAvatar.slice(0, 512) : null;
    }

    if (patch.studentProfile !== undefined) {
      if (patch.studentProfile === null) {
        safePayload.studentProfile = null;
      } else {
        const sp = patch.studentProfile;
        const cleanProfile: StudentProfile = {
          gradeId: sp.gradeId?.trim() || undefined,
          trackId: sp.trackId?.trim() || undefined,
          branchCode: sp.branchCode?.trim() || undefined,
          curriculumVersion: sp.curriculumVersion?.trim() || undefined,
          targetExamLevelIds: Array.isArray(sp.targetExamLevelIds)
            ? Array.from(
                new Set(
                  sp.targetExamLevelIds
                    .map((id) => id.trim())
                    .filter(Boolean)
                )
              ).slice(0, 10)
            : undefined,
          ydtLanguage: sp.ydtLanguage?.trim() || null,
          targetUniversity: sp.targetUniversity?.trim() || undefined,
          targetDepartment: sp.targetDepartment?.trim() || undefined,
          targetTyt:
            typeof sp.targetTyt === 'number' && Number.isFinite(sp.targetTyt)
              ? Math.max(0, Math.min(120, Number(sp.targetTyt)))
              : undefined,
          targetAyt:
            typeof sp.targetAyt === 'number' && Number.isFinite(sp.targetAyt)
              ? Math.max(0, Math.min(80, Number(sp.targetAyt)))
              : undefined,
          learningStyle: sp.learningStyle?.trim() || undefined,
        };

        if (sp.routines) {
          cleanProfile.routines = {
            wakeUpTime: sp.routines.wakeUpTime?.trim() || undefined,
            sleepTime: sp.routines.sleepTime?.trim() || undefined,
            schoolHoursPerDay:
              typeof sp.routines.schoolHoursPerDay === 'number' &&
              Number.isFinite(sp.routines.schoolHoursPerDay)
                ? Math.max(0, Math.min(16, sp.routines.schoolHoursPerDay))
                : undefined,
            dailyStudyTargetMinutes:
              typeof sp.routines.dailyStudyTargetMinutes === 'number' &&
              Number.isFinite(sp.routines.dailyStudyTargetMinutes)
                ? Math.max(0, Math.min(960, sp.routines.dailyStudyTargetMinutes))
                : undefined,
            dailyQuestionTarget:
              typeof sp.routines.dailyQuestionTarget === 'number' &&
              Number.isFinite(sp.routines.dailyQuestionTarget)
                ? Math.max(0, Math.min(2000, sp.routines.dailyQuestionTarget))
                : undefined,
            restDays: Array.isArray(sp.routines.restDays)
              ? sp.routines.restDays.slice(0, 7)
              : undefined,
          };
        }

        safePayload.studentProfile = cleanProfile;
      }
    }

    await firestoreService.update('users', cleanUid, safePayload);
    await authStore.refreshIdentity();
    return firestoreService.getById('users', cleanUid);
  }

  async uploadUserAvatar(
    uid: string,
    file: File,
    onProgress?: (percent: number) => void
  ): Promise<UploadMediaAssetResult> {
    const cleanUid = uid.trim();
    if (!cleanUid) {
      throw new AppError('INVALID_ARGUMENT', 'Kullanıcı kimliği eksik.');
    }

    const uploadResult = await uploadMediaAsset({
      file,
      folder: 'avatars',
      storagePrefix: `avatars/${cleanUid}`,
      allowedMimeTypes: AVATAR_ALLOWED_MIMES,
      maxSizeBytes: AVATAR_MAX_BYTES,
      orgId: null,
      onProgress,
    });

    await firestoreService.update('users', cleanUid, {
      avatarUrl: uploadResult.publicUrl,
    });
    await authStore.refreshIdentity();

    return uploadResult;
  }

  // =========================================================================
  // 2. AYARLAR, CİHAZLAR VE BİLDİRİMLER (/ogrenci/ayarlar)
  // =========================================================================

  async updateUserPreferences(
    uid: string,
    patch: UpdateUserPreferencesPatch
  ): Promise<void> {
    const cleanUid = uid.trim();
    if (!cleanUid) {
      throw new AppError('INVALID_ARGUMENT', 'Kullanıcı kimliği eksik.');
    }

    const updatePayload: Partial<UserDoc> = {};

    if (patch.locale !== undefined) {
      const cleanLocale = patch.locale.trim().toLowerCase();
      if (cleanLocale.length < 2 || cleanLocale.length > 10) {
        throw new AppError('INVALID_ARGUMENT', 'Geçersiz dil kodu.');
      }
      updatePayload.locale = cleanLocale;
    }

    if (patch.completedTours !== undefined) {
      updatePayload.completedTours = patch.completedTours;
    }

    await firestoreService.update('users', cleanUid, updatePayload);

    if (updatePayload.locale) {
      await i18nStore.setLocale(updatePayload.locale);
    }

    await authStore.refreshIdentity();
  }

  async listUserDevices(uid: string): Promise<UserDeviceDoc[]> {
    const cleanUid = uid.trim();
    if (!cleanUid) return [];

    try {
      const page = await firestoreService.getPaginated('user_devices', {
        where: [{ field: 'userId', op: '==', value: cleanUid }],
        orderBy: [{ field: 'updatedAt', direction: 'desc' }],
        limit: 20,
      });
      return page.items;
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated('user_devices', {
          where: [{ field: 'userId', op: '==', value: cleanUid }],
          limit: 20,
        });
        return [...fallback.items].sort((a, b) => {
          const aMs = typeof a.updatedAt?.toMillis === 'function' ? a.updatedAt.toMillis() : 0;
          const bMs = typeof b.updatedAt?.toMillis === 'function' ? b.updatedAt.toMillis() : 0;
          return bMs - aMs;
        });
      }
      throw error;
    }
  }

  async registerCurrentWebDevice(
    uid: string,
    deviceName: string
  ): Promise<string> {
    const cleanUid = uid.trim();
    const cleanName = deviceName.trim().slice(0, 120) || 'Web Tarayıcı Oturumu';
    if (!cleanUid) {
      throw new AppError('INVALID_ARGUMENT', 'Kullanıcı kimliği eksik.');
    }

    const syntheticToken = `web_PushToken_${cleanUid.slice(0, 16)}_${Date.now()}`;
    return firestoreService.create(
      'user_devices',
      {
        userId: cleanUid,
        fcmToken: syntheticToken,
        platform: DEVICE_PLATFORMS.WEB,
        deviceName: cleanName,
        isActive: true,
      },
      { audit: false }
    );
  }

  async deactivateDevice(deviceId: string): Promise<void> {
    const cleanId = deviceId.trim();
    if (!cleanId) {
      throw new AppError('INVALID_ARGUMENT', 'Cihaz kimliği eksik.');
    }
    const existing = await firestoreService.getById('user_devices', cleanId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Cihaz kaydı bulunamadı.');
    }
    await firestoreService.setWithId(
      'user_devices',
      cleanId,
      {
        userId: existing.userId,
        fcmToken: existing.fcmToken,
        platform: existing.platform,
        deviceName: existing.deviceName,
        isActive: false,
      },
      { audit: false }
    );
  }

  async listStudentNotificationsPaginated(
    uid: string,
    options: ListStudentNotificationsOptions = {}
  ): Promise<
    PaginatedResult<NotificationDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const cleanUid = uid.trim();
    const safeLimit = options.limit ?? 20;
    const whereClauses: WhereClause[] = [
      { field: 'userId', op: '==', value: cleanUid },
    ];
    if (options.unreadOnly) {
      whereClauses.push({ field: 'isRead', op: '==', value: false });
    }

    try {
      return await firestoreService.getPaginated('notifications', {
        where: whereClauses,
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: options.cursor ?? null,
      });
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated('notifications', {
          where: [{ field: 'userId', op: '==', value: cleanUid }],
          limit: Math.min(safeLimit * 2, 50),
          cursor: options.cursor ?? null,
        });
        const items = options.unreadOnly
          ? fallback.items.filter((n) => !n.isRead)
          : fallback.items;
        return {
          items: items.slice(0, safeLimit),
          nextCursor: fallback.nextCursor,
          lastCursor: fallback.lastCursor,
          hasMore: fallback.hasMore,
        };
      }
      throw error;
    }
  }

  async markNotificationRead(notificationId: string): Promise<void> {
    const cleanId = notificationId.trim();
    if (!cleanId) return;
    await firestoreService.update(
      'notifications',
      cleanId,
      { isRead: true },
      { audit: false }
    );
  }

  async markAllUnreadNotificationsRead(uid: string): Promise<number> {
    const cleanUid = uid.trim();
    if (!cleanUid) return 0;

    const unreadPage = await this.listStudentNotificationsPaginated(cleanUid, {
      unreadOnly: true,
      limit: 50,
    });

    if (unreadPage.items.length === 0) {
      return 0;
    }

    const { batch, commit } = firestoreService.createWriteBatch();
    for (const item of unreadPage.items) {
      batch.update(doc(db, 'notifications', item.id), { isRead: true });
    }

    await commit('studentAccount.markAllUnreadNotificationsRead');
    return unreadPage.items.length;
  }

  // =========================================================================
  // 3. HAKLAR, SPONSORLU AI KOTASI VE BONUS CÜZDAN (/ogrenci/abonelikler)
  // =========================================================================

  async getStudentEntitlements(uid: string): Promise<StudentEntitlementsBundle> {
    const cleanUid = uid.trim();
    if (!cleanUid) {
      throw new AppError('INVALID_ARGUMENT', 'Kullanıcı kimliği eksik.');
    }

    const loadStudentEntitlementSub = async (): Promise<SubscriptionDoc | null> => {
      try {
        const page = await firestoreService.getPaginated('subscriptions', {
          where: [
            { field: 'userId', op: '==', value: cleanUid },
            {
              field: 'subscriberType',
              op: '==',
              value: SUBSCRIBER_TYPES.STUDENT_ENTITLEMENT,
            },
            { field: 'status', op: '==', value: 'active' },
          ],
          limit: 5,
        });
        return page.items[0] ?? null;
      } catch {
        const fallback = await firestoreService
          .getPaginated('subscriptions', {
            where: [{ field: 'userId', op: '==', value: cleanUid }],
            limit: 10,
          })
          .catch(() => ({ items: [] as SubscriptionDoc[] }));
        return (
          fallback.items.find(
            (s) =>
              s.subscriberType === SUBSCRIBER_TYPES.STUDENT_ENTITLEMENT &&
              s.status === 'active'
          ) ??
          fallback.items[0] ??
          null
        );
      }
    };

    const loadBonusTransactions = async (): Promise<WalletTransactionDoc[]> => {
      try {
        const page = await firestoreService.getPaginated('wallet_transactions', {
          where: [{ field: 'walletId', op: '==', value: cleanUid }],
          orderBy: [{ field: 'createdAt', direction: 'desc' }],
          limit: 25,
        });
        return page.items;
      } catch {
        const fallback = await firestoreService
          .getPaginated('wallet_transactions', {
            where: [{ field: 'walletId', op: '==', value: cleanUid }],
            limit: 25,
          })
          .catch(() => ({ items: [] as WalletTransactionDoc[] }));
        return fallback.items;
      }
    };

    const [persistedSub, linksPage, wallet, bonusTransactions] = await Promise.all([
      loadStudentEntitlementSub(),
      firestoreService
        .getPaginated('student_provider_links', {
          where: [{ field: 'studentId', op: '==', value: cleanUid }],
          limit: 25,
        })
        .catch(() => ({ items: [] as StudentProviderLinkDoc[] })),
      firestoreService.getById('wallets', cleanUid).catch(() => null),
      loadBonusTransactions(),
    ]);

    const activeCoachLink =
      linksPage.items.find(
        (l) =>
          l.providerRole === PROVIDER_ROLES.COACH &&
          (l.accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
            l.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD ||
            l.accessStatus === LINK_ACCESS_STATUSES.FROZEN_LOCKED)
      ) ?? null;

    const subscription = persistedSub ?? buildDefaultStudentEntitlement(cleanUid);

    return {
      subscription,
      isDefaultFreeEntitlement: !persistedSub,
      aiQuotaUsagePercent: calculateAiQuotaUsagePercent(subscription),
      activeCoachLink,
      remainingCoachPeriodDays: calculateRemainingCoachPeriodDays(activeCoachLink),
      wallet,
      bonusTransactions,
    };
  }
}

export const studentAccountService = new StudentAccountService();
