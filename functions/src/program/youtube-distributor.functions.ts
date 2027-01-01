// FILE: functions/src/program/youtube-distributor.functions.ts
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { recordAiUsageLog } from '../ai/ai-quota.service.js';
import { callGeminiStructured } from '../ai/gemini-client.js';
import { resolveServerAiPromptConfig } from '../ai/prompt-registry.service.js';
import { isSuperAdminActor } from '../auth/staff-permissions.js';
import { GEMINI_SECRETS, getServerSecret } from '../config/server-secrets.js';
import { db, FieldValue } from '../infra/firebase-admin.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';
import {
  AUDIT_LOGS_COLLECTION, clampInt, cleanTextField, isPlainRecord, resolveActorProgramAccess,
  resolveServerRollingWindow, stripUndefinedDeepServer, USERS_COLLECTION,
} from './weekly-program-server-helpers.js';
import {
  DEFAULT_FALLBACK_VIDEO_MINUTES, distributeYoutubeVideosAcrossDays, extractValidatedYoutubePlaylistId,
  MAX_FETCHED_PLAYLIST_VIDEOS, parseIso8601YoutubeDurationToSeconds,
  type DistributedYoutubeBlockPlan, type YoutubeDistributionMode, type YoutubePlaylistVideoItem,
} from './youtube-distributor-engine.js';

const CALLABLE_OPTIONS = { region: 'europe-west1' as const, timeoutSeconds: 60, memory: '256MiB' as const, maxInstances: 20 } as const;
const YOUTUBE_CACHE_COLLECTION = 'youtube_playlist_cache' as const;
const PLAYLIST_CACHE_TTL_MS = 60 * 60 * 1000;
const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const GEMINI_TIMEOUT_MS = 18_000;
const YOUTUBE_FETCH_TIMEOUT_MS = 15_000;
const SKIPPED_VIDEO_TITLES = new Set(['private video', 'deleted video']);

type YoutubeApiPlaylistResponse = { items?: Array<{ snippet?: { title?: string; channelTitle?: string } }> };
type YoutubeApiVideosResponse = { items?: Array<{ id?: string; contentDetails?: { duration?: string } }> };
type YoutubeApiPlaylistItemsResponse = {
  nextPageToken?: string;
  items?: Array<{
    snippet?: { title?: string; resourceId?: { videoId?: string }; thumbnails?: { medium?: { url?: string }; default?: { url?: string } } };
    contentDetails?: { videoId?: string };
  }>;
};

async function fetchJsonWithTimeout<T>(url: string, init: RequestInit, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function assertNotParentRole(auth: CallableRequest<unknown>['auth']): Promise<string> {
  if (!auth?.uid) throw new HttpsError('unauthenticated', 'AUTH_REQUIRED');
  const claims = (auth.token ?? {}) as Record<string, unknown>;
  if (await isSuperAdminActor(db, auth.uid, claims)) return auth.uid;
  if (claims.roleId === 'parent' || claims.role === 'parent') {
    throw new HttpsError('permission-denied', 'PARENT_YOUTUBE_FETCH_FORBIDDEN');
  }
  const u = (await db.collection(USERS_COLLECTION).doc(auth.uid).get()).data();
  const primaryRole = typeof u?.primaryRoleId === 'string' ? u.primaryRoleId : (typeof u?.roleId === 'string' ? u.roleId : null);
  if (primaryRole === 'parent') throw new HttpsError('permission-denied', 'PARENT_YOUTUBE_FETCH_FORBIDDEN');
  return auth.uid;
}

function sanitizeCachedVideos(raw: unknown): YoutubePlaylistVideoItem[] {
  if (!Array.isArray(raw)) return [];
  const out: YoutubePlaylistVideoItem[] = [];
  for (const item of raw) {
    if (!isPlainRecord(item)) continue;
    const videoId = cleanTextField(item.videoId, 32);
    const title = cleanTextField(item.title, 180);
    const url = cleanTextField(item.url, 300);
    if (!videoId || !title || !url) continue;
    const durationSeconds = clampInt(item.durationSeconds, 0, 86400, DEFAULT_FALLBACK_VIDEO_MINUTES * 60);
    const durationMinutes = clampInt(item.durationMinutes, 1, 1440, Math.max(1, Math.round(durationSeconds / 60)));
    const position = clampInt(item.position, 1, MAX_FETCHED_PLAYLIST_VIDEOS, out.length + 1);
    out.push({ videoId, position, title, durationSeconds, durationMinutes, url, thumbnailUrl: cleanTextField(item.thumbnailUrl, 400) });
  }
  return out.sort((a, b) => a.position - b.position);
}

/** 1) YouTube oynatma listesini 1 saatlik Firestore önbelleğiyle sunucudan çeker. */
export const fetchYoutubePlaylist = onCall(CALLABLE_OPTIONS, async (request: CallableRequest<unknown>) => {
  await assertNotParentRole(request.auth);
  const data = request.data;
  if (!isPlainRecord(data)) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');

  const playlistId = extractValidatedYoutubePlaylistId(data.playlistUrlOrId);
  if (!playlistId) throw new HttpsError('invalid-argument', 'INVALID_YOUTUBE_PLAYLIST_URL');

  const maxVideos = clampInt(data.maxVideos, 1, MAX_FETCHED_PLAYLIST_VIDEOS, 60);
  const forceRefresh = data.forceRefresh === true;
  const playlistUrl = `https://www.youtube.com/playlist?list=${playlistId}`;
  const cacheRef = db.collection(YOUTUBE_CACHE_COLLECTION).doc(playlistId);
  const nowMs = Date.now();

  if (!forceRefresh) {
    const cacheSnap = await cacheRef.get();
    if (cacheSnap.exists) {
      const c = cacheSnap.data();
      const cachedAtMs = typeof c?.cachedAtMs === 'number' ? c.cachedAtMs : 0;
      const cachedVideos = sanitizeCachedVideos(c?.videos);
      const cachedComplete = c?.isComplete === true || cachedVideos.length >= maxVideos;
      if (cachedAtMs + PLAYLIST_CACHE_TTL_MS > nowMs && cachedVideos.length > 0 && cachedComplete) {
        const sliced = cachedVideos.slice(0, maxVideos);
        return {
          playlistId, playlistUrl,
          title: cleanTextField(c?.title, 180) ?? playlistId,
          channelTitle: cleanTextField(c?.channelTitle, 140) ?? '',
          totalVideoCount: sliced.length,
          totalDurationMinutes: sliced.reduce((sum, v) => sum + v.durationMinutes, 0),
          videos: sliced, cached: true, fetchedAtMs: cachedAtMs,
        };
      }
    }
  }

  const apiKey = (process.env.YOUTUBE_API_KEY ?? '').trim();
  if (!apiKey) throw new HttpsError('failed-precondition', 'YOUTUBE_API_KEY_MISSING');

  let metaRes: YoutubeApiPlaylistResponse;
  try {
    const q = new URLSearchParams({ part: 'snippet', id: playlistId, key: apiKey });
    metaRes = await fetchJsonWithTimeout<YoutubeApiPlaylistResponse>(`${YOUTUBE_API_BASE}/playlists?${q}`, { method: 'GET' }, YOUTUBE_FETCH_TIMEOUT_MS);
  } catch {
    throw new HttpsError('unavailable', 'YOUTUBE_UPSTREAM_UNAVAILABLE');
  }

  const metaItem = metaRes.items?.[0]?.snippet;
  if (!metaItem) throw new HttpsError('not-found', 'PLAYLIST_NOT_FOUND');
  const title = cleanTextField(metaItem.title, 180) ?? playlistId;
  const channelTitle = cleanTextField(metaItem.channelTitle, 140) ?? '';

  const collected: Array<{ videoId: string; title: string; thumbnailUrl: string | null }> = [];
  let pageToken: string | undefined;
  let pagesFetched = 0;
  let isComplete = true;

  while (collected.length < maxVideos && pagesFetched < 2) {
    pagesFetched += 1;
    const q = new URLSearchParams({ part: 'snippet,contentDetails', maxResults: String(Math.min(50, maxVideos - collected.length)), playlistId, key: apiKey });
    if (pageToken) q.set('pageToken', pageToken);

    let itemsRes: YoutubeApiPlaylistItemsResponse;
    try {
      itemsRes = await fetchJsonWithTimeout<YoutubeApiPlaylistItemsResponse>(`${YOUTUBE_API_BASE}/playlistItems?${q}`, { method: 'GET' }, YOUTUBE_FETCH_TIMEOUT_MS);
    } catch {
      throw new HttpsError('unavailable', 'YOUTUBE_UPSTREAM_UNAVAILABLE');
    }

    for (const row of itemsRes.items ?? []) {
      const videoId = cleanTextField(row.contentDetails?.videoId ?? row.snippet?.resourceId?.videoId, 32);
      const rawTitle = cleanTextField(row.snippet?.title, 180);
      if (!videoId || !rawTitle || SKIPPED_VIDEO_TITLES.has(rawTitle.toLowerCase())) continue;
      const thumbnailUrl = cleanTextField(row.snippet?.thumbnails?.medium?.url ?? row.snippet?.thumbnails?.default?.url, 400);
      collected.push({ videoId, title: rawTitle, thumbnailUrl });
      if (collected.length >= maxVideos) break;
    }

    pageToken = itemsRes.nextPageToken;
    if (!pageToken) break;
    if (collected.length >= maxVideos || pagesFetched >= 2) isComplete = false;
  }

  const durationMap = new Map<string, number>();
  for (let i = 0; i < collected.length; i += 50) {
    const batchIds = collected.slice(i, i + 50).map((c) => c.videoId);
    if (batchIds.length === 0) continue;
    const q = new URLSearchParams({ part: 'contentDetails', id: batchIds.join(','), key: apiKey });
    try {
      const durRes = await fetchJsonWithTimeout<YoutubeApiVideosResponse>(`${YOUTUBE_API_BASE}/videos?${q}`, { method: 'GET' }, YOUTUBE_FETCH_TIMEOUT_MS);
      for (const v of durRes.items ?? []) {
        if (v.id) durationMap.set(v.id, parseIso8601YoutubeDurationToSeconds(v.contentDetails?.duration));
      }
    } catch {
      /* süre alınamayan paketlerde güvenli varsayılan dakika uygulanır */
    }
  }

  const videos: YoutubePlaylistVideoItem[] = collected.map((item, idx) => {
    const rawSec = durationMap.get(item.videoId) ?? 0;
    const durationSeconds = rawSec > 0 ? rawSec : DEFAULT_FALLBACK_VIDEO_MINUTES * 60;
    return {
      videoId: item.videoId, position: idx + 1, title: item.title, durationSeconds,
      durationMinutes: Math.max(1, Math.round(durationSeconds / 60)),
      url: `https://www.youtube.com/watch?v=${item.videoId}&list=${playlistId}`,
      thumbnailUrl: item.thumbnailUrl,
    };
  });

  const totalDurationMinutes = videos.reduce((sum, v) => sum + v.durationMinutes, 0);
  await cacheRef.set(stripUndefinedDeepServer({
    playlistId, title, channelTitle, totalVideoCount: videos.length, totalDurationMinutes,
    videos, isComplete, cachedAtMs: nowMs, updatedAt: FieldValue.serverTimestamp(), expiresAt: buildTtlTimestamp(1),
  }));

  return { playlistId, playlistUrl, title, channelTitle, totalVideoCount: videos.length, totalDurationMinutes, videos, cached: false, fetchedAtMs: nowMs };
});

async function tryEnrichBlocksWithGemini(params: {
  actorUid: string;
  playlistTitle: string;
  subjectTitle: string | null;
  blocks: readonly DistributedYoutubeBlockPlan[];
}): Promise<{ blocks: DistributedYoutubeBlockPlan[]; aiEnhanced: boolean }> {
  const apiKey = getServerSecret('GEMINI_API_KEY') ?? '';
  if (!apiKey || params.blocks.length === 0) return { blocks: [...params.blocks], aiEnhanced: false };

  const promptCfg = await resolveServerAiPromptConfig(
    db,
    'youtube_playlist_enricher'
  );
  const payloadForAi = params.blocks.map((b) => ({
    dayOfWeek: b.dayOfWeek, currentTitle: b.title, plannedMinutes: b.plannedMinutes, videoTitles: b.videoTitles.slice(0, 12),
  }));
  const userPrompt = [
    `Oynatma Listesi: ${params.playlistTitle}${params.subjectTitle ? ` | Ders: ${params.subjectTitle}` : ''}`,
    `Bloklar: ${JSON.stringify(payloadForAi)}`,
  ].join('\n');

  try {
    const aiRes = await callGeminiStructured({
      taskKind: 'fast_chat',
      modelOverride: promptCfg.primaryModel,
      fallbackModelOverride: promptCfg.fallbackModel,
      systemInstruction: promptCfg.systemPrompt,
      userPrompt,
      responseMimeType: 'application/json',
      temperature: promptCfg.temperature,
      maxOutputTokens: promptCfg.maxOutputTokens,
      timeoutMs: GEMINI_TIMEOUT_MS,
      actorUserId: params.actorUid,
      routeContext: 'functions/program/aiDistributeWeeklyTasks',
    });

    await recordAiUsageLog(db, {
      userId: params.actorUid,
      orgId: null,
      featureKey: 'youtube_playlist_enricher',
      modelUsed: aiRes.modelUsed,
      promptTokens: aiRes.tokenUsage.promptTokens,
      completionTokens: aiRes.tokenUsage.completionTokens,
      totalTokens: aiRes.tokenUsage.totalTokens,
      latencyMs: aiRes.latencyMs,
      status: 'success',
      providerMode: aiRes.providerMode,
      summaryText: `YouTube plan zenginleştirme (${params.blocks.length} gün)`,
    }).catch(() => undefined);

    const rawText = aiRes.text
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    if (!rawText) return { blocks: [...params.blocks], aiEnhanced: false };
    const parsed: unknown = JSON.parse(rawText);
    const itemsRaw = isPlainRecord(parsed) && Array.isArray(parsed.items) ? parsed.items : Array.isArray(parsed) ? parsed : [];
    const byDay = new Map<number, { suggestedTitle?: string; studyTip?: string }>();
    for (const row of itemsRaw) {
      if (!isPlainRecord(row) || typeof row.dayOfWeek !== 'number' || !Number.isInteger(row.dayOfWeek)) continue;
      byDay.set(row.dayOfWeek, { suggestedTitle: cleanTextField(row.suggestedTitle, 100) ?? undefined, studyTip: cleanTextField(row.studyTip, 180) ?? undefined });
    }
    if (byDay.size === 0) return { blocks: [...params.blocks], aiEnhanced: false };

    const enriched = params.blocks.map((blk) => {
      const sug = byDay.get(blk.dayOfWeek);
      if (!sug) return blk;
      const note = `${blk.coachNote}${sug.studyTip ? `\nİpucu: ${sug.studyTip}` : ''}`;
      return { ...blk, title: sug.suggestedTitle ?? blk.title, coachNote: note.length <= 600 ? note : `${note.slice(0, 597).trimEnd()}...` };
    });
    return { blocks: enriched, aiEnhanced: true };
  } catch {
    return { blocks: [...params.blocks], aiEnhanced: false };
  }
}

/** 2) Seçili YouTube videolarını sıra korumalı 3 modda haftanın günlerine dağıtır (+ opsiyonel Gemini ipucu). */
export const aiDistributeWeeklyTasks = onCall(
  { ...CALLABLE_OPTIONS, secrets: GEMINI_SECRETS },
  async (request: CallableRequest<unknown>) => {
  const data = request.data;
  if (!isPlainRecord(data)) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');

  const studentUid = cleanTextField(data.studentUid, 128);
  if (!studentUid) throw new HttpsError('invalid-argument', 'INVALID_STUDENT_UID');
  const access = await resolveActorProgramAccess(db, request.auth, studentUid);
  if (!access.canManagePlan) throw new HttpsError('permission-denied', 'WEEKLY_PROGRAM_PLAN_WRITE_DENIED');

  const week = resolveServerRollingWindow(data.weekStartIso);
  const mode: YoutubeDistributionMode = data.mode === 'by_duration' || data.mode === 'by_video_count' || data.mode === 'balanced_ai' ? data.mode : 'by_duration';
  const playlistId = extractValidatedYoutubePlaylistId(data.playlistId) ?? null;
  const playlistTitle = cleanTextField(data.playlistTitle, 180) ?? 'YouTube Oynatma Listesi';
  const subjectTitle = cleanTextField(data.subjectTitle, 120);

  if (!Array.isArray(data.videos) || data.videos.length === 0 || data.videos.length > MAX_FETCHED_PLAYLIST_VIDEOS) {
    throw new HttpsError('invalid-argument', 'INVALID_VIDEO_SELECTION');
  }

  const sanitizedVideos: YoutubePlaylistVideoItem[] = [];
  for (let i = 0; i < data.videos.length; i += 1) {
    const raw = data.videos[i];
    if (!isPlainRecord(raw)) continue;
    const videoId = cleanTextField(raw.videoId, 32);
    const title = cleanTextField(raw.title, 180);
    if (!videoId || !title) continue;
    const position = clampInt(raw.position, 1, 5000, i + 1);
    const durationMinutes = clampInt(raw.durationMinutes, 1, 480, DEFAULT_FALLBACK_VIDEO_MINUTES);
    const durationSeconds = clampInt(raw.durationSeconds, 60, 28800, durationMinutes * 60);
    const fallbackUrl = playlistId ? `https://www.youtube.com/watch?v=${videoId}&list=${playlistId}` : `https://www.youtube.com/watch?v=${videoId}`;
    const rawUrl = cleanTextField(raw.url, 300);
    const safeUrl = rawUrl && /^https:\/\/(?:www\.)?youtube\.com\/watch\?/.test(rawUrl) ? rawUrl : fallbackUrl;
    sanitizedVideos.push({ videoId, position, title, durationSeconds, durationMinutes, url: safeUrl, thumbnailUrl: null });
  }
  if (sanitizedVideos.length === 0) throw new HttpsError('invalid-argument', 'INVALID_VIDEO_SELECTION');

  const selectedDays = Array.isArray(data.selectedDays)
    ? Array.from(new Set(data.selectedDays.map((d) => Number(d)).filter((d) => Number.isInteger(d) && d >= 1 && d <= 7)))
    : [];
  if (selectedDays.length === 0) throw new HttpsError('invalid-argument', 'INVALID_SELECTED_DAYS');

  const existingDayLoadMinutes: Record<number, number> = {};
  if (isPlainRecord(data.existingDayLoadMinutes)) {
    for (const [k, v] of Object.entries(data.existingDayLoadMinutes)) {
      const dayNum = Number(k);
      if (Number.isInteger(dayNum) && dayNum >= 1 && dayNum <= 7) existingDayLoadMinutes[dayNum] = clampInt(v, 0, 1440, 0);
    }
  }

  const baseResult = distributeYoutubeVideosAcrossDays({
    sourceTitle: playlistTitle, videos: sanitizedVideos, mode, selectedDays,
    maxMinutesPerDay: clampInt(data.maxMinutesPerDay, 15, 480, 90),
    maxVideosPerDay: clampInt(data.maxVideosPerDay, 1, 20, 3),
    existingDayLoadMinutes, subjectTitle,
  });

  const useAiEnrichment = typeof data.useAiEnrichment === 'boolean' ? data.useAiEnrichment : mode === 'balanced_ai';
  const enriched = useAiEnrichment
    ? await tryEnrichBlocksWithGemini({ actorUid: access.actorUid, playlistTitle, subjectTitle, blocks: baseResult.blocks })
    : { blocks: baseResult.blocks, aiEnhanced: false };

  try {
    const auditRef = db.collection(AUDIT_LOGS_COLLECTION).doc();
    await auditRef.set(stripUndefinedDeepServer({
      id: auditRef.id, action: 'youtube_playlist_distributed', actorUid: access.actorUid, actorRoleId: access.actorRoleId,
      targetCollection: 'daily_programs', targetId: `${studentUid}_${week.weekStartIso}`,
      details: {
        studentUid, weekStartIso: week.weekStartIso, mode, assignedVideoCount: baseResult.assignedVideoCount,
        overflowVideoCount: baseResult.overflowVideoCount, aiEnhanced: enriched.aiEnhanced,
      },
      createdAt: FieldValue.serverTimestamp(), expiresAt: buildTtlTimestamp(180),
    }));
  } catch {
    /* denetim yazımı dağıtım sonucunu bloke etmez */
  }

  return {
    weekStartIso: week.weekStartIso, mode, aiEnhanced: enriched.aiEnhanced, blocks: enriched.blocks,
    assignedVideoCount: baseResult.assignedVideoCount, assignedMinutesTotal: baseResult.assignedMinutesTotal,
    overflowVideoCount: baseResult.overflowVideoCount, overflowMinutesTotal: baseResult.overflowMinutesTotal,
    overflowStartPosition: baseResult.overflowStartPosition, estimatedWeeksNeeded: baseResult.estimatedWeeksNeeded,
  };
});
