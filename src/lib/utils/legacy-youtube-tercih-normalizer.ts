// FILE: src/lib/utils/legacy-youtube-tercih-normalizer.ts
import {
  buildDeterministicCatalogId, computeCanonicalSha256, normalizeTurkishWhitespace, parseCsvRows, slugifyTurkishKey,
} from './catalog-key-utils';
import { stripUndefinedDeep, toFiniteNumber } from './firestore-safe';

export interface CatalogRowIssue { rowNumber: number; code: string; message: string; rawPreview?: string; }

export interface NormalizedYoutubeEpisodeItem {
  id: string;
  title: string;
  videoUrl: string;
  topicId?: string | null;
  durationSeconds: number;
  sortOrder: number;
}

export interface NormalizedCuratedYoutubeResource {
  id: string; resourceType: 'youtube_channel' | 'youtube_playlist'; title: string; channelName: string;
  channelHandle: string | null; channelId: string | null; playlistId: string | null; url: string;
  subjectId: string | null; subjectTitle: string | null; levelIds: string[]; levelCodes: string[];
  videoCount: number | null; totalDurationMinutes: number | null; tags: string[]; description: string | null;
  videos?: NormalizedYoutubeEpisodeItem[];
  searchTokens: string[]; orderIndex: number; isActive: boolean; isDeleted: false; contentHash: string;
}

export interface YoutubeNormalizationResult {
  items: NormalizedCuratedYoutubeResource[]; warnings: CatalogRowIssue[]; invalidRows: CatalogRowIssue[];
  stats: { rawRowCount: number; channelCount: number; playlistCount: number; mergedDuplicates: number };
}

export type GuidanceScoreType = 'SAY' | 'EA' | 'SOZ' | 'DIL' | 'TYT' | 'OTHER';
export type GuidanceUniversityType = 'devlet' | 'vakif' | 'kktc' | 'yurtdisi' | 'other';

export interface NormalizedGuidanceDepartment {
  id: string; programCode: string | null; universityName: string; universityType: GuidanceUniversityType;
  city: string; citySlug: string; facultyName: string | null; departmentName: string; departmentSlug: string;
  scoreType: GuidanceScoreType; scholarshipType: string | null; educationType: string | null;
  durationYears: number | null; year: number | null; quota: number | null; minScore: number | null; minRank: number | null;
  searchTokens: string[]; isActive: boolean; isDeleted: false; contentHash: string;
}

export interface TercihNormalizationResult {
  items: NormalizedGuidanceDepartment[]; warnings: CatalogRowIssue[]; invalidRows: CatalogRowIssue[];
  stats: { rawRowCount: number; departmentCount: number; mergedDuplicates: number; byScoreType: Record<GuidanceScoreType, number> };
}

const STOPWORDS = new Set(['ve', 'ile', 'de', 'da', 'veya']);
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be']);
const SCORE_MAP: Readonly<Record<string, GuidanceScoreType>> = {
  say: 'SAY', sayisal: 'SAY', mf: 'SAY', ea: 'EA', 'esit-agirlik': 'EA', tm: 'EA',
  soz: 'SOZ', sozel: 'SOZ', ts: 'SOZ', dil: 'DIL', ydt: 'DIL', tyt: 'TYT',
};

/** Yalnızca `https://` veya `http://` şemalı, kontrol karakteri/XSS içermeyen güvenli URL'leri döndürür. */
export function sanitizeSafeHttpUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\u0000-\u001F\u007F\s]/.test(trimmed)) return null;
  if (/^(?:javascript|data|vbscript|file):/i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || !parsed.hostname) return null;
    return parsed.toString();
  } catch { return null; }
}

/** YouTube oynatma listesi URL'sinden veya yalın ID'den geçerli `list` kimliğini çıkarır. */
export function extractYoutubePlaylistId(rawUrlOrId: unknown): string | null {
  if (typeof rawUrlOrId !== 'string') return null;
  const trimmed = rawUrlOrId.trim();
  if (!trimmed || /[\u0000-\u001F\u007F\s]/.test(trimmed) || /^(?:javascript|data|vbscript):/i.test(trimmed)) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    const safeUrl = sanitizeSafeHttpUrl(trimmed);
    if (!safeUrl) return null;
    try {
      const u = new URL(safeUrl);
      if (!YOUTUBE_HOSTS.has(u.hostname.toLowerCase()) && !u.hostname.toLowerCase().endsWith('.youtube.com')) return null;
    } catch { return null; }
    const m = /[?&]list=([A-Za-z0-9_-]{10,64})/.exec(safeUrl);
    return m ? m[1] : null;
  }
  return /^(?:PL|UU|LL|FL|RD|OLAK5uy_)[A-Za-z0-9_-]{8,60}$/.test(trimmed) ? trimmed : null;
}

/** YouTube URL'sinden, `@handle`'dan veya `UC...` kimliğinden kanal bilgisini ve kanonik URL'yi ayıklar. */
export function extractYoutubeChannelIdentity(rawUrlOrHandle: unknown): {
  channelHandle: string | null; channelId: string | null; canonicalUrl: string | null;
} {
  const empty = { channelHandle: null, channelId: null, canonicalUrl: null };
  if (typeof rawUrlOrHandle !== 'string') return empty;
  const trimmed = rawUrlOrHandle.trim();
  if (!trimmed || /[\u0000-\u001F\u007F\s]/.test(trimmed) || /^(?:javascript|data|vbscript):/i.test(trimmed)) return empty;
  const bareHandle = /^@([A-Za-z0-9._-]{2,40})$/.exec(trimmed);
  if (bareHandle) return { channelHandle: `@${bareHandle[1]}`, channelId: null, canonicalUrl: `https://www.youtube.com/@${bareHandle[1]}` };
  const bareId = /^(UC[A-Za-z0-9_-]{16,32})$/.exec(trimmed);
  if (bareId) return { channelHandle: null, channelId: bareId[1], canonicalUrl: `https://www.youtube.com/channel/${bareId[1]}` };

  const safeUrl = sanitizeSafeHttpUrl(trimmed);
  if (!safeUrl) return empty;
  try {
    const u = new URL(safeUrl);
    const host = u.hostname.toLowerCase();
    if (!YOUTUBE_HOSTS.has(host) && !host.endsWith('.youtube.com')) return empty;
    const hMatch = /\/@([A-Za-z0-9._-]{2,40})(?:[/?#]|$)/.exec(u.pathname);
    if (hMatch) return { channelHandle: `@${hMatch[1]}`, channelId: null, canonicalUrl: `https://www.youtube.com/@${hMatch[1]}` };
    const idMatch = /\/channel\/(UC[A-Za-z0-9_-]{16,32})(?:[/?#]|$)/.exec(u.pathname);
    if (idMatch) return { channelHandle: null, channelId: idMatch[1], canonicalUrl: `https://www.youtube.com/channel/${idMatch[1]}` };
    return { channelHandle: null, channelId: null, canonicalUrl: safeUrl };
  } catch { return empty; }
}

/** Verilen metin parçalarından durak-kelimesiz, ASCII-normalize Türkçe arama belirteçleri üretir. */
export function buildTurkishSearchTokens(parts: readonly (string | null | undefined)[], maxTokens = 40): string[] {
  const unique = new Set<string>();
  for (const part of parts) {
    if (!part) continue;
    for (const piece of part.split(/[\s,.;:/()\[\]\-–—|+&]+/)) {
      const slug = slugifyTurkishKey(piece);
      if (!slug) continue;
      for (const tok of slug.split('-')) {
        if (tok.length >= 2 && !STOPWORDS.has(tok)) unique.add(tok);
      }
    }
  }
  return Array.from(unique).sort().slice(0, Math.max(1, Math.trunc(maxTokens)));
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
function pick(obj: Record<string, unknown>, keys: readonly string[]): unknown {
  for (const k of keys) if (obj[k] !== undefined) return obj[k];
  const m = new Map<string, unknown>();
  for (const [k, v] of Object.entries(obj)) m.set(slugifyTurkishKey(k).replace(/-/g, '_'), v);
  for (const k of keys) { const hit = m.get(slugifyTurkishKey(k).replace(/-/g, '_')); if (hit !== undefined) return hit; }
  return undefined;
}
const cleanStr = (v: unknown): string => normalizeTurkishWhitespace(typeof v === 'string' || typeof v === 'number' ? String(v) : '');
function parseStringList(v: unknown): string[] {
  const arr = Array.isArray(v) ? v.map((x) => cleanStr(x)) : typeof v === 'string' ? v.split(/[,;|]+/).map((x) => normalizeTurkishWhitespace(x)) : [];
  return Array.from(new Set(arr.filter((x) => x.length > 0)));
}
function nonNegInt(v: unknown): number | null {
  if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) return null;
  const raw = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.trim()) : Number.NaN;
  if (!Number.isFinite(raw) || raw < 0) return null;
  return Math.trunc(toFiniteNumber(raw, 0));
}

function collectListFromPayload(
  input: { format: 'json' | 'csv'; payloadText?: string; rawData?: unknown },
  invalidRows: CatalogRowIssue[],
  containerKeys: readonly string[]
): Array<{ rowNumber: number; obj: Record<string, unknown>; hintType?: 'youtube_channel' | 'youtube_playlist' }> {
  if (input.format === 'csv') {
    return parseCsvRows(input.payloadText ?? '').rows.map((r) => ({ rowNumber: r.rowNumber, obj: r.values }));
  }
  let parsed: unknown = input.rawData;
  if (typeof input.payloadText === 'string' && input.payloadText.trim().length > 0) {
    try { parsed = JSON.parse(input.payloadText); } catch (e) {
      invalidRows.push({ rowNumber: 1, code: 'INVALID_JSON', message: e instanceof Error ? e.message : 'Geçersiz JSON.' });
      return [];
    }
  }
  const out: Array<{ rowNumber: number; obj: Record<string, unknown>; hintType?: 'youtube_channel' | 'youtube_playlist' }> = [];
  if (Array.isArray(parsed)) {
    parsed.forEach((it, i) => isRecord(it) ? out.push({ rowNumber: i + 1, obj: it }) : invalidRows.push({ rowNumber: i + 1, code: 'INVALID_ROW_SHAPE', message: 'Öğe nesne olmalıdır.' }));
    return out;
  }
  if (!isRecord(parsed)) {
    invalidRows.push({ rowNumber: 1, code: 'INVALID_ROW_SHAPE', message: 'JSON kökü dizi veya nesne olmalıdır.' });
    return out;
  }
  let row = 0;
  for (const key of containerKeys) {
    const list = parsed[key];
    if (!Array.isArray(list)) continue;
    const hintType = key === 'channels' ? 'youtube_channel' : key === 'playlists' ? 'youtube_playlist' : undefined;
    for (const it of list) {
      row += 1;
      if (isRecord(it)) out.push({ rowNumber: row, obj: it, hintType });
      else invalidRows.push({ rowNumber: row, code: 'INVALID_ROW_SHAPE', message: `${key} öğesi nesne olmalıdır.` });
    }
  }
  return out;
}

/** YouTube kanal ve oynatma listesi verilerini XSS-güvenli, tekilleştirilmiş `curated_resources` kaydına dönüştürür. */
export function normalizeYoutubeResourcesPayload(input: {
  format: 'json' | 'csv'; payloadText?: string; rawData?: unknown;
}): YoutubeNormalizationResult {
  const warnings: CatalogRowIssue[] = [];
  const invalidRows: CatalogRowIssue[] = [];
  const rows = collectListFromPayload(input, invalidRows, ['channels', 'playlists', 'resources', 'items']);
  const byId = new Map<string, NormalizedCuratedYoutubeResource>();
  let mergedDuplicates = 0;

  for (const { rowNumber, obj, hintType } of rows) {
    const rawType = cleanStr(pick(obj, ['tur', 'type', 'resourceType', 'resource_type'])).toLowerCase();
    const rawUrl = pick(obj, ['url', 'link', 'playlistUrl', 'playlist_url', 'channelUrl', 'channel_url']);
    const rawPl = pick(obj, ['playlistId', 'playlist_id']) ?? rawUrl;
    const playlistId = extractYoutubePlaylistId(rawPl);
    const chIdentity = extractYoutubeChannelIdentity(pick(obj, ['channelHandle', 'channel_handle', 'handle', 'channelId', 'channel_id']) ?? rawUrl);
    const isPlaylist = Boolean(playlistId) || rawType.includes('playlist') || hintType === 'youtube_playlist';
    const resourceType: 'youtube_channel' | 'youtube_playlist' = isPlaylist && playlistId ? 'youtube_playlist' : 'youtube_channel';
    const safeUrl = sanitizeSafeHttpUrl(rawUrl) ?? (resourceType === 'youtube_playlist' && playlistId ? `https://www.youtube.com/playlist?list=${playlistId}` : chIdentity.canonicalUrl);
    if (!safeUrl || (resourceType === 'youtube_channel' && !chIdentity.canonicalUrl)) {
      invalidRows.push({ rowNumber, code: 'MISSING_VALID_YOUTUBE_URL', message: 'Geçerli YouTube URL veya kanal/liste kimliği eksik.' }); continue;
    }
    const channelName = cleanStr(pick(obj, ['kanal', 'channel', 'channelName', 'channel_name', 'author'])) || chIdentity.channelHandle || '';
    const title = cleanStr(pick(obj, ['baslik', 'title', 'ad', 'name'])) || (resourceType === 'youtube_channel' ? channelName : '');
    if (!title) { invalidRows.push({ rowNumber, code: 'MISSING_TITLE', message: 'Başlık ve kanal adı boş.' }); continue; }
    const subjectTitle = cleanStr(pick(obj, ['ders', 'subject', 'brans', 'subjectTitle', 'subject_title'])) || null;
    const subjectId = subjectTitle ? slugifyTurkishKey(subjectTitle) || null : null;
    const levelCodes = parseStringList(pick(obj, ['seviye', 'seviyeler', 'level', 'levels', 'levelCodes', 'level_codes'])).map((l) => l.toUpperCase());
    const levelIds = Array.from(new Set(levelCodes.map((l) => buildDeterministicCatalogId('lvl', [l])))).sort();
    const tags = Array.from(new Set(parseStringList(pick(obj, ['etiketler', 'tags'])).map((t) => slugifyTurkishKey(t)).filter(Boolean))).sort();
    const id = resourceType === 'youtube_playlist' && playlistId ? `yt_pl_${playlistId}` : buildDeterministicCatalogId('yt_ch', [chIdentity.channelId ?? chIdentity.channelHandle ?? safeUrl ?? channelName]);
    const description = cleanStr(pick(obj, ['aciklama', 'description'])) || null;
    const rawVideos = Array.isArray(obj['videos']) ? obj['videos'].slice(0, 300) : [];
    const videos: NormalizedYoutubeEpisodeItem[] = [];
    rawVideos.forEach((v, vIdx) => {
      if (!isRecord(v)) return;
      const vTitle = cleanStr(pick(v, ['title', 'baslik', 'name']));
      if (!vTitle) return;
      const vUrl = sanitizeSafeHttpUrl(pick(v, ['videoUrl', 'url', 'link'])) ?? safeUrl;
      const durMin = nonNegInt(pick(v, ['durationMinutes', 'sure_dk']));
      const durSec = nonNegInt(pick(v, ['durationSeconds', 'sure_sn'])) ?? (durMin !== null ? durMin * 60 : 0);
      const topicId = cleanStr(pick(v, ['topicId', 'topic_id'])) || null;
      videos.push({
        id: cleanStr(pick(v, ['id'])) || `vid_${vIdx + 1}`,
        title: vTitle,
        videoUrl: vUrl,
        ...(topicId ? { topicId } : {}),
        durationSeconds: durSec,
        sortOrder: nonNegInt(pick(v, ['sortOrder', 'order', 'sira'])) ?? vIdx + 1,
      });
    });
    const prev = byId.get(id);
    if (prev) {
      mergedDuplicates += 1;
      warnings.push({ rowNumber, code: 'DUPLICATE_RESOURCE_MERGED', message: `Tekrarlanan YouTube kaynağı birleştirildi: ${title}` });
      prev.levelCodes = Array.from(new Set([...prev.levelCodes, ...levelCodes])).sort();
      prev.levelIds = Array.from(new Set([...prev.levelIds, ...levelIds])).sort();
      prev.tags = Array.from(new Set([...prev.tags, ...tags])).sort();
      if (videos.length > 0 && (!prev.videos || prev.videos.length === 0)) prev.videos = videos;
      prev.searchTokens = buildTurkishSearchTokens([prev.title, prev.channelName, prev.subjectTitle, ...prev.levelCodes, ...prev.tags], 40);
      continue;
    }
    byId.set(id, {
      id, resourceType, title, channelName: channelName || title, channelHandle: chIdentity.channelHandle,
      channelId: chIdentity.channelId, playlistId: resourceType === 'youtube_playlist' ? playlistId : null,
      url: safeUrl, subjectId, subjectTitle, levelIds, levelCodes: [...levelCodes].sort(),
      videoCount: nonNegInt(pick(obj, ['video_sayisi', 'videoCount', 'video_count', 'totalVideos'])) ?? (videos.length > 0 ? videos.length : null),
      totalDurationMinutes: nonNegInt(pick(obj, ['sure_dk', 'totalDurationMinutes', 'total_duration_minutes'])),
      tags, description,
      ...(videos.length > 0 ? { videos } : {}),
      searchTokens: buildTurkishSearchTokens([title, channelName, subjectTitle, ...levelCodes, ...tags], 40),
      orderIndex: nonNegInt(pick(obj, ['sira', 'orderIndex', 'order_index'])) ?? byId.size + 1,
      isActive: pick(obj, ['isActive', 'aktif']) !== false, isDeleted: false, contentHash: '',
    });
  }

  let channelCount = 0;
  let playlistCount = 0;
  const items = Array.from(byId.values()).map((item) => {
    if (item.resourceType === 'youtube_channel') channelCount += 1; else playlistCount += 1;
    const { contentHash: _ignored, ...rest } = item;
    const clean = stripUndefinedDeep(rest);
    return stripUndefinedDeep({ ...clean, contentHash: computeCanonicalSha256(clean) });
  });
  return { items, warnings, invalidRows, stats: { rawRowCount: rows.length, channelCount, playlistCount, mergedDuplicates } };
}

/** Türkçe ondalık virgüllü taban puanları (`'452,35'`, `452.35`) güvenli sayıya çevirir; `'Dolmadı'` / `<= 0` için `null` döner. */
export function parseTurkishScore(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 1000) / 1000 : null;
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s || /^(-+|dolmad[ıi]|bos|yok)$/i.test(s)) return null;
  const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;
  const num = Number(normalized);
  return Number.isFinite(num) && num > 0 ? Math.round(num * 1000) / 1000 : null;
}

/** Türkçe binlik noktalı/boşluklu başarı sıralarını (`'12.450'`, `'12 450'`) tam sayıya çevirir; geçersiz/dolmadı için `null` döner. */
export function parseTurkishRank(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? Math.trunc(raw) : null;
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s || /^(-+|dolmad[ıi]|bos|yok)$/i.test(s)) return null;
  const digits = s.replace(/[.\s,]/g, '');
  if (!/^\d+$/.test(digits)) return null;
  const num = Number(digits);
  return Number.isFinite(num) && num > 0 ? Math.trunc(num) : null;
}

function parseUniType(raw: unknown): GuidanceUniversityType {
  const s = slugifyTurkishKey(cleanStr(raw));
  if (s.includes('devlet')) return 'devlet';
  if (s.includes('vakif') || s.includes('ozel')) return 'vakif';
  if (s.includes('kktc') || s.includes('kibris')) return 'kktc';
  if (s.includes('yurtdisi') || s.includes('yurt-disi')) return 'yurtdisi';
  return 'other';
}

/** Tercih Robotu üniversite/bölüm verilerini normalize eder ve `guidance_departments` için SHA-256 mühürler. */
export function normalizeTercihDepartmentsPayload(input: {
  format: 'json' | 'csv'; payloadText?: string; rawData?: unknown;
}): TercihNormalizationResult {
  const warnings: CatalogRowIssue[] = [];
  const invalidRows: CatalogRowIssue[] = [];
  const rows = collectListFromPayload(input, invalidRows, ['departments', 'programs', 'items']);
  const byId = new Map<string, NormalizedGuidanceDepartment>();
  let mergedDuplicates = 0;

  for (const { rowNumber, obj } of rows) {
    const universityName = cleanStr(pick(obj, ['universite', 'university', 'universityName', 'university_name']));
    const departmentName = cleanStr(pick(obj, ['bolum', 'program', 'department', 'departmentName', 'department_name']));
    if (!universityName || !departmentName) { invalidRows.push({ rowNumber, code: 'MISSING_UNIVERSITY_OR_DEPARTMENT', message: 'Üniversite veya bölüm adı boş.' }); continue; }
    const rawCode = cleanStr(pick(obj, ['program_kodu', 'programCode', 'program_code', 'kod', 'osym_kodu']));
    const programCode = /^[A-Za-z0-9_-]{3,24}$/.test(rawCode) ? rawCode : null;
    const scoreSlug = slugifyTurkishKey(cleanStr(pick(obj, ['puan_turu', 'scoreType', 'score_type'])));
    const scoreType: GuidanceScoreType = SCORE_MAP[scoreSlug] ?? 'OTHER';
    const city = cleanStr(pick(obj, ['sehir', 'il', 'city'])) || 'Belirtilmedi';
    const facultyName = cleanStr(pick(obj, ['fakulte', 'faculty', 'facultyName', 'faculty_name'])) || null;
    const scholarshipType = cleanStr(pick(obj, ['burs', 'ucret', 'scholarshipType', 'scholarship_type'])) || null;
    const educationType = cleanStr(pick(obj, ['ogretim_turu', 'educationType', 'education_type'])) || null;
    const id = programCode ? buildDeterministicCatalogId('dep', [programCode]) : buildDeterministicCatalogId('dep', [universityName, departmentName, scoreType, scholarshipType ?? '', educationType ?? '', city]);
    if (byId.has(id)) { mergedDuplicates += 1; warnings.push({ rowNumber, code: 'DUPLICATE_DEPARTMENT_MERGED', message: `Tekrarlanan bölüm güncellendi: ${universityName} - ${departmentName}` }); }
    byId.set(id, {
      id, programCode, universityName, universityType: parseUniType(pick(obj, ['universite_turu', 'universityType', 'university_type', 'tur'])),
      city, citySlug: slugifyTurkishKey(city) || 'belirtilmedi', facultyName, departmentName,
      departmentSlug: slugifyTurkishKey(departmentName) || 'bolum', scoreType, scholarshipType, educationType,
      durationYears: nonNegInt(pick(obj, ['sure', 'durationYears', 'duration_years'])),
      year: nonNegInt(pick(obj, ['yil', 'year'])),
      quota: nonNegInt(pick(obj, ['kontenjan', 'quota'])),
      minScore: parseTurkishScore(pick(obj, ['taban_puan', 'minScore', 'min_score', 'puan'])),
      minRank: parseTurkishRank(pick(obj, ['basari_sirasi', 'siralama', 'minRank', 'min_rank', 'sira'])),
      searchTokens: buildTurkishSearchTokens([universityName, departmentName, city, facultyName, scoreType, scholarshipType, programCode], 36),
      isActive: pick(obj, ['isActive', 'aktif']) !== false, isDeleted: false, contentHash: '',
    });
  }

  const byScoreType: Record<GuidanceScoreType, number> = { SAY: 0, EA: 0, SOZ: 0, DIL: 0, TYT: 0, OTHER: 0 };
  const items = Array.from(byId.values()).map((item) => {
    byScoreType[item.scoreType] += 1;
    const { contentHash: _ignored, ...rest } = item;
    const clean = stripUndefinedDeep(rest);
    return stripUndefinedDeep({ ...clean, contentHash: computeCanonicalSha256(clean) });
  });
  return { items, warnings, invalidRows, stats: { rawRowCount: rows.length, departmentCount: items.length, mergedDuplicates, byScoreType } };
}
