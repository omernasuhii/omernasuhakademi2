// FILE: src/lib/services/library-admin.service.ts
import {
  doc,
  serverTimestamp,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import type { SubscriptionDoc } from '@/lib/types/domains/commerce';
import type {
  AnnouncementDoc,
  ProviderScheduleDoc,
  ServiceDoc,
  WeeklyHoursMap,
} from '@/lib/types/domains/engagement';
import type {
  MembershipDoc,
  OrgBranding,
  OrgContact,
  OrganizationDoc,
} from '@/lib/types/domains/identity';
import type {
  LibraryBorrowDoc,
  LibraryReservationDoc,
  LibrarySeatDoc,
  ResourceCatalogDoc,
} from '@/lib/types/domains/library';
import type { ISODateString, TimeHHMM } from '@/lib/types/primitives';
import {
  computeOccupancyMetrics,
  generateBulkDeskCodes,
  getTodayIsoDate,
  parseShiftWindowFromService,
  parseTimeToMinutes,
  type LibraryOccupancyMetrics,
  type ShiftTimeRange,
} from '@/lib/utils/library-layout';
import { auditService } from './audit.service';
import { AppError } from './error.service';
import { firestoreService, getActiveActorContext } from './firestore.service';
import {
  LIBRARY_IMAGE_ALLOWED_MIMES,
  LIBRARY_IMAGE_MAX_BYTES,
  uploadMediaAsset,
  type UploadMediaAssetResult,
} from './media-upload.service';

export interface LibraryOverviewBundle {
  organization: OrganizationDoc;
  subscription: SubscriptionDoc | null;
  desks: LibrarySeatDoc[];
  shifts: Array<{ service: ServiceDoc; range: ShiftTimeRange }>;
  todayReservations: LibraryReservationDoc[];
  activeBorrowsCount: number;
  overdueBorrowsCount: number;
  announcements: AnnouncementDoc[];
  metrics: LibraryOccupancyMetrics;
  todayConfirmedCount: number;
  todayCheckedInCount: number;
  todayNoShowCount: number;
  todayCancelledCount: number;
}

export interface UpsertLibraryDeskInput {
  id?: string;
  branchId?: string | null;
  city: string;
  district?: string | null;
  zoneName: string;
  seatCode: string;
  features: string[];
  hourlyPrice: number;
  dailyPrice: number;
  currentStatus?: 'available' | 'occupied' | 'maintenance';
  isActive?: boolean;
}

export interface BulkCreateDesksInput {
  city: string;
  district?: string | null;
  zoneName: string;
  prefix: string;
  startNum: number;
  count: number;
  features: string[];
  hourlyPrice: number;
  dailyPrice: number;
  maxSeatQuota?: number | null;
}

export interface BulkCreateDesksResult {
  createdCount: number;
  skippedDuplicateCodes: string[];
  quotaExceededWarning: boolean;
}

export interface UpsertLibraryShiftInput {
  id?: string;
  title: string;
  description?: string | null;
  startTime: TimeHHMM;
  endTime: TimeHHMM;
  basePrice: number;
  isActive?: boolean;
}

export interface LibraryReservationFilters {
  reservationDate?: ISODateString;
  status?: string;
  search?: string;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface LibraryBorrowFilters {
  status?: string;
  search?: string;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface CreateLibraryBorrowInput {
  resourceId: string;
  barcode: string;
  studentId: string;
  dueDate: ISODateString;
}

export interface LibrarySafeProfilePatch {
  name: string;
  city: string;
  district: string | null;
  isDiscoverable: boolean;
  branding: OrgBranding;
  contact: OrgContact;
}

const DEFAULT_LIBRARY_WEEKLY_HOURS: WeeklyHoursMap = {
  monday: [{ start: '08:30', end: '22:00' }],
  tuesday: [{ start: '08:30', end: '22:00' }],
  wednesday: [{ start: '08:30', end: '22:00' }],
  thursday: [{ start: '08:30', end: '22:00' }],
  friday: [{ start: '08:30', end: '22:00' }],
  saturday: [{ start: '09:00', end: '21:00' }],
  sunday: [{ start: '10:00', end: '20:00' }],
};

export const libraryAdminService = {
  async getLibraryOverviewBundle(
    orgId: string,
    todayIso: ISODateString = getTodayIsoDate()
  ): Promise<LibraryOverviewBundle> {
    const [
      organization,
      subsPage,
      desksPage,
      shiftsPage,
      todayResPage,
      borrowsPage,
      announcementsPage,
    ] = await Promise.all([
      firestoreService.getById('organizations', orgId),
      firestoreService
        .getPaginated('subscriptions', {
          where: [
            { field: 'orgId', op: '==', value: orgId },
            { field: 'status', op: '==', value: 'active' },
          ],
          limit: 5,
          enforceActiveOrg: false,
        })
        .catch(() => ({
          items: [] as SubscriptionDoc[],
          lastCursor: null,
          nextCursor: null,
          hasMore: false,
        })),
      firestoreService.getPaginated('library_seats', {
        where: [{ field: 'orgId', op: '==', value: orgId }],
        limit: 100,
        enforceActiveOrg: false,
      }),
      firestoreService
        .getPaginated('services', {
          where: [
            { field: 'orgId', op: '==', value: orgId },
            { field: 'serviceType', op: '==', value: 'library_shift' },
          ],
          limit: 30,
          enforceActiveOrg: false,
        })
        .catch(() => ({
          items: [] as ServiceDoc[],
          lastCursor: null,
          nextCursor: null,
          hasMore: false,
        })),
      firestoreService
        .getPaginated('library_reservations', {
          where: [
            { field: 'orgId', op: '==', value: orgId },
            { field: 'reservationDate', op: '==', value: todayIso },
          ],
          limit: 100,
          enforceActiveOrg: false,
        })
        .catch(() => ({
          items: [] as LibraryReservationDoc[],
          lastCursor: null,
          nextCursor: null,
          hasMore: false,
        })),
      firestoreService
        .getPaginated('library_borrows', {
          where: [{ field: 'orgId', op: '==', value: orgId }],
          limit: 100,
          enforceActiveOrg: false,
        })
        .catch(() => ({
          items: [] as LibraryBorrowDoc[],
          lastCursor: null,
          nextCursor: null,
          hasMore: false,
        })),
      firestoreService
        .getPaginated('announcements', {
          where: [{ field: 'orgId', op: '==', value: orgId }],
          orderBy: [{ field: 'createdAt', direction: 'desc' }],
          limit: 5,
          enforceActiveOrg: false,
        })
        .catch(() => ({
          items: [] as AnnouncementDoc[],
          lastCursor: null,
          nextCursor: null,
          hasMore: false,
        })),
    ]);

    if (!organization) {
      throw new AppError(
        'NOT_FOUND',
        'Kütüphane organizasyon kaydı bulunamadı.'
      );
    }

    const desks = [...desksPage.items].sort((a, b) => {
      const z = a.zoneName.localeCompare(b.zoneName, 'tr');
      if (z !== 0) return z;
      return a.seatCode.localeCompare(b.seatCode, 'tr');
    });

    const shifts = shiftsPage.items
      .filter((s) => s.isActive)
      .map((service) => {
        const range = parseShiftWindowFromService(service);
        return range ? { service, range } : null;
      })
      .filter(
        (item): item is { service: ServiceDoc; range: ShiftTimeRange } =>
          item !== null
      )
      .sort((a, b) => a.range.startTime.localeCompare(b.range.startTime));

    const todayReservations = todayResPage.items;
    const metrics = computeOccupancyMetrics(desks, todayReservations);

    const todayConfirmedCount = todayReservations.filter(
      (r) => r.status === 'confirmed'
    ).length;
    const todayCheckedInCount = todayReservations.filter(
      (r) => r.status === 'checked_in'
    ).length;
    const todayNoShowCount = todayReservations.filter(
      (r) => r.status === 'no_show'
    ).length;
    const todayCancelledCount = todayReservations.filter(
      (r) => r.status === 'cancelled'
    ).length;

    const activeBorrowsCount = borrowsPage.items.filter(
      (b) => b.status === 'borrowed' || b.status === 'overdue'
    ).length;
    const overdueBorrowsCount = borrowsPage.items.filter(
      (b) => b.status === 'overdue'
    ).length;

    return {
      organization,
      subscription: subsPage.items[0] ?? null,
      desks,
      shifts,
      todayReservations,
      activeBorrowsCount,
      overdueBorrowsCount,
      announcements: announcementsPage.items,
      metrics,
      todayConfirmedCount,
      todayCheckedInCount,
      todayNoShowCount,
      todayCancelledCount,
    };
  },

  async listLibraryDesks(orgId: string): Promise<LibrarySeatDoc[]> {
    const page = await firestoreService.getPaginated('library_seats', {
      where: [{ field: 'orgId', op: '==', value: orgId }],
      limit: 100,
      enforceActiveOrg: false,
    });
    return [...page.items].sort((a, b) => {
      const z = a.zoneName.localeCompare(b.zoneName, 'tr');
      if (z !== 0) return z;
      return a.seatCode.localeCompare(b.seatCode, 'tr');
    });
  },

  async upsertLibraryDesk(
    orgId: string,
    input: UpsertLibraryDeskInput
  ): Promise<string> {
    const seatCode = input.seatCode.trim().toUpperCase();
    const zoneName = input.zoneName.trim();
    const city = input.city.trim();
    if (!seatCode || !zoneName || !city) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Masa kodu, salon/bölge adı ve şehir alanları zorunludur.'
      );
    }

    const hourlyPrice = Math.max(0, Number(input.hourlyPrice) || 0);
    const dailyPrice = Math.max(0, Number(input.dailyPrice) || 0);
    const features = Array.from(new Set(input.features)).slice(0, 10);

    if (input.id) {
      await firestoreService.update(
        'library_seats',
        input.id,
        {
          branchId: input.branchId ?? null,
          city,
          district: input.district?.trim() || null,
          zoneName,
          seatCode,
          features,
          hourlyPrice,
          dailyPrice,
          currentStatus: input.currentStatus ?? 'available',
          isActive: input.isActive ?? true,
        },
        { audit: true, orgId }
      );
      return input.id;
    }

    const existing = await this.listLibraryDesks(orgId);
    if (
      existing.some(
        (d) => d.seatCode.toUpperCase() === seatCode && d.isActive
      )
    ) {
      throw new AppError(
        'ALREADY_EXISTS',
        `"${seatCode}" kodlu aktif bir masa bu kütüphanede zaten kayıtlı.`
      );
    }

    return firestoreService.create(
      'library_seats',
      {
        orgId,
        branchId: input.branchId ?? null,
        city,
        district: input.district?.trim() || null,
        zoneName,
        seatCode,
        features,
        hourlyPrice,
        dailyPrice,
        currentStatus: input.currentStatus ?? 'available',
        isActive: input.isActive ?? true,
      },
      { audit: true, orgId }
    );
  },

  async bulkCreateLibraryDesks(
    orgId: string,
    input: BulkCreateDesksInput
  ): Promise<BulkCreateDesksResult> {
    const safeCount = Math.max(1, Math.min(50, Math.floor(input.count)));
    const candidateCodes = generateBulkDeskCodes(
      input.prefix,
      input.startNum,
      safeCount
    );
    if (candidateCodes.length === 0) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Geçerli bir masa öneki ve adet girmelisiniz (maks. 50).'
      );
    }

    const existing = await this.listLibraryDesks(orgId);
    const existingCodeSet = new Set(
      existing.map((d) => d.seatCode.toUpperCase())
    );
    const skippedDuplicateCodes: string[] = [];
    const codesToCreate: string[] = [];

    for (const code of candidateCodes) {
      if (existingCodeSet.has(code)) {
        skippedDuplicateCodes.push(code);
      } else {
        codesToCreate.push(code);
      }
    }

    if (codesToCreate.length === 0) {
      return {
        createdCount: 0,
        skippedDuplicateCodes,
        quotaExceededWarning: false,
      };
    }

    const { batch, commit } = firestoreService.createWriteBatch();
    const cleanZone = input.zoneName.trim() || 'Genel Salon';
    const cleanCity = input.city.trim();
    const cleanDistrict = input.district?.trim() || null;
    const cleanFeatures = Array.from(new Set(input.features)).slice(0, 10);
    const hourlyPrice = Math.max(0, Number(input.hourlyPrice) || 0);
    const dailyPrice = Math.max(0, Number(input.dailyPrice) || 0);

    for (const code of codesToCreate) {
      const seatId = `${orgId}_${code.replace(/[^A-Z0-9_-]/g, '')}`;
      const seatRef = doc(db, 'library_seats', seatId);
      batch.set(seatRef, {
        id: seatId,
        orgId,
        branchId: null,
        city: cleanCity,
        district: cleanDistrict,
        zoneName: cleanZone,
        seatCode: code,
        features: cleanFeatures,
        hourlyPrice,
        dailyPrice,
        currentStatus: 'available',
        isActive: true,
        updatedAt: serverTimestamp(),
      });
    }

    await commit('library_seats.bulkCreate');

    const actor = getActiveActorContext();
    await auditService.record({
      orgId,
      performedBy: actor?.uid ?? null,
      actionType: 'create',
      targetCollection: 'library_seats',
      targetDocId: `${orgId}_bulk_${codesToCreate.length}`,
      changesDiff: {
        bulkCount: { from: 0, to: codesToCreate.length },
        zoneName: { from: null, to: cleanZone },
      },
    });

    const projectedActive =
      existing.filter((d) => d.isActive).length + codesToCreate.length;
    const quotaExceededWarning =
      typeof input.maxSeatQuota === 'number' &&
      input.maxSeatQuota > 0 &&
      projectedActive > input.maxSeatQuota;

    return {
      createdCount: codesToCreate.length,
      skippedDuplicateCodes,
      quotaExceededWarning,
    };
  },

  async toggleDeskMaintenance(
    orgId: string,
    seat: LibrarySeatDoc,
    setMaintenance: boolean
  ): Promise<void> {
    await firestoreService.update(
      'library_seats',
      seat.id,
      {
        currentStatus: setMaintenance ? 'maintenance' : 'available',
        isActive: !setMaintenance,
      },
      { audit: true, orgId }
    );
  },

  async listLibraryShifts(orgId: string): Promise<ServiceDoc[]> {
    const page = await firestoreService.getPaginated('services', {
      where: [
        { field: 'orgId', op: '==', value: orgId },
        { field: 'serviceType', op: '==', value: 'library_shift' },
      ],
      limit: 50,
      enforceActiveOrg: false,
    });
    return [...page.items].sort((a, b) => {
      const ra = parseShiftWindowFromService(a);
      const rb = parseShiftWindowFromService(b);
      return (ra?.startTime ?? '').localeCompare(rb?.startTime ?? '');
    });
  },

  async upsertLibraryShift(
    orgId: string,
    input: UpsertLibraryShiftInput
  ): Promise<string> {
    const startMin = parseTimeToMinutes(input.startTime);
    const endMin = parseTimeToMinutes(input.endTime);
    if (startMin === null || endMin === null || endMin <= startMin) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Vardiya bitiş saati başlangıç saatinden sonra olmalıdır (HH:MM).'
      );
    }
    const durationMinutes = endMin - startMin;
    const title = input.title.trim();
    if (!title) {
      throw new AppError('INVALID_ARGUMENT', 'Vardiya başlığı zorunludur.');
    }

    const basePrice = Math.max(0, Number(input.basePrice) || 0);
    const variationLabel = `${input.startTime}-${input.endTime}`;

    if (input.id) {
      await firestoreService.update(
        'services',
        input.id,
        {
          title,
          description: input.description?.trim() || null,
          durationMinutes,
          basePrice,
          pricingVariations: [
            {
              id: 'shift_window',
              label: variationLabel,
              durationMinutes,
              price: basePrice,
            },
          ],
          isActive: input.isActive ?? true,
        },
        { audit: true, orgId }
      );
      return input.id;
    }

    return firestoreService.create(
      'services',
      {
        orgId,
        contextType: 'organization',
        ownerProviderId: null,
        title,
        description: input.description?.trim() || null,
        serviceType: 'library_shift',
        providerRole: 'library',
        subjectId: null,
        durationMinutes,
        bufferMinutes: 0,
        basePrice,
        pricingVariations: [
          {
            id: 'shift_window',
            label: variationLabel,
            durationMinutes,
            price: basePrice,
          },
        ],
        isOnlineAvailable: false,
        assignedProviderIds: [],
        maxParticipants: 1,
        cancellationPolicy: 'Başlangıçtan 2 saat öncesine kadar ücretsiz iptal',
        isActive: input.isActive ?? true,
      },
      { audit: true, orgId }
    );
  },

  async toggleLibraryShiftActive(
    orgId: string,
    shiftId: string,
    isActive: boolean
  ): Promise<void> {
    await firestoreService.update(
      'services',
      shiftId,
      { isActive },
      { audit: true, orgId }
    );
  },

  async getLibrarySchedule(orgId: string): Promise<ProviderScheduleDoc | null> {
    return firestoreService
      .getById('provider_schedules', `${orgId}_library`)
      .catch(() => null);
  },

  async saveLibrarySchedule(
    orgId: string,
    blockedDates: ISODateString[],
    weeklyHours?: WeeklyHoursMap
  ): Promise<void> {
    const cleanBlocked = Array.from(
      new Set(
        blockedDates
          .map((d) => d.trim())
          .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      )
    )
      .sort()
      .slice(0, 180);

    const docId = `${orgId}_library`;
    const existing = await this.getLibrarySchedule(orgId);
    const hoursToSave =
      weeklyHours ?? existing?.weeklyHours ?? DEFAULT_LIBRARY_WEEKLY_HOURS;

    if (existing) {
      await firestoreService.update(
        'provider_schedules',
        docId,
        {
          blockedDates: cleanBlocked,
          weeklyHours: hoursToSave,
        },
        { audit: true, orgId }
      );
      return;
    }

    await firestoreService.setWithId(
      'provider_schedules',
      docId,
      {
        orgId,
        contextType: 'organization',
        providerId: orgId,
        providerRole: 'library',
        weeklyHours: hoursToSave,
        blockedDates: cleanBlocked,
      },
      { audit: true, orgId }
    );
  },

  async listLibraryReservationsPaginated(
    orgId: string,
    filters: LibraryReservationFilters = {}
  ): Promise<{
    items: LibraryReservationDoc[];
    lastCursor: QueryDocumentSnapshot<DocumentData> | null;
    hasMore: boolean;
  }> {
    const whereClauses: Array<{
      field: string;
      op: '==';
      value: unknown;
    }> = [{ field: 'orgId', op: '==', value: orgId }];

    if (filters.reservationDate) {
      whereClauses.push({
        field: 'reservationDate',
        op: '==',
        value: filters.reservationDate,
      });
    }
    if (filters.status && filters.status !== 'all') {
      whereClauses.push({ field: 'status', op: '==', value: filters.status });
    }

    const page = await firestoreService.getPaginated('library_reservations', {
      where: whereClauses,
      orderBy: [{ field: 'reservationDate', direction: 'desc' }],
      limit: filters.limit ?? 30,
      cursor: filters.cursor ?? null,
      enforceActiveOrg: false,
    });

    const search = filters.search?.trim().toLowerCase() ?? '';
    const items = search
      ? page.items.filter(
          (r) =>
            r.qrToken.toLowerCase().includes(search) ||
            r.seatId.toLowerCase().includes(search) ||
            r.studentId.toLowerCase().includes(search)
        )
      : page.items;

    return {
      items,
      lastCursor: page.lastCursor,
      hasMore: page.hasMore,
    };
  },

  async listLibraryBorrowsPaginated(
    orgId: string,
    filters: LibraryBorrowFilters = {}
  ): Promise<{
    items: LibraryBorrowDoc[];
    lastCursor: QueryDocumentSnapshot<DocumentData> | null;
    hasMore: boolean;
  }> {
    const whereClauses: Array<{ field: string; op: '=='; value: unknown }> = [
      { field: 'orgId', op: '==', value: orgId },
    ];
    if (filters.status && filters.status !== 'all') {
      whereClauses.push({ field: 'status', op: '==', value: filters.status });
    }

    const page = await firestoreService.getPaginated('library_borrows', {
      where: whereClauses,
      orderBy: [{ field: 'dueDate', direction: 'asc' }],
      limit: filters.limit ?? 30,
      cursor: filters.cursor ?? null,
      enforceActiveOrg: false,
    });

    const search = filters.search?.trim().toLowerCase() ?? '';
    const items = search
      ? page.items.filter(
          (b) =>
            b.barcode.toLowerCase().includes(search) ||
            b.studentId.toLowerCase().includes(search) ||
            b.resourceId.toLowerCase().includes(search)
        )
      : page.items;

    return {
      items,
      lastCursor: page.lastCursor,
      hasMore: page.hasMore,
    };
  },

  async createLibraryBorrow(
    orgId: string,
    input: CreateLibraryBorrowInput
  ): Promise<string> {
    const actor = getActiveActorContext();
    if (!actor?.uid) {
      throw new AppError('UNAUTHENTICATED', 'Oturum açmanız gerekmektedir.');
    }
    const barcode = input.barcode.trim().toUpperCase();
    const resourceId = input.resourceId.trim();
    const studentId = input.studentId.trim();
    if (!barcode || !resourceId || !studentId || !input.dueDate) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Kaynak, barkod, öğrenci UID ve teslim tarihi alanları zorunludur.'
      );
    }

    return firestoreService.create(
      'library_borrows',
      {
        orgId,
        resourceId,
        barcode,
        studentId,
        issuedByUserId: actor.uid,
        borrowedAt: serverTimestamp() as unknown as LibraryBorrowDoc['borrowedAt'],
        dueDate: input.dueDate,
        returnedAt: null,
        lateFeeAmount: 0,
        status: 'borrowed',
      },
      { audit: true, orgId }
    );
  },

  async returnLibraryBorrow(
    orgId: string,
    borrowId: string,
    lateFeeAmount = 0
  ): Promise<void> {
    await firestoreService.update(
      'library_borrows',
      borrowId,
      {
        status: 'returned',
        returnedAt: serverTimestamp() as unknown as LibraryBorrowDoc['returnedAt'],
        lateFeeAmount: Math.max(0, Number(lateFeeAmount) || 0),
      },
      { audit: true, orgId }
    );
  },

  async markBorrowOverdue(
    orgId: string,
    borrowId: string,
    lateFeeAmount: number
  ): Promise<void> {
    await firestoreService.update(
      'library_borrows',
      borrowId,
      {
        status: 'overdue',
        lateFeeAmount: Math.max(0, Number(lateFeeAmount) || 0),
      },
      { audit: true, orgId }
    );
  },

  async listLibraryMembersPaginated(
    orgId: string,
    cursor?: QueryDocumentSnapshot<DocumentData> | null
  ): Promise<{
    items: MembershipDoc[];
    lastCursor: QueryDocumentSnapshot<DocumentData> | null;
    hasMore: boolean;
  }> {
    const page = await firestoreService.getPaginated('memberships', {
      where: [{ field: 'orgId', op: '==', value: orgId }],
      limit: 30,
      cursor: cursor ?? null,
      enforceActiveOrg: false,
    });
    return {
      items: page.items.filter((m) => !m.isDeleted),
      lastCursor: page.lastCursor,
      hasMore: page.hasMore,
    };
  },

  async listCatalogResources(
    resourceType?: string
  ): Promise<ResourceCatalogDoc[]> {
    const whereClauses: Array<{ field: string; op: '=='; value: unknown }> = [];
    if (resourceType) {
      whereClauses.push({
        field: 'resourceType',
        op: '==',
        value: resourceType,
      });
    }
    const page = await firestoreService.getPaginated('resources_catalog', {
      where: whereClauses,
      limit: 50,
      enforceActiveOrg: false,
    });
    return page.items.filter((r) => !r.isDeleted);
  },

  async updateLibrarySafeProfile(
    orgId: string,
    currentOrg: OrganizationDoc,
    patch: LibrarySafeProfilePatch
  ): Promise<void> {
    const cleanName = patch.name.trim();
    if (cleanName.length < 2) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Kütüphane adı en az 2 karakter olmalıdır.'
      );
    }

    // Strict Zero-Trust whitelist: NEVER send license, enabledModules, status, orgType, ownerUserId, financialConfig, isDeleted
    await firestoreService.update(
      'organizations',
      orgId,
      {
        name: cleanName,
        city: patch.city.trim() || currentOrg.city,
        district: patch.district?.trim() || null,
        isDiscoverable: Boolean(patch.isDiscoverable),
        shipsNationwide: Boolean(currentOrg.shipsNationwide),
        antiPoachingEnabled: Boolean(currentOrg.antiPoachingEnabled),
        branding: {
          logoUrl: patch.branding.logoUrl ?? null,
          ...(patch.branding.primaryColor
            ? { primaryColor: patch.branding.primaryColor }
            : {}),
          ...(patch.branding.accentColor
            ? { accentColor: patch.branding.accentColor }
            : {}),
        },
        contact: {
          ...(patch.contact.phone?.trim()
            ? { phone: patch.contact.phone.trim() }
            : {}),
          ...(patch.contact.email?.trim()
            ? { email: patch.contact.email.trim() }
            : {}),
          ...(patch.contact.address?.trim()
            ? { address: patch.contact.address.trim() }
            : {}),
        },
      },
      { audit: true, orgId }
    );
  },

  async uploadLibraryShowcaseImage(
    orgId: string,
    file: File,
    onProgress?: (percent: number) => void
  ): Promise<UploadMediaAssetResult> {
    return uploadMediaAsset({
      file,
      folder: 'library',
      storagePrefix: `organizations/${orgId}/library`,
      allowedMimeTypes: LIBRARY_IMAGE_ALLOWED_MIMES,
      maxSizeBytes: LIBRARY_IMAGE_MAX_BYTES,
      orgId,
      onProgress,
    });
  },
};
