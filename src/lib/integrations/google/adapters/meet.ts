import { fetchGoogleApi } from '../http-client';
import { WorkspaceItem } from '../types';

interface MeetConferenceRecordsResponse {
  conferenceRecords?: Array<{
    name: string;
    startTime?: string;
    space?: string;
  }>;
}

export async function listMeetRecords(accessToken: string): Promise<WorkspaceItem[]> {
  const data = await fetchGoogleApi<MeetConferenceRecordsResponse>(
    'https://meet.googleapis.com/v2/conferenceRecords?pageSize=8',
    accessToken
  );

  return (data.conferenceRecords ?? []).map((c) => ({
    id: c.name,
    title: c.space || c.name,
    subtitle: c.startTime ? new Date(c.startTime).toLocaleString('tr-TR') : undefined,
  }));
}
