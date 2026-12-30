// FILE: src/lib/services/google-drive-share.service.ts
import { AppError, errorService } from '@/lib/services/error.service';
import type { WorkspaceItem } from '@/lib/integrations/google/types';

const GOOGLE_DRIVE_SHARE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
] as const;

export interface SharedDriveFileItem {
  id: string;
  title: string;
  mimeType: string;
  url: string;
  modifiedLabel?: string;
}

function normalizeDriveWebUrl(item: WorkspaceItem): string {
  if (item.url && (item.url.startsWith('https://') || item.url.startsWith('http://'))) {
    return item.url;
  }
  return `https://drive.google.com/file/d/${encodeURIComponent(item.id)}/view`;
}

async function ensureDriveAccessToken(): Promise<string> {
  const [oauthMod, firebaseInfra] = await Promise.all([
    import('@/lib/integrations/google/incremental-oauth'),
    import('@/lib/infra/firebase'),
  ]);

  let accessToken = firebaseInfra.getAccessToken();
  if (!accessToken || !oauthMod.hasGrantedGoogleScopes(GOOGLE_DRIVE_SHARE_SCOPES)) {
    const granted = await oauthMod.requestIncrementalGoogleScopes(
      GOOGLE_DRIVE_SHARE_SCOPES
    );
    accessToken = granted.accessToken;
  }

  if (!accessToken) {
    throw new AppError(
      'UNAUTHENTICATED',
      'Google Drive erişim izni alınamadı. Lütfen Google hesabınızla izin verip tekrar deneyin.'
    );
  }

  return accessToken;
}

export const googleDriveShareService = {
  async pickFileWithGooglePicker(actorUid: string): Promise<SharedDriveFileItem | null> {
    try {
      const [accessToken, registryMod] = await Promise.all([
        ensureDriveAccessToken(),
        import('@/lib/integrations/google/registry'),
      ]);
      const pickerAdapter = await registryMod.loadGoogleIntegration('picker');

      return await new Promise<SharedDriveFileItem | null>((resolve, reject) => {
        let settled = false;
        pickerAdapter
          .openGooglePicker(accessToken, (picked) => {
            if (settled) return;
            settled = true;
            resolve({
              id: picked.id,
              title: picked.title,
              mimeType: picked.subtitle ?? 'application/octet-stream',
              url: normalizeDriveWebUrl(picked),
              modifiedLabel: picked.meta,
            });
          })
          .catch((err) => {
            if (!settled) {
              settled = true;
              reject(err);
            }
          });
      });
    } catch (error) {
      throw await errorService.capture(error, {
        userId: actorUid,
        operation: 'googleDriveShareService.pickFileWithGooglePicker',
      });
    }
  },

  async listRecentDriveFiles(
    actorUid: string,
    mimeType?: string
  ): Promise<SharedDriveFileItem[]> {
    try {
      const [accessToken, registryMod] = await Promise.all([
        ensureDriveAccessToken(),
        import('@/lib/integrations/google/registry'),
      ]);
      const driveAdapter = await registryMod.loadGoogleIntegration('drive');
      const items = await driveAdapter.listDriveFiles(accessToken, mimeType);
      return items.map((item) => ({
        id: item.id,
        title: item.title,
        mimeType: item.subtitle ?? 'application/octet-stream',
        url: normalizeDriveWebUrl(item),
        modifiedLabel: item.meta,
      }));
    } catch (error) {
      throw await errorService.capture(error, {
        userId: actorUid,
        operation: 'googleDriveShareService.listRecentDriveFiles',
      });
    }
  },
};
