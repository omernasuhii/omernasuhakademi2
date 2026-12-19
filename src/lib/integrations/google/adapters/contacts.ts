import { fetchGoogleApi } from '../http-client';
import { WorkspaceItem } from '../types';

interface ContactsConnectionsResponse {
  connections?: Array<{
    resourceName: string;
    names?: Array<{ displayName?: string }>;
    emailAddresses?: Array<{ value?: string }>;
  }>;
}

export async function listContacts(accessToken: string): Promise<WorkspaceItem[]> {
  const data = await fetchGoogleApi<ContactsConnectionsResponse>(
    'https://people.googleapis.com/v1/people/me/connections?pageSize=10&personFields=names,emailAddresses',
    accessToken
  );

  return (data.connections ?? []).map((c) => ({
    id: c.resourceName,
    title: c.names?.[0]?.displayName || c.emailAddresses?.[0]?.value || c.resourceName,
    subtitle: c.emailAddresses?.[0]?.value,
  }));
}
