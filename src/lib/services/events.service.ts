// FILE: src/lib/services/events.service.ts
import {
  doc,
  serverTimestamp,
  Timestamp,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import {
  EVENT_RSVP_STATUSES,
  PROVIDER_ROLES,
  type EventRsvpStatus,
} from '@/lib/types/constants';
import type {
  AcademyEventDoc,
  EventRegistrationDoc,
} from '@/lib/types/domains/engagement';
import type { StudentProviderLinkDoc } from '@/lib/types/domains/identity';
import type { PaginatedResult } from '@/lib/types/primitives';
import { buildEventRegistrationId } from '@/lib/utils/ids';
import { generateEventTicketCode } from '@/lib/utils/schedule-slots';
import { auditService } from './audit.service';
import { AppError } from './error.service';
import { firestoreService } from './firestore.service';

export type AcademyEventStatus = 'draft' | 'published' | 'cancelled' | 'completed';

export interface UpsertAcademyEventInput {
  id?: string;
  orgId: string | null;
  organizerId: string;
  city: string | null;
  title: string;
  description: string | null;
  category: string;
  targetAudience: string[];
  isOnline: boolean;
  locationText: string | null;
  meetingUrl: string | null;
  bannerUrl: string | null;
  startsAtDate: Date;
  endsAtDate: Date;
  capacity: number | null;
  ticketPrice: number;
  status: AcademyEventStatus;
}

export interface EventParticipantItem {
  registration: EventRegistrationDoc;
  participantLabel: string;
}

class EventsService {
  async listPublishedEventsPaginated(params: {
    city?: string | null;
    category?: string | 'all';
    onlyOnline?: boolean;
    limit?: number;
    cursor?: QueryDocumentSnapshot<DocumentData> | null;
  }): Promise<
    PaginatedResult<AcademyEventDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const page = await firestoreService.getPaginated('academy_events', {
      where: [{ field: 'status', op: '==', value: 'published' }],
      orderBy: [{ field: 'startsAt', direction: 'asc' }],
      limit: params.limit ?? 30,
      cursor: params.cursor ?? null,
    });

    const cleanCity = params.city?.trim().toLocaleLowerCase('tr') ?? '';
    const filtered = page.items.filter((ev) => {
      if (params.onlyOnline && !ev.isOnline) {
        return false;
      }
      if (params.category && params.category !== 'all' && ev.category !== params.category) {
        return false;
      }
      if (!params.onlyOnline && cleanCity && !ev.isOnline && ev.city) {
        return ev.city.trim().toLocaleLowerCase('tr') === cleanCity;
      }
      return true;
    });

    return {
      items: filtered,
      nextCursor: page.nextCursor,
      lastCursor: page.lastCursor,
      hasMore: page.hasMore,
    };
  }

  async listCoachManagedEventsPaginated(params: {
    organizerId: string;
    statusFilter?: AcademyEventStatus | 'all';
    limit?: number;
    cursor?: QueryDocumentSnapshot<DocumentData> | null;
  }): Promise<
    PaginatedResult<AcademyEventDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const page = await firestoreService.getPaginated('academy_events', {
      where: [{ field: 'organizerId', op: '==', value: params.organizerId }],
      orderBy: [{ field: 'startsAt', direction: 'desc' }],
      limit: params.limit ?? 30,
      cursor: params.cursor ?? null,
    });

    const items = page.items.filter((ev) => {
      if (
        params.statusFilter &&
        params.statusFilter !== 'all' &&
        ev.status !== params.statusFilter
      ) {
        return false;
      }
      return true;
    });

    return {
      items,
      nextCursor: page.nextCursor,
      lastCursor: page.lastCursor,
      hasMore: page.hasMore,
    };
  }

  async listUserEventRegistrations(
    userId: string
  ): Promise<EventRegistrationDoc[]> {
    const page = await firestoreService
      .getPaginated('event_registrations', {
        where: [{ field: 'userId', op: '==', value: userId }],
        orderBy: [{ field: 'registeredAt', direction: 'desc' }],
        limit: 50,
      })
      .catch(() => ({ items: [] as EventRegistrationDoc[] }));

    return page.items;
  }

  async listEventParticipantsPaginated(params: {
    eventId: string;
    coachId: string;
    limit?: number;
    cursor?: QueryDocumentSnapshot<DocumentData> | null;
  }): Promise<
    PaginatedResult<EventParticipantItem, QueryDocumentSnapshot<DocumentData>>
  > {
    const [regPage, coachLinksPage] = await Promise.all([
      firestoreService.getPaginated('event_registrations', {
        where: [{ field: 'eventId', op: '==', value: params.eventId }],
        orderBy: [{ field: 'registeredAt', direction: 'desc' }],
        limit: params.limit ?? 50,
        cursor: params.cursor ?? null,
      }),
      firestoreService
        .getPaginated('student_provider_links', {
          where: [
            { field: 'providerId', op: '==', value: params.coachId },
            { field: 'providerRole', op: '==', value: PROVIDER_ROLES.COACH },
          ],
          limit: 100,
        })
        .catch(() => ({ items: [] as StudentProviderLinkDoc[] })),
    ]);

    const nameMap = new Map<string, string>();
    for (const link of coachLinksPage.items) {
      const label =
        link.studentSnapshot?.fullName ||
        [link.studentSnapshot?.firstName, link.studentSnapshot?.lastName]
          .filter(Boolean)
          .join(' ');
      if (label) {
        nameMap.set(link.studentId, label);
      }
    }

    const items: EventParticipantItem[] = regPage.items.map((registration) => ({
      registration,
      participantLabel:
        nameMap.get(registration.userId) ??
        `Katılımcı (${registration.userId.slice(0, 8)})`,
    }));

    return {
      items,
      nextCursor: regPage.nextCursor,
      lastCursor: regPage.lastCursor,
      hasMore: regPage.hasMore,
    };
  }

  async upsertAcademyEvent(
    input: UpsertAcademyEventInput
  ): Promise<AcademyEventDoc> {
    const cleanTitle = input.title.trim();
    if (cleanTitle.length < 3 || cleanTitle.length > 200) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Etkinlik başlığı 3 ile 200 karakter arasında olmalıdır.'
      );
    }

    if (
      Number.isNaN(input.startsAtDate.getTime()) ||
      Number.isNaN(input.endsAtDate.getTime()) ||
      input.startsAtDate.getTime() >= input.endsAtDate.getTime()
    ) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Etkinlik başlangıç tarihi bitiş tarihinden önce olmalıdır.'
      );
    }

    const safeCapacity =
      input.capacity !== null && Number.isFinite(input.capacity)
        ? Math.max(1, Math.min(10_000, Math.round(input.capacity)))
        : null;
    const safePrice = Math.max(0, Math.round(Number(input.ticketPrice) || 0));

    const payload = {
      orgId: input.orgId ?? null,
      organizerId: input.organizerId,
      city: input.isOnline ? null : input.city?.trim() || null,
      title: cleanTitle,
      description: input.description?.trim().slice(0, 2000) || null,
      category: input.category.trim() || 'seminar',
      targetAudience:
        input.targetAudience.length > 0 ? input.targetAudience.slice(0, 10) : ['student'],
      isOnline: Boolean(input.isOnline),
      locationText: input.isOnline
        ? null
        : input.locationText?.trim().slice(0, 500) || null,
      meetingUrl: input.isOnline
        ? input.meetingUrl?.trim().slice(0, 512) || null
        : null,
      bannerUrl: input.bannerUrl?.trim().slice(0, 512) || null,
      startsAt: Timestamp.fromDate(input.startsAtDate),
      endsAt: Timestamp.fromDate(input.endsAtDate),
      capacity: safeCapacity,
      ticketPrice: safePrice,
      status: input.status,
    };

    let targetId = input.id?.trim() ?? '';
    if (targetId) {
      const existing = await firestoreService.getById('academy_events', targetId);
      if (!existing || existing.organizerId !== input.organizerId) {
        throw new AppError(
          'PERMISSION_DENIED',
          'Bu etkinliği düzenleme yetkiniz yok.'
        );
      }
      await firestoreService.update('academy_events', targetId, payload, {
        audit: true,
        orgId: input.orgId ?? null,
      });
    } else {
      targetId = await firestoreService.create(
        'academy_events',
        {
          ...payload,
          registeredCount: 0,
        },
        { audit: true, orgId: input.orgId ?? null }
      );
    }

    const saved = await firestoreService.getById('academy_events', targetId);
    if (!saved) {
      throw new AppError('NOT_FOUND', 'Kaydedilen etkinlik doğrulanamadı.');
    }
    return saved;
  }

  async registerForAcademyEvent(params: {
    eventId: string;
    userId: string;
    isFirstPartyPlatformEvent?: boolean;
  }): Promise<EventRegistrationDoc> {
    const cleanEventId = params.eventId.trim();
    const cleanUserId = params.userId.trim();
    if (!cleanEventId || !cleanUserId) {
      throw new AppError('INVALID_ARGUMENT', 'Etkinlik ve kullanıcı bilgisi zorunludur.');
    }

    const regId = buildEventRegistrationId(cleanEventId, cleanUserId);
    const ticketCode = generateEventTicketCode(cleanEventId, cleanUserId);

    const registration = await firestoreService.runAtomicTransaction(
      async (tx) => {
        const eventRef = doc(db, 'academy_events', cleanEventId);
        const regRef = doc(db, 'event_registrations', regId);

        const [eventSnap, regSnap] = await Promise.all([
          tx.get(eventRef),
          tx.get(regRef),
        ]);

        if (!eventSnap.exists()) {
          throw new AppError('NOT_FOUND', 'Etkinlik bulunamadı.');
        }

        const eventData = eventSnap.data() as AcademyEventDoc;
        if (eventData.status !== 'published') {
          throw new AppError(
            'FAILED_PRECONDITION',
            'Bu etkinlik şu anda kayıt kabul etmiyor.'
          );
        }

        if (regSnap.exists()) {
          const existingReg = regSnap.data() as EventRegistrationDoc;
          if (existingReg.rsvpStatus !== EVENT_RSVP_STATUSES.CANCELLED) {
            return { ...existingReg, id: regSnap.id };
          }
        }

        const currentCount = Number(eventData.registeredCount) || 0;
        if (
          eventData.capacity !== null &&
          eventData.capacity !== undefined &&
          currentCount >= eventData.capacity
        ) {
          throw new AppError(
            'RESOURCE_EXHAUSTED',
            'Etkinlik kontenjanı dolmuştur.',
            'warning'
          );
        }

        const isPlatformPaidEvent =
          Number(eventData.ticketPrice) > 0 &&
          (eventData.orgId === null || eventData.orgId === '') &&
          params.isFirstPartyPlatformEvent === true;
        if (isPlatformPaidEvent) {
          throw new AppError(
            'PAYMENT_REQUIRED_USE_CHECKOUT',
            'FocusON Akademi ücretli etkinliği için güvenli ödeme adımını tamamlamalısınız.'
          );
        }

        const ticketPrice = Math.max(0, Number(eventData.ticketPrice) || 0);
        const paymentStatus: 'free' | 'pay_at_venue' =
          ticketPrice > 0 ? 'pay_at_venue' : 'free';

        const regPayload = {
          id: regId,
          eventId: cleanEventId,
          userId: cleanUserId,
          orgId: eventData.orgId ?? null,
          rsvpStatus: EVENT_RSVP_STATUSES.REGISTERED,
          ticketCode,
          checkedInAt: null,
          paidAmount: ticketPrice,
          paymentStatus,
          registeredAt: serverTimestamp(),
        };

        if (regSnap.exists()) {
          tx.update(regRef, {
            rsvpStatus: EVENT_RSVP_STATUSES.REGISTERED,
            ticketCode,
            checkedInAt: null,
          });
        } else {
          tx.set(regRef, regPayload);
        }

        tx.update(eventRef, {
          registeredCount: currentCount + 1,
          updatedAt: serverTimestamp(),
        });

        return regPayload as unknown as EventRegistrationDoc;
      },
      'registerForAcademyEvent'
    );

    await auditService.record({
      orgId: registration.orgId ?? null,
      performedBy: cleanUserId,
      actionType: 'create',
      targetCollection: 'event_registrations',
      targetDocId: regId,
      changesDiff: {
        rsvpStatus: {
          from: null,
          to: EVENT_RSVP_STATUSES.REGISTERED,
          before: null,
          after: EVENT_RSVP_STATUSES.REGISTERED,
        },
        ticketCode: {
          from: null,
          to: ticketCode,
          before: null,
          after: ticketCode,
        },
      },
    });

    const persisted = await firestoreService
      .getById('event_registrations', regId)
      .catch(() => null);
    return persisted ?? registration;
  }

  async cancelEventRegistration(params: {
    eventId: string;
    userId: string;
  }): Promise<void> {
    const cleanEventId = params.eventId.trim();
    const cleanUserId = params.userId.trim();
    const regId = buildEventRegistrationId(cleanEventId, cleanUserId);

    const orgId = await firestoreService.runAtomicTransaction(async (tx) => {
      const eventRef = doc(db, 'academy_events', cleanEventId);
      const regRef = doc(db, 'event_registrations', regId);

      const [eventSnap, regSnap] = await Promise.all([
        tx.get(eventRef),
        tx.get(regRef),
      ]);

      if (!eventSnap.exists() || !regSnap.exists()) {
        throw new AppError('NOT_FOUND', 'Etkinlik kaydı bulunamadı.');
      }

      const eventData = eventSnap.data() as AcademyEventDoc;
      const regData = regSnap.data() as EventRegistrationDoc;

      if (regData.rsvpStatus === EVENT_RSVP_STATUSES.CANCELLED) {
        return eventData.orgId ?? null;
      }

      const currentCount = Number(eventData.registeredCount) || 0;
      tx.update(regRef, {
        rsvpStatus: EVENT_RSVP_STATUSES.CANCELLED,
      });
      tx.update(eventRef, {
        registeredCount: Math.max(0, currentCount - 1),
        updatedAt: serverTimestamp(),
      });

      return eventData.orgId ?? null;
    }, 'cancelEventRegistration');

    await auditService.record({
      orgId,
      performedBy: cleanUserId,
      actionType: 'update',
      targetCollection: 'event_registrations',
      targetDocId: regId,
      changesDiff: {
        rsvpStatus: {
          from: EVENT_RSVP_STATUSES.REGISTERED,
          to: EVENT_RSVP_STATUSES.CANCELLED,
          before: EVENT_RSVP_STATUSES.REGISTERED,
          after: EVENT_RSVP_STATUSES.CANCELLED,
        },
      },
    });
  }

  async markRegistrationAttended(params: {
    eventId: string;
    targetUserId: string;
    nextRsvpStatus: EventRsvpStatus;
    actorUid: string;
  }): Promise<void> {
    const regId = buildEventRegistrationId(params.eventId, params.targetUserId);
    const isAttended =
      params.nextRsvpStatus === EVENT_RSVP_STATUSES.ATTENDED ||
      params.nextRsvpStatus === EVENT_RSVP_STATUSES.CHECKED_IN;

    await firestoreService.update(
      'event_registrations',
      regId,
      {
        rsvpStatus: params.nextRsvpStatus,
        checkedInAt: isAttended ? serverTimestamp() : null,
      } as never,
      { audit: true }
    );
  }
}

export const eventsService = new EventsService();
