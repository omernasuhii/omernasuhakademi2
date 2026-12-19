import { loadGoogleIntegration } from './integrations/google/registry';
import type { WorkspaceItem } from './integrations/google/types';

export type { WorkspaceItem };

export async function listDriveFiles(
  accessToken: string,
  mimeType?: string
): Promise<WorkspaceItem[]> {
  const mod = await loadGoogleIntegration('drive');
  return mod.listDriveFiles(accessToken, mimeType);
}

export async function getSheetDetails(
  accessToken: string,
  spreadsheetId: string
): Promise<WorkspaceItem[]> {
  const mod = await loadGoogleIntegration('sheets');
  return mod.getSheetDetails(accessToken, spreadsheetId);
}

export async function getDocSummary(
  accessToken: string,
  documentId: string
): Promise<WorkspaceItem[]> {
  const mod = await loadGoogleIntegration('docs', { allowDormant: true });
  return mod.getDocSummary(accessToken, documentId);
}

export async function getSlideSummary(
  accessToken: string,
  presentationId: string
): Promise<WorkspaceItem[]> {
  const mod = await loadGoogleIntegration('slides', { allowDormant: true });
  return mod.getSlideSummary(accessToken, presentationId);
}

export async function getFormDetails(
  accessToken: string,
  formId: string
): Promise<WorkspaceItem[]> {
  const mod = await loadGoogleIntegration('forms');
  return mod.getFormDetails(accessToken, formId);
}

export async function listGmailMessages(accessToken: string): Promise<WorkspaceItem[]> {
  const mod = await loadGoogleIntegration('gmail');
  return mod.listGmailMessages(accessToken);
}

export async function listCalendarEvents(accessToken: string): Promise<WorkspaceItem[]> {
  const mod = await loadGoogleIntegration('calendar');
  return mod.listCalendarEvents(accessToken);
}

export async function createCalendarEvent(
  accessToken: string,
  summary: string
): Promise<WorkspaceItem> {
  const mod = await loadGoogleIntegration('calendar');
  return mod.createCalendarEvent(accessToken, summary);
}

export async function listTasks(accessToken: string): Promise<WorkspaceItem[]> {
  const mod = await loadGoogleIntegration('tasks');
  return mod.listTasks(accessToken);
}

export async function createTask(accessToken: string, title: string): Promise<WorkspaceItem> {
  const mod = await loadGoogleIntegration('tasks');
  return mod.createTask(accessToken, title);
}

export async function listChatSpaces(accessToken: string): Promise<WorkspaceItem[]> {
  const mod = await loadGoogleIntegration('chat');
  return mod.listChatSpaces(accessToken);
}

export async function listMeetRecords(accessToken: string): Promise<WorkspaceItem[]> {
  const mod = await loadGoogleIntegration('meet');
  return mod.listMeetRecords(accessToken);
}

export async function listContacts(accessToken: string): Promise<WorkspaceItem[]> {
  const mod = await loadGoogleIntegration('contacts');
  return mod.listContacts(accessToken);
}

export async function listClassroomCourses(accessToken: string): Promise<WorkspaceItem[]> {
  const mod = await loadGoogleIntegration('classroom', { allowDormant: true });
  return mod.listClassroomCourses(accessToken);
}

export async function openGooglePicker(
  accessToken: string,
  onPicked: (item: WorkspaceItem) => void
): Promise<void> {
  const mod = await loadGoogleIntegration('picker');
  return mod.openGooglePicker(accessToken, onPicked);
}
