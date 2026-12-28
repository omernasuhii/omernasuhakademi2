// FILE: src/lib/utils/legacy-curriculum-normalizer.ts
import {
  buildDeterministicCatalogId, computeCanonicalSha256, normalizeTurkishWhitespace, parseCsvRows, slugifyTurkishKey,
} from './catalog-key-utils';
import { stripUndefinedDeep, toFiniteNumber } from './firestore-safe';

export type ElectiveGroupKey = 'din_kulturu' | 'felsefe_grubu' | null;
export type SubtopicDifficulty = 'easy' | 'medium' | 'hard' | null;
export type ExamCategoryKey = 'YKS' | 'LGS' | 'KPSS' | 'SCHOOL' | 'OTHER';
export type ImportIssueCode =
  | 'MISSING_LEVEL' | 'MISSING_SUBJECT' | 'MISSING_TOPIC' | 'INVALID_JSON'
  | 'INVALID_ROW_SHAPE' | 'DUPLICATE_TOPIC_MERGED' | 'DUPLICATE_SUBTOPIC_SKIPPED' | 'INVALID_NUMBER_COERCED';

export interface ImportRowIssue { rowNumber: number; code: ImportIssueCode; message: string; rawPreview?: string; }
export interface NormalizedLevelSubjectBlueprint {
  subjectId: string; subjectTitle: string; questionCount: number; applicableTrackIds: string[]; electiveGroup: ElectiveGroupKey;
}
export interface NormalizedCurriculumLevel {
  id: string; code: string; title: string; examCategory: ExamCategoryKey; orderIndex: number;
  totalQuestionCount: number; effectiveQuestionsPerStudent: number; defaultDurationMinutes: number;
  rhythmTickSeconds: number; subjectBlueprints: NormalizedLevelSubjectBlueprint[];
  isActive: boolean; isDeleted: false; contentHash: string;
}
export interface NormalizedCurriculumSubject {
  id: string; levelId: string; title: string; normalizedTitle: string; orderIndex: number;
  questionCount: number; applicableTrackIds: string[]; electiveGroup: ElectiveGroupKey;
  isActive: boolean; isDeleted: false; contentHash: string;
}
export interface NormalizedCurriculumSubtopic {
  id: string; title: string; orderIndex: number; estimatedMinutes: number | null; difficulty: SubtopicDifficulty; isActive: boolean;
}
export interface NormalizedCurriculumTopic {
  id: string; levelId: string; subjectId: string; title: string; normalizedTitle: string; orderIndex: number;
  applicableTrackIds: string[]; electiveGroup: ElectiveGroupKey; estimatedMinutes: number | null;
  subtopics: NormalizedCurriculumSubtopic[]; isActive: boolean; isDeleted: false; contentHash: string;
}
export interface CurriculumNormalizationStats {
  rawRowCount: number; levelCount: number; subjectCount: number; topicCount: number;
  subtopicCount: number; mergedDuplicateTopics: number; skippedDuplicateSubtopics: number;
}
export interface CurriculumNormalizationResult {
  levels: NormalizedCurriculumLevel[]; subjects: NormalizedCurriculumSubject[]; topics: NormalizedCurriculumTopic[];
  warnings: ImportRowIssue[]; invalidRows: ImportRowIssue[]; stats: CurriculumNormalizationStats;
}
interface RawRecord {
  rowNumber: number; levelTitle: string; levelCode?: string; subjectTitle: string; topicTitle: string;
  subtopics: Array<{ title: string; estimatedMinutes?: unknown; difficulty?: unknown; orderIndex?: unknown }>;
  tracks?: unknown; electiveGroup?: unknown; questionCount?: unknown;
  estimatedMinutes?: unknown; orderIndex?: unknown; durationMinutes?: unknown;
}
type LevelMeta = { code?: string; durationMinutes?: unknown; orderIndex?: unknown };
type SubjectMeta = { questionCount?: unknown; tracks?: unknown; electiveGroup?: unknown; orderIndex?: unknown };

const TRACK_ALIASES: Readonly<Record<string, string>> = {
  sayisal: 'SAY', say: 'SAY', 'esit-agirlik': 'EA', ea: 'EA', tm: 'EA', sozel: 'SOZ', soz: 'SOZ', ts: 'SOZ',
  dil: 'DIL', ydt: 'DIL', tyt: 'TYT', lgs: 'LGS', kpss: 'KPSS', ortak: 'COMMON', common: 'COMMON', genel: 'COMMON',
};

/** Alan etiketlerini kanonik kodlara (`SAY`, `EA`, `SOZ`, `DIL`, `TYT`, `LGS`, `KPSS`, `COMMON`) dönüştürür. */
export function normalizeTrackList(rawTracks: unknown): string[] {
  const parts = Array.isArray(rawTracks)
    ? rawTracks.filter((x): x is string => typeof x === 'string')
    : typeof rawTracks === 'string' ? rawTracks.split(/[,;|/]+/) : [];
  const unique = new Set<string>();
  for (const part of parts) {
    const slug = slugifyTurkishKey(part);
    if (slug) unique.add(TRACK_ALIASES[slug] ?? slug.replace(/-/g, '_').toUpperCase());
  }
  return Array.from(unique).sort();
}

function parseElectiveGroup(explicitElective: unknown, subjectSlug: string): ElectiveGroupKey {
  if (explicitElective === 'din_kulturu' || explicitElective === 'felsefe_grubu') return explicitElective;
  if (typeof explicitElective === 'string') {
    const s = slugifyTurkishKey(explicitElective);
    if (s === 'din-kulturu' || s === 'dkab') return 'din_kulturu';
    if (s === 'felsefe-grubu') return 'felsefe_grubu';
  }
  if (subjectSlug.includes('din-kulturu') || subjectSlug.includes('dkab')) return 'din_kulturu';
  if (['ek-felsefe', 'felsefe-grubu-secmeli', 'secmeli-felsefe'].some((k) => subjectSlug.includes(k))) return 'felsefe_grubu';
  return null;
}

/** Açık alanları koruyarak seviye/ders adına göre AYT alan ve seçmeli grup (`fixDin`) çıkarımı yapar. */
export function inferDefaultTrackAndElective(
  levelCode: string, subjectTitle: string, explicitTracks?: readonly string[], explicitElective?: unknown
): { applicableTrackIds: string[]; electiveGroup: ElectiveGroupKey } {
  const sSlug = slugifyTurkishKey(subjectTitle);
  const electiveGroup = parseElectiveGroup(explicitElective, sSlug);
  const preserved = explicitTracks ? normalizeTrackList(explicitTracks) : [];
  if (preserved.length > 0) return { applicableTrackIds: preserved, electiveGroup };
  const codeUpper = slugifyTurkishKey(levelCode).replace(/-/g, '_').toUpperCase();
  if (codeUpper === 'AYT' || codeUpper.startsWith('AYT_')) {
    if (sSlug.includes('matematik') || sSlug.includes('geometri')) return { applicableTrackIds: ['EA', 'SAY'], electiveGroup };
    if (['fizik', 'kimya', 'biyoloji'].some((k) => sSlug.includes(k))) return { applicableTrackIds: ['SAY'], electiveGroup };
    if (['edebiyat', 'turk-dili', 'tarih-1', 'cografya-1'].some((k) => sSlug.includes(k))) return { applicableTrackIds: ['EA', 'SOZ'], electiveGroup };
    if (['tarih-2', 'cografya-2', 'felsefe', 'din-kulturu', 'psikoloji', 'sosyoloji', 'mantik'].some((k) => sSlug.includes(k))) {
      return { applicableTrackIds: ['SOZ'], electiveGroup };
    }
    if (['ydt', 'ingilizce', 'almanca', 'fransizca'].some((k) => sSlug.includes(k))) return { applicableTrackIds: ['DIL'], electiveGroup };
    return { applicableTrackIds: ['COMMON'], electiveGroup };
  }
  if (codeUpper === 'TYT' || codeUpper === 'LGS' || codeUpper === 'KPSS') return { applicableTrackIds: [codeUpper], electiveGroup };
  return { applicableTrackIds: ['COMMON'], electiveGroup };
}

/** Seviyedeki aktif derslerden toplam/efektif soru sayısı, seçmeli düşümü ve metronom hızını hesaplar. */
export function computeLevelBlueprintSummary(params: {
  subjects: readonly NormalizedCurriculumSubject[]; defaultDurationMinutes?: number;
}): { totalQuestionCount: number; effectiveQuestionsPerStudent: number; rhythmTickSeconds: number; subjectBlueprints: NormalizedLevelSubjectBlueprint[] } {
  let totalQuestionCount = 0;
  let dinSum = 0;
  let felsefeSum = 0;
  const subjectBlueprints = params.subjects.filter((s) => s.isActive && !s.isDeleted).map((s) => {
    const q = Math.max(0, Math.trunc(s.questionCount));
    totalQuestionCount += q;
    if (s.electiveGroup === 'din_kulturu') dinSum += q;
    else if (s.electiveGroup === 'felsefe_grubu') felsefeSum += q;
    return { subjectId: s.id, subjectTitle: s.title, questionCount: q, applicableTrackIds: [...s.applicableTrackIds], electiveGroup: s.electiveGroup };
  });
  const effectiveQuestionsPerStudent = dinSum > 0 && felsefeSum > 0
    ? Math.max(0, totalQuestionCount - Math.min(dinSum, felsefeSum)) : totalQuestionCount;
  const duration = Math.max(0, toFiniteNumber(params.defaultDurationMinutes, 0));
  const rhythmTickSeconds = effectiveQuestionsPerStudent > 0 && duration > 0
    ? Math.max(15, Math.round((duration * 60) / effectiveQuestionsPerStudent)) : 60;
  return { totalQuestionCount, effectiveQuestionsPerStudent, rhythmTickSeconds, subjectBlueprints };
}

const isPlainRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
function pickField(obj: Record<string, unknown>, keys: readonly string[]): unknown {
  for (const k of keys) if (obj[k] !== undefined) return obj[k];
  const bySlug = new Map<string, unknown>();
  for (const [k, v] of Object.entries(obj)) bySlug.set(slugifyTurkishKey(k).replace(/-/g, '_'), v);
  for (const k of keys) { const hit = bySlug.get(slugifyTurkishKey(k).replace(/-/g, '_')); if (hit !== undefined) return hit; }
  return undefined;
}
function parseOptionalInt(val: unknown, rowNumber: number, fieldName: string, warnings: ImportRowIssue[], minVal = 0): number | null {
  if (val === undefined || val === null || (typeof val === 'string' && val.trim() === '')) return null;
  const raw = typeof val === 'number' ? val : typeof val === 'string' ? Number(val.trim()) : Number.NaN;
  const num = Number.isFinite(raw) ? toFiniteNumber(raw, minVal - 1) : minVal - 1;
  if (num < minVal) {
    warnings.push({ rowNumber, code: 'INVALID_NUMBER_COERCED', message: `${fieldName} geçersiz sayı.`, rawPreview: String(val).slice(0, 60) });
    return null;
  }
  return Math.trunc(num);
}
function parseDifficulty(val: unknown): SubtopicDifficulty {
  const s = typeof val === 'string' ? slugifyTurkishKey(val) : '';
  return s === 'easy' || s === 'kolay' ? 'easy' : s === 'medium' || s === 'orta' ? 'medium' : s === 'hard' || s === 'zor' ? 'hard' : null;
}
function extractSubtopics(rawSub: unknown, rawSubs: unknown): RawRecord['subtopics'] {
  const out: RawRecord['subtopics'] = [];
  const pushStr = (text: string) => text.split(/[|;]+/).forEach((p) => { const c = normalizeTurkishWhitespace(p); if (c) out.push({ title: c }); });
  if (typeof rawSub === 'string') pushStr(rawSub);
  if (Array.isArray(rawSubs)) {
    for (const item of rawSubs) {
      if (typeof item === 'string') pushStr(item);
      else if (isPlainRecord(item)) {
        const title = normalizeTurkishWhitespace(String(pickField(item, ['title', 'name', 'alt_konu', 'subtopic']) ?? ''));
        if (title) out.push({ title, estimatedMinutes: pickField(item, ['estimatedMinutes', 'estimated_minutes', 'sure_dk', 'sure']), difficulty: pickField(item, ['difficulty', 'zorluk']), orderIndex: pickField(item, ['orderIndex', 'order_index', 'sira']) });
      }
    }
  } else if (typeof rawSubs === 'string') pushStr(rawSubs);
  return out;
}
function inferLevelMeta(levelTitle: string, explicitCode?: string): { code: string; examCategory: ExamCategoryKey; defaultDuration: number } {
  const slug = slugifyTurkishKey(explicitCode || levelTitle);
  const code = (slug.replace(/-/g, '_').toUpperCase() || 'LEVEL').slice(0, 24);
  if (code === 'TYT' || code.startsWith('TYT_')) return { code, examCategory: 'YKS', defaultDuration: 165 };
  if (code === 'AYT' || code.startsWith('AYT_')) return { code, examCategory: 'YKS', defaultDuration: 180 };
  if (code === 'YDT' || code === 'YKS') return { code, examCategory: 'YKS', defaultDuration: 120 };
  if (code === 'LGS' || code.startsWith('LGS_')) return { code, examCategory: 'LGS', defaultDuration: 155 };
  if (code === 'KPSS' || code.startsWith('KPSS_')) return { code, examCategory: 'KPSS', defaultDuration: 130 };
  return { code, examCategory: /\d/.test(code) || slug.includes('sinif') ? 'SCHOOL' : 'OTHER', defaultDuration: 0 };
}
function toRawRecord(rowNumber: number, obj: Record<string, unknown>, fbLevel = '', fbSubject = ''): RawRecord {
  const str = (v: unknown, fb = '') => normalizeTurkishWhitespace(typeof v === 'string' || typeof v === 'number' ? String(v) : fb);
  return {
    rowNumber,
    levelTitle: str(pickField(obj, ['level', 'levelTitle', 'level_title', 'seviye', 'sinif', 'examLevel', 'exam_level']), fbLevel),
    levelCode: str(pickField(obj, ['levelCode', 'level_code', 'seviye_kodu', 'code'])) || undefined,
    subjectTitle: str(pickField(obj, ['subject', 'subjectTitle', 'subject_title', 'ders', 'brans', 'branch']), fbSubject),
    topicTitle: str(pickField(obj, ['topic', 'topicTitle', 'topic_title', 'konu', 'unit', 'title', 'name'])),
    subtopics: extractSubtopics(pickField(obj, ['subtopic', 'alt_konu', 'altkonu']), pickField(obj, ['subtopics', 'alt_konular'])),
    tracks: pickField(obj, ['applicableTrackIds', 'applicable_track_ids', 'tracks', 'alan', 'alanlar']),
    electiveGroup: pickField(obj, ['electiveGroup', 'elective_group', 'secmeli']),
    questionCount: pickField(obj, ['questionCount', 'question_count', 'soru_sayisi', 'soru']),
    estimatedMinutes: pickField(obj, ['estimatedMinutes', 'estimated_minutes', 'sure_dk', 'sure']),
    orderIndex: pickField(obj, ['orderIndex', 'order_index', 'sira']),
    durationMinutes: pickField(obj, ['durationMinutes', 'duration_minutes', 'defaultDurationMinutes', 'default_duration_minutes', 'sinav_suresi_dk', 'sinav_suresi']),
  };
}
function collectJsonRecords(parsed: unknown, invalidRows: ImportRowIssue[]) {
  const records: RawRecord[] = [];
  const levelMetaMap = new Map<string, LevelMeta>();
  const subjectMetaMap = new Map<string, SubjectMeta>();
  if (Array.isArray(parsed)) {
    parsed.forEach((item, idx) => isPlainRecord(item)
      ? records.push(toRawRecord(idx + 1, item))
      : invalidRows.push({ rowNumber: idx + 1, code: 'INVALID_ROW_SHAPE', message: 'Dizi öğesi nesne olmalıdır.', rawPreview: String(item).slice(0, 60) }));
    return { records, levelMetaMap, subjectMetaMap };
  }
  if (!isPlainRecord(parsed)) {
    invalidRows.push({ rowNumber: 1, code: 'INVALID_ROW_SHAPE', message: 'JSON kökü dizi veya nesne olmalıdır.' });
    return { records, levelMetaMap, subjectMetaMap };
  }
  if (Array.isArray(parsed['topics']) || Array.isArray(parsed['levels']) || Array.isArray(parsed['subjects'])) {
    for (const l of Array.isArray(parsed['levels']) ? parsed['levels'] : []) {
      if (!isPlainRecord(l)) continue;
      const t = normalizeTurkishWhitespace(String(pickField(l, ['title', 'name', 'level', 'seviye']) ?? ''));
      if (t) levelMetaMap.set(buildDeterministicCatalogId('lvl', [t]), { code: typeof l['code'] === 'string' ? l['code'] : undefined, orderIndex: l['orderIndex'], durationMinutes: pickField(l, ['defaultDurationMinutes', 'durationMinutes', 'sinav_suresi_dk']) });
    }
    for (const s of Array.isArray(parsed['subjects']) ? parsed['subjects'] : []) {
      if (!isPlainRecord(s)) continue;
      const lT = normalizeTurkishWhitespace(String(pickField(s, ['levelTitle', 'level', 'seviye']) ?? ''));
      const sT = normalizeTurkishWhitespace(String(pickField(s, ['title', 'name', 'subject', 'ders']) ?? ''));
      if (lT && sT) subjectMetaMap.set(buildDeterministicCatalogId('sub', [lT, sT]), { questionCount: pickField(s, ['questionCount', 'soru_sayisi']), orderIndex: s['orderIndex'], tracks: pickField(s, ['applicableTrackIds', 'tracks', 'alan']), electiveGroup: pickField(s, ['electiveGroup', 'secmeli']) });
    }
    (Array.isArray(parsed['topics']) ? parsed['topics'] : []).forEach((item, idx) => isPlainRecord(item) ? records.push(toRawRecord(idx + 1, item)) : invalidRows.push({ rowNumber: idx + 1, code: 'INVALID_ROW_SHAPE', message: 'topics öğesi nesne olmalıdır.' }));
    return { records, levelMetaMap, subjectMetaMap };
  }
  let row = 0;
  for (const [lvlKey, subsVal] of Object.entries(parsed)) {
    if (!isPlainRecord(subsVal)) { invalidRows.push({ rowNumber: ++row, code: 'INVALID_ROW_SHAPE', message: `${lvlKey} ders nesnesi yok.` }); continue; }
    for (const [subKey, topicsVal] of Object.entries(subsVal)) {
      if (!Array.isArray(topicsVal)) { invalidRows.push({ rowNumber: ++row, code: 'INVALID_ROW_SHAPE', message: `${lvlKey}/${subKey} dizi değil.` }); continue; }
      for (const entry of topicsVal) {
        row += 1;
        if (typeof entry === 'string') records.push(toRawRecord(row, { title: entry }, lvlKey, subKey));
        else if (isPlainRecord(entry)) records.push(toRawRecord(row, entry, lvlKey, subKey));
        else invalidRows.push({ rowNumber: row, code: 'INVALID_ROW_SHAPE', message: 'Konu öğesi metin veya nesne olmalıdır.' });
      }
    }
  }
  return { records, levelMetaMap, subjectMetaMap };
}

/** CSV veya 3 farklı JSON biçimindeki müfredat + alt konu verisini tekilleştirip SHA-256 ile mühürler. */
export function normalizeCurriculumImportPayload(input: {
  format: 'json' | 'csv'; payloadText?: string; rawData?: unknown;
}): CurriculumNormalizationResult {
  const warnings: ImportRowIssue[] = [];
  const invalidRows: ImportRowIssue[] = [];
  let records: RawRecord[] = [];
  let levelMetaMap = new Map<string, LevelMeta>();
  let subjectMetaMap = new Map<string, SubjectMeta>();

  if (input.format === 'csv') {
    records = parseCsvRows(input.payloadText ?? '').rows.map((r) => toRawRecord(r.rowNumber, r.values));
  } else {
    let parsed: unknown = input.rawData;
    if (typeof input.payloadText === 'string' && input.payloadText.trim().length > 0) {
      try { parsed = JSON.parse(input.payloadText); } catch (err) {
        invalidRows.push({ rowNumber: 1, code: 'INVALID_JSON', message: err instanceof Error ? err.message : 'Geçersiz JSON.' });
        return { levels: [], subjects: [], topics: [], warnings, invalidRows, stats: { rawRowCount: 0, levelCount: 0, subjectCount: 0, topicCount: 0, subtopicCount: 0, mergedDuplicateTopics: 0, skippedDuplicateSubtopics: 0 } };
      }
    }
    ({ records, levelMetaMap, subjectMetaMap } = collectJsonRecords(parsed, invalidRows));
  }

  const levelDrafts = new Map<string, { id: string; title: string; code: string; examCategory: ExamCategoryKey; durationMinutes: number; orderIndex: number | null }>();
  const subjectDrafts = new Map<string, { id: string; levelId: string; title: string; normalizedTitle: string; questionCount: number; tracks: string[]; electiveGroup: ElectiveGroupKey; orderIndex: number | null }>();
  const topicDrafts = new Map<string, { id: string; levelId: string; subjectId: string; title: string; normalizedTitle: string; tracks: string[]; electiveGroup: ElectiveGroupKey; estimatedMinutes: number | null; orderIndex: number | null; subtopics: NormalizedCurriculumSubtopic[]; subtopicSlugs: Set<string> }>();
  let mergedDuplicateTopics = 0;
  let skippedDuplicateSubtopics = 0;

  for (const rec of records) {
    if (!rec.levelTitle) { invalidRows.push({ rowNumber: rec.rowNumber, code: 'MISSING_LEVEL', message: 'Seviye alanı boş.' }); continue; }
    if (!rec.subjectTitle) { invalidRows.push({ rowNumber: rec.rowNumber, code: 'MISSING_SUBJECT', message: 'Ders alanı boş.' }); continue; }
    if (!rec.topicTitle) { invalidRows.push({ rowNumber: rec.rowNumber, code: 'MISSING_TOPIC', message: 'Konu alanı boş.' }); continue; }

    const levelId = buildDeterministicCatalogId('lvl', [rec.levelTitle]);
    const subjectId = buildDeterministicCatalogId('sub', [rec.levelTitle, rec.subjectTitle]);
    const topicId = buildDeterministicCatalogId('top', [rec.levelTitle, rec.subjectTitle, rec.topicTitle]);
    const lMeta = levelMetaMap.get(levelId);
    const inferredLevel = inferLevelMeta(rec.levelTitle, rec.levelCode || lMeta?.code);
    const durationVal = parseOptionalInt(rec.durationMinutes ?? lMeta?.durationMinutes, rec.rowNumber, 'durationMinutes', warnings, 0);
    const lvlDraft = levelDrafts.get(levelId);
    if (!lvlDraft) levelDrafts.set(levelId, { id: levelId, title: rec.levelTitle, code: inferredLevel.code, examCategory: inferredLevel.examCategory, durationMinutes: durationVal ?? inferredLevel.defaultDuration, orderIndex: parseOptionalInt(lMeta?.orderIndex, rec.rowNumber, 'levelOrderIndex', warnings, 1) });
    else if (durationVal !== null) lvlDraft.durationMinutes = durationVal;

    const sMeta = subjectMetaMap.get(subjectId);
    const rowTracks = normalizeTrackList(rec.tracks ?? sMeta?.tracks);
    const rule = inferDefaultTrackAndElective(inferredLevel.code, rec.subjectTitle, rowTracks, rec.electiveGroup ?? sMeta?.electiveGroup);
    const qCount = parseOptionalInt(rec.questionCount ?? sMeta?.questionCount, rec.rowNumber, 'questionCount', warnings, 0);
    const subDraft = subjectDrafts.get(subjectId);
    if (!subDraft) subjectDrafts.set(subjectId, { id: subjectId, levelId, title: rec.subjectTitle, normalizedTitle: slugifyTurkishKey(rec.subjectTitle), questionCount: qCount ?? 0, tracks: rule.applicableTrackIds, electiveGroup: rule.electiveGroup, orderIndex: parseOptionalInt(sMeta?.orderIndex, rec.rowNumber, 'subjectOrderIndex', warnings, 1) });
    else {
      if (qCount !== null && qCount > 0) subDraft.questionCount = qCount;
      if (rowTracks.length > 0) subDraft.tracks = Array.from(new Set([...subDraft.tracks, ...rowTracks])).sort();
      if (rule.electiveGroup && !subDraft.electiveGroup) subDraft.electiveGroup = rule.electiveGroup;
    }

    const estMin = parseOptionalInt(rec.estimatedMinutes, rec.rowNumber, 'estimatedMinutes', warnings, 1);
    const ordIdx = parseOptionalInt(rec.orderIndex, rec.rowNumber, 'orderIndex', warnings, 1);
    let tDraft = topicDrafts.get(topicId);
    if (!tDraft) {
      tDraft = { id: topicId, levelId, subjectId, title: rec.topicTitle, normalizedTitle: slugifyTurkishKey(rec.topicTitle), tracks: rule.applicableTrackIds, electiveGroup: rule.electiveGroup, estimatedMinutes: estMin, orderIndex: ordIdx, subtopics: [], subtopicSlugs: new Set<string>() };
      topicDrafts.set(topicId, tDraft);
    } else {
      mergedDuplicateTopics += 1;
      warnings.push({ rowNumber: rec.rowNumber, code: 'DUPLICATE_TOPIC_MERGED', message: `Tekrarlanan konu birleştirildi: ${rec.topicTitle}` });
      tDraft.tracks = Array.from(new Set([...tDraft.tracks, ...rule.applicableTrackIds])).sort();
      if (estMin !== null && tDraft.estimatedMinutes === null) tDraft.estimatedMinutes = estMin;
    }
    for (const sub of rec.subtopics) {
      const subSlug = slugifyTurkishKey(sub.title);
      if (!subSlug) continue;
      if (tDraft.subtopicSlugs.has(subSlug)) {
        skippedDuplicateSubtopics += 1;
        warnings.push({ rowNumber: rec.rowNumber, code: 'DUPLICATE_SUBTOPIC_SKIPPED', message: `Tekrarlanan alt konu atlandı: ${sub.title}` });
        continue;
      }
      tDraft.subtopicSlugs.add(subSlug);
      tDraft.subtopics.push({ id: buildDeterministicCatalogId('subtop', [topicId, sub.title]), title: sub.title, orderIndex: parseOptionalInt(sub.orderIndex, rec.rowNumber, 'subtopicOrderIndex', warnings, 1) ?? tDraft.subtopics.length + 1, estimatedMinutes: parseOptionalInt(sub.estimatedMinutes, rec.rowNumber, 'subtopicMinutes', warnings, 1), difficulty: parseDifficulty(sub.difficulty), isActive: true });
    }
  }

  let subtopicCount = 0;
  const seal = <T extends Record<string, unknown>>(obj: T): T & { contentHash: string } => {
    const clean = stripUndefinedDeep(obj);
    return stripUndefinedDeep({ ...clean, contentHash: computeCanonicalSha256(clean) });
  };
  const topics = Array.from(topicDrafts.values()).map((t, idx) => {
    const orderedSubs = [...t.subtopics].sort((a, b) => a.orderIndex - b.orderIndex).map((s, i) => ({ ...s, orderIndex: i + 1 }));
    subtopicCount += orderedSubs.length;
    return seal({ id: t.id, levelId: t.levelId, subjectId: t.subjectId, title: t.title, normalizedTitle: t.normalizedTitle, orderIndex: t.orderIndex ?? idx + 1, applicableTrackIds: t.tracks, electiveGroup: t.electiveGroup, estimatedMinutes: t.estimatedMinutes, subtopics: orderedSubs, isActive: true, isDeleted: false as const });
  });
  const subjects = Array.from(subjectDrafts.values()).map((s, idx) => seal({ id: s.id, levelId: s.levelId, title: s.title, normalizedTitle: s.normalizedTitle, orderIndex: s.orderIndex ?? idx + 1, questionCount: s.questionCount, applicableTrackIds: s.tracks, electiveGroup: s.electiveGroup, isActive: true, isDeleted: false as const }));
  const levels = Array.from(levelDrafts.values()).map((l, idx) => {
    const sum = computeLevelBlueprintSummary({ subjects: subjects.filter((s) => s.levelId === l.id), defaultDurationMinutes: l.durationMinutes });
    return seal({ id: l.id, code: l.code, title: l.title, examCategory: l.examCategory, orderIndex: l.orderIndex ?? idx + 1, totalQuestionCount: sum.totalQuestionCount, effectiveQuestionsPerStudent: sum.effectiveQuestionsPerStudent, defaultDurationMinutes: l.durationMinutes, rhythmTickSeconds: sum.rhythmTickSeconds, subjectBlueprints: sum.subjectBlueprints, isActive: true, isDeleted: false as const });
  });

  return {
    levels, subjects, topics, warnings, invalidRows,
    stats: { rawRowCount: records.length, levelCount: levels.length, subjectCount: subjects.length, topicCount: topics.length, subtopicCount, mergedDuplicateTopics, skippedDuplicateSubtopics },
  };
}
