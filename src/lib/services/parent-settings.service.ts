// FILE: src/lib/services/parent-settings.service.ts
import {
  doc,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import { authStore } from '@/lib/stores/auth.store';
import { i18nStore } from '@/lib/stores/i18n.store';
import { DEVICE_PLATFORMS } from '@/lib/types/constants';
import type { UserDeviceDoc, UserDoc } from '@/lib/types/domains/identity';
import type { NotificationDoc } from '@/lib/types/domains/system';
import type { PaginatedResult } from '@/lib/types/primitives';
import { AppError } from './error.service';
import { firestoreService, type WhereClause } from './firestore.service';

export interface UpdateParentPreferencesInput {
  locale?: string;
  completedTours?: Record<string, boolean>;
}

export interface ListParentNotificationsOptions {
  unreadOnly?: boolean;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

function isMissingIndexError(err: unknown): boolean {
  if (err instanceof AppError) {
    return (
      err.code === 'FAILED_PRECONDITION' ||
      err.message.toLowerCase().includes('index')
    );
  }
  if (err instanceof Error) {
    return err.message.toLowerCase().includes('index');
  }
  return false;
}

/**
 * Veliye ait bildirim, cihaz ve tercih yönetimi.
 * Çocuk bağından tamamen bağımsızdır (0 bağlı çocukla bile çalışır).
 */
class ParentSettingsService {
  async updateParentPreferences(
    parentUid: string,
    patch: UpdateParentPreferencesInput
  ): Promise<void> {
    const cleanUid = parentUid.trim();
    if (!cleanUid) {
      throw new AppError('INVALID_ARGUMENT', 'Kullanıcı kimliği eksik.');
    }

    const updatePayload: Partial<UserDoc> = {};

    if (patch.locale !== undefined) {
      const cleanLocale = patch.locale.trim().toLowerCase();
      if (cleanLocale.length < 2 || cleanLocale.length > 10) {
        throw new AppError('INVALID_ARGUMENT', 'Geçersiz dil kodu.');
      }
      updatePayload.locale = cleanLocale;
    }

    if (patch.completedTours !== undefined) {
      updatePayload.completedTours = patch.completedTours;
    }

    await firestoreService.update('users', cleanUid, updatePayload);

    if (updatePayload.locale) {
      await i18nStore.setLocale(updatePayload.locale);
    }

    await authStore.refreshIdentity();
  }

  async listParentDevices(parentUid: string): Promise<UserDeviceDoc[]> {
    const cleanUid = parentUid.trim();
    if (!cleanUid) return [];

    try {
      const page = await firestoreService.getPaginated('user_devices', {
        where: [{ field: 'userId', op: '==', value: cleanUid }],
        orderBy: [{ field: 'updatedAt', direction: 'desc' }],
        limit: 20,
      });
      return page.items;
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated('user_devices', {
          where: [{ field: 'userId', op: '==', value: cleanUid }],
          limit: 20,
        });
        return [...fallback.items].sort((a, b) => {
          const aMs =
            typeof a.updatedAt?.toMillis === 'function'
              ? a.updatedAt.toMillis()
              : 0;
          const bMs =
            typeof b.updatedAt?.toMillis === 'function'
              ? b.updatedAt.toMillis()
              : 0;
          return bMs - aMs;
        });
      }
      throw error;
    }
  }

  async registerParentWebDevice(
    parentUid: string,
    deviceName: string
  ): Promise<string> {
    const cleanUid = parentUid.trim();
    if (!cleanUid) {
      throw new AppError('INVALID_ARGUMENT', 'Kullanıcı kimliği eksik.');
    }

    const cleanName = deviceName.trim().slice(0, 120) || 'Veli Web Tarayıcı';
    const syntheticToken = `web_parent_token_${cleanUid.slice(0, 16)}_${Date.now()}`;

    return firestoreService.create(
      'user_devices',
      {
        userId: cleanUid,
        fcmToken: syntheticToken,
        platform: DEVICE_PLATFORMS.WEB,
        deviceName: cleanName,
        isActive: true,
      },
      { audit: false }
    );
  }

  /**
   * Fiziksel silme (deleteDoc) KESİNLİKLE yasaktır; cihaz pasife alınır.
   */
  async deactivateParentDevice(
    parentUid: string,
    deviceId: string
  ): Promise<void> {
    const cleanUid = parentUid.trim();
    const cleanId = deviceId.trim();
    if (!cleanUid || !cleanId) {
      throw new AppError('INVALID_ARGUMENT', 'Geçersiz cihaz bilgisi.');
    }

    const existing = await firestoreService.getById('user_devices', cleanId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Cihaz kaydı bulunamadı.');
    }
    if (existing.userId !== cleanUid) {
      throw new AppError(
        'PERMISSION_DENIED',
        'Yalnızca kendi cihazlarınızı pasife alabilirsiniz.'
      );
    }

    await firestoreService.setWithId(
      'user_devices',
      cleanId,
      {
        userId: existing.userId,
        fcmToken: existing.fcmToken,
        platform: existing.platform,
        deviceName: existing.deviceName,
        isActive: false,
      },
      { audit: false }
    );
  }

  async listParentNotificationsPaginated(
    parentUid: string,
    options: ListParentNotificationsOptions = {}
  ): Promise<
    PaginatedResult<NotificationDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const cleanUid = parentUid.trim();
    const safeLimit = Math.min(Math.max(options.limit ?? 20, 1), 50);

    const whereClauses: WhereClause[] = [
      { field: 'userId', op: '==', value: cleanUid },
    ];
    if (options.unreadOnly) {
      whereClauses.push({ field: 'isRead', op: '==', value: false });
    }

    try {
      return await firestoreService.getPaginated('notifications', {
        where: whereClauses,
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: options.cursor ?? null,
      });
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated('notifications', {
          where: [{ field: 'userId', op: '==', value: cleanUid }],
          limit: Math.min(safeLimit * 2, 50),
          cursor: options.cursor ?? null,
        });
        const items = options.unreadOnly
          ? fallback.items.filter((n) => !n.isRead)
          : fallback.items;
        return {
          items: items.slice(0, safeLimit),
          nextCursor: fallback.nextCursor,
          lastCursor: fallback.lastCursor,
          hasMore: fallback.hasMore,
        };
      }
      throw error;
    }
  }

  async markParentNotificationRead(notificationId: string): Promise<void> {
    const cleanId = notificationId.trim();
    if (!cleanId) return;
    await firestoreService.update(
      'notifications',
      cleanId,
      { isRead: true },
      { audit: false }
    );
  }

  async markAllParentNotificationsRead(parentUid: string): Promise<number> {
    const cleanUid = parentUid.trim();
    if (!cleanUid) return 0;

    const unreadPage = await this.listParentNotificationsPaginated(cleanUid, {
      unreadOnly: true,
      limit: 50,
    });
    if (unreadPage.items.length === 0) {
      return 0;
    }

    const { batch, commit } = firestoreService.createWriteBatch();
    for (const item of unreadPage.items) {
      batch.update(doc(db, 'notifications', item.id), { isRead: true });
    }
    await commit('parentSettings.markAllParentNotificationsRead');
    return unreadPage.items.length;
  }
}

export const parentSettingsService = new ParentSettingsService();
