import { queryDriveFilesByMime } from '../http-client';
import { WorkspaceItem } from '../types';

export async function listDriveFiles(
  accessToken: string,
  mimeType?: string
): Promise<WorkspaceItem[]> {
  const files = await queryDriveFilesByMime(accessToken, mimeType);
  return files.map((f) => ({
    id: f.id,
    title: f.name,
    subtitle: f.mimeType,
    url: f.webViewLink,
    meta: f.modifiedTime ? new Date(f.modifiedTime).toLocaleDateString('tr-TR') : undefined,
  }));
}
