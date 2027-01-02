// FILE: src/lib/services/program-guided-resources.service.ts
import {
  collection,
  getDocs,
  limit as firestoreLimit,
  query,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import { RESOURCE_TYPES } from '@/lib/types/constants';
import type { ProviderLinkPermissions } from '@/lib/types/domains/identity';
import type { CatalogVideoItem, ResourceCatalogDoc } from '@/lib/types/domains/library';
import { slugifyTurkishKey } from '@/lib/utils/catalog-key-utils';
import {
  buildTurkishSearchTokens,
  extractYoutubeChannelIdentity,
  extractYoutubePlaylistId,
  sanitizeSafeHttpUrl,
} from '@/lib/utils/legacy-youtube-tercih-normalizer';
import {
  invalidateDynamicCatalogCache,
  listDynamicYoutubeResources,
} from './dynamic-catalog.service';
import { AppError, errorService } from './error.service';
import { firestoreService } from './firestore.service';
import { callFetchYoutubePlaylist } from './functions-client.service';
import {
  assignCatalogBookToStudent,
  assignCustomBookToStudent,
  listActiveCatalogResources,
} from './student-books.service';
import type { StudentActiveBookOption } from './weekly-program.service';

export interface GuidedYoutubeVideoItem {
  id: string;
  position: number;
  title: string;
  videoUrl: string;
  durationMinutes: number;
  durationSeconds: number;
}

export interface GuidedYoutubeCatalogEntry {
  id: string;
  resourceType: 'youtube_channel' | 'youtube_playlist';
  title: string;
  channelName: string;
  channelHandle: string | null;
  channelId: string | null;
  playlistId: string | null;
  url: string;
  levelIds: string[];
  levelCodes: string[];
  subjectId: string | null;
  subjectTitle: string | null;
  videoCount: number | null;
  totalDurationMinutes: number | null;
  videos: GuidedYoutubeVideoItem[];
  verificationStatus: 'pending' | 'verified' | 'rejected';
  isOwnPending: boolean;
  parentChannelVerified: boolean;
}

export interface GroupedYoutubeChannel {
  key: string;
  channelName: string;
  channelId: string | null;
  channelHandle: string | null;
  channelEntry: GuidedYoutubeCatalogEntry | null;
  playlists: GuidedYoutubeCatalogEntry[];
  isOwnPending: boolean;
  isVerified: boolean;
}

export interface SubmitCommunityYoutubeInput {
  actorUid: string;
  resourceType: 'youtube_channel' | 'youtube_playlist';
  urlOrId: string;
  customTitle?: string | null;
  customChannelName?: string | null;
  levelId?: string | null;
  levelCode?: string | null;
  subjectId?: string | null;
  subjectTitle?: string | null;
  existingVerifiedChannels?: readonly GuidedYoutubeCatalogEntry[];
}

export interface QuickAddStudentBookInput {
  studentId: string;
  actorUid: string;
  orgId: string | null;
  assignedByProviderId: string | null;
  catalogBook?: ResourceCatalogDoc | null;
  customTitle?: string | null;
  publisher?: string | null;
  subjectId?: string | null;
  subjectTitle?: string | null;
}

const strOrNull = (v: unknown): string | null =>
  typeof v === 'string' && v.trim().length > 0 ? v.trim() : null;

const strArray = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];

function normalizeCatalogVideos(rawVideos: unknown): GuidedYoutubeVideoItem[] {
  if (!Array.isArray(rawVideos)) return [];
  const out: GuidedYoutubeVideoItem[] = [];
  rawVideos.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const rec = raw as Record<string, unknown>;
    const title = strOrNull(rec['title']);
    if (!title) return;
    const id = strOrNull(rec['id']) ?? strOrNull(rec['videoId']) ?? `vid_${idx + 1}`;
    const rawSec =
      typeof rec['durationSeconds'] === 'number' && Number.isFinite(rec['durationSeconds'])
        ? Math.max(0, Math.round(rec['durationSeconds']))
        : 0;
    const rawMin =
      typeof rec['durationMinutes'] === 'number' && Number.isFinite(rec['durationMinutes'])
        ? Math.max(1, Math.round(rec['durationMinutes']))
        : rawSec > 0
          ? Math.max(1, Math.round(rawSec / 60))
          : 25;
    const videoUrl =
      sanitizeSafeHttpUrl(strOrNull(rec['videoUrl']) ?? strOrNull(rec['url'])) ??
      `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
    const position =
      typeof rec['sortOrder'] === 'number' && Number.isFinite(rec['sortOrder'])
        ? Math.max(1, Math.round(rec['sortOrder']))
        : idx + 1;
    out.push({
      id,
      position,
      title,
      videoUrl,
      durationMinutes: rawMin,
      durationSeconds: rawSec > 0 ? rawSec : rawMin * 60,
    });
  });
  return out.sort((a, b) => a.position - b.position);
}

function mapRawDocToEntry(
  raw: Record<string, unknown>,
  actorUid: string | null
): GuidedYoutubeCatalogEntry | null {
  const rawType = strOrNull(raw['resourceType']);
  if (rawType !== 'youtube_channel' && rawType !== 'youtube_playlist') return null;
  if (raw['isDeleted'] === true || raw['isActive'] === false) return null;

  const id = strOrNull(raw['id']);
  const title = strOrNull(raw['title']);
  if (!id || !title) return null;

  const verificationRaw = strOrNull(raw['verificationStatus']) ?? 'verified';
  const verificationStatus: 'pending' | 'verified' | 'rejected' =
    verificationRaw === 'pending' || verificationRaw === 'rejected'
      ? verificationRaw
      : 'verified';
  const submittedByUid = strOrNull(raw['submittedByUid']);
  const isOwnPending =
    verificationStatus === 'pending' && Boolean(actorUid && submittedByUid === actorUid);
  if (verificationStatus !== 'verified' && !isOwnPending) return null;

  const videos = normalizeCatalogVideos(raw['videos']);
  const levelIds = strArray(raw['levelIds']);
  const primaryLevelId = strOrNull(raw['levelId']);
  if (primaryLevelId && !levelIds.includes(primaryLevelId)) {
    levelIds.unshift(primaryLevelId);
  }
  const levelCodes = strArray(raw['levelCodes']).map((c) => c.toUpperCase());
  const rawCount =
    typeof raw['videoCount'] === 'number' && Number.isFinite(raw['videoCount'])
      ? Math.max(0, Math.round(raw['videoCount']))
      : videos.length > 0
        ? videos.length
        : null;
  const rawTotalMin =
    typeof raw['totalDurationMinutes'] === 'number' && Number.isFinite(raw['totalDurationMinutes'])
      ? Math.max(0, Math.round(raw['totalDurationMinutes']))
      : videos.length > 0
        ? videos.reduce((acc, v) => acc + v.durationMinutes, 0)
        : null;

  const url =
    sanitizeSafeHttpUrl(strOrNull(raw['url'])) ??
    (rawType === 'youtube_playlist' && strOrNull(raw['playlistId'])
      ? `https://www.youtube.com/playlist?list=${strOrNull(raw['playlistId'])}`
      : 'https://www.youtube.com');

  return {
    id,
    resourceType: rawType,
    title,
    channelName: strOrNull(raw['channelName']) ?? title,
    channelHandle: strOrNull(raw['channelHandle']),
    channelId: strOrNull(raw['channelId']),
    playlistId: strOrNull(raw['playlistId']),
    url,
    levelIds,
    levelCodes,
    subjectId: strOrNull(raw['subjectId']),
    subjectTitle: strOrNull(raw['subjectTitle']),
    videoCount: rawCount,
    totalDurationMinutes: rawTotalMin,
    videos,
    verificationStatus,
    isOwnPending,
    parentChannelVerified: raw['parentChannelVerified'] === true,
  };
}

function matchesSubjectOrLevel(
  entry: GuidedYoutubeCatalogEntry,
  filters: { subjectId?: string | null; subjectTitle?: string | null; levelId?: string | null; levelCode?: string | null }
): boolean {
  const subId = filters.subjectId?.trim() ?? '';
  const subSlug = subId ? slugifyTurkishKey(subId) : '';
  const subTitleSlug = filters.subjectTitle?.trim() ? slugifyTurkishKey(filters.subjectTitle) : '';
  if (subId) {
    const entrySubSlug = entry.subjectId ? slugifyTurkishKey(entry.subjectId) : '';
    const entryTitleSlug = entry.subjectTitle ? slugifyTurkishKey(entry.subjectTitle) : '';
    const matchesSub =
      !entry.subjectId ||
      entry.subjectId === subId ||
      (subSlug.length > 0 && entrySubSlug === subSlug) ||
      (subTitleSlug.length > 0 && entryTitleSlug === subTitleSlug) ||
      (subTitleSlug.length > 0 && entrySubSlug === subTitleSlug);
    if (!matchesSub) return false;
  }

  const lvlId = filters.levelId?.trim() ?? '';
  const lvlCode = filters.levelCode?.trim().toUpperCase() ?? '';
  if (lvlId || lvlCode) {
    const hasLevelMeta = entry.levelIds.length > 0 || entry.levelCodes.length > 0;
    if (hasLevelMeta) {
      const matched =
        (lvlId.length > 0 && entry.levelIds.includes(lvlId)) ||
        (lvlCode.length > 0 && entry.levelCodes.includes(lvlCode));
      if (!matched) return false;
    }
  }
  return true;
}

/** Onaylı YouTube kanal/playlist kayıtlarını + kullanıcının kendi beklemedeki önerilerini birleştirir. */
export async function listYoutubeChannelsAndPlaylistsForUser(params: {
  actorUid: string | null;
  subjectId?: string | null;
  subjectTitle?: string | null;
  levelId?: string | null;
  levelCode?: string | null;
  bypassCache?: boolean;
}): Promise<GuidedYoutubeCatalogEntry[]> {
  const byId = new Map<string, GuidedYoutubeCatalogEntry>();

  try {
    const verifiedList = await listDynamicYoutubeResources({
      resourceType: 'all',
      limit: 250,
      bypassCache: params.bypassCache,
    });
    for (const item of verifiedList) {
      const mapped = mapRawDocToEntry(item as unknown as Record<string, unknown>, params.actorUid);
      if (mapped) byId.set(mapped.id, mapped);
    }
  } catch (err) {
    await errorService.capture(err, {
      userId: params.actorUid,
      collection: 'resources_catalog',
      operation: 'listVerifiedYoutubeResources',
    });
  }

  if (params.actorUid) {
    try {
      const ownSnap = await getDocs(
        query(
          collection(db, 'resources_catalog'),
          where('submittedByUid', '==', params.actorUid),
          firestoreLimit(40)
        )
      );
      for (const docSnap of ownSnap.docs) {
        const mapped = mapRawDocToEntry(
          { ...docSnap.data(), id: docSnap.id },
          params.actorUid
        );
        if (mapped) byId.set(mapped.id, mapped);
      }
    } catch {
      // Kendi bekleyen kayıtları okunamazsa onaylı liste güvenle sunulur.
    }
  }

  const all = Array.from(byId.values()).filter((entry) =>
    matchesSubjectOrLevel(entry, {
      subjectId: params.subjectId,
      subjectTitle: params.subjectTitle,
      levelId: params.levelId,
      levelCode: params.levelCode,
    })
  );

  return all.sort((a, b) => {
    if (a.isOwnPending !== b.isOwnPending) return a.isOwnPending ? -1 : 1;
    return a.channelName.localeCompare(b.channelName, 'tr');
  });
}

/** Düz YouTube katalog listesini Kanal → Oynatma Listeleri hiyerarşisinde gruplar. */
export function groupYoutubeCatalogByChannel(
  entries: readonly GuidedYoutubeCatalogEntry[]
): GroupedYoutubeChannel[] {
  const byKey = new Map<string, GroupedYoutubeChannel>();

  const resolveChannelKey = (e: GuidedYoutubeCatalogEntry): string => {
    if (e.channelId) return `cid:${e.channelId}`;
    if (e.channelHandle) return `handle:${e.channelHandle.toLowerCase()}`;
    return `name:${slugifyTurkishKey(e.channelName || e.title)}`;
  };

  for (const entry of entries) {
    if (entry.resourceType !== 'youtube_channel') continue;
    const key = resolveChannelKey(entry);
    byKey.set(key, {
      key,
      channelName: entry.channelName,
      channelId: entry.channelId,
      channelHandle: entry.channelHandle,
      channelEntry: entry,
      playlists: [],
      isOwnPending: entry.isOwnPending,
      isVerified: entry.verificationStatus === 'verified',
    });
  }

  for (const entry of entries) {
    if (entry.resourceType !== 'youtube_playlist') continue;
    const key = resolveChannelKey(entry);
    let grp = byKey.get(key);
    if (!grp) {
      const byNameKey = `name:${slugifyTurkishKey(entry.channelName)}`;
      const matchedByName = Array.from(byKey.values()).find(
        (g) => `name:${slugifyTurkishKey(g.channelName)}` === byNameKey
      );
      if (matchedByName) {
        grp = matchedByName;
      } else {
        grp = {
          key,
          channelName: entry.channelName,
          channelId: entry.channelId,
          channelHandle: entry.channelHandle,
          channelEntry: null,
          playlists: [],
          isOwnPending: entry.isOwnPending,
          isVerified: entry.verificationStatus === 'verified',
        };
        byKey.set(key, grp);
      }
    }
    grp.playlists.push(entry);
  }

  return Array.from(byKey.values())
    .map((grp) => ({
      ...grp,
      playlists: [...grp.playlists].sort((a, b) => a.title.localeCompare(b.title, 'tr')),
    }))
    .sort((a, b) => {
      if (a.playlists.length > 0 !== b.playlists.length > 0) {
        return a.playlists.length > 0 ? -1 : 1;
      }
      return a.channelName.localeCompare(b.channelName, 'tr');
    });
}

/** Oynatma listesindeki videoları önbellekten veya ihtiyaç halinde YouTube API üzerinden getirir. */
export async function resolvePlaylistVideos(
  entry: GuidedYoutubeCatalogEntry
): Promise<GuidedYoutubeVideoItem[]> {
  if (entry.videos.length > 0) return entry.videos;
  const target = entry.playlistId ?? entry.url;
  if (!target) return [];
  const res = await callFetchYoutubePlaylist({ playlistUrlOrId: target, maxVideos: 80 });
  return res.videos.map((v, idx) => ({
    id: v.videoId,
    position: v.position || idx + 1,
    title: v.title,
    videoUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(v.videoId)}`,
    durationMinutes: Math.max(1, Math.round(v.durationMinutes || v.durationSeconds / 60 || 20)),
    durationSeconds: Math.max(60, Math.round(v.durationSeconds || v.durationMinutes * 60 || 1200)),
  }));
}

/**
 * Öğrenci veya koç tarafından yeni YouTube oynatma listesi ya da kanal önerir.
 * Kayıt `verificationStatus: 'pending'` ve `submittedByUid` ile eklenir; ekleyen kişi anında kullanabilir.
 */
export async function submitCommunityYoutubeResource(
  input: SubmitCommunityYoutubeInput
): Promise<GuidedYoutubeCatalogEntry> {
  const actorUid = input.actorUid.trim();
  if (!actorUid) {
    throw new AppError('UNAUTHENTICATED', 'YouTube kaynağı önermek için oturum açmalısınız.');
  }

  const rawUrl = input.urlOrId.trim();
  if (!rawUrl) {
    throw new AppError('VALIDATION_ERROR', 'Geçerli bir YouTube bağlantısı veya playlist ID girin.');
  }

  let title = input.customTitle?.trim() ?? '';
  let channelName = input.customChannelName?.trim() ?? '';
  let channelHandle: string | null = null;
  let channelId: string | null = null;
  let playlistId: string | null = null;
  let safeUrl = sanitizeSafeHttpUrl(rawUrl);
  let coverImageUrl: string | null = null;
  let videos: CatalogVideoItem[] = [];
  let totalDurationMinutes: number | null = null;

  if (input.resourceType === 'youtube_playlist') {
    const extracted = extractYoutubePlaylistId(rawUrl);
    if (!extracted) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Geçerli bir YouTube oynatma listesi (playlist) bağlantısı veya list= ID girin.'
      );
    }
    playlistId = extracted;
    const fetched = await callFetchYoutubePlaylist({ playlistUrlOrId: extracted, maxVideos: 80 });
    title = title || fetched.title || `YouTube Oynatma Listesi (${extracted.slice(0, 8)})`;
    channelName = channelName || fetched.channelTitle || 'YouTube Kanalı';
    safeUrl = sanitizeSafeHttpUrl(fetched.playlistUrl) ?? `https://www.youtube.com/playlist?list=${extracted}`;
    totalDurationMinutes = Math.max(0, Math.round(fetched.totalDurationMinutes));
    videos = fetched.videos.slice(0, 200).map((v, idx) => ({
      id: v.videoId,
      title: v.title,
      videoUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(v.videoId)}`,
      durationSeconds: Math.max(60, Math.round(v.durationSeconds || v.durationMinutes * 60 || 1200)),
      sortOrder: v.position || idx + 1,
    }));
    const firstThumb = fetched.videos[0]?.thumbnailUrl ?? null;
    coverImageUrl = sanitizeSafeHttpUrl(firstThumb);
  } else {
    const identity = extractYoutubeChannelIdentity(rawUrl);
    safeUrl = sanitizeSafeHttpUrl(rawUrl) ?? identity.canonicalUrl;
    if (!safeUrl) {
      throw new AppError('VALIDATION_ERROR', 'Geçerli bir YouTube kanal bağlantısı (https://...) girin.');
    }
    channelHandle = identity.channelHandle;
    channelId = identity.channelId;
    channelName = channelName || title || channelHandle || 'YouTube Kanalı';
    title = title || channelName;
  }

  const normalizedChName = slugifyTurkishKey(channelName);
  const parentChannelVerified = (input.existingVerifiedChannels ?? []).some(
    (ch) =>
      ch.verificationStatus === 'verified' &&
      ((channelId && ch.channelId === channelId) ||
        (channelHandle && ch.channelHandle?.toLowerCase() === channelHandle.toLowerCase()) ||
        (normalizedChName.length > 0 && slugifyTurkishKey(ch.channelName) === normalizedChName))
  );

  const levelIds = input.levelId?.trim() ? [input.levelId.trim()] : [];
  const levelCodes = input.levelCode?.trim() ? [input.levelCode.trim().toUpperCase()] : [];
  const cleanSubjectId = input.subjectId?.trim() || null;
  const cleanSubjectTitle = input.subjectTitle?.trim() || null;
  const searchTokens = buildTurkishSearchTokens([
    title,
    channelName,
    channelHandle,
    cleanSubjectTitle,
    ...levelCodes,
  ]);

  const docPayload: Record<string, unknown> = {
    publisherOrgId: null,
    isbn: null,
    title: title.slice(0, 240),
    resourceType:
      input.resourceType === 'youtube_playlist'
        ? RESOURCE_TYPES.YOUTUBE_PLAYLIST
        : RESOURCE_TYPES.YOUTUBE_CHANNEL,
    levelId: levelIds[0] ?? null,
    levelIds,
    levelCodes,
    subjectId: cleanSubjectId,
    subjectTitle: cleanSubjectTitle,
    difficulty: null,
    coveredTopicIds: [],
    topicQuestionCounts: {},
    videos,
    digitalFileUrl: null,
    coverImageUrl,
    verificationStatus: 'pending',
    isDefault: false,
    isActive: true,
    channelName,
    channelHandle,
    channelId,
    playlistId,
    url: safeUrl,
    videoCount: videos.length > 0 ? videos.length : null,
    totalDurationMinutes,
    tags: [],
    description: null,
    searchTokens,
    orderIndex: 500,
    submittedByUid: actorUid,
    parentChannelVerified,
  };

  const createdId = await firestoreService.create(
    'resources_catalog',
    docPayload as Omit<ResourceCatalogDoc, 'id' | 'createdAt' | 'updatedAt' | 'isDeleted'>,
    { audit: true }
  );
  invalidateDynamicCatalogCache('youtube:');

  return {
    id: createdId,
    resourceType: input.resourceType,
    title: title.slice(0, 240),
    channelName,
    channelHandle,
    channelId,
    playlistId,
    url: safeUrl,
    levelIds,
    levelCodes,
    subjectId: cleanSubjectId,
    subjectTitle: cleanSubjectTitle,
    videoCount: videos.length > 0 ? videos.length : null,
    totalDurationMinutes,
    videos: normalizeCatalogVideos(videos),
    verificationStatus: 'pending',
    isOwnPending: true,
    parentChannelVerified,
  };
}

/** Öğrencinin görev ekleme akışında hızlıca katalog veya özel kitap ekleyebilmesi için kitap araması. */
export async function searchQuickAddCatalogBooks(
  subjectId?: string | null,
  queryText?: string | null
): Promise<ResourceCatalogDoc[]> {
  const all = await listActiveCatalogResources({ limit: 80 });
  const q = queryText?.trim().toLocaleLowerCase('tr-TR') ?? '';
  const sub = subjectId?.trim() ?? '';
  return all
    .filter((res) => {
      if (
        res.resourceType === RESOURCE_TYPES.YOUTUBE_CHANNEL ||
        res.resourceType === RESOURCE_TYPES.YOUTUBE_PLAYLIST ||
        res.resourceType === RESOURCE_TYPES.VIDEO_PLAYLIST
      ) {
        return false;
      }
      if (sub && res.subjectId && res.subjectId !== sub) return false;
      if (q && !res.title.toLocaleLowerCase('tr-TR').includes(q)) return false;
      return true;
    })
    .slice(0, 12);
}

/** Satır içi "Hızlı Kitap Ekle" aksiyonunu gerçekleştirir ve anında seçilebilir kitap seçeneği döndürür. */
export async function quickAddStudentBookForProgram(
  input: QuickAddStudentBookInput
): Promise<StudentActiveBookOption> {
  if (input.catalogBook) {
    const saved = await assignCatalogBookToStudent({
      studentId: input.studentId,
      orgId: input.orgId,
      assignedByProviderId: input.assignedByProviderId,
      actorId: input.actorUid,
      resource: input.catalogBook,
    });
    return {
      id: saved.id,
      title: input.catalogBook.title,
      subjectId: input.catalogBook.subjectId ?? input.subjectId ?? null,
      subjectTitle: input.catalogBook.subjectTitle ?? input.subjectTitle ?? null,
      publisher: null,
      progressPercent: Math.round(saved.completionPercentage ?? 0),
    };
  }

  const cleanTitle = input.customTitle?.trim() ?? '';
  if (!cleanTitle) {
    throw new AppError('VALIDATION_ERROR', 'Kitap adı boş olamaz.');
  }
  const combinedTitle = input.publisher?.trim()
    ? `${input.publisher.trim()} — ${cleanTitle}`
    : cleanTitle;
  const saved = await assignCustomBookToStudent({
    studentId: input.studentId,
    orgId: input.orgId,
    assignedByProviderId: input.assignedByProviderId,
    actorId: input.actorUid,
    customTitle: combinedTitle,
  });

  return {
    id: saved.id,
    title: combinedTitle,
    subjectId: input.subjectId ?? null,
    subjectTitle: input.subjectTitle ?? null,
    publisher: input.publisher?.trim() || null,
    progressPercent: 0,
  };
}

/** Aktif koçun öğrenci bazlı kendi görev ekleme iznini `student_provider_links.permissions` içinde günceller. */
export async function updateCoachStudentSelfProgramPermission(params: {
  linkId: string;
  currentPermissions: ProviderLinkPermissions | null | undefined;
  allowStudentSelfProgramTasks: boolean;
  orgId?: string | null;
}): Promise<ProviderLinkPermissions> {
  const nextPermissions: ProviderLinkPermissions = {
    ...(params.currentPermissions ?? {}),
    allowStudentSelfProgramTasks: params.allowStudentSelfProgramTasks,
  };
  await firestoreService.update(
    'student_provider_links',
    params.linkId,
    { permissions: nextPermissions },
    { audit: true, orgId: params.orgId ?? null }
  );
  return nextPermissions;
}
