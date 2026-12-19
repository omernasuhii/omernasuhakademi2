// FILE: src/lib/services/google-calendar-meet.service.ts
import type { AppointmentDoc } from '@/lib/types/domains/engagement';
import { toLocalIsoDateTimeString } from '@/lib/utils/schedule-slots';
import { auditService } from './audit.service';
import { AppError, errorService } from './error.service';
import { firestoreService } from './firestore.service';

const GOOGLE_CALENDAR_EVENTS_SCOPE =
  'https://www.googleapis.com/auth/calendar.events';

export interface SyncAppointmentToGoogleResult {
  calendarEventId: string;
  calendarHtmlLink: string | null;
  meetingUrl: string | null;
}

/**
 * İsteğe Bağlı Google Calendar & Google Meet Eşitlemesi:
 * Calendar adaptörü açılış paketine dahil edilmez; yalnızca kullanıcı tıkladığında
 * dinamik import() + Incremental OAuth ile yüklenir.
 */
export async function syncAppointmentToGoogleCalendar(params: {
  appointment: AppointmentDoc;
  summary: string;
  description?: string;
  attendeeEmails?: string[];
  createMeetLink?: boolean;
  actorUid: string;
}): Promise<SyncAppointmentToGoogleResult> {
  const { appointment } = params;
  const shouldCreateMeet = Boolean(params.createMeetLink && appointment.isOnline);

  try {
    const [registryMod, oauthMod, firebaseInfra] = await Promise.all([
      import('@/lib/integrations/google/registry'),
      import('@/lib/integrations/google/incremental-oauth'),
      import('@/lib/infra/firebase'),
    ]);

    let accessToken = firebaseInfra.getAccessToken();
    if (
      !accessToken ||
      !oauthMod.hasGrantedGoogleScopes([GOOGLE_CALENDAR_EVENTS_SCOPE])
    ) {
      const oauthResult = await oauthMod.requestIncrementalGoogleScopes([
        GOOGLE_CALENDAR_EVENTS_SCOPE,
      ]);
      accessToken = oauthResult.accessToken;
    }

    if (!accessToken) {
      throw new AppError(
        'UNAUTHENTICATED',
        'Google Calendar erişim anahtarı alınamadı.'
      );
    }

    const calendarAdapter = await registryMod.loadGoogleIntegration('calendar');
    const startDateTimeIso = toLocalIsoDateTimeString(
      appointment.appointmentDate,
      appointment.startTime
    );
    const endDateTimeIso = toLocalIsoDateTimeString(
      appointment.appointmentDate,
      appointment.endTime
    );

    const created = await calendarAdapter.createCalendarSessionEvent(
      accessToken,
      {
        summary: params.summary,
        description: params.description,
        startDateTimeIso,
        endDateTimeIso,
        attendeeEmails: params.attendeeEmails,
        createMeetLink: shouldCreateMeet,
        requestId: `appt_${appointment.id}_${Date.now()}`,
      }
    );

    const nextMeetingUrl = created.hangoutLink ?? appointment.meetingUrl ?? null;
    if (created.hangoutLink && appointment.isOnline) {
      await firestoreService.update(
        'appointments',
        appointment.id,
        { meetingUrl: created.hangoutLink },
        { audit: false, orgId: appointment.orgId ?? null }
      );
    }

    await auditService.record({
      orgId: appointment.orgId ?? null,
      performedBy: params.actorUid,
      actionType: 'update',
      targetCollection: 'appointments',
      targetDocId: appointment.id,
      changesDiff: {
        googleCalendarEventId: {
          from: null,
          to: created.id,
          before: null,
          after: created.id,
        },
        ...(created.hangoutLink
          ? {
              meetingUrl: {
                from: appointment.meetingUrl ?? null,
                to: created.hangoutLink,
                before: appointment.meetingUrl ?? null,
                after: created.hangoutLink,
              },
            }
          : {}),
      },
    });

    return {
      calendarEventId: created.id,
      calendarHtmlLink: created.url ?? null,
      meetingUrl: nextMeetingUrl,
    };
  } catch (error) {
    throw await errorService.capture(error, {
      userId: params.actorUid,
      collection: 'appointments',
      docId: appointment.id,
      operation: 'syncAppointmentToGoogleCalendar',
    });
  }
}
