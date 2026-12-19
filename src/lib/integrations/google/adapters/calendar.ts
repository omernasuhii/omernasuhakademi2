import { fetchGoogleApi } from '../http-client';
import { WorkspaceItem } from '../types';

interface CalendarEventsResponse {
  items?: Array<{
    id: string;
    summary?: string;
    htmlLink?: string;
    start?: { dateTime?: string; date?: string };
  }>;
}

interface CalendarCreatedEventResponse {
  id: string;
  summary?: string;
  htmlLink?: string;
  hangoutLink?: string;
  conferenceData?: {
    entryPoints?: Array<{
      entryPointType?: string;
      uri?: string;
    }>;
  };
}

export interface CalendarSessionEventInput {
  summary: string;
  description?: string;
  startDateTimeIso: string;
  endDateTimeIso: string;
  timeZone?: string;
  attendeeEmails?: string[];
  createMeetLink?: boolean;
  requestId?: string;
}

export interface CalendarSessionEventResult extends WorkspaceItem {
  hangoutLink: string | null;
}

export async function listCalendarEvents(accessToken: string): Promise<WorkspaceItem[]> {
  const now = new Date().toISOString();
  const data = await fetchGoogleApi<CalendarEventsResponse>(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${encodeURIComponent(now)}&maxResults=8&singleEvents=true&orderBy=startTime`,
    accessToken
  );

  return (data.items ?? []).map((ev) => ({
    id: ev.id,
    title: ev.summary || '(Başlıksız Etkinlik)',
    subtitle: ev.start?.dateTime
      ? new Date(ev.start.dateTime).toLocaleString('tr-TR')
      : ev.start?.date,
    url: ev.htmlLink,
  }));
}

export async function createCalendarEvent(
  accessToken: string,
  summary: string
): Promise<WorkspaceItem> {
  const start = new Date(Date.now() + 60 * 60 * 1000);
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  const created = await fetchGoogleApi<CalendarCreatedEventResponse>(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        summary,
        start: { dateTime: start.toISOString() },
        end: { dateTime: end.toISOString() },
      }),
    }
  );

  return {
    id: created.id,
    title: created.summary || summary,
    subtitle: start.toLocaleString('tr-TR'),
    url: created.htmlLink,
  };
}

export async function createCalendarSessionEvent(
  accessToken: string,
  input: CalendarSessionEventInput
): Promise<CalendarSessionEventResult> {
  const timeZone = input.timeZone ?? 'Europe/Istanbul';
  const querySuffix = input.createMeetLink ? '?conferenceDataVersion=1' : '';
  const bodyPayload: Record<string, unknown> = {
    summary: input.summary,
    description: input.description ?? undefined,
    start: { dateTime: input.startDateTimeIso, timeZone },
    end: { dateTime: input.endDateTimeIso, timeZone },
  };

  if (input.attendeeEmails && input.attendeeEmails.length > 0) {
    bodyPayload.attendees = input.attendeeEmails
      .map((email) => email.trim())
      .filter(Boolean)
      .map((email) => ({ email }));
  }

  if (input.createMeetLink) {
    bodyPayload.conferenceData = {
      createRequest: {
        requestId: input.requestId ?? `allesta_${Date.now()}`,
        conferenceSolutionKey: { type: 'hangoutsMeet' },
      },
    };
  }

  const created = await fetchGoogleApi<CalendarCreatedEventResponse>(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events${querySuffix}`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify(bodyPayload),
    }
  );

  const videoEntry = created.conferenceData?.entryPoints?.find(
    (ep) => ep.entryPointType === 'video' && typeof ep.uri === 'string'
  );

  return {
    id: created.id,
    title: created.summary || input.summary,
    subtitle: new Date(input.startDateTimeIso).toLocaleString('tr-TR'),
    url: created.htmlLink,
    hangoutLink: created.hangoutLink ?? videoEntry?.uri ?? null,
  };
}
