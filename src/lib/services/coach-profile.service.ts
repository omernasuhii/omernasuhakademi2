// FILE: src/lib/services/coach-profile.service.ts
import { authStore } from '@/lib/stores/auth.store';
import {
  CONTEXT_TYPES,
  DELIVERY_MODES,
  MEMBERSHIP_STATUSES,
  PROVIDER_ROLES,
   type DeliveryMode,
} from '@/lib/types/constants';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
} from '@/lib/types/domains/academic';
import type {
  PricingVariation,
  ProviderScheduleDoc,
  ServiceDoc,
  TimeRange,
  WeeklyHoursMap,
} from '@/lib/types/domains/engagement';
import type {
  MembershipDoc,
  ProviderProfileDoc,
  UserDoc,
} from '@/lib/types/domains/identity';
import type { ISODateString } from '@/lib/types/primitives';
import { buildProviderScheduleId } from '@/lib/utils/ids';
import { computeChangesDiff } from '@/lib/utils/service-guards';
import { auditService } from './audit.service';
import { AppError } from './error.service';
import { firestoreService } from './firestore.service';

export const WEEKDAY_KEYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

export type WeekdayKey = (typeof WEEKDAY_KEYS)[number];

export const COACH_SERVICE_TYPES = [
  'coaching_session',
  'intro_call',
  'parent_meeting',
] as const;

export type CoachServiceType = (typeof COACH_SERVICE_TYPES)[number];

export interface CoachDiscoveryProfileInput {
  city: string;
  district: string | null;
  deliveryModes: DeliveryMode[];
  subjectIds: string[];
  levelIds: string[];
  headline: string | null;
  bio: string | null;
  experienceYears: number;
  displayMonthlyCoachingFee: number | null;
  isDiscoverable: boolean;
  acceptingNewStudents: boolean;
  maxStudentCapacity: number;
}

export interface UpdateCoachPersonalPatch {
  firstName?: string;
  lastName?: string;
  phone?: string | null;
  city?: string;
  district?: string | null;
  avatarUrl?: string | null;
}

export interface UpsertIndependentCoachServiceInput {
  id?: string;
  title: string;
  description: string | null;
  serviceType: CoachServiceType | string;
  subjectId?: string | null;
  durationMinutes: number;
  bufferMinutes: number;
  basePrice: number;
  pricingVariations?: PricingVariation[];
  isOnlineAvailable: boolean;
  maxParticipants: number;
  cancellationPolicy: string | null;
  isActive: boolean;
}

export interface SaveCoachScheduleInput {
  weeklyHours: WeeklyHoursMap;
  blockedDates: ISODateString[];
  changeWindowHours?: number;
}

export interface WeeklyHoursValidationResult {
  valid: boolean;
  errorDayKey?: WeekdayKey;
  errorMessage?: string;
}

export interface CoachProfileBundle {
  user: UserDoc | null;
  providerProfile: ProviderProfileDoc;
  isPersistedProfile: boolean;
  capacityUtilizationPercent: number;
  independentServices: ServiceDoc[];
  schedules: ProviderScheduleDoc[];
  affiliatedMemberships: MembershipDoc[];
  curriculumLevels: CurriculumLevelDoc[];
  curriculumSubjects: CurriculumSubjectDoc[];
}

const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ISO_DATE_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function parseMinutesFromHHMM(hhmm: string): number {
  const parts = hhmm.split(':');
  return Number(parts[0] ?? 0) * 60 + Number(parts[1] ?? 0);
}

/**
 * Saf Fonksiyon: Koçun aktif öğrenci sayısının maksimum kapasiteye oranını (0-100%) hesaplar.
 */
export function calculateCapacityUtilizationPercent(
  activeStudentCount: number,
  maxStudentCapacity: number
): number {
  if (!Number.isFinite(maxStudentCapacity) || maxStudentCapacity <= 0) {
    return 0;
  }
  const active = Math.max(0, activeStudentCount || 0);
  return Math.min(100, Math.round((active / maxStudentCapacity) * 100));
}

/**
 * Saf Fonksiyon: Haftalık çalışma saatlerinin HH:mm formatını, start < end koşulunu ve çakışmaları doğrular.
 */
export function validateWeeklyHours(
  weeklyHours: WeeklyHoursMap
): WeeklyHoursValidationResult {
  for (const dayKey of WEEKDAY_KEYS) {
    const ranges = weeklyHours[dayKey] ?? [];
    if (!Array.isArray(ranges) || ranges.length === 0) continue;

    const normalized: Array<{ startMin: number; endMin: number; raw: TimeRange }> = [];

    for (const range of ranges) {
      const start = range.start?.trim() ?? '';
      const end = range.end?.trim() ?? '';
      if (!TIME_HHMM_REGEX.test(start) || !TIME_HHMM_REGEX.test(end)) {
        return {
          valid: false,
          errorDayKey: dayKey,
          errorMessage: 'Saat aralıkları SS:DD (09:00) formatında olmalıdır.',
        };
      }
      const startMin = parseMinutesFromHHMM(start);
      const endMin = parseMinutesFromHHMM(end);
      if (startMin >= endMin) {
        return {
          valid: false,
          errorDayKey: dayKey,
          errorMessage: `Başlangıç saati (${start}) bitiş saatinden (${end}) önce olmalıdır.`,
        };
      }
      normalized.push({ startMin, endMin, raw: { start, end } });
    }

    normalized.sort((a, b) => a.startMin - b.startMin);
    for (let i = 1; i < normalized.length; i += 1) {
      const prev = normalized[i - 1];
      const curr = normalized[i];
      if (prev && curr && curr.startMin < prev.endMin) {
        return {
          valid: false,
          errorDayKey: dayKey,
          errorMessage: `Aynı gün içinde çakışan saat aralıkları mevcut (${prev.raw.start}-${prev.raw.end} ile ${curr.raw.start}-${curr.raw.end}).`,
        };
      }
    }
  }

  return { valid: true };
}

function buildDefaultDraftProviderProfile(
  uid: string,
  userDoc: UserDoc | null
): ProviderProfileDoc {
  return {
    id: uid,
    userId: uid,
    providerRoles: [PROVIDER_ROLES.COACH],
    city: userDoc?.city || 'Aksaray',
    district: userDoc?.district || 'Merkez',
    deliveryModes: [DELIVERY_MODES.ONLINE, DELIVERY_MODES.IN_PERSON],
    subjectIds: [],
    levelIds: [],
    headline: '',
    bio: '',
    coachCode: null,
    schedulingMode: 'flexible',
    experienceYears: 1,
    displayHourlyRate: null,
    displayMonthlyCoachingFee: null,
    affiliatedOrgIds: [],
    isVerified: false,
    isDiscoverable: false,
    acceptingNewStudents: true,
    maxStudentCapacity: 20,
    activeStudentCount: 0,
    avgRating: 0,
    reviewCount: 0,
    isDeleted: false,
    createdAt: userDoc?.createdAt ?? ({ toMillis: () => Date.now() } as never),
    updatedAt: userDoc?.updatedAt ?? ({ toMillis: () => Date.now() } as never),
  };
}

class CoachProfileService {
  // =========================================================================
  // 1. KOÇ PROFİL PAKETİ & KEŞİF VİTRİN KARTI (provider_profiles/{uid})
  // =========================================================================

  async getCoachProfileBundle(uid: string): Promise<CoachProfileBundle> {
    const cleanUid = uid.trim();
    if (!cleanUid) {
      throw new AppError('INVALID_ARGUMENT', 'Koç kullanıcı kimliği eksik.');
    }

    const loadServices = async (): Promise<ServiceDoc[]> => {
      try {
        const res = await firestoreService.getPaginated('services', {
          where: [
            { field: 'ownerProviderId', op: '==', value: cleanUid },
            { field: 'providerRole', op: '==', value: PROVIDER_ROLES.COACH },
          ],
          orderBy: [{ field: 'updatedAt', direction: 'desc' }],
          limit: 30,
        });
        return res.items;
      } catch {
        const fallback = await firestoreService
          .getPaginated('services', {
            where: [{ field: 'ownerProviderId', op: '==', value: cleanUid }],
            limit: 30,
          })
          .catch(() => ({ items: [] as ServiceDoc[] }));
        return fallback.items.filter(
          (s) => s.providerRole === PROVIDER_ROLES.COACH
        );
      }
    };

    const [
      user,
      persistedProfile,
      independentServices,
      membershipsPage,
      levelsPage,
      subjectsPage,
    ] = await Promise.all([
      firestoreService.getById('users', cleanUid).catch(() => null),
      firestoreService.getById('provider_profiles', cleanUid).catch(() => null),
      loadServices(),
      firestoreService
        .getPaginated('memberships', {
          where: [
            { field: 'userId', op: '==', value: cleanUid },
            { field: 'status', op: '==', value: MEMBERSHIP_STATUSES.ACTIVE },
          ],
          limit: 20,
        })
        .catch(() => ({ items: [] as MembershipDoc[] })),
      firestoreService
        .getPaginated('curriculum_levels', {
          where: [{ field: 'isActive', op: '==', value: true }],
          orderBy: [{ field: 'sortOrder', direction: 'asc' }],
          limit: 25,
        })
        .catch(() => ({ items: [] as CurriculumLevelDoc[] })),
      firestoreService
        .getPaginated('curriculum_subjects', {
          where: [{ field: 'isActive', op: '==', value: true }],
          orderBy: [{ field: 'sortOrder', direction: 'asc' }],
          limit: 50,
        })
        .catch(() => ({ items: [] as CurriculumSubjectDoc[] })),
    ]);

    const scheduleIdsToLoad = new Set<string>([
      buildProviderScheduleId(null, cleanUid),
    ]);
    for (const mem of membershipsPage.items) {
      if (mem.orgId && !mem.orgId.includes('_')) {
        scheduleIdsToLoad.add(buildProviderScheduleId(mem.orgId, cleanUid));
      }
    }

    const loadedSchedules = await Promise.all(
      Array.from(scheduleIdsToLoad).map((schedId) =>
        firestoreService.getById('provider_schedules', schedId).catch(() => null)
      )
    );

    const schedules = loadedSchedules.filter(
      (s): s is ProviderScheduleDoc => s !== null
    );

    const providerProfile =
      persistedProfile ?? buildDefaultDraftProviderProfile(cleanUid, user);

    return {
      user,
      providerProfile,
      isPersistedProfile: Boolean(persistedProfile),
      capacityUtilizationPercent: calculateCapacityUtilizationPercent(
        providerProfile.activeStudentCount,
        providerProfile.maxStudentCapacity
      ),
      independentServices,
      schedules,
      affiliatedMemberships: membershipsPage.items,
      curriculumLevels: levelsPage.items,
      curriculumSubjects: subjectsPage.items,
    };
  }

  async updateCoachPersonalInfo(
    uid: string,
    patch: UpdateCoachPersonalPatch
  ): Promise<UserDoc | null> {
    const cleanUid = uid.trim();
    if (!cleanUid) {
      throw new AppError('INVALID_ARGUMENT', 'Kullanıcı kimliği eksik.');
    }

    const safePayload: Partial<UserDoc> = {};

    if (patch.firstName !== undefined) {
      const cleanFirst = patch.firstName.trim();
      if (!cleanFirst || cleanFirst.length > 80) {
        throw new AppError('INVALID_ARGUMENT', 'Ad alanı zorunludur (1-80 karakter).');
      }
      safePayload.firstName = cleanFirst;
    }

    if (patch.lastName !== undefined) {
      const cleanLast = patch.lastName.trim();
      if (!cleanLast || cleanLast.length > 80) {
        throw new AppError('INVALID_ARGUMENT', 'Soyad alanı zorunludur (1-80 karakter).');
      }
      safePayload.lastName = cleanLast;
    }

    if (patch.phone !== undefined) {
      const cleanPhone = patch.phone?.trim() ?? '';
      safePayload.phone = cleanPhone ? cleanPhone.slice(0, 32) : null;
    }

    if (patch.city !== undefined) {
      const cleanCity = patch.city.trim();
      if (cleanCity.length < 2 || cleanCity.length > 64) {
        throw new AppError('INVALID_ARGUMENT', 'Şehir alanı en az 2 karakter olmalıdır.');
      }
      safePayload.city = cleanCity;
    }

    if (patch.district !== undefined) {
      const cleanDistrict = patch.district?.trim() ?? '';
      safePayload.district = cleanDistrict ? cleanDistrict.slice(0, 64) : null;
    }

    if (patch.avatarUrl !== undefined) {
      const cleanAvatar = patch.avatarUrl?.trim() ?? '';
      safePayload.avatarUrl = cleanAvatar ? cleanAvatar.slice(0, 512) : null;
    }

    await firestoreService.update('users', cleanUid, safePayload);
    await authStore.refreshIdentity();
    return firestoreService.getById('users', cleanUid);
  }

  async saveCoachDiscoveryProfile(
    uid: string,
    input: CoachDiscoveryProfileInput
  ): Promise<ProviderProfileDoc> {
    const cleanUid = uid.trim();
    if (!cleanUid) {
      throw new AppError('INVALID_ARGUMENT', 'Koç kimliği eksik.');
    }

    const cleanCity = input.city.trim();
    if (cleanCity.length < 2 || cleanCity.length > 64) {
      throw new AppError('INVALID_ARGUMENT', 'Çalışma şehri en az 2 karakter olmalıdır.');
    }

    const cleanDistrict = input.district?.trim() || null;
    const validDeliveryModes = input.deliveryModes.filter(
      (m): m is DeliveryMode =>
        m === DELIVERY_MODES.IN_PERSON || m === DELIVERY_MODES.ONLINE
    );

    if (validDeliveryModes.length === 0) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'En az bir çalışma şekli (Yüz Yüze veya Online) seçilmelidir.'
      );
    }

    const safeExperience = Math.max(
      0,
      Math.min(60, Math.round(Number(input.experienceYears) || 0))
    );
    const safeCapacity = Math.max(
      0,
      Math.min(5000, Math.round(Number(input.maxStudentCapacity) || 0))
    );
    const safeMonthlyFee =
      input.displayMonthlyCoachingFee !== null &&
      input.displayMonthlyCoachingFee !== undefined &&
      Number.isFinite(Number(input.displayMonthlyCoachingFee)) &&
      Number(input.displayMonthlyCoachingFee) >= 0
        ? Math.round(Number(input.displayMonthlyCoachingFee))
        : null;

    const [existing, ownerUser] = await Promise.all([
      firestoreService.getById('provider_profiles', cleanUid),
      firestoreService.getById('users', cleanUid).catch(() => null),
    ]);
    const ownerDisplayName =
      [ownerUser?.firstName, ownerUser?.lastName]
        .filter((v): v is string => Boolean(v && v.trim()))
        .join(' ')
        .trim()
        .slice(0, 120) || null;
    const ownerAvatarUrl =
      ownerUser?.avatarUrl && ownerUser.avatarUrl.length <= 512
        ? ownerUser.avatarUrl
        : null;

    if (!existing) {
      // Yeni oluşturmada salt okunur alanlar sıfır/false olarak kilitlenir
      await firestoreService.setWithId('provider_profiles', cleanUid, {
        userId: cleanUid,
        displayName: ownerDisplayName,
        avatarUrl: ownerAvatarUrl,
        providerRoles: [PROVIDER_ROLES.COACH],
        city: cleanCity,
        district: cleanDistrict,
        deliveryModes: validDeliveryModes,
        subjectIds: input.subjectIds.slice(0, 50),
        levelIds: input.levelIds.slice(0, 25),
        headline: input.headline?.trim().slice(0, 180) || null,
        bio: input.bio?.trim().slice(0, 2000) || null,
        experienceYears: safeExperience,
        displayHourlyRate: null,
        displayMonthlyCoachingFee: safeMonthlyFee,
        affiliatedOrgIds: [],
        isVerified: false,
        isDiscoverable: Boolean(input.isDiscoverable),
        acceptingNewStudents: Boolean(input.acceptingNewStudents),
        maxStudentCapacity: safeCapacity,
        activeStudentCount: 0,
        avgRating: 0,
        reviewCount: 0,
        isDeleted: false,
      });
    } else {
      // Güncellemede salt okunur alanlar (isVerified, affiliatedOrgIds, activeStudentCount, avgRating, reviewCount, isDeleted) kesinlikle hariç tutulur
      const nextRoles = Array.from(
        new Set([...(existing.providerRoles ?? []), PROVIDER_ROLES.COACH])
      ).slice(0, 5);

      await firestoreService.update('provider_profiles', cleanUid, {
        ...(ownerDisplayName ? { displayName: ownerDisplayName } : {}),
        ...(ownerAvatarUrl ? { avatarUrl: ownerAvatarUrl } : {}),
        providerRoles: nextRoles,
        city: cleanCity,
        district: cleanDistrict,
        deliveryModes: validDeliveryModes,
        subjectIds: input.subjectIds.slice(0, 50),
        levelIds: input.levelIds.slice(0, 25),
        headline: input.headline?.trim().slice(0, 180) || null,
        bio: input.bio?.trim().slice(0, 2000) || null,
        experienceYears: safeExperience,
        displayMonthlyCoachingFee: safeMonthlyFee,
        isDiscoverable: Boolean(input.isDiscoverable),
        acceptingNewStudents: Boolean(input.acceptingNewStudents),
        maxStudentCapacity: safeCapacity,
      });
    }

    await authStore.refreshIdentity();
    const saved = await firestoreService.getById('provider_profiles', cleanUid);
    if (!saved) {
      throw new AppError('NOT_FOUND', 'Kaydedilen koç profili doğrulanamadı.');
    }
    return saved;
  }

  // =========================================================================
  // 2. BAĞIMSIZ KOÇLUK HİZMETLERİ (services — NO isDeleted)
  // =========================================================================

  async upsertIndependentCoachService(
    uid: string,
    input: UpsertIndependentCoachServiceInput
  ): Promise<ServiceDoc> {
    const cleanUid = uid.trim();
    const cleanTitle = input.title.trim();

    if (!cleanUid) {
      throw new AppError('INVALID_ARGUMENT', 'Koç kimliği eksik.');
    }
    if (cleanTitle.length < 2 || cleanTitle.length > 160) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Hizmet başlığı 2 ile 160 karakter arasında olmalıdır.'
      );
    }

    const durationMinutes = Math.max(
      10,
      Math.min(240, Math.round(Number(input.durationMinutes) || 45))
    );
    const bufferMinutes = Math.max(
      0,
      Math.min(120, Math.round(Number(input.bufferMinutes) || 0))
    );
    const basePrice = Math.max(0, Math.round(Number(input.basePrice) || 0));
    const maxParticipants = Math.max(
      1,
      Math.min(50, Math.round(Number(input.maxParticipants) || 1))
    );

    const payload = {
      orgId: null,
      contextType: CONTEXT_TYPES.INDEPENDENT,
      ownerProviderId: cleanUid,
      title: cleanTitle,
      description: input.description?.trim().slice(0, 1000) || null,
      serviceType: input.serviceType.trim() || 'coaching_session',
      providerRole: PROVIDER_ROLES.COACH,
      subjectId: input.subjectId?.trim() || null,
      durationMinutes,
      bufferMinutes,
      basePrice,
      pricingVariations: Array.isArray(input.pricingVariations)
        ? input.pricingVariations.slice(0, 10)
        : [],
      isOnlineAvailable: Boolean(input.isOnlineAvailable),
      assignedProviderIds: [cleanUid],
      maxParticipants,
      cancellationPolicy: input.cancellationPolicy?.trim().slice(0, 500) || null,
      isActive: Boolean(input.isActive),
    };

    let targetId = input.id?.trim() ?? '';
    if (targetId) {
      const existing = await firestoreService.getById('services', targetId);
      if (!existing || existing.ownerProviderId !== cleanUid) {
        throw new AppError('PERMISSION_DENIED', 'Bu hizmeti düzenleme yetkiniz yok.');
      }
      await firestoreService.update('services', targetId, payload);
    } else {
      targetId = await firestoreService.create('services', payload);
    }

    const saved = await firestoreService.getById('services', targetId);
    if (!saved) {
      throw new AppError('NOT_FOUND', 'Kaydedilen hizmet doğrulanamadı.');
    }
    return saved;
  }

  async toggleServiceActive(
    uid: string,
    serviceId: string,
    isActive: boolean
  ): Promise<void> {
    const cleanUid = uid.trim();
    const cleanId = serviceId.trim();
    const existing = await firestoreService.getById('services', cleanId);
    if (!existing || existing.ownerProviderId !== cleanUid) {
      throw new AppError('PERMISSION_DENIED', 'Bu hizmeti güncelleme yetkiniz yok.');
    }
    await firestoreService.update('services', cleanId, {
      isActive: Boolean(isActive),
    });
  }

  // =========================================================================
  // 3. HAFTALIK ÇALIŞMA SAATLERİ & KAPALI GÜNLER (provider_schedules)
  // =========================================================================

  async saveCoachWeeklySchedule(
    uid: string,
    orgIdOrNull: string | null,
    input: SaveCoachScheduleInput
  ): Promise<ProviderScheduleDoc> {
    const cleanUid = uid.trim();
    if (!cleanUid) {
      throw new AppError('INVALID_ARGUMENT', 'Koç kimliği eksik.');
    }

    const validation = validateWeeklyHours(input.weeklyHours);
    if (!validation.valid) {
      throw new AppError(
        'INVALID_ARGUMENT',
        validation.errorMessage ?? 'Haftalık çalışma saatleri geçersiz.'
      );
    }

    const cleanWeeklyHours: WeeklyHoursMap = {};
    for (const dayKey of WEEKDAY_KEYS) {
      const ranges = input.weeklyHours[dayKey] ?? [];
      cleanWeeklyHours[dayKey] = ranges
        .map((r) => ({ start: r.start.trim(), end: r.end.trim() }))
        .sort(
          (a, b) =>
            parseMinutesFromHHMM(a.start) - parseMinutesFromHHMM(b.start)
        );
    }

    const cleanBlockedDates = Array.from(
      new Set(
        (input.blockedDates ?? [])
          .map((d) => d.trim())
          .filter((d) => ISO_DATE_REGEX.test(d))
      )
    )
      .sort()
      .slice(0, 120);

    const scheduleId = buildProviderScheduleId(orgIdOrNull, cleanUid);
    const contextType =
      orgIdOrNull && orgIdOrNull.trim()
        ? CONTEXT_TYPES.ORGANIZATION
        : CONTEXT_TYPES.INDEPENDENT;
    const cleanOrgId =
      orgIdOrNull && orgIdOrNull.trim() ? orgIdOrNull.trim() : null;

    const existing = await firestoreService.getById(
      'provider_schedules',
      scheduleId
    );

    const safeChangeWindowHours =
      typeof input.changeWindowHours === 'number' &&
      Number.isFinite(input.changeWindowHours)
        ? Math.max(0, Math.min(168, Math.round(input.changeWindowHours)))
        : 24;

    await firestoreService.setWithId(
      'provider_schedules',
      scheduleId,
      {
        orgId: cleanOrgId,
        contextType,
        providerId: cleanUid,
        providerRole: PROVIDER_ROLES.COACH,
        weeklyHours: cleanWeeklyHours,
        blockedDates: cleanBlockedDates,
        changeWindowHours: safeChangeWindowHours,
      },
      { audit: false, orgId: cleanOrgId }
    );

    await auditService.record({
      orgId: cleanOrgId,
      performedBy: cleanUid,
      actionType: existing ? 'update' : 'create',
      targetCollection: 'provider_schedules',
      targetDocId: scheduleId,
      changesDiff: computeChangesDiff(
        existing ? { blockedDatesCount: existing.blockedDates.length } : null,
        {
          blockedDatesCount: cleanBlockedDates.length,
          contextType,
        }
      ),
    });

    const saved = await firestoreService.getById('provider_schedules', scheduleId);
    if (!saved) {
      throw new AppError('NOT_FOUND', 'Kaydedilen çalışma saatleri doğrulanamadı.');
    }
    return saved;
  }
}

export const coachProfileService = new CoachProfileService();
