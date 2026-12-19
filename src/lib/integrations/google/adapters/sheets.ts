import { fetchGoogleApi, queryDriveFilesByMime } from '../http-client';
import { WorkspaceItem } from '../types';

interface SpreadsheetDetailsResponse {
  properties?: { title?: string };
  spreadsheetUrl?: string;
  sheets?: Array<{
    properties?: {
      sheetId?: number;
      title?: string;
    };
  }>;
}

export async function getSheetDetails(
  accessToken: string,
  spreadsheetId: string
): Promise<WorkspaceItem[]> {
  const data = await fetchGoogleApi<SpreadsheetDetailsResponse>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=properties.title,spreadsheetUrl,sheets.properties`,
    accessToken
  );

  return (data.sheets ?? []).map((s, idx) => ({
    id: String(s.properties?.sheetId ?? idx),
    title: s.properties?.title || `Sayfa ${idx + 1}`,
    subtitle: data.properties?.title,
    url: data.spreadsheetUrl,
  }));
}

export async function listSheetsWithSummary(accessToken: string): Promise<WorkspaceItem[]> {
  const files = await queryDriveFilesByMime(
    accessToken,
    'application/vnd.google-apps.spreadsheet'
  );
  const sheetItems: WorkspaceItem[] = files.map((f) => ({
    id: f.id,
    title: f.name,
    subtitle: f.mimeType,
    url: f.webViewLink,
    meta: f.modifiedTime ? new Date(f.modifiedTime).toLocaleDateString('tr-TR') : undefined,
  }));

  if (sheetItems[0]) {
    const tabDetails = await getSheetDetails(accessToken, sheetItems[0].id).catch(() => []);
    return tabDetails.length > 0 ? [...sheetItems, ...tabDetails] : sheetItems;
  }

  return sheetItems;
}

interface SpreadsheetValuesResponse {
  range?: string;
  majorDimension?: string;
  values?: string[][];
}

export function extractSpreadsheetId(urlOrId: string): string {
  const trimmed = urlOrId.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) {
    return match[1];
  }
  return trimmed;
}

export async function getSheetValues(
  accessToken: string,
  spreadsheetUrlOrId: string,
  range: string
): Promise<string[][]> {
  const spreadsheetId = extractSpreadsheetId(spreadsheetUrlOrId);
  if (!spreadsheetId) {
    throw new Error('Geçerli bir Google Sheets URL veya Doküman ID girin.');
  }
  const cleanRange = range.trim() || 'A1:M500';
  const data = await fetchGoogleApi<SpreadsheetValuesResponse>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(cleanRange)}?majorDimension=ROWS`,
    accessToken
  );
  return Array.isArray(data.values) ? data.values : [];
}

