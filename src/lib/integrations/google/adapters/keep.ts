import { fetchGoogleApi } from '../http-client';
import { WorkspaceItem } from '../types';

interface KeepNotesResponse {
  notes?: Array<{
    name: string;
    title?: string;
    updateTime?: string;
  }>;
}

export const KEEP_ADMIN_REQUIREMENT_NOTE =
  'Google Keep API yalnızca kurumsal Google Workspace yöneticileri ve alan adı geneli delegasyona sahip hizmet hesapları tarafından kullanılabilir. Standart @gmail.com kullanıcı izinleriyle erişim desteklenmez.';

export async function listKeepNotes(accessToken: string): Promise<WorkspaceItem[]> {
  const data = await fetchGoogleApi<KeepNotesResponse>(
    'https://keep.googleapis.com/v1/notes?pageSize=10',
    accessToken
  );

  return (data.notes ?? []).map((n) => ({
    id: n.name,
    title: n.title || n.name,
    meta: n.updateTime ? new Date(n.updateTime).toLocaleDateString('tr-TR') : undefined,
  }));
}
