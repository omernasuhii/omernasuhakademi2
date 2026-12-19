// FILE: src/lib/services/media-i18n-marketing.service.ts
import {
  collection,
  doc,
  type DocumentData,
  getCountFromServer,
  query,
  type QueryDocumentSnapshot,
  serverTimestamp,
} from 'firebase/firestore';
import {
  DEFAULT_LOCALE,
  I18N_FALLBACK_DICTIONARY,
} from '@/lib/config/i18n-fallbacks';
import { db } from '@/lib/infra/firebase';
import type {
  I18nTranslationDoc,
  MarketingAssetDoc,
  MarketingCopyPack,
  MarketingImageRecipe,
  MediaAssetDoc,
  StoryboardScene,
} from '@/lib/types/domains/ai-crm-media';
import type { PaginatedResult } from '@/lib/types/primitives';
import { buildTranslationId } from '@/lib/utils/ids';
import { computeChangesDiff } from '@/lib/utils/service-guards';
import { auditService } from './audit.service';
import { AppError } from './error.service';
import {
  firestoreService,
  getActiveActorContext,
  type WhereClause,
} from './firestore.service';
import { i18nService } from './i18n.service';
import {
  GENERAL_MEDIA_ALLOWED_MIMES,
  GENERAL_MEDIA_MAX_BYTES,
  uploadMediaAsset,
  type UploadMediaAssetResult,
} from './media-upload.service';

export type MediaLibraryFolderFilter =
  | 'all'
  | 'general'
  | 'marketing'
  | 'catalog_covers'
  | 'catalog_pdfs';

export type MarketingAssetType =
  | 'instagram_post'
  | 'reels_script'
  | 'story_pack'
  | 'campaign_brief'
  | 'ad_banner';

export interface MediaI18nMarketingMetrics {
  totalMediaCount: number;
  totalStorageUsedMb: number;
  missingTranslationKeysCount: number;
  savedCampaignAssetsCount: number;
}

export interface ListMediaAssetsFilters {
  folder?: MediaLibraryFolderFilter;
  search?: string;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface I18nNamespaceRow {
  id: string;
  locale: string;
  namespace: string;
  version: number;
  persisted: boolean;
  entries: Record<string, string>;
  fallbackEntries: Record<string, string>;
  missingKeys: string[];
  updatedAt: I18nTranslationDoc['updatedAt'] | null;
}

export interface ListMarketingAssetsFilters {
  assetType?: MarketingAssetType | 'all';
  search?: string;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface UpsertMarketingAssetInput {
  id?: string;
  orgId?: string | null;
  assetType: MarketingAssetType | string;
  title: string;
  copyPack: MarketingCopyPack;
  imageRecipes: MarketingImageRecipe[];
  storyboardScenes: StoryboardScene[];
}

const VALID_MARKETING_ASSET_TYPES = new Set<string>([
  'instagram_post',
  'reels_script',
  'story_pack',
  'campaign_brief',
  'ad_banner',
]);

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

function sanitizeCopyPack(raw: MarketingCopyPack): MarketingCopyPack {
  const hashtags = Array.isArray(raw.hashtags)
    ? raw.hashtags
        .map((tag) => tag.trim())
        .filter((tag) => tag.length > 0)
        .slice(0, 30)
    : [];

  return {
    headline: raw.headline?.trim() || '',
    subheadline: raw.subheadline?.trim() || '',
    primaryText: raw.primaryText?.trim() || '',
    callToAction: raw.callToAction?.trim() || '',
    hashtags,
  };
}

function sanitizeImageRecipes(
  recipes: readonly MarketingImageRecipe[]
): MarketingImageRecipe[] {
  return recipes
    .map((item, idx) => ({
      id: item.id.trim() || `recipe_${idx + 1}`,
      aspectRatio: item.aspectRatio.trim() || '1:1',
      prompt: item.prompt.trim(),
      generatedAssetUrl: item.generatedAssetUrl?.trim() || null,
    }))
    .filter((item) => item.prompt.length > 0);
}

function sanitizeStoryboardScenes(
  scenes: readonly StoryboardScene[]
): StoryboardScene[] {
  return scenes
    .map((scene, idx) => ({
      sceneOrder:
        Number.isFinite(scene.sceneOrder) && scene.sceneOrder > 0
          ? Math.round(scene.sceneOrder)
          : idx + 1,
      durationSeconds:
        Number.isFinite(scene.durationSeconds) && scene.durationSeconds > 0
          ? Math.round(scene.durationSeconds)
          : 5,
      visualDescription: scene.visualDescription.trim(),
      voiceoverText: scene.voiceoverText.trim(),
      onScreenCaption: scene.onScreenCaption?.trim() || '',
    }))
    .filter(
      (scene) =>
        scene.visualDescription.length > 0 || scene.voiceoverText.length > 0
    );
}

class MediaI18nMarketingService {
  async getOverviewMetrics(
    locale: string = DEFAULT_LOCALE
  ): Promise<MediaI18nMarketingMetrics> {
    const safeCount = async (q: ReturnType<typeof query>): Promise<number> => {
      try {
        const snap = await getCountFromServer(q);
        return snap.data().count;
      } catch {
        return 0;
      }
    };

    const [totalMediaCount, savedCampaignAssetsCount, mediaPage, translationRows] =
      await Promise.all([
        safeCount(query(collection(db, 'media_assets'))),
        safeCount(query(collection(db, 'marketing_assets'))),
        firestoreService
          .getPaginated('media_assets', {
            orderBy: [{ field: 'createdAt', direction: 'desc' }],
            limit: 100,
          })
          .catch(() => ({ items: [] as MediaAssetDoc[] })),
        this.listTranslations(locale).catch(() => [] as I18nNamespaceRow[]),
      ]);

    const totalBytes = mediaPage.items.reduce(
      (sum, item) => sum + (Number.isFinite(item.sizeBytes) ? item.sizeBytes : 0),
      0
    );
    const totalStorageUsedMb = Number((totalBytes / (1024 * 1024)).toFixed(2));
    const missingTranslationKeysCount = translationRows.reduce(
      (sum, row) => sum + row.missingKeys.length,
      0
    );

    return {
      totalMediaCount,
      totalStorageUsedMb,
      missingTranslationKeysCount,
      savedCampaignAssetsCount,
    };
  }

  // =========================================================================
  // 1. MEDYA KÜTÜPHANESİ (media_assets — NO isDeleted)
  // =========================================================================

  async listMediaAssets(
    filters: ListMediaAssetsFilters = {}
  ): Promise<
    PaginatedResult<MediaAssetDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const safeLimit = filters.limit ?? 25;
    const whereClauses: WhereClause[] = [];
    if (filters.folder && filters.folder !== 'all') {
      whereClauses.push({
        field: 'folder',
        op: '==',
        value: filters.folder,
      });
    }

    let page: PaginatedResult<MediaAssetDoc, QueryDocumentSnapshot<DocumentData>>;
    try {
      page = await firestoreService.getPaginated('media_assets', {
        where: whereClauses,
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated('media_assets', {
          orderBy: [{ field: 'createdAt', direction: 'desc' }],
          limit: Math.min(safeLimit * 3, 100),
          cursor: filters.cursor ?? null,
        });
        const filtered =
          filters.folder && filters.folder !== 'all'
            ? fallback.items.filter((item) => item.folder === filters.folder)
            : fallback.items;
        page = {
          items: filtered.slice(0, safeLimit),
          nextCursor: fallback.nextCursor,
          lastCursor: fallback.lastCursor,
          hasMore: fallback.hasMore,
        };
      } else {
        throw error;
      }
    }

    const searchTerm = filters.search?.trim().toLowerCase() ?? '';
    if (!searchTerm) {
      return page;
    }

    return {
      ...page,
      items: page.items.filter(
        (item) =>
          item.fileName.toLowerCase().includes(searchTerm) ||
          item.storagePath.toLowerCase().includes(searchTerm) ||
          item.mimeType.toLowerCase().includes(searchTerm)
      ),
    };
  }

  async uploadLibraryMedia(params: {
    file: File;
    folder: 'general' | 'marketing';
    onProgress?: (percent: number) => void;
  }): Promise<UploadMediaAssetResult> {
    const storagePrefix =
      params.folder === 'marketing' ? 'media/marketing' : 'media/general';
    return uploadMediaAsset({
      file: params.file,
      folder: params.folder,
      storagePrefix,
      allowedMimeTypes: GENERAL_MEDIA_ALLOWED_MIMES,
      maxSizeBytes: GENERAL_MEDIA_MAX_BYTES,
      orgId: null,
      onProgress: params.onProgress,
    });
  }

  // =========================================================================
  // 2. CANLI ÇOKLU DİL EDİTÖRÜ (i18n_translations — NO isDeleted)
  // =========================================================================

  async listTranslations(locale: string = DEFAULT_LOCALE): Promise<I18nNamespaceRow[]> {
    const cleanLocale = locale.trim().toLowerCase() || DEFAULT_LOCALE;
    const result = await firestoreService.getPaginated('i18n_translations', {
      where: [{ field: 'locale', op: '==', value: cleanLocale }],
      limit: 100,
    });

    const persistedMap = new Map<string, I18nTranslationDoc>();
    for (const item of result.items) {
      persistedMap.set(item.namespace, item);
    }

    const baseFallback = I18N_FALLBACK_DICTIONARY[DEFAULT_LOCALE] ?? {};
    const localeFallback = I18N_FALLBACK_DICTIONARY[cleanLocale] ?? baseFallback;

    const allNamespaces = Array.from(
      new Set<string>([
        ...Object.keys(baseFallback),
        ...Object.keys(localeFallback),
        ...Array.from(persistedMap.keys()),
      ])
    ).sort((a, b) => a.localeCompare(b));

    return allNamespaces.map((namespace) => {
      const persistedDoc = persistedMap.get(namespace);
      const fallbackEntries =
        localeFallback[namespace] ?? baseFallback[namespace] ?? {};
      const referenceKeys = Object.keys(
        baseFallback[namespace] ?? fallbackEntries
      );
      const activeEntries = persistedDoc?.entries ?? { ...fallbackEntries };

      const missingKeys = referenceKeys.filter((k) => {
        const val = activeEntries[k];
        return typeof val !== 'string' || val.trim().length === 0;
      });

      return {
        id: buildTranslationId(cleanLocale, namespace),
        locale: cleanLocale,
        namespace,
        version: persistedDoc?.version ?? 0,
        persisted: Boolean(persistedDoc),
        entries: activeEntries,
        fallbackEntries,
        missingKeys,
        updatedAt: persistedDoc?.updatedAt ?? null,
      };
    });
  }

  async saveTranslationBundle(input: {
    locale: string;
    namespace: string;
    entries: Record<string, string>;
  }): Promise<I18nTranslationDoc> {
    const actor = getActiveActorContext();
    const cleanLocale = input.locale.trim().toLowerCase();
    const cleanNamespace = input.namespace.trim();

    if (!cleanLocale || !cleanNamespace) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Dil kodu (locale) ve ad alanı (namespace) zorunludur.'
      );
    }

    const cleanEntries: Record<string, string> = {};
    for (const [key, val] of Object.entries(input.entries)) {
      const k = key.trim();
      if (!k) continue;
      cleanEntries[k] = typeof val === 'string' ? val : String(val ?? '');
    }

    const docId = buildTranslationId(cleanLocale, cleanNamespace);
    const existing = await firestoreService.getById('i18n_translations', docId);
    const nextVersion = (existing?.version ?? 0) + 1;

    await firestoreService.setWithId(
      'i18n_translations',
      docId,
      {
        locale: cleanLocale,
        namespace: cleanNamespace,
        entries: cleanEntries,
        version: nextVersion,
      },
      { audit: false }
    );

    await auditService.record({
      orgId: null,
      performedBy: actor?.uid ?? null,
      actionType: existing ? 'update' : 'create',
      targetCollection: 'i18n_translations',
      targetDocId: docId,
      changesDiff: computeChangesDiff(
        existing ? { version: existing.version } : null,
        {
          version: nextVersion,
          entryCount: Object.keys(cleanEntries).length,
        }
      ),
    });

    i18nService.clearCache();
    await i18nService.loadNamespace(cleanLocale, cleanNamespace, {
      forceReload: true,
      expectedVersion: nextVersion,
    });

    const saved = await firestoreService.getById('i18n_translations', docId);
    if (!saved) {
      throw new AppError('NOT_FOUND', 'Kaydedilen çeviri paketi doğrulanamadı.');
    }
    return saved;
  }

  async syncFallbackDictionariesToFirestore(
    locale: string = DEFAULT_LOCALE
  ): Promise<number> {
    const cleanLocale = locale.trim().toLowerCase() || DEFAULT_LOCALE;
    const dict =
      I18N_FALLBACK_DICTIONARY[cleanLocale] ??
      I18N_FALLBACK_DICTIONARY[DEFAULT_LOCALE] ??
      {};
    const entries = Object.entries(dict);
    if (entries.length === 0) return 0;

    const actor = getActiveActorContext();
    const existingList = await firestoreService.getPaginated('i18n_translations', {
      where: [{ field: 'locale', op: '==', value: cleanLocale }],
      limit: 100,
    });
    const existingMap = new Map<string, I18nTranslationDoc>();
    for (const item of existingList.items) {
      existingMap.set(item.namespace, item);
    }

    const { batch, commit } = firestoreService.createWriteBatch();
    let syncedCount = 0;

    for (const [namespace, fallbackMap] of entries) {
      const existing = existingMap.get(namespace);
      const mergedEntries: Record<string, string> = {
        ...fallbackMap,
        ...(existing?.entries ?? {}),
      };
      const docId = buildTranslationId(cleanLocale, namespace);
      const nextVersion = existing ? existing.version : 1;

      batch.set(
        doc(db, 'i18n_translations', docId),
        {
          id: docId,
          locale: cleanLocale,
          namespace,
          entries: mergedEntries,
          version: nextVersion,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      syncedCount += 1;
    }

    await commit('mediaI18nMarketing.syncFallbackDictionaries');
    await auditService.record({
      orgId: null,
      performedBy: actor?.uid ?? null,
      actionType: 'update',
      targetCollection: 'i18n_translations',
      targetDocId: `${cleanLocale}_sync_fallbacks`,
      changesDiff: {
        syncedNamespaces: {
          from: 0,
          to: syncedCount,
          before: 0,
          after: syncedCount,
        },
      },
    });

    i18nService.clearCache();
    return syncedCount;
  }

  // =========================================================================
  // 3. PAZARLAMA STÜDYOSU (marketing_assets — NO isDeleted)
  // =========================================================================

  async listMarketingAssets(
    filters: ListMarketingAssetsFilters = {}
  ): Promise<
    PaginatedResult<MarketingAssetDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const safeLimit = filters.limit ?? 20;
    const whereClauses: WhereClause[] = [];

    if (filters.assetType && filters.assetType !== 'all') {
      whereClauses.push({
        field: 'assetType',
        op: '==',
        value: filters.assetType,
      });
    }

    let page: PaginatedResult<
      MarketingAssetDoc,
      QueryDocumentSnapshot<DocumentData>
    >;
    try {
      page = await firestoreService.getPaginated('marketing_assets', {
        where: whereClauses,
        orderBy: [{ field: 'updatedAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated(
          'marketing_assets',
          {
            orderBy: [{ field: 'updatedAt', direction: 'desc' }],
            limit: Math.min(safeLimit * 3, 90),
            cursor: filters.cursor ?? null,
          }
        );
        const filtered =
          filters.assetType && filters.assetType !== 'all'
            ? fallback.items.filter(
                (item) => item.assetType === filters.assetType
              )
            : fallback.items;
        page = {
          items: filtered.slice(0, safeLimit),
          nextCursor: fallback.nextCursor,
          lastCursor: fallback.lastCursor,
          hasMore: fallback.hasMore,
        };
      } else {
        throw error;
      }
    }

    const searchTerm = filters.search?.trim().toLowerCase() ?? '';
    if (!searchTerm) {
      return page;
    }

    return {
      ...page,
      items: page.items.filter(
        (item) =>
          item.title.toLowerCase().includes(searchTerm) ||
          (item.copyPack.headline ?? '').toLowerCase().includes(searchTerm) ||
          item.assetType.toLowerCase().includes(searchTerm)
      ),
    };
  }

  async upsertMarketingAsset(
    input: UpsertMarketingAssetInput
  ): Promise<MarketingAssetDoc> {
    const actor = getActiveActorContext();
    if (!actor?.uid) {
      throw new AppError(
        'UNAUTHENTICATED',
        'Pazarlama taslağı kaydetmek için oturum açmanız gerekmektedir.'
      );
    }

    const cleanTitle = input.title.trim();
    const cleanType = input.assetType.trim();

    if (!cleanTitle || cleanTitle.length < 2) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Kampanya taslağı başlığı en az 2 karakter olmalıdır.'
      );
    }

    if (!VALID_MARKETING_ASSET_TYPES.has(cleanType)) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Geçersiz pazarlama varlık türü seçildi.'
      );
    }

    const payload = {
      orgId: input.orgId ?? null,
      assetType: cleanType,
      title: cleanTitle,
      copyPack: sanitizeCopyPack(input.copyPack),
      imageRecipes: sanitizeImageRecipes(input.imageRecipes),
      storyboardScenes: sanitizeStoryboardScenes(input.storyboardScenes),
      createdBy: actor.uid,
    };

    let targetId = input.id?.trim() ?? '';
    if (targetId) {
      const existing = await firestoreService.getById(
        'marketing_assets',
        targetId
      );
      if (!existing) {
        throw new AppError(
          'NOT_FOUND',
          `Pazarlama taslağı bulunamadı: ${targetId}`
        );
      }

      await firestoreService.update(
        'marketing_assets',
        targetId,
        {
          orgId: payload.orgId,
          assetType: payload.assetType,
          title: payload.title,
          copyPack: payload.copyPack,
          imageRecipes: payload.imageRecipes,
          storyboardScenes: payload.storyboardScenes,
        },
        { audit: false }
      );

      await auditService.record({
        orgId: payload.orgId,
        performedBy: actor.uid,
        actionType: 'update',
        targetCollection: 'marketing_assets',
        targetDocId: targetId,
        changesDiff: computeChangesDiff(
          { title: existing.title, assetType: existing.assetType },
          { title: payload.title, assetType: payload.assetType }
        ),
      });
    } else {
      targetId = await firestoreService.create('marketing_assets', payload, {
        audit: false,
      });
      await auditService.record({
        orgId: payload.orgId,
        performedBy: actor.uid,
        actionType: 'create',
        targetCollection: 'marketing_assets',
        targetDocId: targetId,
        changesDiff: computeChangesDiff(null, {
          title: payload.title,
          assetType: payload.assetType,
        }),
      });
    }

    const saved = await firestoreService.getById('marketing_assets', targetId);
    if (!saved) {
      throw new AppError(
        'NOT_FOUND',
        'Kaydedilen pazarlama taslağı doğrulanamadı.'
      );
    }
    return saved;
  }
}

export const mediaI18nMarketingService = new MediaI18nMarketingService();
