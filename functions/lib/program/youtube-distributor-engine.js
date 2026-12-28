"use strict";
// FILE: functions/src/program/youtube-distributor-engine.ts
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_FALLBACK_VIDEO_MINUTES = exports.MAX_FETCHED_PLAYLIST_VIDEOS = void 0;
exports.extractValidatedYoutubePlaylistId = extractValidatedYoutubePlaylistId;
exports.parseIso8601YoutubeDurationToSeconds = parseIso8601YoutubeDurationToSeconds;
exports.distributeYoutubeVideosAcrossDays = distributeYoutubeVideosAcrossDays;
exports.MAX_FETCHED_PLAYLIST_VIDEOS = 100;
exports.DEFAULT_FALLBACK_VIDEO_MINUTES = 15;
const YOUTUBE_ALLOWED_HOSTS = new Set([
    'youtube.com',
    'www.youtube.com',
    'm.youtube.com',
    'music.youtube.com',
    'youtu.be',
]);
const SAFE_PLAYLIST_ID_RE = /^[A-Za-z0-9_-]{10,64}$/;
const BARE_PLAYLIST_ID_RE = /^(?:PL|UU|LL|FL|RD|OLAK5uy_)[A-Za-z0-9_-]{8,60}$/;
const ISO_8601_DURATION_RE = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;
const MAX_SINGLE_DAY_MINUTES = 480;
function clampInt(value, min, max, fallback) {
    if (!Number.isFinite(value))
        return fallback;
    return Math.min(max, Math.max(min, Math.trunc(value)));
}
function truncateText(raw, maxLen) {
    const cleaned = raw.replace(/\s+/g, ' ').trim();
    if (cleaned.length <= maxLen)
        return cleaned;
    return `${cleaned.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}
/** YouTube oynatma listesi URL'sinden veya yalın ID'den SSRF/injection-güvenli `list` kimliğini çıkarır. */
function extractValidatedYoutubePlaylistId(rawUrlOrId) {
    if (typeof rawUrlOrId !== 'string')
        return null;
    const trimmed = rawUrlOrId.trim();
    if (!trimmed || trimmed.length > 2048)
        return null;
    if (/[\u0000-\u001F\u007F\s]/.test(trimmed))
        return null;
    if (/^(?:javascript|data|vbscript|file):/i.test(trimmed))
        return null;
    if (BARE_PLAYLIST_ID_RE.test(trimmed) && SAFE_PLAYLIST_ID_RE.test(trimmed)) {
        return trimmed;
    }
    let candidateUrl = trimmed;
    if (/^(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\//i.test(trimmed)) {
        candidateUrl = `https://${trimmed}`;
    }
    try {
        const parsed = new URL(candidateUrl);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
            return null;
        const host = parsed.hostname.toLowerCase();
        if (!YOUTUBE_ALLOWED_HOSTS.has(host) && !host.endsWith('.youtube.com'))
            return null;
        const listParam = parsed.searchParams.get('list')?.trim() ?? '';
        return SAFE_PLAYLIST_ID_RE.test(listParam) ? listParam : null;
    }
    catch {
        return null;
    }
}
/** ISO-8601 YouTube video süresini (`PT#H#M#S`, `P#DT#H`) toplam saniyeye dönüştürür. */
function parseIso8601YoutubeDurationToSeconds(isoDuration) {
    if (typeof isoDuration !== 'string')
        return 0;
    const trimmed = isoDuration.trim().toUpperCase();
    if (!trimmed)
        return 0;
    const match = ISO_8601_DURATION_RE.exec(trimmed);
    if (!match || (!match[1] && !match[2] && !match[3] && !match[4]))
        return 0;
    const days = match[1] ? Number.parseInt(match[1], 10) : 0;
    const hours = match[2] ? Number.parseInt(match[2], 10) : 0;
    const minutes = match[3] ? Number.parseInt(match[3], 10) : 0;
    const seconds = match[4] ? Number.parseInt(match[4], 10) : 0;
    if (![days, hours, minutes, seconds].every(Number.isFinite))
        return 0;
    return Math.max(0, days * 86400 + hours * 3600 + minutes * 60 + seconds);
}
function buildBlockTitle(sourceTitle, subjectTitle, chunk) {
    const prefix = truncateText((subjectTitle?.trim() || sourceTitle.trim() || 'Video Ders'), 48);
    const firstPos = chunk[0].position;
    const lastPos = chunk[chunk.length - 1].position;
    const rangePart = firstPos === lastPos ? `Video ${firstPos}` : `Video ${firstPos}–${lastPos}`;
    const firstVideoLabel = truncateText(chunk[0].title, 54);
    return truncateText(`${prefix} — ${rangePart} (${firstVideoLabel})`, 140);
}
function buildBlockCoachNote(chunk) {
    const lines = chunk.map((v) => `${v.position}. ${truncateText(v.title, 76)} (${v.durationMinutes} dk)`);
    const joined = lines.join('\n');
    if (joined.length <= 540)
        return joined;
    return `${joined.slice(0, 537).trimEnd()}...`;
}
/** Videoları orijinal sırasını asla bozmadan seçili günlere 3 modda deterministik dağıtır. */
function distributeYoutubeVideosAcrossDays(input) {
    const sortedVideos = [...input.videos]
        .map((v) => ({
        ...v,
        durationMinutes: Math.max(1, Math.trunc(Number.isFinite(v.durationMinutes) ? v.durationMinutes : exports.DEFAULT_FALLBACK_VIDEO_MINUTES)),
    }))
        .sort((a, b) => a.position - b.position);
    const days = Array.from(new Set(input.selectedDays
        .map((d) => Math.trunc(d))
        .filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))).sort((a, b) => a - b);
    const maxMinutesPerDay = clampInt(input.maxMinutesPerDay, 15, MAX_SINGLE_DAY_MINUTES, 90);
    const maxVideosPerDay = clampInt(input.maxVideosPerDay, 1, 20, 3);
    const existingLoads = input.existingDayLoadMinutes ?? {};
    if (sortedVideos.length === 0 || days.length === 0) {
        const overflowMinutes = sortedVideos.reduce((sum, v) => sum + v.durationMinutes, 0);
        return {
            blocks: [],
            assignedVideoCount: 0,
            assignedMinutesTotal: 0,
            overflowVideoCount: sortedVideos.length,
            overflowMinutesTotal: overflowMinutes,
            overflowStartPosition: sortedVideos[0]?.position ?? null,
            estimatedWeeksNeeded: sortedVideos.length > 0 ? 1 : 0,
        };
    }
    const blocks = [];
    let cursor = 0;
    for (let dayIdx = 0; dayIdx < days.length && cursor < sortedVideos.length; dayIdx += 1) {
        const dayOfWeek = days[dayIdx];
        const remainingDaysCount = days.length - dayIdx;
        const remainingVideos = sortedVideos.slice(cursor);
        const remainingMinutes = remainingVideos.reduce((sum, v) => sum + v.durationMinutes, 0);
        let effectiveCap = maxMinutesPerDay;
        let targetMinutes = maxMinutesPerDay;
        if (input.mode === 'balanced_ai') {
            const existingLoad = Math.max(0, Math.trunc(existingLoads[dayOfWeek] ?? 0));
            effectiveCap = Math.max(15, maxMinutesPerDay - Math.min(existingLoad, Math.floor(maxMinutesPerDay * 0.6)));
            targetMinutes = Math.min(effectiveCap, Math.max(20, Math.ceil(remainingMinutes / remainingDaysCount)));
        }
        const chunk = [];
        let dayMinutes = 0;
        while (cursor < sortedVideos.length && chunk.length < maxVideosPerDay) {
            const next = sortedVideos[cursor];
            const projected = dayMinutes + next.durationMinutes;
            if (chunk.length === 0) {
                chunk.push(next);
                dayMinutes = projected;
                cursor += 1;
                if (input.mode !== 'by_video_count' && dayMinutes >= effectiveCap)
                    break;
                if (input.mode === 'by_video_count' && dayMinutes >= MAX_SINGLE_DAY_MINUTES)
                    break;
                continue;
            }
            if (input.mode === 'by_video_count') {
                if (projected > MAX_SINGLE_DAY_MINUTES)
                    break;
            }
            else if (input.mode === 'by_duration') {
                if (projected > maxMinutesPerDay)
                    break;
            }
            else {
                if (projected > effectiveCap)
                    break;
                const videosLeftAfterThis = sortedVideos.length - (cursor + 1);
                const daysLeftAfterThis = remainingDaysCount - 1;
                if (daysLeftAfterThis > 0) {
                    if (videosLeftAfterThis < daysLeftAfterThis)
                        break;
                    const overTarget = projected - targetMinutes;
                    const underTarget = targetMinutes - dayMinutes;
                    if (projected > targetMinutes && overTarget > underTarget)
                        break;
                }
            }
            chunk.push(next);
            dayMinutes = projected;
            cursor += 1;
        }
        if (chunk.length > 0) {
            blocks.push({
                dayOfWeek,
                title: buildBlockTitle(input.sourceTitle, input.subjectTitle, chunk),
                plannedMinutes: clampInt(dayMinutes, 5, MAX_SINGLE_DAY_MINUTES, 15),
                videoCount: chunk.length,
                videoStartPosition: chunk[0].position,
                videoEndPosition: chunk[chunk.length - 1].position,
                videoIds: chunk.map((v) => v.videoId),
                videoTitles: chunk.map((v) => v.title),
                firstVideoUrl: chunk[0].url,
                coachNote: buildBlockCoachNote(chunk),
            });
        }
    }
    const assignedVideoCount = cursor;
    const assignedMinutesTotal = blocks.reduce((sum, b) => sum + b.plannedMinutes, 0);
    const overflowSlice = sortedVideos.slice(cursor);
    const overflowVideoCount = overflowSlice.length;
    const overflowMinutesTotal = overflowSlice.reduce((sum, v) => sum + v.durationMinutes, 0);
    const overflowStartPosition = overflowSlice[0]?.position ?? null;
    const estimatedWeeksNeeded = Math.max(1, Math.ceil(sortedVideos.length / Math.max(1, assignedVideoCount)));
    return {
        blocks,
        assignedVideoCount,
        assignedMinutesTotal,
        overflowVideoCount,
        overflowMinutesTotal,
        overflowStartPosition,
        estimatedWeeksNeeded,
    };
}
//# sourceMappingURL=youtube-distributor-engine.js.map