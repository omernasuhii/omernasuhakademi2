// FILE: src/lib/utils/course-media.ts

export interface SafeCourseUrlResult {
  valid: boolean;
  normalizedUrl: string | null;
  reason?: string;
}

export interface EmbeddableVideoInfo {
  kind: 'youtube' | 'vimeo' | 'direct_video' | 'external';
  embedUrl: string | null;
  safeUrl: string | null;
}

const DIRECT_VIDEO_EXTENSIONS = ['.mp4', '.webm', '.ogg', '.m4v', '.mov'];

/**
 * Saf Fonksiyon: Kurs görselleri, video linkleri, canlı yayın URL'leri ve ders ekleri için
 * yalnızca geçerli `https://` protokolüne izin verir (`javascript:`, `data:`, `file:`, `http:` engellenir).
 */
export function validateSafeCourseUrl(
  rawUrl: string | null | undefined,
  options: { allowEmpty?: boolean } = { allowEmpty: true }
): SafeCourseUrlResult {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) {
    return options.allowEmpty !== false
      ? { valid: true, normalizedUrl: null }
      : {
          valid: false,
          normalizedUrl: null,
          reason: 'URL alanı boş bırakılamaz.',
        };
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('file:')
  ) {
    return {
      valid: false,
      normalizedUrl: null,
      reason: 'Güvenlik nedeniyle bu URL şemasına izin verilmiyor.',
    };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return {
        valid: false,
        normalizedUrl: null,
        reason: 'Yalnızca güvenli https:// bağlantıları kabul edilir.',
      };
    }
    return {
      valid: true,
      normalizedUrl: parsed.toString(),
    };
  } catch {
    return {
      valid: false,
      normalizedUrl: null,
      reason: 'Geçerli bir https:// URL adresi giriniz.',
    };
  }
}

/**
 * Saf Fonksiyon: YouTube, Vimeo veya doğrudan video (Storage MP4/WebM) URL'lerini
 * güvenli iframe/video oynatıcı bilgisine dönüştürür.
 */
export function toEmbeddableVideoInfo(
  rawUrl: string | null | undefined
): EmbeddableVideoInfo {
  const checked = validateSafeCourseUrl(rawUrl, { allowEmpty: true });
  if (!checked.valid || !checked.normalizedUrl) {
    return { kind: 'external', embedUrl: null, safeUrl: null };
  }

  const safeUrl = checked.normalizedUrl;
  try {
    const parsed = new URL(safeUrl);
    const host = parsed.hostname.toLowerCase();

    if (
      host === 'youtube.com' ||
      host === 'www.youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'youtube-nocookie.com' ||
      host === 'www.youtube-nocookie.com'
    ) {
      const vParam = parsed.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{6,20}$/.test(vParam)) {
        return {
          kind: 'youtube',
          embedUrl: `https://www.youtube-nocookie.com/embed/${vParam}?rel=0`,
          safeUrl,
        };
      }
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (
        (segments[0] === 'embed' || segments[0] === 'shorts' || segments[0] === 'live') &&
        segments[1] &&
        /^[a-zA-Z0-9_-]{6,20}$/.test(segments[1])
      ) {
        return {
          kind: 'youtube',
          embedUrl: `https://www.youtube-nocookie.com/embed/${segments[1]}?rel=0`,
          safeUrl,
        };
      }
    }

    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      if (id && /^[a-zA-Z0-9_-]{6,20}$/.test(id)) {
        return {
          kind: 'youtube',
          embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0`,
          safeUrl,
        };
      }
    }

    if (host === 'vimeo.com' || host === 'www.vimeo.com' || host === 'player.vimeo.com') {
      const segments = parsed.pathname.split('/').filter(Boolean);
      const numericId = [...segments].reverse().find((seg) => /^\d{5,15}$/.test(seg));
      if (numericId) {
        return {
          kind: 'vimeo',
          embedUrl: `https://player.vimeo.com/video/${numericId}`,
          safeUrl,
        };
      }
    }

    const lowerPath = parsed.pathname.toLowerCase();
    if (
      DIRECT_VIDEO_EXTENSIONS.some((ext) => lowerPath.endsWith(ext)) ||
      host.includes('firebasestorage.googleapis.com')
    ) {
      return {
        kind: 'direct_video',
        embedUrl: safeUrl,
        safeUrl,
      };
    }
  } catch {
    return { kind: 'external', embedUrl: null, safeUrl };
  }

  return { kind: 'external', embedUrl: null, safeUrl };
}

/**
 * Saf Fonksiyon: Ders listesinin toplam ders sayısını ve toplam süresini (dakika) hesaplar.
 */
export function computeCourseTotalStats(
  lessons: ReadonlyArray<{ durationSeconds: number }>
): { totalLessons: number; totalDurationMinutes: number } {
  const totalLessons = lessons.length;
  const totalSeconds = lessons.reduce(
    (sum, item) => sum + Math.max(0, Number(item.durationSeconds) || 0),
    0
  );
  const totalDurationMinutes =
    totalSeconds > 0 ? Math.max(1, Math.round(totalSeconds / 60)) : 0;
  return { totalLessons, totalDurationMinutes };
}

/**
 * Saf Fonksiyon: Saniye cinsinden süreyi okunabilir MM:SS veya saat:dakika biçimine çevirir.
 */
export function formatLessonDuration(durationSeconds: number): string {
  const safe = Math.max(0, Math.round(Number(durationSeconds) || 0));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${hours} sa ${String(mins).padStart(2, '0')} dk`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
