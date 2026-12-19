// FILE: src/lib/services/parent-attendance-events.service.ts
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  FAMILY_LINK_STATUSES,
  type TurnstileDirection,
} from '@/lib/types/constants';
import type {
  AcademicCalendarDoc,
  AcademyEventDoc,
  EventRegistrationDoc,
} from '@/lib/types/domains/engagement';
import type { FamilyLinkDoc, OrganizationDoc } from '@/lib/types/domains/identity';
import type { TurnstileLogDoc } from '@/lib/types/domains/institution-publisher';
import type { PaginatedResult } from '@/lib/types/primitives';
import {
  computeTurnstileAttendanceSummary,
  extractTimestampMs,
  type TurnstileAttendanceSummary,
} from '@/lib/utils/attendance-stats';
import { buildFamilyLinkId } from '@/lib/utils/ids';
import { AppError } from './error.service';
import { firestoreService, type WhereClause } from './firestore.service';
import { isFamilyLinkKvkkApproved } from './parent-family.service';

export interface ParentTurnstileLogItem extends TurnstileLogDoc {
  orgName: string | null;
}

export interface ParentTurnstileLogsPage {
  items: ParentTurnstileLogItem[];
  orgOptions: Array<{ id: string; name: string }>;
  nextCursor: string | null;
  lastCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

export interface ListParentTurnstileOptions {
  orgId?: string | null;
  direction?: TurnstileDirection | 'all';
  limit?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}

export interface ParentEventRegistrationItem {
  registration: EventRegistrationDoc;
  event: AcademyEventDoc | null;
  orgName: string | null;
}

export interface ParentEventsPage {
  items: ParentEventRegistrationItem[];
  nextCursor: string | null;
  lastCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

export interface ParentAcademicCalendarItem extends AcademicCalendarDoc {
  orgName: string | null;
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

async function assertVerifiedParentLink(
  parentUid: string,
  studentId: string,
  requiredPermission?: keyof FamilyLinkDoc['permissions']
): Promise<FamilyLinkDoc> {
  const cleanParent = parentUid.trim();
  const cleanStudent = studentId.trim();
  if (!cleanParent || !cleanStudent) {
    throw new AppError(
      'INVALID_ARGUMENT',
      'Veli ve öğrenci kimliği doğrulanamadı.'
    );
  }

  const linkId = buildFamilyLinkId(cleanParent, cleanStudent);
  const link = await firestoreService.getById('family_links', linkId);
  if (
    !link ||
    link.isDeleted ||
    link.status !== FAMILY_LINK_STATUSES.ACTIVE ||
    link.parentUserId !== cleanParent ||
    link.studentUserId !== cleanStudent
  ) {
    throw new AppError(
      'PERMISSION_DENIED',
      'Bu öğrenci için aktif bir veli bağlantısı bulunmuyor.'
    );
  }

  if (!isFamilyLinkKvkkApproved(link)) {
    throw new AppError(
      'PERMISSION_DENIED',
      'KVKK açık rızası onaylanmadan öğrenci verileri görüntülenemez.'
    );
  }

  if (requiredPermission && link.permissions?.[requiredPermission] !== true) {
    throw new AppError(
      'PERMISSION_DENIED',
      'Bu gözlem alanı öğrenci gizlilik ayarlarıyla kısıtlanmıştır.'
    );
  }

  return link;
}

async function resolveOrganizationNames(
  orgIds: Array<string | null | undefined>
): Promise<Map<string, string>> {
  const uniqueIds = Array.from(
    new Set(
      orgIds
        .map((id) => (typeof id === 'string' ? id.trim() : ''))
        .filter((id) => id.length > 0)
    )
  ).slice(0, 20);

  const map = new Map<string, string>();
  if (uniqueIds.length === 0) return map;

  const docs = await Promise.all(
    uniqueIds.map((id) =>
      firestoreService
        .getById('organizations', id)
        .catch(() => null as OrganizationDoc | null)
    )
  );

  docs.forEach((org, index) => {
    const id = uniqueIds[index];
    if (id && org?.name) {
      map.set(id, org.name);
    }
  });

  return map;
}

class ParentAttendanceEventsService {
  /**
   * Çocuğun turnike giriş-çıkış hareketlerini %100 salt okunur ve sayfalı çeker.
   */
  async listParentTurnstileLogsPaginated(
    parentUid: string,
    studentId: string,
    options: ListParentTurnstileOptions = {}
  ): Promise<ParentTurnstileLogsPage> {
    await assertVerifiedParentLink(parentUid, studentId, 'canViewTurnstileLogs');

    const safeLimit = Math.min(Math.max(options.limit ?? 20, 1), 50);
    const whereClauses: WhereClause[] = [
      { field: 'userId', op: '==', value: studentId.trim() },
    ];
    if (options.orgId && options.orgId !== 'all') {
      whereClauses.push({ field: 'orgId', op: '==', value: options.orgId });
    }

    let page: PaginatedResult<
      TurnstileLogDoc,
      QueryDocumentSnapshot<DocumentData>
    >;

    try {
      page = await firestoreService.getPaginated('turnstile_logs', {
        where: whereClauses,
        orderBy: [{ field: 'occurredAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: options.cursor ?? null,
      });
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated('turnstile_logs', {
          where: [{ field: 'userId', op: '==', value: studentId.trim() }],
          limit: Math.min(safeLimit * 2, 50),
          cursor: options.cursor ?? null,
        });
        const sorted = [...fallback.items].sort(
          (a, b) =>
            (extractTimestampMs(b.occurredAt) ?? 0) -
            (extractTimestampMs(a.occurredAt) ?? 0)
        );
        const filteredByOrg =
          options.orgId && options.orgId !== 'all'
            ? sorted.filter((l) => l.orgId === options.orgId)
            : sorted;
        page = {
          items: filteredByOrg.slice(0, safeLimit),
          nextCursor: fallback.nextCursor,
          lastCursor: fallback.lastCursor,
          hasMore: fallback.hasMore,
        };
      } else {
        throw error;
      }
    }

    const filteredItems =
      options.direction && options.direction !== 'all'
        ? page.items.filter((item) => item.direction === options.direction)
        : page.items;

    const orgNames = await resolveOrganizationNames(
      page.items.map((item) => item.orgId)
    );

    const orgOptions = Array.from(orgNames.entries()).map(([id, name]) => ({
      id,
      name,
    }));

    return {
      items: filteredItems.map((item) => ({
        ...item,
        orgName: item.orgId ? (orgNames.get(item.orgId) ?? item.orgId) : null,
      })),
      orgOptions,
      nextCursor: page.nextCursor,
      lastCursor: page.lastCursor,
      hasMore: page.hasMore,
    };
  }

  /**
   * Son 100 turnike kaydından devam ve kurumda kalış özetini hesaplar.
   */
  async getParentTurnstileSummary(
    parentUid: string,
    studentId: string
  ): Promise<{
    summary: TurnstileAttendanceSummary;
    orgNames: Record<string, string>;
  }> {
    await assertVerifiedParentLink(parentUid, studentId, 'canViewTurnstileLogs');

    let items: TurnstileLogDoc[] = [];
    try {
      const page = await firestoreService.getPaginated('turnstile_logs', {
        where: [{ field: 'userId', op: '==', value: studentId.trim() }],
        orderBy: [{ field: 'occurredAt', direction: 'desc' }],
        limit: 100,
      });
      items = page.items;
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated('turnstile_logs', {
          where: [{ field: 'userId', op: '==', value: studentId.trim() }],
          limit: 100,
        });
        items = fallback.items;
      } else {
        throw error;
      }
    }

    const summary = computeTurnstileAttendanceSummary(items);
    const orgNamesMap = await resolveOrganizationNames(
      items.map((item) => item.orgId)
    );

    return {
      summary,
      orgNames: Object.fromEntries(orgNamesMap.entries()),
    };
  }

  /**
   * Çocuğun kayıtlı olduğu etkinlik ve turnike bilet kayıtlarını %100 salt okunur getirir.
   */
  async listParentChildEventRegistrationsPaginated(
    parentUid: string,
    studentId: string,
    options: {
      limit?: number;
      cursor?: QueryDocumentSnapshot<DocumentData> | null;
    } = {}
  ): Promise<ParentEventsPage> {
    await assertVerifiedParentLink(parentUid, studentId);

    const safeLimit = Math.min(Math.max(options.limit ?? 20, 1), 50);
    let page: PaginatedResult<
      EventRegistrationDoc,
      QueryDocumentSnapshot<DocumentData>
    >;

    try {
      page = await firestoreService.getPaginated('event_registrations', {
        where: [{ field: 'userId', op: '==', value: studentId.trim() }],
        orderBy: [{ field: 'registeredAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: options.cursor ?? null,
      });
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated(
          'event_registrations',
          {
            where: [{ field: 'userId', op: '==', value: studentId.trim() }],
            limit: safeLimit,
            cursor: options.cursor ?? null,
          }
        );
        page = {
          ...fallback,
          items: [...fallback.items].sort(
            (a, b) =>
              (extractTimestampMs(b.registeredAt) ?? 0) -
              (extractTimestampMs(a.registeredAt) ?? 0)
          ),
        };
      } else {
        throw error;
      }
    }

    const uniqueEventIds = Array.from(
      new Set(page.items.map((reg) => reg.eventId).filter(Boolean))
    );
    const eventDocs = await Promise.all(
      uniqueEventIds.map((eventId) =>
        firestoreService
          .getById('academy_events', eventId)
          .catch(() => null as AcademyEventDoc | null)
      )
    );
    const eventMap = new Map<string, AcademyEventDoc>();
    eventDocs.forEach((evt, idx) => {
      const id = uniqueEventIds[idx];
      if (id && evt) {
        eventMap.set(id, evt);
      }
    });

    const orgNames = await resolveOrganizationNames([
      ...page.items.map((reg) => reg.orgId),
      ...eventDocs.map((evt) => evt?.orgId ?? null),
    ]);

    const items: ParentEventRegistrationItem[] = page.items.map(
      (registration) => {
        const event = eventMap.get(registration.eventId) ?? null;
        const resolvedOrgId = registration.orgId ?? event?.orgId ?? null;
        return {
          registration,
          event,
          orgName: resolvedOrgId
            ? (orgNames.get(resolvedOrgId) ?? resolvedOrgId)
            : null,
        };
      }
    );

    return {
      items,
      nextCursor: page.nextCursor,
      lastCursor: page.lastCursor,
      hasMore: page.hasMore,
    };
  }

  /**
   * Genel (orgId == null) akademik takvim etkinliklerini salt okunur listeler.
   */
  async listParentAcademicCalendar(
    parentUid: string,
    studentId: string
  ): Promise<ParentAcademicCalendarItem[]> {
    await assertVerifiedParentLink(parentUid, studentId);

    let items: AcademicCalendarDoc[] = [];
    try {
      const page = await firestoreService.getPaginated('academic_calendar', {
        where: [{ field: 'orgId', op: '==', value: null }],
        orderBy: [{ field: 'startDate', direction: 'asc' }],
        limit: 50,
      });
      items = page.items;
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated(
          'academic_calendar',
          {
            where: [{ field: 'orgId', op: '==', value: null }],
            limit: 50,
          }
        );
        items = [...fallback.items].sort((a, b) =>
          a.startDate.localeCompare(b.startDate)
        );
      } else {
        throw error;
      }
    }

    const orgNames = await resolveOrganizationNames(items.map((i) => i.orgId));
    return items.map((item) => ({
      ...item,
      orgName: item.orgId ? (orgNames.get(item.orgId) ?? item.orgId) : null,
    }));
  }
}

export const parentAttendanceEventsService =
  new ParentAttendanceEventsService();
