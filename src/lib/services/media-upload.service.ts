// FILE: src/lib/services/media-upload.service.ts
import {
  getDownloadURL,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import { auth, storage } from '@/lib/infra/firebase';
import { AppError, errorService } from './error.service';
import { firestoreService, getActiveActorContext } from './firestore.service';
import { callSyncStorageAuthClaims } from './functions-client.service';

export type MediaAssetFolder =
  | 'avatars'
  | 'catalog_covers'
  | 'catalog_pdfs'
  | 'general'
  | 'library'
  | 'marketing'
  | 'question_vault'
  | 'store';

export const LIBRARY_IMAGE_ALLOWED_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const LIBRARY_IMAGE_MAX_BYTES = 3 * 1024 * 1024; // 3 MB

export const QUESTION_VAULT_ALLOWED_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const QUESTION_VAULT_MAX_BYTES = 5 * 1024 * 1024; // 5 MB

export const AVATAR_ALLOWED_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024; // 2 MB

export const CATALOG_COVER_ALLOWED_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const CATALOG_COVER_MAX_BYTES = 3 * 1024 * 1024; // 3 MB

export const CATALOG_PDF_ALLOWED_MIMES = ['application/pdf'] as const;

export const CATALOG_PDF_MAX_BYTES = 25 * 1024 * 1024; // 25 MB

export const BRANDING_LOGO_ALLOWED_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const BRANDING_LOGO_MAX_BYTES = 5 * 1024 * 1024; // 5 MB

export const GENERAL_MEDIA_ALLOWED_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/svg+xml',
  'application/pdf',
] as const;

export const GENERAL_MEDIA_MAX_BYTES = 10 * 1024 * 1024; // 10 MB

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
};

export function resolveNormalizedMimeType(file: File): string {
  const rawType = (file.type || '').trim().toLowerCase();
  if (rawType === 'image/jpg') {
    return 'image/jpeg';
  }
  if (rawType) {
    return rawType;
  }
  const dotIdx = file.name.lastIndexOf('.');
  if (dotIdx > 0) {
    const ext = file.name.slice(dotIdx + 1).trim().toLowerCase();
    if (EXT_TO_MIME[ext]) {
      return EXT_TO_MIME[ext];
    }
  }
  return '';
}

export interface UploadMediaAssetParams {
  file: File;
  folder: MediaAssetFolder;
  storagePrefix: string;
  allowedMimeTypes: readonly string[];
  maxSizeBytes: number;
  orgId?: string | null;
  onProgress?: (percent: number) => void;
}

export interface UploadMediaAssetResult {
  assetId: string;
  storagePath: string;
  publicUrl: string;
}

const TURKISH_MAP: Record<string, string> = {
  ç: 'c',
  Ç: 'C',
  ğ: 'g',
  Ğ: 'G',
  ı: 'i',
  İ: 'I',
  ö: 'o',
  Ö: 'O',
  ş: 's',
  Ş: 'S',
  ü: 'u',
  Ü: 'U',
};

export function sanitizeFileName(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? 'file';
  const mapped = base
    .trim()
    .split('')
    .map((ch) => TURKISH_MAP[ch] ?? ch)
    .join('');

  const dotIdx = mapped.lastIndexOf('.');
  const rawStem = dotIdx > 0 ? mapped.slice(0, dotIdx) : mapped;
  const rawExt = dotIdx > 0 ? mapped.slice(dotIdx + 1) : '';

  const cleanStem = rawStem
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);

  const cleanExt = rawExt.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12);
  const safeStem = cleanStem || 'asset';
  return cleanExt ? `${safeStem}.${cleanExt}` : safeStem;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB'] as const;
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const formatted = unitIndex === 0 ? String(Math.round(value)) : value.toFixed(1);
  return `${formatted} ${units[unitIndex] ?? 'B'}`;
}

export async function uploadMediaAsset(
  params: UploadMediaAssetParams
): Promise<UploadMediaAssetResult> {
  const actor = getActiveActorContext();
  if (!actor?.uid) {
    throw new AppError(
      'UNAUTHENTICATED',
      'Dosya yüklemek için oturum açmanız gerekmektedir.',
      'warning'
    );
  }

  const { file, folder, storagePrefix, allowedMimeTypes, maxSizeBytes, orgId, onProgress } =
    params;

  if (!file || file.size <= 0) {
    throw new AppError(
      'INVALID_ARGUMENT',
      'Boş veya geçersiz dosya seçildi.'
    );
  }

  const normalizedMimeType = resolveNormalizedMimeType(file);
  if (!allowedMimeTypes.includes(normalizedMimeType)) {
    throw new AppError(
      'INVALID_ARGUMENT',
      `Desteklenmeyen dosya türü (${normalizedMimeType || 'bilinmiyor'}). İzin verilen türler: ${allowedMimeTypes.join(', ')}`
    );
  }

  if (file.size > maxSizeBytes) {
    throw new AppError(
      'INVALID_ARGUMENT',
      `Dosya boyutu sınırı aşılıyor (${formatBytes(file.size)} > ${formatBytes(maxSizeBytes)}).`
    );
  }

  const cleanPrefix = storagePrefix.replace(/^\/+|\/+$/g, '');
  if (!cleanPrefix || cleanPrefix.includes('..')) {
    throw new AppError(
      'INVALID_ARGUMENT',
      'Geçersiz Storage yükleme yolu.'
    );
  }

  const safeName = sanitizeFileName(file.name);
  const storagePath = `${cleanPrefix}/${Date.now()}_${safeName}`;
  const storageRef = ref(storage, storagePath);

  const runUploadAttempt = (): Promise<string> =>
    new Promise<string>((resolve, reject) => {
      const task = uploadBytesResumable(storageRef, file, {
        contentType: normalizedMimeType,
      });

      task.on(
        'state_changed',
        (snapshot) => {
          if (snapshot.totalBytes > 0) {
            const pct = Math.min(
              100,
              Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)
            );
            onProgress?.(pct);
          }
        },
        (uploadErr) => {
          reject(uploadErr);
        },
        async () => {
          try {
            const url = await getDownloadURL(task.snapshot.ref);
            onProgress?.(100);
            resolve(url);
          } catch (urlErr) {
            reject(urlErr);
          }
        }
      );
    });

  const isStorageUnauthorizedError = (err: unknown): boolean => {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    const msg = err instanceof Error ? err.message : String(err);
    return (
      code === 'storage/unauthorized' || msg.includes('storage/unauthorized')
    );
  };

  try {
    onProgress?.(0);
    let publicUrl: string;
    try {
      publicUrl = await runUploadAttempt();
    } catch (firstErr) {
      if (
        isStorageUnauthorizedError(firstErr) &&
        cleanPrefix.startsWith('organizations/') &&
        auth.currentUser
      ) {
        let refreshed = false;
        try {
          await callSyncStorageAuthClaims();
          await auth.currentUser.getIdToken(true);
          refreshed = true;
        } catch {
          refreshed = false;
        }
        if (refreshed) {
          onProgress?.(0);
          publicUrl = await runUploadAttempt();
        } else {
          throw firstErr;
        }
      } else {
        throw firstErr;
      }
    }

    const assetId = await firestoreService.create(
      'media_assets',
      {
        orgId: orgId ?? null,
        uploadedBy: actor.uid,
        fileName: safeName,
        mimeType: normalizedMimeType,
        sizeBytes: file.size,
        storagePath,
        publicUrl,
        folder,
      },
      { audit: false, orgId: orgId ?? null }
    );

    return {
      assetId,
      storagePath,
      publicUrl,
    };
  } catch (error) {
    const errCode =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code ?? '')
        : '';
    const errMessage = error instanceof Error ? error.message : String(error);
    const wrappedError =
      errCode === 'storage/unauthorized' ||
      errMessage.includes('storage/unauthorized')
        ? new AppError(
            'PERMISSION_DENIED',
            'Firebase Storage yazma yetkisi reddedildi (storage/unauthorized). Güncel storage.rules dosyasının Firebase Storage üzerine yayınlandığını ve kurum yönetici yetkinizin aktif olduğunu doğrulayın.',
            'error',
            { storagePath, rawCode: errCode || 'storage/unauthorized' }
          )
        : error;

    throw await errorService.capture(wrappedError, {
      userId: actor.uid,
      routePath: actor.routePath ?? null,
      collection: 'media_assets',
      operation: 'uploadMediaAsset',
      metadata: {
        folder,
        storagePath,
        sizeBytes: file.size,
        mimeType: normalizedMimeType,
      },
    });
  }
}
