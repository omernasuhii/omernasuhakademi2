import { httpRequest } from '@/lib/infra/http';

export async function fetchGoogleApi<T>(
  url: string,
  accessToken: string,
  init?: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> }
): Promise<T> {
  return httpRequest<T>(url, {
    ...init,
    bearerToken: accessToken,
  });
}

interface DriveFilesListResponse {
  files?: Array<{
    id: string;
    name: string;
    mimeType: string;
    webViewLink?: string;
    modifiedTime?: string;
  }>;
}

export async function queryDriveFilesByMime(
  accessToken: string,
  mimeType?: string,
  pageSize = 8
) {
  const q = mimeType
    ? `&q=${encodeURIComponent(`mimeType='${mimeType}' and trashed=false`)}`
    : `&q=${encodeURIComponent('trashed=false')}`;
  const data = await fetchGoogleApi<DriveFilesListResponse>(
    `https://www.googleapis.com/drive/v3/files?pageSize=${pageSize}&fields=files(id,name,mimeType,webViewLink,modifiedTime)${q}`,
    accessToken
  );
  return data.files ?? [];
}
