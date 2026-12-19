// FILE: src/lib/services/student-library-booking.service.ts
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { firestoreService } from './firestore.service';
import {
  callGetLibrarySeatAvailability,
  type SeatOccupancyPublicSlot,
} from './functions-client.service';
import type { ServiceDoc } from '@/lib/types/domains/engagement';
import type { OrganizationDoc } from '@/lib/types/domains/identity';
import type {
  LibraryReservationDoc,
  LibrarySeatDoc,
} from '@/lib/types/domains/library';
import type { ISODateString } from '@/lib/types/primitives';
import {
  buildDeskAvailabilityMap,
  computeOccupancyMetrics,
  getTodayIsoDate,
  parseShiftWindowFromService,
  type DeskAvailabilityStatus,
  type LibraryOccupancyMetrics,
  type ShiftTimeRange,
} from '@/lib/utils/library-layout';

export interface DiscoverableLibrariesFilters {
  city?: string;
  district?: string;
  search?: string;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface DiscoverableLibrariesPage {
  items: OrganizationDoc[];
  lastCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

export interface LibraryShiftOption {
  service: ServiceDoc;
  range: ShiftTimeRange;
  price: number;
}

export interface LibraryAvailabilityBundle {
  orgId: string;
  reservationDate: ISODateString;
  isBlockedDate: boolean;
  desks: LibrarySeatDoc[];
  shifts: LibraryShiftOption[];
  slots: SeatOccupancyPublicSlot[];
  availabilityBySeatId: Record<string, DeskAvailabilityStatus>;
  metrics: LibraryOccupancyMetrics;
  activeRange: ShiftTimeRange | null;
}

export interface EnrichedStudentLibraryReservation {
  reservation: LibraryReservationDoc;
  organizationName: string;
  organizationCity: string;
  organizationDistrict: string | null;
  organizationAddress: string | null;
  seatCode: string;
  zoneName: string;
  seatFeatures: string[];
}

export interface StudentReservationsPage {
  items: EnrichedStudentLibraryReservation[];
  lastCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

export const studentLibraryBookingService = {
  async listDiscoverableLibrariesPaginated(
    filters: DiscoverableLibrariesFilters = {}
  ): Promise<DiscoverableLibrariesPage> {
    const cleanCity = filters.city?.trim() ?? '';
    const whereClauses: Array<{
      field: string;
      op: '==' | '>=' | '<=';
      value: unknown;
    }> = [
      { field: 'orgType', op: '==', value: 'library' },
      { field: 'isDiscoverable', op: '==', value: true },
      { field: 'status', op: '==', value: 'active' },
    ];

    if (cleanCity) {
      whereClauses.push({ field: 'city', op: '==', value: cleanCity });
    }

    const page = await firestoreService.getPaginated('organizations', {
      where: whereClauses,
      limit: filters.limit ?? 24,
      cursor: filters.cursor ?? null,
      enforceActiveOrg: false,
    });

    const cleanDistrict = filters.district?.trim().toLocaleLowerCase('tr') ?? '';
    const cleanSearch = filters.search?.trim().toLocaleLowerCase('tr') ?? '';

    const filtered = page.items.filter((org) => {
      if (org.isDeleted) return false;
      if (org.enabledModules?.librarySeats === false) return false;
      if (
        cleanDistrict &&
        !(org.district ?? '').toLocaleLowerCase('tr').includes(cleanDistrict)
      ) {
        return false;
      }
      if (cleanSearch) {
        const haystack = `${org.name} ${org.city} ${org.district ?? ''} ${org.contact?.address ?? ''}`.toLocaleLowerCase('tr');
        if (!haystack.includes(cleanSearch)) {
          return false;
        }
      }
      return true;
    });

    return {
      items: filtered,
      lastCursor: page.lastCursor,
      hasMore: page.hasMore,
    };
  },

  async getLibraryAvailabilityForDateShift(
    orgId: string,
    reservationDate: ISODateString,
    selectedRange?: ShiftTimeRange | null
  ): Promise<LibraryAvailabilityBundle> {
    const [seatsPage, shiftsPage, availabilityRes] = await Promise.all([
      firestoreService.getPaginated('library_seats', {
        where: [
          { field: 'orgId', op: '==', value: orgId },
          { field: 'isActive', op: '==', value: true },
        ],
        limit: 100,
        enforceActiveOrg: false,
      }),
      firestoreService
        .getPaginated('services', {
          where: [
            { field: 'orgId', op: '==', value: orgId },
            { field: 'serviceType', op: '==', value: 'library_shift' },
            { field: 'isActive', op: '==', value: true },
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
      callGetLibrarySeatAvailability({
        orgId,
        reservationDate,
      }).catch(() => ({
        orgId,
        reservationDate,
        isBlockedDate: false,
        slots: [] as SeatOccupancyPublicSlot[],
      })),
    ]);

    const desks = [...seatsPage.items].sort((a, b) => {
      const z = a.zoneName.localeCompare(b.zoneName, 'tr');
      if (z !== 0) return z;
      return a.seatCode.localeCompare(b.seatCode, 'tr');
    });

    const shifts: LibraryShiftOption[] = shiftsPage.items
      .map((service) => {
        const range = parseShiftWindowFromService(service);
        if (!range) return null;
        return {
          service,
          range,
          price: Number(service.basePrice ?? 0),
        };
      })
      .filter((item): item is LibraryShiftOption => item !== null)
      .sort((a, b) => a.range.startTime.localeCompare(b.range.startTime));

    const effectiveRange =
      selectedRange ?? (shifts.length > 0 ? shifts[0].range : null);

    const availabilityBySeatId = buildDeskAvailabilityMap(
      desks,
      availabilityRes.slots,
      effectiveRange
    );
    const metrics = computeOccupancyMetrics(
      desks,
      availabilityRes.slots,
      effectiveRange
    );

    return {
      orgId,
      reservationDate,
      isBlockedDate: availabilityRes.isBlockedDate,
      desks,
      shifts,
      slots: availabilityRes.slots,
      availabilityBySeatId,
      metrics,
      activeRange: effectiveRange,
    };
  },

  async listStudentReservationsPaginated(
    studentUid: string,
    options: {
      tab: 'upcoming' | 'past';
      cursor?: QueryDocumentSnapshot<DocumentData> | null;
      limit?: number;
    }
  ): Promise<StudentReservationsPage> {
    const page = await firestoreService.getPaginated('library_reservations', {
      where: [{ field: 'studentId', op: '==', value: studentUid }],
      orderBy: [{ field: 'reservationDate', direction: 'desc' }],
      limit: options.limit ?? 25,
      cursor: options.cursor ?? null,
      enforceActiveOrg: false,
    });

    const todayIso = getTodayIsoDate();
    const activeStatuses = new Set(['confirmed', 'checked_in']);

    const filtered = page.items.filter((res) => {
      const isUpcoming =
        res.reservationDate >= todayIso && activeStatuses.has(res.status);
      return options.tab === 'upcoming' ? isUpcoming : !isUpcoming;
    });

    const uniqueOrgIds = Array.from(new Set(filtered.map((r) => r.orgId)));
    const uniqueSeatIds = Array.from(new Set(filtered.map((r) => r.seatId)));

    const [orgEntries, seatEntries] = await Promise.all([
      Promise.all(
        uniqueOrgIds.map(async (id) => {
          const doc = await firestoreService
            .getById('organizations', id)
            .catch(() => null);
          return [id, doc] as const;
        })
      ),
      Promise.all(
        uniqueSeatIds.map(async (id) => {
          const doc = await firestoreService
            .getById('library_seats', id)
            .catch(() => null);
          return [id, doc] as const;
        })
      ),
    ]);

    const orgMap = new Map(orgEntries);
    const seatMap = new Map(seatEntries);

    const enriched: EnrichedStudentLibraryReservation[] = filtered.map((res) => {
      const org = orgMap.get(res.orgId);
      const seat = seatMap.get(res.seatId);
      return {
        reservation: res,
        organizationName: org?.name ?? 'Çalışma Kütüphanesi',
        organizationCity: org?.city ?? '',
        organizationDistrict: org?.district ?? null,
        organizationAddress: org?.contact?.address ?? null,
        seatCode: seat?.seatCode ?? res.seatId,
        zoneName: seat?.zoneName ?? 'Genel Salon',
        seatFeatures: seat?.features ?? [],
      };
    });

    return {
      items: enriched,
      lastCursor: page.lastCursor,
      hasMore: page.hasMore,
    };
  },
};
