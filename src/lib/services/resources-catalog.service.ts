// FILE: src/lib/services/resources-catalog.service.ts
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  ORG_TYPES,
  RESOURCE_TYPES,
  type ResourceType,
} from '@/lib/types/constants';
import type { OrganizationDoc } from '@/lib/types/domains/identity';
import type {
  CatalogVideoItem,
  ResourceCatalogDoc,
} from '@/lib/types/domains/library';
import type { PaginatedResult } from '@/lib/types/primitives';
import {
  buildTurkishSearchTokens,
  extractYoutubeChannelIdentity,
  extractYoutubePlaylistId,
  sanitizeSafeHttpUrl,
} from '@/lib/utils/legacy-youtube-tercih-normalizer';
import { invalidateDynamicCatalogCache } from './dynamic-catalog.service';
import { AppError } from './error.service';
import {
  firestoreService,
  type WhereClause,
} from './firestore.service';

export type CatalogVerificationStatus = 'pending' | 'verified' | 'rejected';
export type CatalogDifficulty = 'easy' | 'medium' | 'hard' | 'mixed';
export type YoutubeResourceKind = 'youtube_channel' | 'youtube_playlist';

export interface ResourceTrackingMetrics {
  totalBooksCount: number;
  pendingBooksCount: number;
  totalYoutubeChannelsCount: number;
  totalYoutubePlaylistsCount: number;
  pendingYoutubeCount: number;
}

export interface ListResourcesFilters {
  resourceType?: ResourceType | 'all';
  includeResourceTypes?: readonly ResourceType[];
  excludeResourceTypes?: readonly ResourceType[];
  levelId?: string | 'all';
  subjectId?: string | 'all';
  channelFilter?: string | 'all';
  verificationStatus?: CatalogVerificationStatus | 'all';
  difficulty?: CatalogDifficulty | 'all';
  publisherOrgId?: string | 'all';
  isActive?: boolean | 'all';
  search?: string;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface UpsertYoutubeResourceInput {
  id?: string;
  resourceType: YoutubeResourceKind;
  title: string;
  channelName: string;
  channelHandle?: string | null;
  channelId?: string | null;
  playlistId?: string | null;
  url: string;
  levelId?: string | null;
  levelIds?: readonly string[];
  levelCodes?: readonly string[];
  subjectId?: string | null;
  subjectTitle?: string | null;
  videoCount?: number | null;
  totalDurationMinutes?: number | null;
  videos?: readonly CatalogVideoItem[];
  coveredTopicIds?: readonly string[];
  tags?: readonly string[];
  description?: string | null;
  coverImageUrl?: string | null;
  verificationStatus?: CatalogVerificationStatus;
  isDefault?: boolean;
  isActive?: boolean;
  orderIndex?: number;
}

export interface UpsertResourceInput {
  id?: string;
  publisherOrgId?: string | null;
  isbn?: string | null;
  title: string;
  resourceType: ResourceType;
  levelId?: string | null;
  subjectId?: string | null;
  difficulty?: CatalogDifficulty | string | null;
  coveredTopicIds: string[];
  topicQuestionCounts: Record<string, number>;
  videos: CatalogVideoItem[];
  digitalFileUrl?: string | null;
  coverImageUrl?: string | null;
  verificationStatus?: CatalogVerificationStatus;
  isDefault: boolean;
}

export interface IsbnDuplicateCheckResult {
  normalizedIsbn: string;
  isValidFormat: boolean;
  hasDuplicate: boolean;
  conflictingResource: ResourceCatalogDoc | null;
}

const VALID_RESOURCE_TYPES = new Set<string>(Object.values(RESOURCE_TYPES));
const VALID_VERIFICATION_STATUSES = new Set<string>([
  'pending',
  'verified',
  'rejected',
]);
const VALID_DIFFICULTIES = new Set<string>([
  'easy',
  'medium',
  'hard',
  'mixed',
]);

export function normalizeIsbn(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.replace(/[\s-]+/g, '').trim().toUpperCase();
}

export function isValidIsbnFormat(normalized: string): boolean {
  if (!normalized) return true;
  return /^\d{9}[\dX]$/.test(normalized) || /^\d{13}$/.test(normalized);
}

export function calculateTotalQuestions(
  topicQuestionCounts: Record<string, number> | null | undefined
): number {
  if (!topicQuestionCounts) return 0;
  let total = 0;
  for (const val of Object.values(topicQuestionCounts)) {
    const num = Number(val);
    if (Number.isFinite(num) && num > 0) {
      total += Math.round(num);
    }
  }
  return total;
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

function assertHttpsUrlOrNull(
  raw: string | null | undefined,
  fieldLabel: string
): string | null {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) return null;
  if (!trimmed.startsWith('https://')) {
    throw new AppError(
      'INVALID_ARGUMENT',
      `${fieldLabel} yalnızca güvenli https:// bağlantısı olmalıdır.`
    );
  }
  return trimmed;
}

function sanitizeTopicMatrix(
  coveredTopicIds: readonly string[],
  rawCounts: Record<string, number>
): { coveredTopicIds: string[]; topicQuestionCounts: Record<string, number> } {
  const cleanTopicIds = Array.from(
    new Set(coveredTopicIds.map((t) => t.trim()).filter((t) => t.length > 0))
  );
  const allowedSet = new Set(cleanTopicIds);
  const cleanCounts: Record<string, number> = {};

  for (const [topicId, count] of Object.entries(rawCounts)) {
    if (!allowedSet.has(topicId)) continue;
    const numeric = Number(count);
    if (!Number.isFinite(numeric) || numeric < 0 || !Number.isInteger(numeric)) {
      throw new AppError(
        'INVALID_ARGUMENT',
        `Konu (${topicId}) soru sayısı negatif olmayan bir tam sayı olmalıdır.`
      );
    }
    cleanCounts[topicId] = numeric;
  }

  for (const topicId of cleanTopicIds) {
    if (cleanCounts[topicId] === undefined) {
      cleanCounts[topicId] = 0;
    }
  }

  return { coveredTopicIds: cleanTopicIds, topicQuestionCounts: cleanCounts };
}

function sanitizeVideosList(videos: readonly CatalogVideoItem[]): CatalogVideoItem[] {
  const sorted = [...videos].sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
  );
  const result: CatalogVideoItem[] = [];

  sorted.forEach((item, index) => {
    const cleanTitle = item.title.trim();
    const cleanUrl = item.videoUrl.trim();
    if (!cleanTitle && !cleanUrl) {
      return;
    }
    if (!cleanTitle) {
      throw new AppError(
        'INVALID_ARGUMENT',
        `Video #${index + 1} için başlık zorunludur.`
      );
    }
    if (!cleanUrl.startsWith('https://')) {
      throw new AppError(
        'INVALID_ARGUMENT',
        `Video "${cleanTitle}" bağlantısı https:// ile başlamalıdır.`
      );
    }

    const duration = Number(item.durationSeconds ?? 0);
    if (!Number.isFinite(duration) || duration < 0) {
      throw new AppError(
        'INVALID_ARGUMENT',
        `Video "${cleanTitle}" süresi negatif olamaz.`
      );
    }

    const cleanId =
      item.id?.trim() || `vid_${index + 1}_${Date.now().toString(36)}`;

    result.push({
      id: cleanId,
      title: cleanTitle,
      videoUrl: cleanUrl,
      topicId: item.topicId?.trim() || null,
      durationSeconds: Math.round(duration),
      sortOrder: (index + 1) * 10,
    });
  });

  return result;
}

function applyClientSideFilters(
  items: readonly ResourceCatalogDoc[],
  filters: ListResourcesFilters
): ResourceCatalogDoc[] {
  const cleanSearch = filters.search?.trim().toLowerCase() ?? '';
  const cleanNormalizedSearch = normalizeIsbn(cleanSearch).toLowerCase();

  return items.filter((item) => {
    if (
      filters.includeResourceTypes &&
      filters.includeResourceTypes.length > 0 &&
      !filters.includeResourceTypes.includes(item.resourceType)
    ) {
      return false;
    }
    if (
      filters.excludeResourceTypes &&
      filters.excludeResourceTypes.length > 0 &&
      filters.excludeResourceTypes.includes(item.resourceType)
    ) {
      return false;
    }
    if (
      filters.resourceType &&
      filters.resourceType !== 'all' &&
      item.resourceType !== filters.resourceType
    ) {
      return false;
    }
    if (filters.levelId && filters.levelId !== 'all') {
      const levelMatch =
        item.levelId === filters.levelId ||
        (Array.isArray(item.levelIds) && item.levelIds.includes(filters.levelId));
      if (!levelMatch) return false;
    }
    if (
      filters.subjectId &&
      filters.subjectId !== 'all' &&
      item.subjectId !== filters.subjectId
    ) {
      return false;
    }
    if (filters.channelFilter && filters.channelFilter !== 'all') {
      const targetChannel = filters.channelFilter.trim().toLowerCase();
      const itemChannelName = (item.channelName ?? '').trim().toLowerCase();
      const itemChannelHandle = (item.channelHandle ?? '').trim().toLowerCase();
      const itemChannelId = (item.channelId ?? '').trim().toLowerCase();
      if (
        itemChannelName !== targetChannel &&
        itemChannelHandle !== targetChannel &&
        itemChannelId !== targetChannel
      ) {
        return false;
      }
    }
    if (
      filters.verificationStatus &&
      filters.verificationStatus !== 'all' &&
      item.verificationStatus !== filters.verificationStatus
    ) {
      return false;
    }
    if (
      filters.difficulty &&
      filters.difficulty !== 'all' &&
      item.difficulty !== filters.difficulty
    ) {
      return false;
    }
    if (
      filters.publisherOrgId &&
      filters.publisherOrgId !== 'all' &&
      item.publisherOrgId !== filters.publisherOrgId
    ) {
      return false;
    }
    if (
      typeof filters.isActive === 'boolean' &&
      (item.isActive !== false) !== filters.isActive
    ) {
      return false;
    }
    if (cleanSearch) {
      const titleMatch = item.title.toLowerCase().includes(cleanSearch);
      const isbnMatch =
        item.isbn !== null &&
        (item.isbn.toLowerCase().includes(cleanSearch) ||
          (cleanNormalizedSearch.length > 0 &&
            item.isbn.toLowerCase().includes(cleanNormalizedSearch)));
      const channelMatch =
        typeof item.channelName === 'string' &&
        item.channelName.toLowerCase().includes(cleanSearch);
      const handleMatch =
        typeof item.channelHandle === 'string' &&
        item.channelHandle.toLowerCase().includes(cleanSearch);
      const tagMatch =
        Array.isArray(item.tags) &&
        item.tags.some((tg) => tg.toLowerCase().includes(cleanSearch));
      if (!titleMatch && !isbnMatch && !channelMatch && !handleMatch && !tagMatch) {
        return false;
      }
    }
    return true;
  });
}

class ResourcesCatalogService {
  async listResourcesPaginated(
    filters: ListResourcesFilters = {}
  ): Promise<
    PaginatedResult<ResourceCatalogDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const safeLimit = filters.limit ?? 25;
    const primaryWhere: WhereClause[] = [];

    if (filters.verificationStatus && filters.verificationStatus !== 'all') {
      primaryWhere.push({
        field: 'verificationStatus',
        op: '==',
        value: filters.verificationStatus,
      });
    } else if (filters.resourceType && filters.resourceType !== 'all') {
      primaryWhere.push({
        field: 'resourceType',
        op: '==',
        value: filters.resourceType,
      });
    } else if (
      filters.includeResourceTypes &&
      filters.includeResourceTypes.length > 0 &&
      filters.includeResourceTypes.length <= 10
    ) {
      primaryWhere.push({
        field: 'resourceType',
        op: 'in',
        value: [...filters.includeResourceTypes],
      });
    } else if (
      filters.levelId &&
      filters.levelId !== 'all' &&
      filters.subjectId &&
      filters.subjectId !== 'all'
    ) {
      primaryWhere.push({
        field: 'levelId',
        op: '==',
        value: filters.levelId,
      });
      primaryWhere.push({
        field: 'subjectId',
        op: '==',
        value: filters.subjectId,
      });
    }

    let page: PaginatedResult<
      ResourceCatalogDoc,
      QueryDocumentSnapshot<DocumentData>
    >;

    try {
      page = await firestoreService.getPaginated('resources_catalog', {
        where: primaryWhere,
        orderBy: [{ field: 'updatedAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch (error) {
      if (isMissingIndexError(error)) {
        page = await firestoreService.getPaginated('resources_catalog', {
          orderBy: [{ field: 'updatedAt', direction: 'desc' }],
          limit: Math.min(safeLimit * 2, 100),
          cursor: filters.cursor ?? null,
        });
      } else {
        throw error;
      }
    }

    return {
      ...page,
      items: applyClientSideFilters(page.items, filters),
    };
  }

  async listPendingVerificationPaginated(
    cursor: QueryDocumentSnapshot<DocumentData> | null = null,
    limit = 25
  ): Promise<
    PaginatedResult<ResourceCatalogDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    return this.listResourcesPaginated({
      verificationStatus: 'pending',
      cursor,
      limit,
    });
  }

  async checkIsbnDuplicate(
    rawIsbn: string,
    excludeId?: string
  ): Promise<IsbnDuplicateCheckResult> {
    const normalizedIsbn = normalizeIsbn(rawIsbn);
    const validFormat = isValidIsbnFormat(normalizedIsbn);

    if (!normalizedIsbn || !validFormat) {
      return {
        normalizedIsbn,
        isValidFormat: validFormat,
        hasDuplicate: false,
        conflictingResource: null,
      };
    }

    const res = await firestoreService.getPaginated('resources_catalog', {
      where: [{ field: 'isbn', op: '==', value: normalizedIsbn }],
      limit: 5,
    });

    const conflict =
      res.items.find((item) => item.id !== excludeId) ?? null;

    return {
      normalizedIsbn,
      isValidFormat: true,
      hasDuplicate: Boolean(conflict),
      conflictingResource: conflict,
    };
  }

  async upsertResource(
    input: UpsertResourceInput
  ): Promise<ResourceCatalogDoc> {
    const cleanTitle = input.title.trim();
    if (!cleanTitle) {
      throw new AppError('INVALID_ARGUMENT', 'Kaynak başlığı zorunludur.');
    }

    if (!VALID_RESOURCE_TYPES.has(input.resourceType)) {
      throw new AppError('INVALID_ARGUMENT', 'Geçersiz kaynak türü.');
    }

    const verificationStatus: CatalogVerificationStatus =
      input.verificationStatus &&
      VALID_VERIFICATION_STATUSES.has(input.verificationStatus)
        ? input.verificationStatus
        : 'verified';

    const cleanDifficulty = input.difficulty?.trim() || null;
    if (cleanDifficulty && !VALID_DIFFICULTIES.has(cleanDifficulty)) {
      throw new AppError('INVALID_ARGUMENT', 'Geçersiz zorluk seviyesi.');
    }

    const normalizedIsbn = normalizeIsbn(input.isbn);
    if (normalizedIsbn && !isValidIsbnFormat(normalizedIsbn)) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'ISBN numarası 10 veya 13 haneli geçerli bir biçimde olmalıdır.'
      );
    }

    if (normalizedIsbn) {
      const dupCheck = await this.checkIsbnDuplicate(normalizedIsbn, input.id);
      if (dupCheck.hasDuplicate && dupCheck.conflictingResource) {
        throw new AppError(
          'ALREADY_EXISTS',
          `"${normalizedIsbn}" ISBN numarası başka bir kaynakta (${dupCheck.conflictingResource.title}) zaten kayıtlı.`
        );
      }
    }

    const { coveredTopicIds, topicQuestionCounts } = sanitizeTopicMatrix(
      input.coveredTopicIds,
      input.topicQuestionCounts
    );
    const videos = sanitizeVideosList(input.videos);
    const coverImageUrl = assertHttpsUrlOrNull(
      input.coverImageUrl,
      'Kapak görseli bağlantısı'
    );
    const digitalFileUrl = assertHttpsUrlOrNull(
      input.digitalFileUrl,
      'Dijital PDF bağlantısı'
    );

    const payload = {
      publisherOrgId: input.publisherOrgId?.trim() || null,
      isbn: normalizedIsbn || null,
      title: cleanTitle,
      resourceType: input.resourceType,
      levelId: input.levelId?.trim() || null,
      subjectId: input.subjectId?.trim() || null,
      difficulty: cleanDifficulty,
      coveredTopicIds,
      topicQuestionCounts,
      videos,
      digitalFileUrl,
      coverImageUrl,
      verificationStatus,
      isDefault: Boolean(input.isDefault),
    };

    let targetId = input.id?.trim() ?? '';
    if (targetId) {
      await firestoreService.update('resources_catalog', targetId, payload, {
        audit: true,
      });
    } else {
      targetId = await firestoreService.create('resources_catalog', payload, {
        audit: true,
      });
    }

    const saved = await firestoreService.getById(
      'resources_catalog',
      targetId
    );
    if (!saved) {
      throw new AppError(
        'NOT_FOUND',
        'Kaydedilen kaynak katalogda doğrulanamadı.'
      );
    }
    invalidateDynamicCatalogCache('youtube:');
    return saved;
  }

  async listYoutubeChannels(limit = 100): Promise<ResourceCatalogDoc[]> {
    const res = await this.listResourcesPaginated({
      resourceType: RESOURCE_TYPES.YOUTUBE_CHANNEL,
      limit: Math.min(Math.max(1, limit), 100),
    });
    return [...res.items].sort((a, b) =>
      (a.channelName || a.title).localeCompare(b.channelName || b.title, 'tr')
    );
  }

  async getResourceTrackingMetrics(): Promise<ResourceTrackingMetrics> {
    const [booksPage, ytChannelsPage, ytPlaylistsPage, legacyVideoPage] =
      await Promise.all([
        this.listResourcesPaginated({
          includeResourceTypes: [
            RESOURCE_TYPES.QUESTION_BANK,
            RESOURCE_TYPES.TOPIC_BOOK,
            RESOURCE_TYPES.MOCK_EXAM,
            RESOURCE_TYPES.EBOOK_PDF,
            RESOURCE_TYPES.PAST_EXAM,
          ],
          limit: 100,
        }),
        this.listResourcesPaginated({
          resourceType: RESOURCE_TYPES.YOUTUBE_CHANNEL,
          limit: 100,
        }),
        this.listResourcesPaginated({
          resourceType: RESOURCE_TYPES.YOUTUBE_PLAYLIST,
          limit: 100,
        }),
        this.listResourcesPaginated({
          resourceType: RESOURCE_TYPES.VIDEO_PLAYLIST,
          limit: 100,
        }),
      ]);

    const pendingBooksCount = booksPage.items.filter(
      (i) => i.verificationStatus === 'pending'
    ).length;
    const allPlaylists = [...ytPlaylistsPage.items, ...legacyVideoPage.items];
    const pendingYoutubeCount =
      ytChannelsPage.items.filter((i) => i.verificationStatus === 'pending')
        .length +
      allPlaylists.filter((i) => i.verificationStatus === 'pending').length;

    return {
      totalBooksCount: booksPage.items.length,
      pendingBooksCount,
      totalYoutubeChannelsCount: ytChannelsPage.items.length,
      totalYoutubePlaylistsCount: allPlaylists.length,
      pendingYoutubeCount,
    };
  }

  async upsertYoutubeResource(
    input: UpsertYoutubeResourceInput
  ): Promise<ResourceCatalogDoc> {
    const cleanTitle = input.title.trim();
    if (!cleanTitle) {
      throw new AppError(
        'INVALID_ARGUMENT',
        input.resourceType === RESOURCE_TYPES.YOUTUBE_CHANNEL
          ? 'YouTube kanal adı zorunludur.'
          : 'Oynatma listesi başlığı zorunludur.'
      );
    }

    const cleanChannelName = (input.channelName || cleanTitle).trim();
    const safeUrl = sanitizeSafeHttpUrl(input.url);
    if (!safeUrl) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Geçerli bir YouTube bağlantısı (https://...) girilmelidir.'
      );
    }

    const channelIdentity = extractYoutubeChannelIdentity(
      input.channelHandle?.trim() || input.channelId?.trim() || safeUrl
    );
    const extractedPlaylistId =
      input.resourceType === RESOURCE_TYPES.YOUTUBE_PLAYLIST
        ? extractYoutubePlaylistId(input.playlistId?.trim() || safeUrl)
        : null;

    if (
      input.resourceType === RESOURCE_TYPES.YOUTUBE_PLAYLIST &&
      !extractedPlaylistId &&
      !safeUrl.includes('youtube.com') &&
      !safeUrl.includes('youtu.be')
    ) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Oynatma listesi için geçerli bir YouTube playlist bağlantısı veya ID girilmelidir.'
      );
    }

    const verificationStatus: CatalogVerificationStatus =
      input.verificationStatus &&
      VALID_VERIFICATION_STATUSES.has(input.verificationStatus)
        ? input.verificationStatus
        : 'verified';

    const cleanLevelIds = Array.from(
      new Set(
        [
          ...(input.levelIds ?? []),
          ...(input.levelId ? [input.levelId] : []),
        ]
          .map((item) => item.trim())
          .filter(Boolean)
      )
    );
    const primaryLevelId = input.levelId?.trim() || cleanLevelIds[0] || null;
    const cleanLevelCodes = Array.from(
      new Set(
        (input.levelCodes ?? [])
          .map((code) => code.trim().toUpperCase())
          .filter(Boolean)
      )
    );

    const cleanTags = Array.from(
      new Set(
        (input.tags ?? [])
          .map((tag) => tag.trim())
          .filter(Boolean)
      )
    ).slice(0, 30);

    const cleanVideos = sanitizeVideosList(input.videos ?? []);
    const computedVideoCount =
      typeof input.videoCount === 'number' && Number.isFinite(input.videoCount)
        ? Math.max(0, Math.round(input.videoCount))
        : cleanVideos.length > 0
          ? cleanVideos.length
          : null;

    const computedDurationMinutes =
      typeof input.totalDurationMinutes === 'number' &&
      Number.isFinite(input.totalDurationMinutes)
        ? Math.max(0, Math.round(input.totalDurationMinutes))
        : cleanVideos.length > 0
          ? Math.round(
              cleanVideos.reduce((acc, v) => acc + (v.durationSeconds ?? 0), 0) /
                60
            )
          : null;

    const cleanCoveredTopics = Array.from(
      new Set((input.coveredTopicIds ?? []).map((id) => id.trim()).filter(Boolean))
    );

    const finalChannelHandle =
      input.channelHandle?.trim() || channelIdentity.channelHandle || null;
    const finalChannelId =
      input.channelId?.trim() || channelIdentity.channelId || null;

    const searchTokens = buildTurkishSearchTokens([
      cleanTitle,
      cleanChannelName,
      finalChannelHandle,
      input.subjectTitle,
      ...cleanLevelCodes,
      ...cleanTags,
      input.description,
    ]);

    const coverImageUrl = assertHttpsUrlOrNull(
      input.coverImageUrl,
      'Kapak görseli bağlantısı'
    );

    const payload: Record<string, unknown> = {
      publisherOrgId: null,
      isbn: null,
      title: cleanTitle,
      resourceType: input.resourceType,
      levelId: primaryLevelId,
      levelIds: cleanLevelIds,
      levelCodes: cleanLevelCodes,
      subjectId: input.subjectId?.trim() || null,
      subjectTitle: input.subjectTitle?.trim() || null,
      difficulty: null,
      coveredTopicIds: cleanCoveredTopics,
      topicQuestionCounts: {},
      videos: cleanVideos,
      digitalFileUrl: null,
      coverImageUrl,
      verificationStatus,
      isDefault: Boolean(input.isDefault),
      isActive: input.isActive !== false,
      channelName: cleanChannelName,
      channelHandle: finalChannelHandle,
      channelId: finalChannelId,
      playlistId: extractedPlaylistId,
      url: safeUrl,
      videoCount: computedVideoCount,
      totalDurationMinutes: computedDurationMinutes,
      tags: cleanTags,
      description: input.description?.trim() || null,
      searchTokens,
      orderIndex:
        typeof input.orderIndex === 'number' && Number.isFinite(input.orderIndex)
          ? Math.max(0, Math.round(input.orderIndex))
          : 0,
    };

    let targetId = input.id?.trim() ?? '';
    if (targetId) {
      await firestoreService.update(
        'resources_catalog',
        targetId,
        payload as Partial<ResourceCatalogDoc>,
        { audit: true }
      );
    } else {
      targetId = await firestoreService.create(
        'resources_catalog',
        payload as Omit<ResourceCatalogDoc, 'id' | 'createdAt' | 'updatedAt' | 'isDeleted'>,
        { audit: true }
      );
    }

    const saved = await firestoreService.getById('resources_catalog', targetId);
    if (!saved) {
      throw new AppError(
        'NOT_FOUND',
        'Kaydedilen YouTube kaynağı doğrulanamadı.'
      );
    }
    invalidateDynamicCatalogCache('youtube:');
    return saved;
  }

  async setVerificationStatus(
    id: string,
    status: 'verified' | 'rejected'
  ): Promise<ResourceCatalogDoc> {
    const existing = await firestoreService.getById('resources_catalog', id);
    if (!existing) {
      throw new AppError('NOT_FOUND', `Kaynak bulunamadı: ${id}`);
    }

    await firestoreService.update(
      'resources_catalog',
      id,
      { verificationStatus: status },
      { audit: true }
    );

    const updated = await firestoreService.getById('resources_catalog', id);
    if (!updated) {
      throw new AppError(
        'NOT_FOUND',
        'Güncellenen kaynak katalogda doğrulanamadı.'
      );
    }
    invalidateDynamicCatalogCache('youtube:');
    return updated;
  }

  async setActiveStatus(
    id: string,
    isActive: boolean
  ): Promise<ResourceCatalogDoc> {
    const existing = await firestoreService.getById('resources_catalog', id);
    if (!existing) {
      throw new AppError('NOT_FOUND', `Kaynak bulunamadı: ${id}`);
    }
    await firestoreService.update(
      'resources_catalog',
      id,
      { isActive },
      { audit: true }
    );
    const updated = await firestoreService.getById('resources_catalog', id);
    if (!updated) {
      throw new AppError(
        'NOT_FOUND',
        'Güncellenen kaynak katalogda doğrulanamadı.'
      );
    }
    invalidateDynamicCatalogCache('youtube:');
    return updated;
  }

  async softDeleteResource(id: string): Promise<void> {
    await firestoreService.softDelete('resources_catalog', id, { audit: true });
    invalidateDynamicCatalogCache('youtube:');
  }

  async restoreResource(id: string): Promise<void> {
    await firestoreService.restore('resources_catalog', id, { audit: true });
    invalidateDynamicCatalogCache('youtube:');
  }

  async listActivePublishers(limit = 100): Promise<OrganizationDoc[]> {
    try {
      const res = await firestoreService.getPaginated('organizations', {
        where: [{ field: 'orgType', op: '==', value: ORG_TYPES.PUBLISHER }],
        orderBy: [{ field: 'name', direction: 'asc' }],
        limit,
      });
      return res.items;
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated('organizations', {
          where: [{ field: 'orgType', op: '==', value: ORG_TYPES.PUBLISHER }],
          limit,
        });
        return [...fallback.items].sort((a, b) =>
          a.name.localeCompare(b.name, 'tr')
        );
      }
      throw error;
    }
  }
}

export const resourcesCatalogService = new ResourcesCatalogService();
