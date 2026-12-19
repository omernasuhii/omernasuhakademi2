import { fetchGoogleApi, queryDriveFilesByMime } from '../http-client';
import { WorkspaceItem } from '../types';

interface PresentationResponse {
  presentationId: string;
  title?: string;
  slides?: Array<{ objectId: string }>;
}

export async function getSlideSummary(
  accessToken: string,
  presentationId: string
): Promise<WorkspaceItem[]> {
  const data = await fetchGoogleApi<PresentationResponse>(
    `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(presentationId)}`,
    accessToken
  );

  return [
    {
      id: data.presentationId,
      title: data.title || 'Adsız Sunum',
      subtitle: `${data.slides?.length ?? 0} slayt`,
      url: `https://docs.google.com/presentation/d/${data.presentationId}`,
    },
  ];
}

export async function listSlidesWithSummary(accessToken: string): Promise<WorkspaceItem[]> {
  const files = await queryDriveFilesByMime(
    accessToken,
    'application/vnd.google-apps.presentation'
  );
  const slideItems: WorkspaceItem[] = files.map((f) => ({
    id: f.id,
    title: f.name,
    subtitle: f.mimeType,
    url: f.webViewLink,
    meta: f.modifiedTime ? new Date(f.modifiedTime).toLocaleDateString('tr-TR') : undefined,
  }));

  if (slideItems[0]) {
    const summary = await getSlideSummary(accessToken, slideItems[0].id).catch(() => []);
    return summary.length > 0 ? summary : slideItems;
  }

  return slideItems;
}
