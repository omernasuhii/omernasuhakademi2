// FILE: src/lib/services/parent-communication.service.ts
import {
  Timestamp,
  type DocumentData,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  appointmentsService,
  DEFAULT_COACHING_SERVICE_ID,
  type AppointmentStatus,
  type AvailableSlotsResponse,
} from '@/lib/services/appointments.service';
import { auditService } from '@/lib/services/audit.service';
import { AppError } from '@/lib/services/error.service';
import { firestoreService } from '@/lib/services/firestore.service';
import {
  callGetPublicProviderDisplayBatch,
  callOpenParentCoachConversation,
  type OpenParentCoachConversationResult,
} from '@/lib/services/functions-client.service';
import {
  CONTEXT_TYPES,
  FAMILY_LINK_STATUSES,
  LINK_ACCESS_STATUSES,
  PROVIDER_ROLES,
  TTL_DAYS,
  type ContextType,
  type DeliveryMode,
  type LinkAccessStatus,
} from '@/lib/types/constants';
import type {
  AppointmentDoc,
  ConversationDoc,
  ConversationMessageDoc,
  ServiceDoc,
} from '@/lib/types/domains/engagement';
import type {
  FamilyLinkDoc,
  ProviderProfileDoc,
  StudentProviderLinkDoc,
} from '@/lib/types/domains/identity';
import type {
  ISODateString,
  PaginatedResult,
  TimeHHMM,
} from '@/lib/types/primitives';
import {
  hasTimeRangeOverlap,
  isDateBlockedInSchedules,
  parseTimeHHMMToMinutes,
} from '@/lib/utils/schedule-slots';
import { computeExpiresAt } from '@/lib/utils/service-guards';

export const DEFAULT_PARENT_MEETING_SERVICE_ID = 'default_parent_meeting';

export interface ChildActiveCoachSummary {
  coachId: string;
  linkId: string;
  orgId: string | null;
  contextType: ContextType;
  accessStatus: LinkAccessStatus;
  canCommunicate: boolean;
  fullName: string;
  avatarUrl: string | null;
  headline: string | null;
  city: string;
  district: string | null;
  isVerified: boolean;
  deliveryModes: DeliveryMode[];
  services: ServiceDoc[];
  defaultServiceId: string;
  existingConversationId: string | null;
}

export interface RequestParentMeetingInput {
  coachId: string;
  linkId: string | null;
  contextType: ContextType;
  orgIdOrNull: string | null;
  serviceId: string;
  appointmentDate: ISODateString;
  startTime: TimeHHMM;
  endTime: TimeHHMM;
  isOnline: boolean;
  note?: string;
}

function assertVerifiedParentAccess(
  familyLink: FamilyLinkDoc | null | undefined
): FamilyLinkDoc {
  if (
    !familyLink ||
    familyLink.isDeleted ||
    familyLink.status !== FAMILY_LINK_STATUSES.ACTIVE
  ) {
    throw new AppError(
      'PARENT_LINK_NOT_ACTIVE',
      'Bu işlem için onaylı bir veli bağlantısı gereklidir.',
      'warning'
    );
  }
  if (!familyLink.kvkkConsent?.accepted) {
    throw new AppError(
      'KVKK_CONSENT_REQUIRED',
      'Bu işlem için KVKK açık rıza onayı zorunludur.',
      'warning'
    );
  }
  return familyLink;
}

function isMissingIndexError(err: unknown): boolean {
  if (err instanceof AppError) {
    return (
      err.code === 'FAILED_PRECONDITION' ||
      err.message.toLowerCase().includes('index')
    );
  }
  return err instanceof Error && err.message.toLowerCase().includes('index');
}

function isParentMeetingService(service: ServiceDoc): boolean {
  const hay =
    `${service.serviceType ?? ''} ${service.title ?? ''}`.toLocaleLowerCase(
      'tr-TR'
    );
  return (
    service.serviceType === 'parent_meeting' ||
    hay.includes('veli') ||
    hay.includes('parent')
  );
}

function sortServicesForParentMeeting(services: ServiceDoc[]): ServiceDoc[] {
  return [...services].sort((a, b) => {
    const aParent = isParentMeetingService(a) ? 0 : 1;
    const bParent = isParentMeetingService(b) ? 0 : 1;
    if (aParent !== bParent) return aParent - bParent;
    return a.title.localeCompare(b.title, 'tr-TR');
  });
}

async function createCoachNotificationBestEffort(params: {
  coachId: string;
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
        userId: params.coachId,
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
    // İkincil bildirim ana işlemi bloklamaz
  }
}

export const parentCommunicationService = {
  /**
   * Bağlı çocuğun aktif koçunun vitrin özetini, bağlantı durumunu ve uygun
   * görüşme hizmetlerini döndürür. Cüzdan veya cari defter ASLA sorgulanmaz.
   */
  async getChildActiveCoachSummary(
    familyLink: FamilyLinkDoc
  ): Promise<ChildActiveCoachSummary | null> {
    const verified = assertVerifiedParentAccess(familyLink);
    const studentId = verified.studentUserId;
    const parentUid = verified.parentUserId;

    const studentDoc = await firestoreService
      .getById('users', studentId)
      .catch(() => null);

    let coachId = studentDoc?.activeCoachId?.trim() || '';
    let linkDoc: StudentProviderLinkDoc | null = null;

    if (studentDoc?.activeCoachLinkId) {
      linkDoc = await firestoreService
        .getById('student_provider_links', studentDoc.activeCoachLinkId)
        .catch(() => null);
    }

    if (!linkDoc) {
      const linksPage = await firestoreService
        .getPaginated('student_provider_links', {
          where: [{ field: 'studentId', op: '==', value: studentId }],
          limit: 20,
        })
        .catch(() => ({ items: [] as StudentProviderLinkDoc[] }));

      linkDoc =
        linksPage.items.find(
          (l) =>
            l.providerRole === PROVIDER_ROLES.COACH &&
            (l.accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
              l.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD ||
              l.accessStatus === LINK_ACCESS_STATUSES.FROZEN_LOCKED)
        ) ?? null;

      if (!coachId && linkDoc) {
        coachId = linkDoc.providerId;
      }
    }

    if (!coachId || !linkDoc) {
      return null;
    }

    const expectedConvId = `parent_coach_${parentUid}_${coachId}_${studentId}`;

    const [profileDoc, rawServices, existingConv] = await Promise.all([
      firestoreService
        .getById('provider_profiles', coachId)
        .catch((): ProviderProfileDoc | null => null),
      appointmentsService.listProviderBookableServices(
        coachId,
        linkDoc.orgId ?? null
      ),
      firestoreService
        .getById('conversations', expectedConvId)
        .catch((): ConversationDoc | null => null),
    ]);

    let fullName =
      linkDoc.providerSnapshot?.fullName ||
      [linkDoc.providerSnapshot?.firstName, linkDoc.providerSnapshot?.lastName]
        .filter(Boolean)
        .join(' ')
        .trim();

    let avatarUrl: string | null = linkDoc.providerSnapshot?.avatarUrl ?? null;

    if (!fullName) {
      const batchNames = await callGetPublicProviderDisplayBatch([coachId]);
      const display = batchNames[coachId];
      if (display?.fullName) {
        fullName = display.fullName;
      }
      if (!avatarUrl && display?.avatarUrl) {
        avatarUrl = display.avatarUrl;
      }
    }

    const sortedServices = sortServicesForParentMeeting(rawServices);
    const defaultServiceId =
      sortedServices[0]?.id ?? DEFAULT_COACHING_SERVICE_ID;

    const accessStatus = linkDoc.accessStatus;
    const canCommunicate =
      accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
      accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD;

    return {
      coachId,
      linkId: linkDoc.id,
      orgId: linkDoc.orgId ?? null,
      contextType: linkDoc.contextType ?? CONTEXT_TYPES.INDEPENDENT,
      accessStatus,
      canCommunicate,
      fullName: fullName || 'Eğitim Koçu',
      avatarUrl,
      headline: profileDoc?.headline ?? linkDoc.providerSnapshot?.headline ?? null,
      city: profileDoc?.city ?? linkDoc.providerSnapshot?.city ?? '',
      district: profileDoc?.district ?? null,
      isVerified: Boolean(profileDoc?.isVerified),
      deliveryModes:
        profileDoc?.deliveryModes && profileDoc.deliveryModes.length > 0
          ? profileDoc.deliveryModes
          : ['online', 'in_person'],
      services: sortedServices,
      defaultServiceId,
      existingConversationId: existingConv ? existingConv.id : null,
    };
  },

  async listParentCoachAppointmentsPaginated(
    familyLink: FamilyLinkDoc,
    coachId: string,
    filters: {
      status?: AppointmentStatus | 'all';
      cursor?: QueryDocumentSnapshot<DocumentData> | null;
      limit?: number;
    } = {}
  ): Promise<
    PaginatedResult<AppointmentDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const verified = assertVerifiedParentAccess(familyLink);
    const studentId = verified.studentUserId;
    const safeLimit = Math.min(50, Math.max(1, filters.limit ?? 25));

    let page: PaginatedResult<
      AppointmentDoc,
      QueryDocumentSnapshot<DocumentData>
    >;

    try {
      page = await firestoreService.getPaginated('appointments', {
        where: [
          { field: 'studentId', op: '==', value: studentId },
          { field: 'providerId', op: '==', value: coachId },
        ],
        orderBy: [{ field: 'appointmentDate', direction: 'desc' }],
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch (err) {
      if (!isMissingIndexError(err)) {
        throw err;
      }
      const fallback = await firestoreService.getPaginated('appointments', {
        where: [{ field: 'studentId', op: '==', value: studentId }],
        limit: 50,
      });
      const byCoach = fallback.items.filter((a) => a.providerId === coachId);
      page = {
        items: byCoach,
        nextCursor: null,
        lastCursor: null,
        hasMore: false,
      };
    }

    const filtered = page.items
      .filter((appt) =>
        filters.status && filters.status !== 'all'
          ? appt.status === filters.status
          : true
      )
      .sort((a, b) => {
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
  },

  /**
   * Tek İnsan = Tek Takvim motorunu (`appointmentsService.getAvailableSlotsForBooking`)
   * doğrudan yeniden kullanarak koçun müsait görüşme slotlarını getirir.
   */
  async getParentMeetingAvailableSlots(
    familyLink: FamilyLinkDoc,
    coachId: string,
    orgIdOrNull: string | null,
    isoDate: ISODateString,
    serviceId?: string | null,
    contextType: ContextType = CONTEXT_TYPES.INDEPENDENT
  ): Promise<AvailableSlotsResponse> {
    const verified = assertVerifiedParentAccess(familyLink);
    const effectiveServiceId =
      serviceId && serviceId !== DEFAULT_PARENT_MEETING_SERVICE_ID
        ? serviceId
        : DEFAULT_COACHING_SERVICE_ID;

    const baseSlots = await appointmentsService.getAvailableSlotsForBooking({
      providerId: coachId,
      serviceId: effectiveServiceId,
      date: isoDate,
      contextType,
      orgId: orgIdOrNull,
      durationMinutes: 30,
      bufferMinutes: 10,
    });

    // Ayrıca çocuğun aynı gün aynı koçla olan mevcut randevularını da kesin olarak dolu işaretle
    const childDayAppointments = await firestoreService
      .getPaginated('appointments', {
        where: [
          { field: 'studentId', op: '==', value: verified.studentUserId },
          { field: 'appointmentDate', op: '==', value: isoDate },
        ],
        limit: 25,
      })
      .then((res) =>
        res.items.filter(
          (appt) =>
            appt.providerId === coachId &&
            (appt.status === 'pending' || appt.status === 'confirmed')
        )
      )
      .catch(() => [] as AppointmentDoc[]);

    if (childDayAppointments.length === 0) {
      return baseSlots;
    }

    const mergedSlots = baseSlots.slots.map((slot) => {
      if (!slot.isAvailable) return slot;
      const conflict = childDayAppointments.find((appt) =>
        hasTimeRangeOverlap(
          slot.startTime,
          slot.endTime,
          appt.startTime,
          appt.endTime,
          baseSlots.bufferMinutes
        )
      );
      if (!conflict) return slot;
      return {
        ...slot,
        isAvailable: false,
        conflictReason: 'appointment' as const,
      };
    });

    return {
      ...baseSlots,
      slots: mergedSlots,
    };
  },

  async requestParentMeetingAppointment(
    familyLink: FamilyLinkDoc,
    input: RequestParentMeetingInput
  ): Promise<AppointmentDoc> {
    const verified = assertVerifiedParentAccess(familyLink);
    const actor = firestoreService.getActiveActorContext();
    const parentUid = actor?.uid || verified.parentUserId;
    const studentId = verified.studentUserId;

    const startMin = parseTimeHHMMToMinutes(input.startTime);
    const endMin = parseTimeHHMMToMinutes(input.endTime);
    if (startMin < 0 || endMin <= startMin) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Görüşme başlangıç ve bitiş saati geçerli olmalıdır.'
      );
    }

    const effectiveServiceId =
      input.serviceId?.trim() || DEFAULT_COACHING_SERVICE_ID;

    const [schedules, providerDayAppts, childDayAppts, serviceDoc] =
      await Promise.all([
        appointmentsService.listProviderSchedules(input.coachId),
        appointmentsService.getProviderDayAppointments(
          input.coachId,
          input.appointmentDate
        ),
        firestoreService
          .getPaginated('appointments', {
            where: [
              { field: 'studentId', op: '==', value: studentId },
              { field: 'appointmentDate', op: '==', value: input.appointmentDate },
            ],
            limit: 25,
          })
          .then((res) =>
            res.items.filter((a) => a.providerId === input.coachId)
          )
          .catch(() => [] as AppointmentDoc[]),
        effectiveServiceId !== DEFAULT_COACHING_SERVICE_ID &&
        effectiveServiceId !== DEFAULT_PARENT_MEETING_SERVICE_ID
          ? firestoreService
              .getById('services', effectiveServiceId)
              .catch(() => null)
          : Promise.resolve(null),
      ]);

    if (isDateBlockedInSchedules(input.appointmentDate, schedules)) {
      throw new AppError(
        'APPOINTMENT_SLOT_CONFLICT',
        'Seçilen tarih koçun çalışma takviminde kapalı gün olarak işaretlenmiştir.',
        'warning'
      );
    }

    const bufferMinutes = serviceDoc?.bufferMinutes ?? 10;
    const combinedById = new Map<string, AppointmentDoc>();
    for (const appt of [...providerDayAppts, ...childDayAppts]) {
      combinedById.set(appt.id, appt);
    }

    const conflict = Array.from(combinedById.values()).find(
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
        `Seçilen saat aralığı (${input.startTime}–${input.endTime}) koçun başka bir görüşmesiyle çakışıyor.`,
        'warning',
        { conflictAppointmentId: conflict.id }
      );
    }

    const createdId = await firestoreService.create(
      'appointments',
      {
        orgId: input.orgIdOrNull ?? null,
        contextType: input.contextType ?? CONTEXT_TYPES.INDEPENDENT,
        linkId: input.linkId ?? null,
        serviceId: effectiveServiceId,
        studentId,
        providerId: input.coachId,
        providerRole: PROVIDER_ROLES.COACH,
        requesterId: parentUid,
        appointmentDate: input.appointmentDate,
        startTime: input.startTime,
        endTime: input.endTime,
        isOnline: Boolean(input.isOnline),
        meetingUrl: null,
        roomId: null,
        sessionNotes: null,
        status: 'pending',
        paymentStatus: 'included_in_28d',
      },
      { audit: false, orgId: input.orgIdOrNull ?? null }
    );

    const cleanNote = input.note?.trim().slice(0, 400) || null;

    await auditService.record({
      orgId: input.orgIdOrNull ?? null,
      performedBy: parentUid,
      actionType: 'create',
      targetCollection: 'appointments',
      targetDocId: createdId,
      changesDiff: {
        status: { from: null, to: 'pending' },
        appointmentDate: { from: null, to: input.appointmentDate },
        timeRange: { from: null, to: `${input.startTime}-${input.endTime}` },
        requesterType: { from: null, to: 'parent' },
        ...(cleanNote
          ? { parentRequestNote: { from: null, to: cleanNote } }
          : {}),
      },
    });

    await createCoachNotificationBestEffort({
      coachId: input.coachId,
      orgId: input.orgIdOrNull ?? null,
      notifType: 'appointment_requested',
      title: 'Yeni Veli Görüşmesi Talebi',
      message: `${verified.studentSnapshot?.fullName || 'Öğrenci'} velisi ${
        input.appointmentDate
      } ${input.startTime}–${input.endTime} aralığı için görüşme talep etti.${
        cleanNote ? ` Not: ${cleanNote}` : ''
      }`,
      actionLink: '/koc/randevular',
    });

    const created = await firestoreService.getById('appointments', createdId);
    if (!created) {
      throw new AppError(
        'NOT_FOUND',
        'Oluşturulan veli görüşmesi kaydı doğrulanamadı.'
      );
    }
    return created;
  },

  async cancelParentMeetingAppointment(
    familyLink: FamilyLinkDoc,
    appointment: AppointmentDoc,
    reason: string
  ): Promise<void> {
    const verified = assertVerifiedParentAccess(familyLink);
    const actor = firestoreService.getActiveActorContext();
    const parentUid = actor?.uid || verified.parentUserId;

    if (
      appointment.studentId !== verified.studentUserId ||
      appointment.requesterId !== parentUid
    ) {
      throw new AppError(
        'PERMISSION_DENIED',
        'Yalnızca kendi oluşturduğunuz veli görüşmelerini iptal edebilirsiniz.',
        'warning'
      );
    }

    if (appointment.status !== 'pending' && appointment.status !== 'confirmed') {
      throw new AppError(
        'INVALID_STATE',
        'Yalnızca bekleyen veya onaylı görüşmeler iptal edilebilir.',
        'warning'
      );
    }

    await appointmentsService.updateAppointmentStatus({
      appointment,
      nextStatus: 'cancelled',
      actorUid: parentUid,
      reason: reason.trim() || 'Veli tarafından iptal edildi.',
    });
  },

  /**
   * Sunucu tarafı `openParentCoachConversation` Cloud Function'ını çağırarak
   * deterministik veli–koç sohbetini açar veya mevcut olanı yükler.
   */
  async openOrGetParentCoachConversation(
    familyLink: FamilyLinkDoc
  ): Promise<{
    result: OpenParentCoachConversationResult;
    conversation: ConversationDoc | null;
  }> {
    const verified = assertVerifiedParentAccess(familyLink);
    const result = await callOpenParentCoachConversation(
      verified.studentUserId
    );
    const conversation = await firestoreService
      .getById('conversations', result.conversationId)
      .catch(() => null);
    return { result, conversation };
  },

  subscribeParentCoachMessages(
    conversationId: string,
    onData: (messages: ConversationMessageDoc[]) => void,
    onError?: (err: AppError) => void,
    limit = 50
  ): Unsubscribe {
    return firestoreService.subscribeSubcollectionPaginated(
      'conversations__messages',
      conversationId,
      {
        orderBy: [{ field: 'createdAt', direction: 'asc' }],
        limit: Math.min(100, Math.max(10, limit)),
      },
      (result) => {
        onData(result.items);
      },
      onError
    );
  },

  async sendParentCoachMessage(
    familyLink: FamilyLinkDoc,
    conversationId: string,
    coachId: string,
    rawBody: string
  ): Promise<string> {
    const verified = assertVerifiedParentAccess(familyLink);
    const actor = firestoreService.getActiveActorContext();
    const senderUid = actor?.uid || verified.parentUserId;
    const cleanText = rawBody.trim();

    if (!cleanText || cleanText.length > 2000) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Mesaj metni 1 ile 2000 karakter arasında olmalıdır.',
        'warning'
      );
    }

    const messageId = await firestoreService.createInSubcollection(
      'conversations__messages',
      conversationId,
      {
        conversationId,
        senderId: senderUid,
        messageText: cleanText,
        attachmentUrl: null,
        attachmentType: null,
        readBy: [senderUid],
      },
      { audit: false, orgId: verified.orgId ?? null }
    );

    await firestoreService.update(
      'conversations',
      conversationId,
      {
        lastMessageText: cleanText.slice(0, 140),
        lastMessageAt: Timestamp.now(),
      },
      { audit: false, orgId: verified.orgId ?? null }
    );

    await createCoachNotificationBestEffort({
      coachId,
      orgId: verified.orgId ?? null,
      notifType: 'parent_message',
      title: 'Veliden Yeni Mesaj',
      message: `${
        verified.studentSnapshot?.fullName || 'Öğrenci'
      } velisinden mesaj: "${cleanText.slice(0, 100)}"`,
      actionLink: '/koc/ogrencilerim',
    });

    return messageId;
  },
};
