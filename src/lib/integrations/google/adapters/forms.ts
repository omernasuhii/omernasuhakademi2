import { fetchGoogleApi, queryDriveFilesByMime } from '../http-client';
import { WorkspaceItem } from '../types';

interface FormDetailsResponse {
  formId: string;
  info?: { title?: string; description?: string };
  responderUri?: string;
}

interface FormResponsesResponse {
  responses?: Array<{ responseId: string }>;
}

export async function getFormDetails(
  accessToken: string,
  formId: string
): Promise<WorkspaceItem[]> {
  const form = await fetchGoogleApi<FormDetailsResponse>(
    `https://forms.googleapis.com/v1/forms/${encodeURIComponent(formId)}`,
    accessToken
  );

  const responses = await fetchGoogleApi<FormResponsesResponse>(
    `https://forms.googleapis.com/v1/forms/${encodeURIComponent(formId)}/responses`,
    accessToken
  ).catch((): FormResponsesResponse => ({ responses: [] }));

  return [
    {
      id: form.formId,
      title: form.info?.title || 'Adsız Form',
      subtitle: `${responses.responses?.length ?? 0} yanıt`,
      url: form.responderUri,
    },
  ];
}

export async function listFormsWithSummary(accessToken: string): Promise<WorkspaceItem[]> {
  const files = await queryDriveFilesByMime(
    accessToken,
    'application/vnd.google-apps.form'
  );
  const formItems: WorkspaceItem[] = files.map((f) => ({
    id: f.id,
    title: f.name,
    subtitle: f.mimeType,
    url: f.webViewLink,
    meta: f.modifiedTime ? new Date(f.modifiedTime).toLocaleDateString('tr-TR') : undefined,
  }));

  if (formItems[0]) {
    const details = await getFormDetails(accessToken, formItems[0].id).catch(() => []);
    return details.length > 0 ? details : formItems;
  }

  return formItems;
}
