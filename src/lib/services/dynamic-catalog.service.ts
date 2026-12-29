// FILE: src/lib/services/dynamic-catalog.service.ts
import { collection, getDocs, limit as firestoreLimit, query, where, type DocumentData, type QueryConstraint, type QueryDocumentSnapshot } from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import type { PaginatedResult } from '@/lib/types/primitives';
import type { RootCollectionMap, RootCollectionName } from '@/lib/types/schema';
import { buildDeterministicCatalogId, slugifyTurkishKey } from '@/lib/utils/catalog-key-utils';
import { safeSortByNumber } from '@/lib/utils/firestore-safe';
import type {
  ElectiveGroupKey, ExamCategoryKey, NormalizedCurriculumLevel, NormalizedCurriculumSubject,
  NormalizedCurriculumSubtopic, NormalizedCurriculumTopic, NormalizedLevelSubjectBlueprint, SubtopicDifficulty,
} from '@/lib/utils/legacy-curriculum-normalizer';
import { normalizeTrackList } from '@/lib/utils/legacy-curriculum-normalizer';
import {
  buildTurkishSearchTokens, type GuidanceScoreType, type GuidanceUniversityType,
  type NormalizedCuratedYoutubeResource, type NormalizedGuidanceDepartment,
} from '@/lib/utils/legacy-youtube-tercih-normalizer';
import { errorService } from './error.service';
import { firestoreService, type WhereClause } from './firestore.service';

export const DYNAMIC_CATALOG_COLLECTIONS = {
  curriculumLevels: 'curriculum_levels', curriculumSubjects: 'curriculum_subjects', curriculumTopics: 'curriculum_topics',
  curatedResources: 'resources_catalog', guidanceDepartments: 'guidance_departments',
} as const;

export const DEFAULT_CATALOG_CACHE_TTL_MS = 5 * 60 * 1000;

interface CacheEntry { value: unknown; expiresAt: number; generation: number; }
interface InFlightEntry { promise: Promise<unknown>; generation: number; }

/** TTL destekli, eşzamanlı istekleri tekilleştiren ve hataları önbelleğe almayan genel asenkron önbellek. */
export class TimedAsyncCache {
  private readonly entries = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, InFlightEntry>();
  private generation = 0;

  constructor(private readonly defaultTtlMs = DEFAULT_CATALOG_CACHE_TTL_MS, private readonly nowFn: () => number = () => Date.now()) {}

  async getOrLoad<T>(key: string, loader: () => Promise<T>, options?: { ttlMs?: number; bypassCache?: boolean }): Promise<T> {
    const ttlMs = options?.ttlMs ?? this.defaultTtlMs;
    const bypass = options?.bypassCache === true;
    const now = this.nowFn();
    if (!bypass && ttlMs > 0) {
      const hit = this.entries.get(key);
      if (hit) { if (hit.expiresAt > now) return hit.value as T; this.entries.delete(key); }
    }
    if (!bypass) {
      const running = this.inFlight.get(key);
      if (running) return running.promise as Promise<T>;
    }
    const opGen = this.generation;
    const promise = loader()
      .then((result) => {
        if (ttlMs > 0 && this.generation === opGen) this.entries.set(key, { value: result, expiresAt: this.nowFn() + ttlMs, generation: opGen });
        return result;
      })
      .finally(() => { const cur = this.inFlight.get(key); if (cur && cur.promise === promise) this.inFlight.delete(key); });
    this.inFlight.set(key, { promise, generation: opGen });
    return promise;
  }

  invalidate(prefix?: string): void {
    this.generation += 1;
    if (!prefix) { this.entries.clear(); this.inFlight.clear(); return; }
    for (const k of this.entries.keys()) if (k.startsWith(prefix)) this.entries.delete(k);
    for (const k of this.inFlight.keys()) if (k.startsWith(prefix)) this.inFlight.delete(k);
  }

  getStats(): { cachedKeys: number; inFlightKeys: number } {
    return { cachedKeys: this.entries.size, inFlightKeys: this.inFlight.size };
  }
}

const catalogCache = new TimedAsyncCache(DEFAULT_CATALOG_CACHE_TTL_MS);

/** İçe aktarım veya yönetici düzenlemesi sonrası dinamik katalog bellek önbelleğini temizler. */
export function invalidateDynamicCatalogCache(prefix?: string): void {
  catalogCache.invalidate(prefix);
}

export interface StudentTrackFilterOptions {
  trackId?: string | null; electiveChoice?: 'din_kulturu' | 'felsefe_grubu' | 'all' | null; includeInactive?: boolean;
}

/** AYT alan (`SAY`/`EA`/`SOZ`/`DIL`) ve Din Kültürü / Felsefe Grubu seçmeli ders kuralını uygular. */
export function filterSubjectsForStudentTrack<
  T extends { applicableTrackIds?: readonly string[]; electiveGroup?: ElectiveGroupKey | string | null; isActive?: boolean; isDeleted?: boolean },
>(subjects: readonly T[], options: StudentTrackFilterOptions = {}): T[] {
  const targetTrack = options.trackId && options.trackId.trim().toUpperCase() !== 'ALL'
    ? normalizeTrackList(options.trackId)[0] ?? options.trackId.trim().toUpperCase()
    : null;
  const elective = options.electiveChoice ?? null;
  return subjects.filter((subject) => {
    if (!options.includeInactive && (subject.isDeleted === true || subject.isActive === false)) return false;
    if (targetTrack && Array.isArray(subject.applicableTrackIds) && subject.applicableTrackIds.length > 0) {
      const tracks = subject.applicableTrackIds.map((t) => t.trim().toUpperCase());
      if (!tracks.includes('COMMON') && !tracks.includes(targetTrack)) return false;
    }
    if (elective === 'din_kulturu' && subject.electiveGroup === 'felsefe_grubu') return false;
    if (elective === 'felsefe_grubu' && subject.electiveGroup === 'din_kulturu') return false;
    return true;
  });
}

export interface GuidanceDepartmentSearchFilters {
  scoreType?: GuidanceScoreType | 'ALL' | null; universityType?: GuidanceUniversityType | 'ALL' | null;
  city?: string | null; queryText?: string | null; minScoreFloor?: number | null; minScoreCeiling?: number | null;
  minRankFloor?: number | null; minRankCeiling?: number | null; sortBy?: 'minRank_asc' | 'minScore_desc' | 'name_asc';
  limit?: number; includeInactive?: boolean;
}

/** Tercih Robotu bölümlerini bellek içinde puan türü, şehir, sıralama/puan ve Türkçe arama ile süzer. */
export function filterAndSortGuidanceDepartments<
  T extends Omit<NormalizedGuidanceDepartment, 'isDeleted'> & { isDeleted?: boolean },
>(items: readonly T[], filters: GuidanceDepartmentSearchFilters = {}): T[] {
  const cleanScore = filters.scoreType && filters.scoreType !== 'ALL' ? filters.scoreType : null;
  const cleanUni = filters.universityType && filters.universityType !== 'ALL' ? filters.universityType : null;
  const citySlug = filters.city?.trim() ? slugifyTurkishKey(filters.city) : '';
  const tokens = filters.queryText?.trim() ? buildTurkishSearchTokens([filters.queryText], 10) : [];

  const filtered = items.filter((item) => {
    if (!filters.includeInactive && (item.isDeleted === true || item.isActive === false)) return false;
    if (cleanScore && item.scoreType !== cleanScore) return false;
    if (cleanUni && item.universityType !== cleanUni) return false;
    if (citySlug && item.citySlug !== citySlug && !item.citySlug.includes(citySlug)) return false;
    if (typeof filters.minScoreFloor === 'number' && Number.isFinite(filters.minScoreFloor) && (item.minScore === null || item.minScore < filters.minScoreFloor)) return false;
    if (typeof filters.minScoreCeiling === 'number' && Number.isFinite(filters.minScoreCeiling) && (item.minScore === null || item.minScore > filters.minScoreCeiling)) return false;
    if (typeof filters.minRankFloor === 'number' && Number.isFinite(filters.minRankFloor) && (item.minRank === null || item.minRank < filters.minRankFloor)) return false;
    if (typeof filters.minRankCeiling === 'number' && Number.isFinite(filters.minRankCeiling) && (item.minRank === null || item.minRank > filters.minRankCeiling)) return false;
    if (tokens.length > 0) {
      const hay = slugifyTurkishKey(`${item.universityName} ${item.departmentName} ${item.city} ${item.programCode ?? ''}`);
      if (!tokens.every((tok) => item.searchTokens.some((st) => st.startsWith(tok)) || hay.includes(tok))) return false;
    }
    return true;
  });

  const sorted = filters.sortBy === 'minScore_desc'
    ? safeSortByNumber(filtered, (d) => d.minScore, 'desc')
    : filters.sortBy === 'name_asc'
      ? [...filtered].sort((a, b) => `${a.universityName} ${a.departmentName}`.localeCompare(`${b.universityName} ${b.departmentName}`, 'tr'))
      : safeSortByNumber(filtered, (d) => d.minRank, 'asc');
  return typeof filters.limit === 'number' && filters.limit > 0 ? sorted.slice(0, Math.trunc(filters.limit)) : sorted;
}

export interface YoutubeResourceSearchFilters {
  resourceType?: 'youtube_channel' | 'youtube_playlist' | 'all' | null; subjectId?: string | null;
  levelId?: string | null; levelCode?: string | null; queryText?: string | null; limit?: number; includeInactive?: boolean;
}

/** YouTube kanal ve oynatma listelerini tür, ders, kademe ve Türkçe anahtar kelimeye göre süzer. */
export function filterYoutubeResourcesInMemory<
  T extends Omit<NormalizedCuratedYoutubeResource, 'isDeleted'> & { isDeleted?: boolean },
>(items: readonly T[], filters: YoutubeResourceSearchFilters = {}): T[] {
  const cleanType = filters.resourceType && filters.resourceType !== 'all' ? filters.resourceType : null;
  const subSlug = filters.subjectId?.trim() ? slugifyTurkishKey(filters.subjectId) : '';
  const lvlId = filters.levelId?.trim() ?? '';
  const lvlCode = filters.levelCode?.trim().toUpperCase() ?? '';
  const lvlDerivedId = lvlCode ? buildDeterministicCatalogId('lvl', [lvlCode]) : '';
  const tokens = filters.queryText?.trim() ? buildTurkishSearchTokens([filters.queryText], 10) : [];

  const filtered = items.filter((item) => {
    if (item.resourceType !== 'youtube_channel' && item.resourceType !== 'youtube_playlist') return false;
    if (!filters.includeInactive && (item.isDeleted === true || item.isActive === false)) return false;
    if (cleanType && item.resourceType !== cleanType) return false;
    if (subSlug && item.subjectId !== subSlug && item.subjectId !== filters.subjectId?.trim()) return false;
    if (!Array.isArray(item.levelIds) || !Array.isArray(item.levelCodes) || !Array.isArray(item.tags) || !Array.isArray(item.searchTokens)) return false;
    if (lvlId && !item.levelIds.includes(lvlId)) return false;
    if (lvlCode && !item.levelCodes.includes(lvlCode) && !item.levelIds.includes(lvlDerivedId)) return false;
    if (tokens.length > 0) {
      const hay = slugifyTurkishKey(`${item.title} ${item.channelName} ${item.subjectTitle ?? ''} ${item.tags.join(' ')}`);
      if (!tokens.every((tok) => item.searchTokens.some((st) => st.startsWith(tok)) || hay.includes(tok))) return false;
    }
    return true;
  });
  const sorted = safeSortByNumber(filtered, (r) => r.orderIndex, 'asc');
  return typeof filters.limit === 'number' && filters.limit > 0 ? sorted.slice(0, Math.trunc(filters.limit)) : sorted;
}

const isRec = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const strs = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [];
const num = (v: unknown, fb: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
const numNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const asElective = (v: unknown): ElectiveGroupKey => (v === 'din_kulturu' || v === 'felsefe_grubu' ? v : null);
const asDiff = (v: unknown): SubtopicDifficulty => (v === 'easy' || v === 'medium' || v === 'hard' ? v : null);

function toDynamicLevel(raw: Record<string, unknown>): NormalizedCurriculumLevel {
  const rules = isRec(raw['examRules']) ? raw['examRules'] : {};
  const title = str(raw['title']) ?? str(raw['name']) ?? String(raw['id'] ?? '');
  const subjectBlueprints: NormalizedLevelSubjectBlueprint[] = (Array.isArray(raw['subjectBlueprints']) ? raw['subjectBlueprints'] : []).filter(isRec).map((b) => ({
    subjectId: str(b['subjectId']) ?? '', subjectTitle: str(b['subjectTitle']) ?? '', questionCount: num(b['questionCount'], 0),
    applicableTrackIds: strs(b['applicableTrackIds']), electiveGroup: asElective(b['electiveGroup']),
  }));
  return {
    id: str(raw['id']) ?? '', code: str(raw['code']) ?? str(raw['shortName']) ?? title.toUpperCase(), title,
    examCategory: (str(raw['examCategory']) as ExamCategoryKey | null) ?? 'OTHER', orderIndex: num(raw['orderIndex'] ?? raw['sortOrder'], 0),
    totalQuestionCount: num(raw['totalQuestionCount'] ?? rules['totalQuestionCount'], 0),
    effectiveQuestionsPerStudent: num(raw['effectiveQuestionsPerStudent'] ?? rules['effectiveQuestionsPerStudent'], 0),
    defaultDurationMinutes: num(raw['defaultDurationMinutes'] ?? rules['defaultDurationMinutes'], 0),
    rhythmTickSeconds: num(raw['rhythmTickSeconds'] ?? rules['rhythmTickSeconds'], 60),
    subjectBlueprints, isActive: raw['isActive'] !== false, isDeleted: (raw['isDeleted'] === true) as false, contentHash: str(raw['contentHash']) ?? '',
  };
}
function toDynamicSubject(raw: Record<string, unknown>): NormalizedCurriculumSubject {
  const title = str(raw['title']) ?? str(raw['name']) ?? String(raw['id'] ?? '');
  return {
    id: str(raw['id']) ?? '', levelId: str(raw['levelId']) ?? strs(raw['levelIds'])[0] ?? '', title,
    normalizedTitle: str(raw['normalizedTitle']) ?? slugifyTurkishKey(title), orderIndex: num(raw['orderIndex'] ?? raw['sortOrder'], 0),
    questionCount: num(raw['questionCount'], 0), applicableTrackIds: strs(raw['applicableTrackIds']), electiveGroup: asElective(raw['electiveGroup']),
    isActive: raw['isActive'] !== false, isDeleted: (raw['isDeleted'] === true) as false, contentHash: str(raw['contentHash']) ?? '',
  };
}
function toDynamicTopic(raw: Record<string, unknown>): NormalizedCurriculumTopic {
  const title = str(raw['title']) ?? str(raw['name']) ?? String(raw['id'] ?? '');
  const subtopics: NormalizedCurriculumSubtopic[] = (Array.isArray(raw['subtopics']) ? raw['subtopics'] : []).map((s, idx) =>
    typeof s === 'string' ? { id: `subtop_${idx + 1}`, title: s, orderIndex: idx + 1, estimatedMinutes: null, difficulty: null, isActive: true }
      : isRec(s) ? { id: str(s['id']) ?? `subtop_${idx + 1}`, title: str(s['title']) ?? '', orderIndex: num(s['orderIndex'], idx + 1), estimatedMinutes: numNull(s['estimatedMinutes']), difficulty: asDiff(s['difficulty']), isActive: s['isActive'] !== false } : { id: `subtop_${idx + 1}`, title: '', orderIndex: idx + 1, estimatedMinutes: null, difficulty: null, isActive: true }
  ).filter((s) => s.title.length > 0);
  return {
    id: str(raw['id']) ?? '', levelId: str(raw['levelId']) ?? '', subjectId: str(raw['subjectId']) ?? '', title,
    normalizedTitle: str(raw['normalizedTitle']) ?? slugifyTurkishKey(title), orderIndex: num(raw['orderIndex'] ?? raw['sortOrder'], 0),
    applicableTrackIds: strs(raw['applicableTrackIds']), electiveGroup: asElective(raw['electiveGroup']),
    estimatedMinutes: numNull(raw['estimatedMinutes']), subtopics, isActive: raw['isActive'] !== false, isDeleted: (raw['isDeleted'] === true) as false, contentHash: str(raw['contentHash']) ?? '',
  };
}

async function fetchRootCollectionPaged<K extends RootCollectionName>(
  collectionName: K, singleWhere: WhereClause[], maxRecords: number
): Promise<Array<RootCollectionMap[K]>> {
  const out: Array<RootCollectionMap[K]> = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  while (out.length < maxRecords) {
    const page: PaginatedResult<RootCollectionMap[K], QueryDocumentSnapshot<DocumentData>> = await firestoreService.getPaginated(collectionName, { where: singleWhere, limit: Math.min(100, maxRecords - out.length), cursor });
    out.push(...page.items);
    if (!page.hasMore || !page.lastCursor) break;
    cursor = page.lastCursor;
  }
  return out;
}

async function fetchCustomCatalogDocs<T>(collectionName: string, singleConstraint: QueryConstraint | null, maxRecords: number): Promise<T[]> {
  try {
    const constraints: QueryConstraint[] = singleConstraint ? [singleConstraint] : [];
    constraints.push(firestoreLimit(Math.max(1, Math.min(500, Math.trunc(maxRecords)))));
    const snap = await getDocs(query(collection(db, collectionName), ...constraints));
    return snap.docs.map((d) => ({ ...d.data(), id: d.id }) as T);
  } catch (error) {
    const actor = firestoreService.getActiveActorContext();
    throw await errorService.capture(error, { userId: actor?.uid ?? null, collection: collectionName, operation: 'dynamicCatalogRead' });
  }
}

/** Dinamik sınav kademelerini (`curriculum_levels`) TTL önbellekli ve indeks-güvenli olarak getirir. */
export async function getDynamicCurriculumLevels(options: { bypassCache?: boolean; ttlMs?: number; includeInactive?: boolean } = {}): Promise<NormalizedCurriculumLevel[]> {
  const inc = options.includeInactive === true;
  const raw = await catalogCache.getOrLoad(`curriculum:levels:${inc ? 'all' : 'active'}`, async () => safeSortByNumber(
    (await fetchRootCollectionPaged('curriculum_levels', inc ? [] : [{ field: 'isActive', op: '==', value: true }], 200))
      .map((d) => toDynamicLevel(d as unknown as Record<string, unknown>)).filter((i) => !i.isDeleted && (inc || i.isActive)),
    (i) => i.orderIndex, 'asc'
  ), { ttlMs: options.ttlMs, bypassCache: options.bypassCache });
  return [...raw];
}

/** Dinamik dersleri (`curriculum_subjects`) çeker; istenirse AYT alan/seçmeli filtresini bellekte uygular. */
export async function getDynamicCurriculumSubjects(levelId?: string | null, options: StudentTrackFilterOptions & { bypassCache?: boolean; ttlMs?: number } = {}): Promise<NormalizedCurriculumSubject[]> {
  const lvl = levelId?.trim() || null;
  const inc = options.includeInactive === true;
  const raw = await catalogCache.getOrLoad(`curriculum:subjects:${lvl ?? 'all'}:${inc ? 'all' : 'active'}`, async () => safeSortByNumber(
    (await fetchRootCollectionPaged('curriculum_subjects', lvl ? [{ field: 'levelId', op: '==', value: lvl }] : inc ? [] : [{ field: 'isActive', op: '==', value: true }], 400))
      .map((d) => toDynamicSubject(d as unknown as Record<string, unknown>)).filter((i) => !i.isDeleted),
    (i) => i.orderIndex, 'asc'
  ), { ttlMs: options.ttlMs, bypassCache: options.bypassCache });
  return filterSubjectsForStudentTrack(raw, options);
}

/** Belirli bir dersin (`subjectId`) konularını ve alt konularını tekil indeksle getirir. */
export async function getDynamicCurriculumTopics(
  subjectId: string, options: { levelId?: string | null; bypassCache?: boolean; ttlMs?: number; includeInactive?: boolean } = {}
): Promise<NormalizedCurriculumTopic[]> {
  const sub = subjectId.trim();
  if (!sub) return [];
  const raw = await catalogCache.getOrLoad(`curriculum:topics:sub:${sub}`, async () => safeSortByNumber(
    (await fetchRootCollectionPaged('curriculum_topics', [{ field: 'subjectId', op: '==', value: sub }], 600))
      .map((d) => toDynamicTopic(d as unknown as Record<string, unknown>)).filter((i) => !i.isDeleted),
    (i) => i.orderIndex, 'asc'
  ), { ttlMs: options.ttlMs, bypassCache: options.bypassCache });
  const lvl = options.levelId?.trim() || null;
  return raw.filter((t) => (options.includeInactive || t.isActive) && (!lvl || t.levelId === lvl));
}

/** Belirli bir kademenin (`levelId`) tüm konularını tekil `where` + TTL önbellekle getirir. */
export async function getDynamicCurriculumTopicsByLevel(
  levelId: string, options: { bypassCache?: boolean; ttlMs?: number; includeInactive?: boolean } = {}
): Promise<NormalizedCurriculumTopic[]> {
  const lvl = levelId.trim();
  if (!lvl) return [];
  const raw = await catalogCache.getOrLoad(`curriculum:topics:lvl:${lvl}`, async () => safeSortByNumber(
    (await fetchRootCollectionPaged('curriculum_topics', [{ field: 'levelId', op: '==', value: lvl }], 1000))
      .map((d) => toDynamicTopic(d as unknown as Record<string, unknown>)).filter((i) => !i.isDeleted),
    (i) => i.orderIndex, 'asc'
  ), { ttlMs: options.ttlMs, bypassCache: options.bypassCache });
  return options.includeInactive ? [...raw] : raw.filter((t) => t.isActive);
}

/** Küratörlü YouTube kanal/playlist kayıtlarını (`resources_catalog`) tekil indeks + bellek aramasıyla listeler. */
export async function listDynamicYoutubeResources(
  filters: YoutubeResourceSearchFilters & { bypassCache?: boolean; ttlMs?: number } = {}
): Promise<NormalizedCuratedYoutubeResource[]> {
  const sub = filters.subjectId?.trim() ? slugifyTurkishKey(filters.subjectId) : '';
  const type = filters.resourceType && filters.resourceType !== 'all' ? filters.resourceType : null;
  const raw = await catalogCache.getOrLoad(
    `youtube:${sub ? `sub:${sub}` : type ? `type:${type}` : filters.includeInactive ? 'all' : 'active'}`,
    () => fetchCustomCatalogDocs<NormalizedCuratedYoutubeResource>(
      DYNAMIC_CATALOG_COLLECTIONS.curatedResources,
      sub
        ? where('subjectId', '==', sub)
        : type
          ? where('resourceType', '==', type)
          : where('resourceType', 'in', ['youtube_channel', 'youtube_playlist']),
      350
    ),
    { ttlMs: filters.ttlMs, bypassCache: filters.bypassCache }
  );
  return filterYoutubeResourcesInMemory(raw, filters);
}

/** Tercih Robotu üniversite/bölüm kayıtlarını (`guidance_departments`) indeks-güvenli olarak arar. */
export async function searchDynamicGuidanceDepartments(
  filters: GuidanceDepartmentSearchFilters & { bypassCache?: boolean; ttlMs?: number } = {}
): Promise<NormalizedGuidanceDepartment[]> {
  const score = filters.scoreType && filters.scoreType !== 'ALL' ? filters.scoreType : null;
  const city = filters.city?.trim() ? slugifyTurkishKey(filters.city) : '';
  const uni = filters.universityType && filters.universityType !== 'ALL' ? filters.universityType : null;
  const raw = await catalogCache.getOrLoad(
    `tercih:${score ? `score:${score}` : city ? `city:${city}` : uni ? `uni:${uni}` : filters.includeInactive ? 'all' : 'active'}`,
    () => fetchCustomCatalogDocs<NormalizedGuidanceDepartment>(
      DYNAMIC_CATALOG_COLLECTIONS.guidanceDepartments,
      score ? where('scoreType', '==', score) : city ? where('citySlug', '==', city) : uni ? where('universityType', '==', uni) : filters.includeInactive ? null : where('isActive', '==', true),
      500
    ),
    { ttlMs: filters.ttlMs, bypassCache: filters.bypassCache }
  );
  return filterAndSortGuidanceDepartments(raw, filters);
}
