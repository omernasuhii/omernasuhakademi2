"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.aiDistributeWeeklyTasks = exports.fetchYoutubePlaylist = void 0;
// FILE: functions/src/program/youtube-distributor.functions.ts
const https_1 = require("firebase-functions/v2/https");
const ai_quota_service_js_1 = require("../ai/ai-quota.service.js");
const gemini_client_js_1 = require("../ai/gemini-client.js");
const prompt_registry_service_js_1 = require("../ai/prompt-registry.service.js");
const staff_permissions_js_1 = require("../auth/staff-permissions.js");
const server_secrets_js_1 = require("../config/server-secrets.js");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const weekly_program_server_helpers_js_1 = require("./weekly-program-server-helpers.js");
const youtube_distributor_engine_js_1 = require("./youtube-distributor-engine.js");
const CALLABLE_OPTIONS = { region: 'europe-west1', timeoutSeconds: 60, memory: '256MiB', maxInstances: 20 };
const YOUTUBE_CACHE_COLLECTION = 'youtube_playlist_cache';
const PLAYLIST_CACHE_TTL_MS = 60 * 60 * 1000;
const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const GEMINI_TIMEOUT_MS = 18_000;
const YOUTUBE_FETCH_TIMEOUT_MS = 15_000;
const SKIPPED_VIDEO_TITLES = new Set(['private video', 'deleted video']);
async function fetchJsonWithTimeout(url, init, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, { ...init, signal: controller.signal });
        if (!res.ok)
            throw new Error(`HTTP_${res.status}`);
        return (await res.json());
    }
    finally {
        clearTimeout(timer);
    }
}
async function assertNotParentRole(auth) {
    if (!auth?.uid)
        throw new https_1.HttpsError('unauthenticated', 'AUTH_REQUIRED');
    const claims = (auth.token ?? {});
    if (await (0, staff_permissions_js_1.isSuperAdminActor)(firebase_admin_js_1.db, auth.uid, claims))
        return auth.uid;
    if (claims.roleId === 'parent' || claims.role === 'parent') {
        throw new https_1.HttpsError('permission-denied', 'PARENT_YOUTUBE_FETCH_FORBIDDEN');
    }
    const u = (await firebase_admin_js_1.db.collection(weekly_program_server_helpers_js_1.USERS_COLLECTION).doc(auth.uid).get()).data();
    const primaryRole = typeof u?.primaryRoleId === 'string' ? u.primaryRoleId : (typeof u?.roleId === 'string' ? u.roleId : null);
    if (primaryRole === 'parent')
        throw new https_1.HttpsError('permission-denied', 'PARENT_YOUTUBE_FETCH_FORBIDDEN');
    return auth.uid;
}
function sanitizeCachedVideos(raw) {
    if (!Array.isArray(raw))
        return [];
    const out = [];
    for (const item of raw) {
        if (!(0, weekly_program_server_helpers_js_1.isPlainRecord)(item))
            continue;
        const videoId = (0, weekly_program_server_helpers_js_1.cleanTextField)(item.videoId, 32);
        const title = (0, weekly_program_server_helpers_js_1.cleanTextField)(item.title, 180);
        const url = (0, weekly_program_server_helpers_js_1.cleanTextField)(item.url, 300);
        if (!videoId || !title || !url)
            continue;
        const durationSeconds = (0, weekly_program_server_helpers_js_1.clampInt)(item.durationSeconds, 0, 86400, youtube_distributor_engine_js_1.DEFAULT_FALLBACK_VIDEO_MINUTES * 60);
        const durationMinutes = (0, weekly_program_server_helpers_js_1.clampInt)(item.durationMinutes, 1, 1440, Math.max(1, Math.round(durationSeconds / 60)));
        const position = (0, weekly_program_server_helpers_js_1.clampInt)(item.position, 1, youtube_distributor_engine_js_1.MAX_FETCHED_PLAYLIST_VIDEOS, out.length + 1);
        out.push({ videoId, position, title, durationSeconds, durationMinutes, url, thumbnailUrl: (0, weekly_program_server_helpers_js_1.cleanTextField)(item.thumbnailUrl, 400) });
    }
    return out.sort((a, b) => a.position - b.position);
}
/** 1) YouTube oynatma listesini 1 saatlik Firestore önbelleğiyle sunucudan çeker. */
exports.fetchYoutubePlaylist = (0, https_1.onCall)(CALLABLE_OPTIONS, async (request) => {
    await assertNotParentRole(request.auth);
    const data = request.data;
    if (!(0, weekly_program_server_helpers_js_1.isPlainRecord)(data))
        throw new https_1.HttpsError('invalid-argument', 'INVALID_PAYLOAD');
    const playlistId = (0, youtube_distributor_engine_js_1.extractValidatedYoutubePlaylistId)(data.playlistUrlOrId);
    if (!playlistId)
        throw new https_1.HttpsError('invalid-argument', 'INVALID_YOUTUBE_PLAYLIST_URL');
    const maxVideos = (0, weekly_program_server_helpers_js_1.clampInt)(data.maxVideos, 1, youtube_distributor_engine_js_1.MAX_FETCHED_PLAYLIST_VIDEOS, 60);
    const forceRefresh = data.forceRefresh === true;
    const playlistUrl = `https://www.youtube.com/playlist?list=${playlistId}`;
    const cacheRef = firebase_admin_js_1.db.collection(YOUTUBE_CACHE_COLLECTION).doc(playlistId);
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
                    title: (0, weekly_program_server_helpers_js_1.cleanTextField)(c?.title, 180) ?? playlistId,
                    channelTitle: (0, weekly_program_server_helpers_js_1.cleanTextField)(c?.channelTitle, 140) ?? '',
                    totalVideoCount: sliced.length,
                    totalDurationMinutes: sliced.reduce((sum, v) => sum + v.durationMinutes, 0),
                    videos: sliced, cached: true, fetchedAtMs: cachedAtMs,
                };
            }
        }
    }
    const apiKey = (process.env.YOUTUBE_API_KEY ?? '').trim();
    if (!apiKey)
        throw new https_1.HttpsError('failed-precondition', 'YOUTUBE_API_KEY_MISSING');
    let metaRes;
    try {
        const q = new URLSearchParams({ part: 'snippet', id: playlistId, key: apiKey });
        metaRes = await fetchJsonWithTimeout(`${YOUTUBE_API_BASE}/playlists?${q}`, { method: 'GET' }, YOUTUBE_FETCH_TIMEOUT_MS);
    }
    catch {
        throw new https_1.HttpsError('unavailable', 'YOUTUBE_UPSTREAM_UNAVAILABLE');
    }
    const metaItem = metaRes.items?.[0]?.snippet;
    if (!metaItem)
        throw new https_1.HttpsError('not-found', 'PLAYLIST_NOT_FOUND');
    const title = (0, weekly_program_server_helpers_js_1.cleanTextField)(metaItem.title, 180) ?? playlistId;
    const channelTitle = (0, weekly_program_server_helpers_js_1.cleanTextField)(metaItem.channelTitle, 140) ?? '';
    const collected = [];
    let pageToken;
    let pagesFetched = 0;
    let isComplete = true;
    while (collected.length < maxVideos && pagesFetched < 2) {
        pagesFetched += 1;
        const q = new URLSearchParams({ part: 'snippet,contentDetails', maxResults: String(Math.min(50, maxVideos - collected.length)), playlistId, key: apiKey });
        if (pageToken)
            q.set('pageToken', pageToken);
        let itemsRes;
        try {
            itemsRes = await fetchJsonWithTimeout(`${YOUTUBE_API_BASE}/playlistItems?${q}`, { method: 'GET' }, YOUTUBE_FETCH_TIMEOUT_MS);
        }
        catch {
            throw new https_1.HttpsError('unavailable', 'YOUTUBE_UPSTREAM_UNAVAILABLE');
        }
        for (const row of itemsRes.items ?? []) {
            const videoId = (0, weekly_program_server_helpers_js_1.cleanTextField)(row.contentDetails?.videoId ?? row.snippet?.resourceId?.videoId, 32);
            const rawTitle = (0, weekly_program_server_helpers_js_1.cleanTextField)(row.snippet?.title, 180);
            if (!videoId || !rawTitle || SKIPPED_VIDEO_TITLES.has(rawTitle.toLowerCase()))
                continue;
            const thumbnailUrl = (0, weekly_program_server_helpers_js_1.cleanTextField)(row.snippet?.thumbnails?.medium?.url ?? row.snippet?.thumbnails?.default?.url, 400);
            collected.push({ videoId, title: rawTitle, thumbnailUrl });
            if (collected.length >= maxVideos)
                break;
        }
        pageToken = itemsRes.nextPageToken;
        if (!pageToken)
            break;
        if (collected.length >= maxVideos || pagesFetched >= 2)
            isComplete = false;
    }
    const durationMap = new Map();
    for (let i = 0; i < collected.length; i += 50) {
        const batchIds = collected.slice(i, i + 50).map((c) => c.videoId);
        if (batchIds.length === 0)
            continue;
        const q = new URLSearchParams({ part: 'contentDetails', id: batchIds.join(','), key: apiKey });
        try {
            const durRes = await fetchJsonWithTimeout(`${YOUTUBE_API_BASE}/videos?${q}`, { method: 'GET' }, YOUTUBE_FETCH_TIMEOUT_MS);
            for (const v of durRes.items ?? []) {
                if (v.id)
                    durationMap.set(v.id, (0, youtube_distributor_engine_js_1.parseIso8601YoutubeDurationToSeconds)(v.contentDetails?.duration));
            }
        }
        catch {
            /* süre alınamayan paketlerde güvenli varsayılan dakika uygulanır */
        }
    }
    const videos = collected.map((item, idx) => {
        const rawSec = durationMap.get(item.videoId) ?? 0;
        const durationSeconds = rawSec > 0 ? rawSec : youtube_distributor_engine_js_1.DEFAULT_FALLBACK_VIDEO_MINUTES * 60;
        return {
            videoId: item.videoId, position: idx + 1, title: item.title, durationSeconds,
            durationMinutes: Math.max(1, Math.round(durationSeconds / 60)),
            url: `https://www.youtube.com/watch?v=${item.videoId}&list=${playlistId}`,
            thumbnailUrl: item.thumbnailUrl,
        };
    });
    const totalDurationMinutes = videos.reduce((sum, v) => sum + v.durationMinutes, 0);
    await cacheRef.set((0, weekly_program_server_helpers_js_1.stripUndefinedDeepServer)({
        playlistId, title, channelTitle, totalVideoCount: videos.length, totalDurationMinutes,
        videos, isComplete, cachedAtMs: nowMs, updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(), expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(1),
    }));
    return { playlistId, playlistUrl, title, channelTitle, totalVideoCount: videos.length, totalDurationMinutes, videos, cached: false, fetchedAtMs: nowMs };
});
async function tryEnrichBlocksWithGemini(params) {
    const apiKey = (0, server_secrets_js_1.getServerSecret)('GEMINI_API_KEY') ?? '';
    if (!apiKey || params.blocks.length === 0)
        return { blocks: [...params.blocks], aiEnhanced: false };
    const promptCfg = await (0, prompt_registry_service_js_1.resolveServerAiPromptConfig)(firebase_admin_js_1.db, 'youtube_playlist_enricher');
    const payloadForAi = params.blocks.map((b) => ({
        dayOfWeek: b.dayOfWeek, currentTitle: b.title, plannedMinutes: b.plannedMinutes, videoTitles: b.videoTitles.slice(0, 12),
    }));
    const userPrompt = [
        `Oynatma Listesi: ${params.playlistTitle}${params.subjectTitle ? ` | Ders: ${params.subjectTitle}` : ''}`,
        `Bloklar: ${JSON.stringify(payloadForAi)}`,
    ].join('\n');
    try {
        const aiRes = await (0, gemini_client_js_1.callGeminiStructured)({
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
        await (0, ai_quota_service_js_1.recordAiUsageLog)(firebase_admin_js_1.db, {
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
        if (!rawText)
            return { blocks: [...params.blocks], aiEnhanced: false };
        const parsed = JSON.parse(rawText);
        const itemsRaw = (0, weekly_program_server_helpers_js_1.isPlainRecord)(parsed) && Array.isArray(parsed.items) ? parsed.items : Array.isArray(parsed) ? parsed : [];
        const byDay = new Map();
        for (const row of itemsRaw) {
            if (!(0, weekly_program_server_helpers_js_1.isPlainRecord)(row) || typeof row.dayOfWeek !== 'number' || !Number.isInteger(row.dayOfWeek))
                continue;
            byDay.set(row.dayOfWeek, { suggestedTitle: (0, weekly_program_server_helpers_js_1.cleanTextField)(row.suggestedTitle, 100) ?? undefined, studyTip: (0, weekly_program_server_helpers_js_1.cleanTextField)(row.studyTip, 180) ?? undefined });
        }
        if (byDay.size === 0)
            return { blocks: [...params.blocks], aiEnhanced: false };
        const enriched = params.blocks.map((blk) => {
            const sug = byDay.get(blk.dayOfWeek);
            if (!sug)
                return blk;
            const note = `${blk.coachNote}${sug.studyTip ? `\nİpucu: ${sug.studyTip}` : ''}`;
            return { ...blk, title: sug.suggestedTitle ?? blk.title, coachNote: note.length <= 600 ? note : `${note.slice(0, 597).trimEnd()}...` };
        });
        return { blocks: enriched, aiEnhanced: true };
    }
    catch {
        return { blocks: [...params.blocks], aiEnhanced: false };
    }
}
/** 2) Seçili YouTube videolarını sıra korumalı 3 modda haftanın günlerine dağıtır (+ opsiyonel Gemini ipucu). */
exports.aiDistributeWeeklyTasks = (0, https_1.onCall)({ ...CALLABLE_OPTIONS, secrets: server_secrets_js_1.GEMINI_SECRETS }, async (request) => {
    const data = request.data;
    if (!(0, weekly_program_server_helpers_js_1.isPlainRecord)(data))
        throw new https_1.HttpsError('invalid-argument', 'INVALID_PAYLOAD');
    const studentUid = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.studentUid, 128);
    if (!studentUid)
        throw new https_1.HttpsError('invalid-argument', 'INVALID_STUDENT_UID');
    const access = await (0, weekly_program_server_helpers_js_1.resolveActorProgramAccess)(firebase_admin_js_1.db, request.auth, studentUid);
    if (!access.canManagePlan)
        throw new https_1.HttpsError('permission-denied', 'WEEKLY_PROGRAM_PLAN_WRITE_DENIED');
    const week = (0, weekly_program_server_helpers_js_1.resolveServerRollingWindow)(data.weekStartIso);
    const mode = data.mode === 'by_duration' || data.mode === 'by_video_count' || data.mode === 'balanced_ai' ? data.mode : 'by_duration';
    const playlistId = (0, youtube_distributor_engine_js_1.extractValidatedYoutubePlaylistId)(data.playlistId) ?? null;
    const playlistTitle = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.playlistTitle, 180) ?? 'YouTube Oynatma Listesi';
    const subjectTitle = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.subjectTitle, 120);
    if (!Array.isArray(data.videos) || data.videos.length === 0 || data.videos.length > youtube_distributor_engine_js_1.MAX_FETCHED_PLAYLIST_VIDEOS) {
        throw new https_1.HttpsError('invalid-argument', 'INVALID_VIDEO_SELECTION');
    }
    const sanitizedVideos = [];
    for (let i = 0; i < data.videos.length; i += 1) {
        const raw = data.videos[i];
        if (!(0, weekly_program_server_helpers_js_1.isPlainRecord)(raw))
            continue;
        const videoId = (0, weekly_program_server_helpers_js_1.cleanTextField)(raw.videoId, 32);
        const title = (0, weekly_program_server_helpers_js_1.cleanTextField)(raw.title, 180);
        if (!videoId || !title)
            continue;
        const position = (0, weekly_program_server_helpers_js_1.clampInt)(raw.position, 1, 5000, i + 1);
        const durationMinutes = (0, weekly_program_server_helpers_js_1.clampInt)(raw.durationMinutes, 1, 480, youtube_distributor_engine_js_1.DEFAULT_FALLBACK_VIDEO_MINUTES);
        const durationSeconds = (0, weekly_program_server_helpers_js_1.clampInt)(raw.durationSeconds, 60, 28800, durationMinutes * 60);
        const fallbackUrl = playlistId ? `https://www.youtube.com/watch?v=${videoId}&list=${playlistId}` : `https://www.youtube.com/watch?v=${videoId}`;
        const rawUrl = (0, weekly_program_server_helpers_js_1.cleanTextField)(raw.url, 300);
        const safeUrl = rawUrl && /^https:\/\/(?:www\.)?youtube\.com\/watch\?/.test(rawUrl) ? rawUrl : fallbackUrl;
        sanitizedVideos.push({ videoId, position, title, durationSeconds, durationMinutes, url: safeUrl, thumbnailUrl: null });
    }
    if (sanitizedVideos.length === 0)
        throw new https_1.HttpsError('invalid-argument', 'INVALID_VIDEO_SELECTION');
    const selectedDays = Array.isArray(data.selectedDays)
        ? Array.from(new Set(data.selectedDays.map((d) => Number(d)).filter((d) => Number.isInteger(d) && d >= 1 && d <= 7)))
        : [];
    if (selectedDays.length === 0)
        throw new https_1.HttpsError('invalid-argument', 'INVALID_SELECTED_DAYS');
    const existingDayLoadMinutes = {};
    if ((0, weekly_program_server_helpers_js_1.isPlainRecord)(data.existingDayLoadMinutes)) {
        for (const [k, v] of Object.entries(data.existingDayLoadMinutes)) {
            const dayNum = Number(k);
            if (Number.isInteger(dayNum) && dayNum >= 1 && dayNum <= 7)
                existingDayLoadMinutes[dayNum] = (0, weekly_program_server_helpers_js_1.clampInt)(v, 0, 1440, 0);
        }
    }
    const baseResult = (0, youtube_distributor_engine_js_1.distributeYoutubeVideosAcrossDays)({
        sourceTitle: playlistTitle, videos: sanitizedVideos, mode, selectedDays,
        maxMinutesPerDay: (0, weekly_program_server_helpers_js_1.clampInt)(data.maxMinutesPerDay, 15, 480, 90),
        maxVideosPerDay: (0, weekly_program_server_helpers_js_1.clampInt)(data.maxVideosPerDay, 1, 20, 3),
        existingDayLoadMinutes, subjectTitle,
    });
    const useAiEnrichment = typeof data.useAiEnrichment === 'boolean' ? data.useAiEnrichment : mode === 'balanced_ai';
    const enriched = useAiEnrichment
        ? await tryEnrichBlocksWithGemini({ actorUid: access.actorUid, playlistTitle, subjectTitle, blocks: baseResult.blocks })
        : { blocks: baseResult.blocks, aiEnhanced: false };
    try {
        const auditRef = firebase_admin_js_1.db.collection(weekly_program_server_helpers_js_1.AUDIT_LOGS_COLLECTION).doc();
        await auditRef.set((0, weekly_program_server_helpers_js_1.stripUndefinedDeepServer)({
            id: auditRef.id, action: 'youtube_playlist_distributed', actorUid: access.actorUid, actorRoleId: access.actorRoleId,
            targetCollection: 'daily_programs', targetId: `${studentUid}_${week.weekStartIso}`,
            details: {
                studentUid, weekStartIso: week.weekStartIso, mode, assignedVideoCount: baseResult.assignedVideoCount,
                overflowVideoCount: baseResult.overflowVideoCount, aiEnhanced: enriched.aiEnhanced,
            },
            createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(), expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(180),
        }));
    }
    catch {
        /* denetim yazımı dağıtım sonucunu bloke etmez */
    }
    return {
        weekStartIso: week.weekStartIso, mode, aiEnhanced: enriched.aiEnhanced, blocks: enriched.blocks,
        assignedVideoCount: baseResult.assignedVideoCount, assignedMinutesTotal: baseResult.assignedMinutesTotal,
        overflowVideoCount: baseResult.overflowVideoCount, overflowMinutesTotal: baseResult.overflowMinutesTotal,
        overflowStartPosition: baseResult.overflowStartPosition, estimatedWeeksNeeded: baseResult.estimatedWeeksNeeded,
    };
});
//# sourceMappingURL=youtube-distributor.functions.js.map