import { fetchGoogleApi } from '../http-client';
import { WorkspaceItem } from '../types';

interface ChatSpacesResponse {
  spaces?: Array<{
    name: string;
    displayName?: string;
    spaceType?: string;
  }>;
}

export async function listChatSpaces(accessToken: string): Promise<WorkspaceItem[]> {
  const data = await fetchGoogleApi<ChatSpacesResponse>(
    'https://chat.googleapis.com/v1/spaces?pageSize=8',
    accessToken
  );

  return (data.spaces ?? []).map((s) => ({
    id: s.name,
    title: s.displayName || s.name,
    subtitle: s.spaceType,
  }));
}
