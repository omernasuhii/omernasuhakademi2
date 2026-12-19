// FILE: src/lib/services/appointments.service.ts
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  CONTEXT_TYPES,
  LINK_ACCESS_STATUSES,
  PROVIDER_ROLES,
  TTL_DAYS,
  type ContextType,
  type ProviderRole,
} from '@/lib/types/constants';
import type {
  AppointmentDoc,
  ProviderScheduleDoc,
  ServiceDoc,
} from '@/lib/types/domains/engagement';
import type {
  OrganizationDoc,
  StudentProviderLinkDoc,
} from '@/lib/types/domains/identity';
import type { ISODateString, PaginatedResult, TimeHHMM } from '@/lib/types/primitives';
import {
  computeAvailableSlotsForDate,
  hasTimeRangeOverlap,
  isDateBlockedInSchedules,
  parseTimeHHMMToMinutes,
  type ComputedTimeSlot,
} from '@/lib/utils/schedule-slots';
import { computeExpiresAt } from '@/lib/utils/service-guards';
import { auditService } from './audit.service';
import { AppError } from './error.service';
import { firestoreService, type WhereClause } from './firestore.service';

export type AppointmentStatus =
  | 'pending'
  | 'confirmed'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export interface ListAppointmentsFilters {
  studentId?: string;
  providerId?: string;
  contextType?: ContextType | 'all';
  orgId?: string | null;
  status?: AppointmentStatus | 'all';
  fromDate?: ISODateString;
  toDate?: ISODateString;
  limit?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}

export interface BookableProviderOption {
  link: StudentProviderLinkDoc;
  providerId: string;
  providerName: string;
  providerRole: ProviderRole | string;
  contextType: ContextType;
  orgId: string | null;
  orgName: string | null;
  services: ServiceDoc[];
  schedules: ProviderScheduleDoc[];
}

export interface AvailableSlotsResponse {
  slots: ComputedTimeSlot[];
  isBlockedDate: boolean;
  hasScheduleConfig: boolean;
  durationMinutes: number;
  bufferMinutes: number;
}

export interface CreateAppointmentInput {
  orgId: string | null;
  contextType: ContextType;
  linkId: string | null;
  serviceId: string;
  studentId: string;
  providerId: string;
  providerRole: ProviderRole | string;
  requesterId: string;
  appointmentDate: ISODateString;
  startTime: TimeHHMM;
  endTime: TimeHHMM;
  bufferMinutes?: number;
  isOnline: boolean;
  meetingUrl?: string | null;
  roomId?: string | null;
  sessionNotes?: string | null;
  initialStatus?: 'pending' | 'confirmed';
  paymentStatus?: string;
}

export const DEFAULT_COACHING_SERVICE_ID = 'default_coaching_session';

const DEFAULT_FALLBACK_DURATION_MINUTES = 45;
const DEFAULT_FALLBACK_BUFFER_MINUTES = 10;

async function createSafeAppointmentNotification(params: {
  recipientUserId: string;
  orgId: string | null;
  notifType: string;
  title: string;
  message: string;
  actionLink: string;
}): Promise<void> {
  try {
    await firestoreService.create(
      'notifications',
      {
        userId: params.recipientUserId,
        orgId: params.orgId,
        notifType: params.notifType,
        title: params.title.slice(0, 200),
        message: params.message.slice(0, 1000),
        actionLink: params.actionLink,
        isRead: false,
        expiresAt: computeExpiresAt(TTL_DAYS.notifications),
      },
      { audit: false, orgId: params.orgId }
    );
  } catch {
    // İkincil bildirim yazımı ana randevu işlemini bloklamaz
  }
}

class AppointmentsService {
  async listAppointmentsPaginated(
    filters: ListAppointmentsFilters
  ): Promise<
    PaginatedResult<AppointmentDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const whereClauses: WhereClause[] = [];
    if (filters.providerId) {
      whereClauses.push({
        field: 'providerId',
        op: '==',
        value: filters.providerId,
      });
    }
    if (filters.studentId) {
      whereClauses.push({
        field: 'studentId',
        op: '==',
        value: filters.studentId,
      });
    }

    const page = await firestoreService.getPaginated('appointments', {
      where: whereClauses,
      orderBy: [{ field: 'appointmentDate', direction: 'desc' }],
      limit: filters.limit ?? 50,
      cursor: filters.cursor ?? null,
    });

    const filtered = page.items.filter((appt) => {
      if (
        filters.contextType &&
        filters.contextType !== 'all' &&
        appt.contextType !== filters.contextType
      ) {
        return false;
      }
      if (filters.orgId && appt.orgId !== filters.orgId) {
        return false;
      }
      if (filters.status && filters.status !== 'all' && appt.status !== filters.status) {
        return false;
      }
      if (filters.fromDate && appt.appointmentDate < filters.fromDate) {
        return false;
      }
      if (filters.toDate && appt.appointmentDate > filters.toDate) {
        return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (a.appointmentDate !== b.appointmentDate) {
        return b.appointmentDate.localeCompare(a.appointmentDate);
      }
      return b.startTime.localeCompare(a.startTime);
    });

    return {
      items: filtered,
      nextCursor: page.nextCursor,
      lastCursor: page.lastCursor,
      hasMore: page.hasMore,
    };
  }

  /**
   * Tek İnsan = Tek Takvim: Koçun hem independent hem organization bağlamlarındaki
   * ilgili güne ait tüm randevularını çeker.
   */
  async getProviderDayAppointments(
    providerId: string,
    dateIso: ISODateString
  ): Promise<AppointmentDoc[]> {
    const cleanProvider = providerId.trim();
    if (!cleanProvider || !dateIso.trim()) {
      return [];
    }

    try {
      const res = await firestoreService.getPaginated('appointments', {
        where: [
          { field: 'providerId', op: '==', value: cleanProvider },
          { field: 'appointmentDate', op: '==', value: dateIso },
        ],
        limit: 50,
      });
      return res.items;
    } catch {
      const actor = firestoreService.getActiveActorContext();
      if (!actor?.uid || actor.uid === cleanProvider) {
        return [];
      }
      // Öğrenci kendi aktif randevularına yedek düşebilir
      const ownRes = await firestoreService
        .getPaginated('appointments', {
          where: [
            { field: 'studentId', op: '==', value: actor.uid },
            { field: 'appointmentDate', op: '==', value: dateIso },
          ],
          limit: 50,
        })
        .catch(() => ({ items: [] as AppointmentDoc[] }));
      return ownRes.items.filter((a) => a.providerId === cleanProvider);
    }
  }

  async listProviderSchedules(providerId: string): Promise<ProviderScheduleDoc[]> {
    const res = await firestoreService
      .getPaginated('provider_schedules', {
        where: [{ field: 'providerId', op: '==', value: providerId }],
        limit: 20,
      })
      .catch(() => ({ items: [] as ProviderScheduleDoc[] }));
    return res.items;
  }

  async listProviderBookableServices(
    providerId: string,
    orgId: string | null = null
  ): Promise<ServiceDoc[]> {
    const res = await firestoreService
      .getPaginated('services', {
        where: [
          { field: 'ownerProviderId', op: '==', value: providerId },
          { field: 'isActive', op: '==', value: true },
        ],
        limit: 30,
      })
      .catch(() => ({ items: [] as ServiceDoc[] }));

    return res.items.filter((svc) => {
      if (!svc.isActive) return false;
      if (orgId && svc.orgId && svc.orgId !== orgId) return false;
      return true;
    });
  }

  async listStudentBookableProviders(
    studentId: string
  ): Promise<BookableProviderOption[]> {
    const linksRes = await firestoreService
      .getPaginated('student_provider_links', {
        where: [{ field: 'studentId', op: '==', value: studentId }],
        limit: 25,
      })
      .catch(() => ({ items: [] as StudentProviderLinkDoc[] }));

    const activeLinks = linksRes.items.filter(
      (l) =>
        l.accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
        l.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD
    );

    const uniqueOrgIds = Array.from(
      new Set(
        activeLinks
          .map((l) => l.orgId)
          .filter((id): id is string => Boolean(id))
      )
    );

    const orgMap = new Map<string, OrganizationDoc>();
    await Promise.all(
      uniqueOrgIds.map(async (orgId) => {
        const org = await firestoreService
          .getById('organizations', orgId)
          .catch(() => null);
        if (org) {
          orgMap.set(orgId, org);
        }
      })
    );

    const options = await Promise.all(
      activeLinks.map(async (link) => {
        const [services, schedules] = await Promise.all([
          this.listProviderBookableServices(link.providerId, link.orgId),
          this.listProviderSchedules(link.providerId),
        ]);

        const providerName =
          link.providerSnapshot?.fullName ||
          [link.providerSnapshot?.firstName, link.providerSnapshot?.lastName]
            .filter(Boolean)
            .join(' ') ||
          link.providerId;

        const orgName =
          link.providerSnapshot?.orgName ??
          (link.orgId ? orgMap.get(link.orgId)?.name ?? null : null);

        return {
          link,
          providerId: link.providerId,
          providerName,
          providerRole: link.providerRole,
          contextType: link.contextType,
          orgId: link.orgId ?? null,
          orgName,
          services,
          schedules,
        };
      })
    );

    return options;
  }

  async getAvailableSlotsForBooking(params: {
    providerId: string;
    serviceId?: string | null;
    date: ISODateString;
    contextType?: ContextType;
    orgId?: string | null;
    durationMinutes?: number;
    bufferMinutes?: number;
  }): Promise<AvailableSlotsResponse> {
    const cleanServiceId = params.serviceId?.trim() ?? '';
    const [serviceDoc, schedules, dayAppointments] = await Promise.all([
      cleanServiceId && cleanServiceId !== DEFAULT_COACHING_SERVICE_ID
        ? firestoreService.getById('services', cleanServiceId).catch(() => null)
        : Promise.resolve(null),
      this.listProviderSchedules(params.providerId),
      this.getProviderDayAppointments(params.providerId, params.date),
    ]);

    const durationMinutes =
      serviceDoc?.durationMinutes ??
      params.durationMinutes ??
      DEFAULT_FALLBACK_DURATION_MINUTES;
    const bufferMinutes =
      serviceDoc?.bufferMinutes ??
      params.bufferMinutes ??
      DEFAULT_FALLBACK_BUFFER_MINUTES;

    const isBlockedDate = isDateBlockedInSchedules(params.date, schedules);
    const slots = computeAvailableSlotsForDate({
      date: params.date,
      durationMinutes,
      bufferMinutes,
      schedules,
      targetContextType: params.contextType,
      targetOrgId: params.orgId,
      existingAppointments: dayAppointments,
    });

    return {
      slots,
      isBlockedDate,
      hasScheduleConfig: schedules.length > 0,
      durationMinutes,
      bufferMinutes,
    };
  }

  /**
   * Çift Katmanlı Çakışma Kalkanı (Tek İnsan = Tek Takvim):
   * Aynı koçun tüm bağlamlardaki (independent + organization) aktif/bekleyen randevularını
   * ve kapalı günlerini denetleyerek çakışma varsa APPOINTMENT_SLOT_CONFLICT fırlatır.
   */
  async createAppointmentWithConflictCheck(
    input: CreateAppointmentInput
  ): Promise<AppointmentDoc> {
    const startMin = parseTimeHHMMToMinutes(input.startTime);
    const endMin = parseTimeHHMMToMinutes(input.endTime);
    if (startMin < 0 || endMin <= startMin) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Randevu başlangıç ve bitiş saati geçerli olmalıdır.'
      );
    }

    const [schedules, existingDayAppointments, serviceDoc] = await Promise.all([
      this.listProviderSchedules(input.providerId),
      this.getProviderDayAppointments(input.providerId, input.appointmentDate),
      input.serviceId && input.serviceId !== DEFAULT_COACHING_SERVICE_ID
        ? firestoreService.getById('services', input.serviceId).catch(() => null)
        : Promise.resolve(null),
    ]);

    if (isDateBlockedInSchedules(input.appointmentDate, schedules)) {
      throw new AppError(
        'APPOINTMENT_SLOT_CONFLICT',
        'Seçilen tarih koçun çalışma takviminde kapalı gün olarak işaretlenmiştir.',
        'warning'
      );
    }

    const bufferMinutes =
      serviceDoc?.bufferMinutes ??
      input.bufferMinutes ??
      DEFAULT_FALLBACK_BUFFER_MINUTES;

    const conflict = existingDayAppointments.find(
      (appt) =>
        (appt.status === 'pending' || appt.status === 'confirmed') &&
        hasTimeRangeOverlap(
          input.startTime,
          input.endTime,
          appt.startTime,
          appt.endTime,
          bufferMinutes
        )
    );

    if (conflict) {
      throw new AppError(
        'APPOINTMENT_SLOT_CONFLICT',
        `Seçilen saat aralığı (${input.startTime}–${input.endTime}) koçun başka bir (${
          conflict.contextType === CONTEXT_TYPES.ORGANIZATION ? 'kurumsal' : 'bağımsız'
        }) randevusuyla çakışıyor.`,
        'warning',
        {
          conflictAppointmentId: conflict.id,
          conflictTime: `${conflict.startTime}-${conflict.endTime}`,
        }
      );
    }

    const createdId = await firestoreService.create(
      'appointments',
      {
        orgId: input.orgId ?? null,
        contextType: input.contextType,
        linkId: input.linkId ?? null,
        serviceId: input.serviceId || DEFAULT_COACHING_SERVICE_ID,
        studentId: input.studentId,
        providerId: input.providerId,
        providerRole: input.providerRole || PROVIDER_ROLES.COACH,
        requesterId: input.requesterId,
        appointmentDate: input.appointmentDate,
        startTime: input.startTime,
        endTime: input.endTime,
        isOnline: Boolean(input.isOnline),
        meetingUrl: input.meetingUrl?.trim() || null,
        roomId: input.roomId?.trim() || null,
        sessionNotes: input.sessionNotes?.trim() || null,
        status: input.initialStatus ?? 'pending',
        paymentStatus: input.paymentStatus ?? 'included_in_28d',
      },
      { orgId: input.orgId ?? null }
    );

    const isStudentInitiated = input.requesterId === input.studentId;
    await createSafeAppointmentNotification({
      recipientUserId: isStudentInitiated ? input.providerId : input.studentId,
      orgId: input.orgId ?? null,
      notifType: isStudentInitiated
        ? 'appointment_requested'
        : 'appointment_confirmed',
      title: isStudentInitiated
        ? 'Yeni Randevu Talebi'
        : 'Yeni Koçluk Randevusu Oluşturuldu',
      message: `${input.appointmentDate} ${input.startTime}–${input.endTime} aralığı için randevu kaydı oluşturuldu.`,
      actionLink: isStudentInitiated ? '/koc/randevular' : '/ogrenci/randevular',
    });

    const created = await firestoreService.getById('appointments', createdId);
    if (!created) {
      throw new AppError('NOT_FOUND', 'Oluşturulan randevu doğrulanamadı.');
    }
    return created;
  }

  async updateAppointmentStatus(params: {
    appointment: AppointmentDoc;
    nextStatus: AppointmentStatus;
    actorUid: string;
    reason?: string;
  }): Promise<void> {
    const { appointment, nextStatus, actorUid, reason } = params;
    await firestoreService.update(
      'appointments',
      appointment.id,
      { status: nextStatus },
      { audit: false, orgId: appointment.orgId ?? null }
    );

    await auditService.record({
      orgId: appointment.orgId ?? null,
      performedBy: actorUid,
      actionType: 'update',
      targetCollection: 'appointments',
      targetDocId: appointment.id,
      changesDiff: {
        status: {
          from: appointment.status,
          to: nextStatus,
          before: appointment.status,
          after: nextStatus,
        },
        ...(reason?.trim()
          ? {
              cancellationReason: {
                from: null,
                to: reason.trim().slice(0, 300),
                before: null,
                after: reason.trim().slice(0, 300),
              },
            }
          : {}),
      },
    });

    if (nextStatus === 'confirmed' || nextStatus === 'cancelled') {
      const recipientUserId =
        actorUid === appointment.providerId
          ? appointment.studentId
          : appointment.providerId;
      await createSafeAppointmentNotification({
        recipientUserId,
        orgId: appointment.orgId ?? null,
        notifType:
          nextStatus === 'confirmed'
            ? 'appointment_confirmed'
            : 'appointment_cancelled',
        title:
          nextStatus === 'confirmed'
            ? 'Randevunuz Onaylandı'
            : 'Randevu İptal Edildi',
        message: `${appointment.appointmentDate} ${appointment.startTime} tarihli randevu ${
          nextStatus === 'confirmed' ? 'onaylandı' : 'iptal edildi'
        }.${reason?.trim() ? ` Not: ${reason.trim()}` : ''}`,
        actionLink:
          recipientUserId === appointment.studentId
            ? '/ogrenci/randevular'
            : '/koc/randevular',
      });
    }
  }

  async saveAppointmentSessionNotes(
    appointment: AppointmentDoc,
    sessionNotes: string
  ): Promise<void> {
    const cleanNotes = sessionNotes.trim().slice(0, 4000) || null;
    await firestoreService.update(
      'appointments',
      appointment.id,
      { sessionNotes: cleanNotes },
      { orgId: appointment.orgId ?? null }
    );
  }
}

export const appointmentsService = new AppointmentsService();
