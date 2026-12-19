import { fetchGoogleApi } from '../http-client';
import { WorkspaceItem } from '../types';

interface GmailListResponse {
  messages?: Array<{ id: string }>;
}

interface GmailMessageResponse {
  id: string;
  snippet?: string;
  payload?: {
    headers?: Array<{
      name: string;
      value: string;
    }>;
  };
}

export async function listGmailMessages(accessToken: string): Promise<WorkspaceItem[]> {
  const listData = await fetchGoogleApi<GmailListResponse>(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=6',
    accessToken
  );

  const ids = (listData.messages ?? []).map((m) => m.id);
  const items = await Promise.all(
    ids.map(async (id): Promise<WorkspaceItem> => {
      const msg = await fetchGoogleApi<GmailMessageResponse>(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From`,
        accessToken
      );
      const subject =
        msg.payload?.headers?.find((h) => h.name.toLowerCase() === 'subject')?.value ||
        '(Konu yok)';
      const from =
        msg.payload?.headers?.find((h) => h.name.toLowerCase() === 'from')?.value || '';

      return {
        id: msg.id,
        title: subject,
        subtitle: from || msg.snippet,
        url: `https://mail.google.com/mail/u/0/#inbox/${msg.id}`,
      };
    })
  );

  return items;
}
