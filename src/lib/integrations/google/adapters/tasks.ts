import { fetchGoogleApi } from '../http-client';
import { WorkspaceItem } from '../types';

interface TasksListResponse {
  items?: Array<{
    id: string;
    title: string;
    status: string;
    updated?: string;
  }>;
}

interface TaskCreatedResponse {
  id: string;
  title: string;
  status: string;
}

export async function listTasks(accessToken: string): Promise<WorkspaceItem[]> {
  const data = await fetchGoogleApi<TasksListResponse>(
    'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks?maxResults=10',
    accessToken
  );

  return (data.items ?? []).map((t) => ({
    id: t.id,
    title: t.title || '(Başlıksız Görev)',
    subtitle: t.status === 'completed' ? 'Tamamlandı' : 'Bekliyor',
  }));
}

export async function createTask(accessToken: string, title: string): Promise<WorkspaceItem> {
  const created = await fetchGoogleApi<TaskCreatedResponse>(
    'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ title }),
    }
  );

  return {
    id: created.id,
    title: created.title,
    subtitle: created.status === 'completed' ? 'Tamamlandı' : 'Bekliyor',
  };
}
