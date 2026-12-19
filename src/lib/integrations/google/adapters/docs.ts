import { fetchGoogleApi, queryDriveFilesByMime } from '../http-client';
import { WorkspaceItem } from '../types';

interface DocumentResponse {
  documentId: string;
  title?: string;
  body?: {
    content?: Array<{
      paragraph?: {
        elements?: Array<{
          textRun?: { content?: string };
        }>;
      };
    }>;
  };
}

export async function getDocSummary(
  accessToken: string,
  documentId: string
): Promise<WorkspaceItem[]> {
  const data = await fetchGoogleApi<DocumentResponse>(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}`,
    accessToken
  );

  const previewText = (data.body?.content ?? [])
    .flatMap((c) => c.paragraph?.elements ?? [])
    .map((e) => e.textRun?.content ?? '')
    .join('')
    .trim()
    .slice(0, 180);

  return [
    {
      id: data.documentId,
      title: data.title || 'Adsız Doküman',
      subtitle: previewText || 'Doküman içeriği boş.',
      url: `https://docs.google.com/document/d/${data.documentId}`,
    },
  ];
}

export async function listDocsWithSummary(accessToken: string): Promise<WorkspaceItem[]> {
  const files = await queryDriveFilesByMime(
    accessToken,
    'application/vnd.google-apps.document'
  );
  const docItems: WorkspaceItem[] = files.map((f) => ({
    id: f.id,
    title: f.name,
    subtitle: f.mimeType,
    url: f.webViewLink,
    meta: f.modifiedTime ? new Date(f.modifiedTime).toLocaleDateString('tr-TR') : undefined,
  }));

  if (docItems[0]) {
    const summary = await getDocSummary(accessToken, docItems[0].id).catch(() => []);
    return summary.length > 0 ? summary : docItems;
  }

  return docItems;
}
