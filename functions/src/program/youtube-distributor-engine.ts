// FILE: functions/src/program/youtube-distributor-engine.ts

export const MAX_FETCHED_PLAYLIST_VIDEOS = 100;
export const DEFAULT_FALLBACK_VIDEO_MINUTES = 15;

export type YoutubeDistributionMode = 'by_duration' | 'by_video_count' | 'balanced_ai';
export type DistributorDayOfWeek = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface YoutubePlaylistVideoItem {
  videoId: string;
  position: number;
  title: string;
  durationSeconds: number;
  durationMinutes: number;
  url: string;
  thumbnailUrl: string | null;
}

export interface DistributedYoutubeBlockPlan {
  dayOfWeek: DistributorDayOfWeek;
  title: string;
  plannedMinutes: number;
  videoCount: number;
  videoStartPosition: number;
  videoEndPosition: number;
  videoIds: string[];
  videoTitles: string[];
  firstVideoUrl: string;
  coachNote: string;
}

export interface DistributeYoutubeVideosInput {
  sourceTitle: string;
  videos: readonly YoutubePlaylistVideoItem[];
  mode: YoutubeDistributionMode;
  selectedDays: readonly number[];
  maxMinutesPerDay: number;
  maxVideosPerDay: number;
  existingDayLoadMinutes?: Readonly<Record<number, number>>;
  subjectTitle?: string | null;
}

export interface DistributeYoutubeVideosResult {
  blocks: DistributedYoutubeBlockPlan[];
  assignedVideoCount: number;
  assignedMinutesTotal: number;
  overflowVideoCount: number;
  overflowMinutesTotal: number;
  overflowStartPosition: number | null;
  estimatedWeeksNeeded: number;
}

const YOUTUBE_ALLOWED_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be']);
const SAFE_PLAYLIST_ID_RE = /^[A-Za-z0-9_-]{10,64}$/;
const BARE_PLAYLIST_ID_RE = /^(?:PL|UU|LL|FL|RD|OLAK5uy_)[A-Za-z0-9_-]{8,60}$/;
const ISO_8601_DURATION_RE = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;
const MAX_SINGLE_DAY_MINUTES = 480;

function clampInt(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.trunc(value))) : fallback;
}

function truncateText(raw: string, maxLen: number): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  return cleaned.length <= maxLen ? cleaned : `${cleaned.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

/** YouTube oynatma listesi URL'sinden veya yalın ID'den SSRF/injection-güvenli `list` kimliğini çıkarır. */
export function extractValidatedYoutubePlaylistId(rawUrlOrId: unknown): string | null {
  if (typeof rawUrlOrId !== 'string') return null;
  const trimmed = rawUrlOrId.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u001F\u007F\s]/.test(trimmed)) return null;
  if (/^(?:javascript|data|vbscript|file):/i.test(trimmed)) return null;
  if (BARE_PLAYLIST_ID_RE.test(trimmed) && SAFE_PLAYLIST_ID_RE.test(trimmed)) return trimmed;

  const candidateUrl = /^(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\//i.test(trimmed)
    ? `https://${trimmed}`
    : trimmed;

  try {
    const parsed = new URL(candidateUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (!YOUTUBE_ALLOWED_HOSTS.has(host) && !host.endsWith('.youtube.com')) return null;
    const listParam = parsed.searchParams.get('list')?.trim() ?? '';
    return SAFE_PLAYLIST_ID_RE.test(listParam) ? listParam : null;
  } catch {
    return null;
  }
}

/** ISO-8601 YouTube video süresini (`PT#H#M#S`, `P#DT#H`) toplam saniyeye dönüştürür. */
export function parseIso8601YoutubeDurationToSeconds(isoDuration: unknown): number {
  if (typeof isoDuration !== 'string') return 0;
  const trimmed = isoDuration.trim().toUpperCase();
  if (!trimmed) return 0;
  const match = ISO_8601_DURATION_RE.exec(trimmed);
  if (!match || (!match[1] && !match[2] && !match[3] && !match[4])) return 0;
  const [days, hours, minutes, seconds] = [1, 2, 3, 4].map((i) => (match[i] ? Number.parseInt(match[i], 10) : 0));
  if (![days, hours, minutes, seconds].every(Number.isFinite)) return 0;
  return Math.max(0, days * 86400 + hours * 3600 + minutes * 60 + seconds);
}

function buildBlockTitle(
  sourceTitle: string,
  subjectTitle: string | null | undefined,
  chunk: readonly YoutubePlaylistVideoItem[]
): string {
  const prefix = truncateText((subjectTitle?.trim() || sourceTitle.trim() || 'Video Ders'), 48);
  const firstPos = chunk[0].position;
  const lastPos = chunk[chunk.length - 1].position;
  const rangePart = firstPos === lastPos ? `Video ${firstPos}` : `Video ${firstPos}–${lastPos}`;
  return truncateText(`${prefix} — ${rangePart} (${truncateText(chunk[0].title, 54)})`, 140);
}

function buildBlockCoachNote(chunk: readonly YoutubePlaylistVideoItem[]): string {
  const joined = chunk.map((v) => `${v.position}. ${truncateText(v.title, 76)} (${v.durationMinutes} dk)`).join('\n');
  return joined.length <= 540 ? joined : `${joined.slice(0, 537).trimEnd()}...`;
}

/** Videoları orijinal sırasını asla bozmadan seçili günlere 3 modda deterministik dağıtır. */
export function distributeYoutubeVideosAcrossDays(input: DistributeYoutubeVideosInput): DistributeYoutubeVideosResult {
  const sortedVideos = [...input.videos]
    .map((v) => ({
      ...v,
      durationMinutes: Math.max(1, Math.trunc(Number.isFinite(v.durationMinutes) ? v.durationMinutes : DEFAULT_FALLBACK_VIDEO_MINUTES)),
    }))
    .sort((a, b) => a.position - b.position);

  const days = Array.from(
    new Set(
      input.selectedDays
        .map((d) => Math.trunc(d))
        .filter((d): d is DistributorDayOfWeek => Number.isInteger(d) && d >= 1 && d <= 7)
    )
  ).sort((a, b) => a - b);

  const maxMinutesPerDay = clampInt(input.maxMinutesPerDay, 15, MAX_SINGLE_DAY_MINUTES, 90);
  const maxVideosPerDay = clampInt(input.maxVideosPerDay, 1, 20, 3);
  const existingLoads = input.existingDayLoadMinutes ?? {};

  if (sortedVideos.length === 0 || days.length === 0) {
    const overflowMinutesTotal = sortedVideos.reduce((sum, v) => sum + v.durationMinutes, 0);
    return {
      blocks: [],
      assignedVideoCount: 0,
      assignedMinutesTotal: 0,
      overflowVideoCount: sortedVideos.length,
      overflowMinutesTotal,
      overflowStartPosition: sortedVideos[0]?.position ?? null,
      estimatedWeeksNeeded: sortedVideos.length > 0 ? 1 : 0,
    };
  }

  const blocks: DistributedYoutubeBlockPlan[] = [];
  let cursor = 0;

  for (let dayIdx = 0; dayIdx < days.length && cursor < sortedVideos.length; dayIdx += 1) {
    const dayOfWeek = days[dayIdx];
    const remainingDaysCount = days.length - dayIdx;
    const remainingMinutes = sortedVideos.slice(cursor).reduce((sum, v) => sum + v.durationMinutes, 0);

    let effectiveCap = maxMinutesPerDay;
    let targetMinutes = maxMinutesPerDay;
    if (input.mode === 'balanced_ai') {
      const existingLoad = Math.max(0, Math.trunc(existingLoads[dayOfWeek] ?? 0));
      effectiveCap = Math.max(15, maxMinutesPerDay - Math.min(existingLoad, Math.floor(maxMinutesPerDay * 0.6)));
      targetMinutes = Math.min(effectiveCap, Math.max(20, Math.ceil(remainingMinutes / remainingDaysCount)));
    }

    const chunk: YoutubePlaylistVideoItem[] = [];
    let dayMinutes = 0;

    while (cursor < sortedVideos.length && chunk.length < maxVideosPerDay) {
      const next = sortedVideos[cursor];
      const projected = dayMinutes + next.durationMinutes;

      if (chunk.length === 0) {
        chunk.push(next);
        dayMinutes = projected;
        cursor += 1;
        if (input.mode !== 'by_video_count' && dayMinutes >= effectiveCap) break;
        if (input.mode === 'by_video_count' && dayMinutes >= MAX_SINGLE_DAY_MINUTES) break;
        continue;
      }

      if (input.mode === 'by_video_count') {
        if (projected > MAX_SINGLE_DAY_MINUTES) break;
      } else if (input.mode === 'by_duration') {
        if (projected > maxMinutesPerDay) break;
      } else {
        if (projected > effectiveCap) break;
        const videosLeftAfterThis = sortedVideos.length - (cursor + 1);
        const daysLeftAfterThis = remainingDaysCount - 1;
        if (daysLeftAfterThis > 0) {
          if (videosLeftAfterThis < daysLeftAfterThis) break;
          if (projected > targetMinutes && projected - targetMinutes > targetMinutes - dayMinutes) break;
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
  const overflowSlice = sortedVideos.slice(cursor);
  return {
    blocks,
    assignedVideoCount,
    assignedMinutesTotal: blocks.reduce((sum, b) => sum + b.plannedMinutes, 0),
    overflowVideoCount: overflowSlice.length,
    overflowMinutesTotal: overflowSlice.reduce((sum, v) => sum + v.durationMinutes, 0),
    overflowStartPosition: overflowSlice[0]?.position ?? null,
    estimatedWeeksNeeded: Math.max(1, Math.ceil(sortedVideos.length / Math.max(1, assignedVideoCount))),
  };
}
