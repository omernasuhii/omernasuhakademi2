// FILE: src/lib/services/student-appointments.service.ts
import type { Unsubscribe } from 'firebase/firestore';
import {
  BILLING_MODELS,
  CONTEXT_TYPES,
  LINK_ACCESS_STATUSES,
  PROVIDER_ROLES,
  type ContextType,
} from '@/lib/types/constants';
import type {
  AppointmentDeliveryMode,
  AppointmentDoc,
  ProviderScheduleDoc,
  ServiceDoc,
} from '@/lib/types/domains/engagement';
import type {
  OrganizationDoc,
  ProviderProfileDoc,
  StudentProviderLinkDoc,
  UserDoc,
} from '@/lib/types/domains/identity';
import {
  DEFAULT_APPOINTMENT_SERVICE_TEMPLATE,
  DEFAULT_CHANGE_WINDOW_HOURS,
  formatIstanbulPartsFromMs,
  generateDynamicSlotsForService,
  resolveAppointmentEndsAtMs,
  resolveAppointmentStartsAtMs,
  type BusyTimeInterval,
  type DynamicServiceSlot,
} from '@/lib/utils/appointment-slots-engine';
import { isSubscriptionActive } from '@/lib/utils/dual-wallet-pricing';
import {
  isGenericProviderLabel,
  resolveBestProviderDisplayName,
} from '@/lib/utils/provider-display-name';
import { AppError } from './error.service';
import { firestoreService } from './firestore.service';

export type StudentProviderRole = 'coach' | 'private_tutor';
export type ProviderSchedulingModeNormalized = 'slotted' | 'flexible';

export interface StudentBookableServiceOption {
  id: string;
  title: string;
  description: string | null;
  durationMinutes: number;
  bufferMinutes: number;
  deliveryMode: AppointmentDeliveryMode;
  isOnlineAvailable: boolean;
  maxParticipants: number;
  requiresApproval: boolean;
  roomId: string | null;
  roomName: string | null;
  displayPrice: number | null;
  isDefaultFallback: boolean;
}

export interface StudentBookableProvider {
  linkId: string;
  providerId: string;
  providerName: string;
  providerRole: StudentProviderRole;
  avatarUrl: string | null;
  branchLabel: string | null;
  contextType: ContextType;
  orgId: string | null;
  orgName: string | null;
  schedulingMode: ProviderSchedulingModeNormalized;
  changeWindowHours: number;
  services: StudentBookableServiceOption[];
  schedules: ProviderScheduleDoc[];
  requiresSubscriptionForBooking: boolean;
}

export interface DynamicProviderSlotsClientResponse {
  isoDate: string;
  schedulingMode: ProviderSchedulingModeNormalized;
  changeWindowHours: number;
  isBlockedDate: boolean;
  slots: DynamicServiceSlot[];
  providerBusyRanges: Array<{ startTime: string; endTime: string }>;
  studentBusyRanges: Array<{ startTime: string; endTime: string }>;
  serviceSummary: {
    serviceId: string;
    title: string;
    durationMinutes: number;
    bufferMinutes: number;
    deliveryMode: AppointmentDeliveryMode;
    isOnlineAvailable: boolean;
    maxParticipants: number;
    requiresApproval: boolean;
    roomId: string | null;
    roomName: string | null;
    subjectName: string | null;
  };
}

function normalizeSchedulingMode(
  profile: ProviderProfileDoc | null
): ProviderSchedulingModeNormalized {
  const mode = profile?.schedulingMode;
  return mode === 'slots' ? 'slotted' : 'flexible';
}

function resolveChangeWindowHours(
  schedules: readonly ProviderScheduleDoc[],
  orgId: string | null
): number {
  const match =
    schedules.find((s) => (orgId ? s.orgId === orgId : !s.orgId)) ?? schedules[0];
  if (
    match &&
    typeof match.changeWindowHours === 'number' &&
    Number.isFinite(match.changeWindowHours) &&
    match.changeWindowHours >= 0
  ) {
    return Math.min(168, Math.round(match.changeWindowHours));
  }
  return DEFAULT_CHANGE_WINDOW_HOURS;
}

function mapServiceDocToOption(svc: ServiceDoc): StudentBookableServiceOption {
  const deliveryMode: AppointmentDeliveryMode =
    svc.deliveryMode === 'online' ||
    svc.deliveryMode === 'in_person' ||
    svc.deliveryMode === 'hybrid'
      ? svc.deliveryMode
      : svc.isOnlineAvailable
        ? 'hybrid'
        : 'in_person';

  return {
    id: svc.id,
    title: svc.title,
    description: svc.description ?? null,
    durationMinutes: Math.max(
      15,
      Math.min(240, Math.round(Number(svc.durationMinutes) || 45))
    ),
    bufferMinutes: Math.max(
      0,
      Math.min(60, Math.round(Number(svc.bufferMinutes) || 0))
    ),
    deliveryMode,
    isOnlineAvailable: deliveryMode !== 'in_person',
    maxParticipants: Math.max(1, Math.round(Number(svc.maxParticipants) || 1)),
    requiresApproval: svc.requiresApproval !== false,
    roomId: svc.roomId ?? null,
    roomName: svc.roomName ?? null,
    displayPrice:
      typeof svc.basePrice === 'number' && svc.basePrice > 0
        ? svc.basePrice
        : null,
    isDefaultFallback: false,
  };
}

function buildFallbackServiceOption(
  providerRole: StudentProviderRole
): StudentBookableServiceOption {
  return {
    id: DEFAULT_APPOINTMENT_SERVICE_TEMPLATE.id,
    title:
      providerRole === PROVIDER_ROLES.PRIVATE_TUTOR
        ? 'Birebir Özel Ders'
        : DEFAULT_APPOINTMENT_SERVICE_TEMPLATE.title,
    description: null,
    durationMinutes: DEFAULT_APPOINTMENT_SERVICE_TEMPLATE.durationMinutes,
    bufferMinutes: DEFAULT_APPOINTMENT_SERVICE_TEMPLATE.bufferMinutes,
    deliveryMode: DEFAULT_APPOINTMENT_SERVICE_TEMPLATE.deliveryMode,
    isOnlineAvailable: DEFAULT_APPOINTMENT_SERVICE_TEMPLATE.isOnlineAvailable,
    maxParticipants: DEFAULT_APPOINTMENT_SERVICE_TEMPLATE.maxParticipants,
    requiresApproval: DEFAULT_APPOINTMENT_SERVICE_TEMPLATE.requiresApproval,
    roomId: null,
    roomName: null,
    displayPrice: null,
    isDefaultFallback: true,
  };
}

class StudentAppointmentsService {
  /**
   * Öğrencinin kendi randevularını (studentId == studentUid) canlı onSnapshot ile dinler.
   */
  subscribeStudentAppointments(
    studentUid: string,
    onData: (appointments: AppointmentDoc[]) => void,
    onError?: (err: AppError) => void,
    limit = 60
  ): Unsubscribe {
    const cleanUid = studentUid.trim();
    if (!cleanUid) {
      onData([]);
      return () => undefined;
    }

    return firestoreService.subscribePaginated(
      'appointments',
      {
        where: [{ field: 'studentId', op: '==', value: cleanUid }],
        orderBy: [{ field: 'appointmentDate', direction: 'desc' }],
        limit: Math.max(1, Math.min(100, limit)),
      },
      (page) => {
        const sorted = [...page.items].sort(
          (a, b) => resolveAppointmentStartsAtMs(b) - resolveAppointmentStartsAtMs(a)
        );
        onData(sorted);
      },
      onError
    );
  }

  /**
   * Yalnızca student_provider_links üzerinden aktif/grace_period bağlı koç ve özel ders hocalarını
   * paralel ve hafif biçimde getirir (users koleksiyonu asla taranmaz).
   */
  async listStudentBookableProviders(
    studentUid: string,
    studentProfile?: UserDoc | null
  ): Promise<StudentBookableProvider[]> {
    const cleanUid = studentUid.trim();
    if (!cleanUid) {
      return [];
    }

    const [linksRes, resolvedStudent] = await Promise.all([
      firestoreService
        .getPaginated('student_provider_links', {
          where: [{ field: 'studentId', op: '==', value: cleanUid }],
          limit: 30,
        })
        .catch(() => ({ items: [] as StudentProviderLinkDoc[] })),
      studentProfile
        ? Promise.resolve(studentProfile)
        : firestoreService.getById('users', cleanUid).catch(() => null),
    ]);

    const activeLinks = linksRes.items.filter(
      (link) =>
        link.isDeleted !== true &&
        (link.providerRole === PROVIDER_ROLES.COACH ||
          link.providerRole === PROVIDER_ROLES.PRIVATE_TUTOR) &&
        (link.accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
          link.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD)
    );

    if (activeLinks.length === 0) {
      return [];
    }

    const hasActiveIndividualSub = resolvedStudent
      ? isSubscriptionActive({
          subscriptionStatus: resolvedStudent.subscriptionStatus,
          subscriptionEndDate: resolvedStudent.subscriptionEndDate,
        })
      : false;
    const isInstitutionalStudent = Boolean(resolvedStudent?.activeCoachOrgId);

    const uniqueOrgIds = Array.from(
      new Set(
        activeLinks
          .map((l) => l.orgId)
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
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

    const hydrated = await Promise.all(
      activeLinks.map(async (link): Promise<StudentBookableProvider | null> => {
        const providerRole: StudentProviderRole =
          link.providerRole === PROVIDER_ROLES.PRIVATE_TUTOR
            ? 'private_tutor'
            : 'coach';

        const [providerProfile, servicesPage, schedulesPage] =
          await Promise.all([
            firestoreService
              .getById('provider_profiles', link.providerId)
              .catch(() => null),
            firestoreService
              .getPaginated('services', {
                where: [
                  { field: 'ownerProviderId', op: '==', value: link.providerId },
                  { field: 'isActive', op: '==', value: true },
                ],
                limit: 25,
              })
              .catch(() => ({ items: [] as ServiceDoc[] })),
            firestoreService
              .getPaginated('provider_schedules', {
                where: [{ field: 'providerId', op: '==', value: link.providerId }],
                limit: 10,
              })
              .catch(() => ({ items: [] as ProviderScheduleDoc[] })),
          ]);

        if (providerProfile?.isDeleted === true) {
          return null;
        }

        const hasNameAlready =
          !isGenericProviderLabel(providerProfile?.displayName) ||
          !isGenericProviderLabel(link.providerSnapshot?.fullName);

        const providerUser = hasNameAlready
          ? null
          : await firestoreService
              .getById('users', link.providerId, {
                silentOnPermissionDenied: true,
              })
              .catch(() => null);

        const roleFilteredServices = servicesPage.items.filter((svc) => {
          if (!svc.isActive) return false;
          if (link.orgId && svc.orgId && svc.orgId !== link.orgId) return false;
          if (svc.providerRole && svc.providerRole !== providerRole) return false;
          return true;
        });

        const serviceOptions =
          roleFilteredServices.length > 0
            ? roleFilteredServices.map(mapServiceDocToOption)
            : [buildFallbackServiceOption(providerRole)];

        const providerName = resolveBestProviderDisplayName({
          user: providerUser,
          profile: providerProfile,
          snapshot: link.providerSnapshot,
          role: providerRole,
        });

        const orgName =
          link.providerSnapshot?.orgName ??
          (link.orgId ? orgMap.get(link.orgId)?.name ?? null : null);

        const branchLabel =
          providerRole === 'private_tutor'
            ? (providerProfile?.headline?.trim() || null)
            : null;

        const billingModelStr = String(link.billingModel ?? '');
        const isOrgSponsoredLink =
          link.billingModel === BILLING_MODELS.ORG_SEAT_LICENSE ||
          billingModelStr === 'org_quota';

        const requiresSubscriptionForBooking =
          providerRole === 'coach' &&
          !isInstitutionalStudent &&
          !link.orgId &&
          !hasActiveIndividualSub &&
          !isOrgSponsoredLink &&
          link.accessStatus !== LINK_ACCESS_STATUSES.GRACE_PERIOD;

        return {
          linkId: link.id,
          providerId: link.providerId,
          providerName,
          providerRole,
          avatarUrl:
            providerUser?.avatarUrl ??
            providerProfile?.avatarUrl ??
            link.providerSnapshot?.avatarUrl ??
            null,
          branchLabel,
          contextType: link.orgId
            ? CONTEXT_TYPES.ORGANIZATION
            : CONTEXT_TYPES.INDEPENDENT,
          orgId: link.orgId ?? null,
          orgName,
          schedulingMode: normalizeSchedulingMode(providerProfile),
          changeWindowHours: resolveChangeWindowHours(
            schedulesPage.items,
            link.orgId ?? null
          ),
          services: serviceOptions,
          schedules: schedulesPage.items,
          requiresSubscriptionForBooking,
        };
      })
    );

    return hydrated
      .filter((item): item is StudentBookableProvider => item !== null)
      .sort((a, b) => {
        if (a.providerRole !== b.providerRole) {
          return a.providerRole === 'coach' ? -1 : 1;
        }
        return a.providerName.localeCompare(b.providerName, 'tr');
      });
  }
}

export const studentAppointmentsService = new StudentAppointmentsService();

/**
 * AI Studio önizleme ortamı için salt-okunur dinamik slot yedeği:
 * Başka öğrencilerin randevularını okumaz (sıfır PII), veritabanına yazmaz;
 * yalnızca eğitmenin çalışma saatleri, seçilen hizmet ve öğrencinin kendi randevularını kullanır.
 */
export async function computeReadOnlyDynamicProviderSlotsFallback(params: {
  providerId: string;
  providerRole: StudentProviderRole;
  serviceId?: string | null;
  isoDate: string;
  excludeAppointmentId?: string | null;
}): Promise<DynamicProviderSlotsClientResponse> {
  const actor = firestoreService.getActiveActorContext();
  const studentUid = actor?.uid ?? '';

  const [providerProfile, serviceDoc, schedulesRes, studentApptsRes] =
    await Promise.all([
      firestoreService
        .getById('provider_profiles', params.providerId)
        .catch(() => null),
      params.serviceId &&
      params.serviceId !== DEFAULT_APPOINTMENT_SERVICE_TEMPLATE.id
        ? firestoreService.getById('services', params.serviceId).catch(() => null)
        : Promise.resolve(null),
      firestoreService
        .getPaginated('provider_schedules', {
          where: [{ field: 'providerId', op: '==', value: params.providerId }],
          limit: 10,
        })
        .catch(() => ({ items: [] as ProviderScheduleDoc[] })),
      studentUid
        ? firestoreService
            .getPaginated('appointments', {
              where: [
                { field: 'studentId', op: '==', value: studentUid },
                { field: 'appointmentDate', op: '==', value: params.isoDate },
              ],
              limit: 40,
            })
            .catch(() => ({ items: [] as AppointmentDoc[] }))
        : Promise.resolve({ items: [] as AppointmentDoc[] }),
    ]);

  const serviceOption = serviceDoc
    ? mapServiceDocToOption(serviceDoc)
    : buildFallbackServiceOption(params.providerRole);

  const schedules = schedulesRes.items;
  const primarySchedule =
    schedules.find((s) => !s.orgId) ?? schedules[0] ?? null;
  const schedulingMode = normalizeSchedulingMode(providerProfile);
  const changeWindowHours = resolveChangeWindowHours(schedules, null);

  const blockedDates = schedules.flatMap((s) => s.blockedDates ?? []);
  const isBlockedDate = blockedDates.includes(params.isoDate);

  const studentBusyIntervals: BusyTimeInterval[] = [];
  const studentBusyRanges: Array<{ startTime: string; endTime: string }> = [];

  for (const appt of studentApptsRes.items) {
    if (params.excludeAppointmentId && appt.id === params.excludeAppointmentId) {
      continue;
    }
    if (appt.status !== 'pending' && appt.status !== 'confirmed') {
      continue;
    }
    const startMs = resolveAppointmentStartsAtMs(appt);
    const endMs = resolveAppointmentEndsAtMs(appt);
    if (endMs <= startMs) continue;
    studentBusyIntervals.push({ startMs, endMs });
    const sp = formatIstanbulPartsFromMs(startMs);
    const ep = formatIstanbulPartsFromMs(endMs);
    studentBusyRanges.push({
      startTime: appt.startTime || sp.timeHHMM,
      endTime: appt.endTime || ep.timeHHMM,
    });
  }

  const slots =
    schedulingMode === 'slotted' && primarySchedule
      ? generateDynamicSlotsForService({
          isoDate: params.isoDate,
          weeklyHours: primarySchedule.weeklyHours,
          blockedDates,
          durationMinutes: serviceOption.durationMinutes,
          bufferMinutes: serviceOption.bufferMinutes,
          providerBusyIntervals: [],
          studentBusyIntervals,
        })
      : [];

  return {
    isoDate: params.isoDate,
    schedulingMode,
    changeWindowHours,
    isBlockedDate,
    slots,
    providerBusyRanges: [],
    studentBusyRanges,
    serviceSummary: {
      serviceId: serviceOption.id,
      title: serviceOption.title,
      durationMinutes: serviceOption.durationMinutes,
      bufferMinutes: serviceOption.bufferMinutes,
      deliveryMode: serviceOption.deliveryMode,
      isOnlineAvailable: serviceOption.isOnlineAvailable,
      maxParticipants: serviceOption.maxParticipants,
      requiresApproval: serviceOption.requiresApproval,
      roomId: serviceOption.roomId,
      roomName: serviceOption.roomName,
      subjectName: null,
    },
  };
}
