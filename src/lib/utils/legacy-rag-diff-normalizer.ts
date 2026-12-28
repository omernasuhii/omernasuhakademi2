// FILE: src/lib/utils/legacy-rag-diff-normalizer.ts
import {
  buildDeterministicCatalogId, computeCanonicalSha256, normalizeTurkishWhitespace, parseCsvRows, slugifyTurkishKey,
} from './catalog-key-utils';
import { stripUndefinedDeep, toFiniteNumber } from './firestore-safe';
import { buildTurkishSearchTokens, type CatalogRowIssue } from './legacy-youtube-tercih-normalizer';

export interface RawRagKnowledgeDocument {
  sourceKey: string; title: string; category?: string | null;
  audienceRoles?: readonly string[] | string | null; content: string;
  tags?: readonly string[] | string | null; isPublicMarketing?: boolean;
}

export interface RagChunkingOptions {
  minChunkChars?: number; targetChunkChars?: number; maxChunkChars?: number; overlapChars?: number;
}

export interface NormalizedRagKnowledgeChunk {
  id: string; sourceKey: string; title: string; category: string; audienceRoles: string[];
  chunkIndex: number; totalChunks: number; content: string; charLength: number;
  searchTokens: string[]; isActive: boolean; isDeleted: false; contentHash: string;
}

export interface RagNormalizationResult {
  chunks: NormalizedRagKnowledgeChunk[]; warnings: CatalogRowIssue[]; invalidRows: CatalogRowIssue[];
  stats: { rawDocCount: number; acceptedDocCount: number; skippedMarketingDocs: number; chunkCount: number };
}

export interface HashableCatalogRecord { id: string; contentHash: string; }
export interface DryRunDiffSummary { toCreate: number; toUpdate: number; unchanged: number; invalid: number; totalIncoming: number; }
export interface DryRunDiffResult<T extends HashableCatalogRecord> {
  summary: DryRunDiffSummary; createItems: T[]; updateItems: T[]; unchangedIds: string[];
}

const MARKETING_SEGMENT_KEYS = [
  'marketing', 'landing', 'public-home', 'vitrin', 'promo', 'pricing-public',
  'seo', 'ad-copy', 'social-media', 'contact-public', 'hero-banner',
] as const;

const PUBLIC_ONLY_ROLES = new Set(['public_visitor', 'anonymous']);

function normalizeRolesList(raw: unknown): string[] {
  const parts = Array.isArray(raw)
    ? raw.map((x) => normalizeTurkishWhitespace(String(x ?? '')))
    : typeof raw === 'string' ? raw.split(/[,;|]+/).map((x) => normalizeTurkishWhitespace(x)) : [];
  return Array.from(new Set(parts.map((p) => slugifyTurkishKey(p).replace(/-/g, '_')).filter(Boolean))).sort();
}

/** Halka açık vitrin, pazarlama ve yalnızca anonim ziyaretçi dokümanlarını RAG indeksinden eler. */
export function isPublicMarketingRagDocument(doc: {
  sourceKey?: string | null; category?: string | null; title?: string | null;
  audienceRoles?: readonly string[] | string | null; isPublicMarketing?: boolean | null;
}): boolean {
  if (doc.isPublicMarketing === true) return true;
  const sourceSlug = slugifyTurkishKey(doc.sourceKey ?? '');
  const catSlug = slugifyTurkishKey(doc.category ?? '');
  for (const key of MARKETING_SEGMENT_KEYS) {
    const segRe = new RegExp(`(?:^|-)${key}(?:$|-)`);
    if ((sourceSlug && segRe.test(sourceSlug)) || (catSlug && segRe.test(catSlug))) return true;
  }
  const roles = normalizeRolesList(doc.audienceRoles);
  if (roles.length > 0 && roles.every((r) => PUBLIC_ONLY_ROLES.has(r))) return true;
  return false;
}

function cleanDocumentBody(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function findBestSplitIndex(text: string, minSplit: number, windowEnd: number): number {
  const slice = text.slice(minSplit, windowEnd);
  const paraIdx = slice.lastIndexOf('\n\n');
  if (paraIdx >= 0) return minSplit + paraIdx + 2;
  const lineIdx = slice.lastIndexOf('\n');
  if (lineIdx >= 0) return minSplit + lineIdx + 1;
  let sentenceRel = -1;
  for (const ender of ['. ', '! ', '? ']) {
    const idx = slice.lastIndexOf(ender);
    if (idx > sentenceRel) sentenceRel = idx;
  }
  if (sentenceRel >= 0) return minSplit + sentenceRel + 2;
  const spaceIdx = slice.lastIndexOf(' ');
  if (spaceIdx >= 0) return minSplit + spaceIdx + 1;
  return windowEnd;
}

/** Bilgi tabanı dokümanını 600–900 karakter / 100 karakter örtüşmeli sınıra duyarlı RAG parçalarına böler ve SHA-256 ile mühürler. */
export function chunkKnowledgeDocumentForRag(
  doc: RawRagKnowledgeDocument,
  options?: RagChunkingOptions
): NormalizedRagKnowledgeChunk[] {
  const text = cleanDocumentBody(doc.content);
  if (!text) return [];
  const maxChars = Math.max(120, Math.trunc(toFiniteNumber(options?.maxChunkChars, 900)));
  const minChars = Math.min(maxChars - 20, Math.max(80, Math.trunc(toFiniteNumber(options?.minChunkChars, 600))));
  const overlapChars = Math.min(Math.floor(maxChars / 2), Math.max(0, Math.trunc(toFiniteNumber(options?.overlapChars, 100))));

  const rawChunks: string[] = [];
  if (text.length <= maxChars) {
    rawChunks.push(text);
  } else {
    let start = 0;
    while (start < text.length) {
      const windowEnd = Math.min(text.length, start + maxChars);
      let end = windowEnd;
      if (windowEnd < text.length) {
        const minSplit = Math.min(windowEnd - 1, start + Math.min(minChars, Math.floor(maxChars * 0.65)));
        end = findBestSplitIndex(text, minSplit, windowEnd);
        if (end <= start) end = windowEnd;
      }
      const chunkText = text.slice(start, end).trim();
      if (chunkText) rawChunks.push(chunkText);
      if (end >= text.length) break;

      let nextStart = Math.max(start + 1, end - overlapChars);
      if (nextStart > start && nextStart < end && !/\s/.test(text[nextStart - 1]) && !/\s/.test(text[nextStart])) {
        const nextSpace = text.indexOf(' ', nextStart);
        if (nextSpace > start && nextSpace + 1 < end) nextStart = nextSpace + 1;
      }
      while (nextStart < text.length && /\s/.test(text[nextStart])) nextStart += 1;
      start = nextStart > start ? nextStart : end;
    }
  }

  const sourceKey = slugifyTurkishKey(doc.sourceKey) || buildDeterministicCatalogId('doc', [doc.title]);
  const title = normalizeTurkishWhitespace(doc.title);
  const category = slugifyTurkishKey(doc.category ?? '') || 'general';
  const roles = normalizeRolesList(doc.audienceRoles);
  const audienceRoles = roles.length > 0 ? roles : ['all_authenticated'];
  const totalChunks = rawChunks.length;

  return rawChunks.map((content, chunkIndex) => {
    const id = buildDeterministicCatalogId('rag', [sourceKey, String(chunkIndex).padStart(3, '0')]);
    const searchTokens = buildTurkishSearchTokens([title, category, content], 32);
    const contentHash = computeCanonicalSha256({ sourceKey, title, category, audienceRoles, chunkIndex, content });
    return stripUndefinedDeep({
      id, sourceKey, title, category, audienceRoles, chunkIndex, totalChunks,
      content, charLength: content.length, searchTokens, isActive: true, isDeleted: false as const, contentHash,
    });
  });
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

function collectRagDocs(
  input: { format: 'json' | 'csv'; payloadText?: string; rawData?: unknown },
  invalidRows: CatalogRowIssue[]
): Array<{ rowNumber: number; doc: Partial<RawRagKnowledgeDocument> }> {
  const toDoc = (rowNumber: number, obj: Record<string, unknown>, fbKey = ''): { rowNumber: number; doc: Partial<RawRagKnowledgeDocument> } => ({
    rowNumber,
    doc: {
      sourceKey: cleanStr(pick(obj, ['sourceKey', 'source_key', 'kaynak', 'id', 'key'])) || fbKey,
      title: cleanStr(pick(obj, ['title', 'baslik', 'ad', 'name'])) || fbKey,
      category: cleanStr(pick(obj, ['category', 'kategori'])) || null,
      audienceRoles: pick(obj, ['audienceRoles', 'audience_roles', 'roller', 'roles']) as readonly string[] | string | null | undefined,
      content: typeof pick(obj, ['content', 'icerik', 'body', 'text']) === 'string' ? String(pick(obj, ['content', 'icerik', 'body', 'text'])) : '',
      tags: pick(obj, ['tags', 'etiketler']) as readonly string[] | string | null | undefined,
      isPublicMarketing: pick(obj, ['isPublicMarketing', 'is_public_marketing']) === true || cleanStr(pick(obj, ['isPublicMarketing', 'is_public_marketing'])).toLowerCase() === 'true',
    },
  });
  if (input.format === 'csv') return parseCsvRows(input.payloadText ?? '').rows.map((r) => toDoc(r.rowNumber, r.values));

  let parsed: unknown = input.rawData;
  if (typeof input.payloadText === 'string' && input.payloadText.trim().length > 0) {
    try { parsed = JSON.parse(input.payloadText); } catch (e) {
      invalidRows.push({ rowNumber: 1, code: 'INVALID_JSON', message: e instanceof Error ? e.message : 'Geçersiz JSON.' });
      return [];
    }
  }
  const out: Array<{ rowNumber: number; doc: Partial<RawRagKnowledgeDocument> }> = [];
  if (Array.isArray(parsed)) {
    parsed.forEach((it, i) => isRecord(it) ? out.push(toDoc(i + 1, it)) : invalidRows.push({ rowNumber: i + 1, code: 'INVALID_ROW_SHAPE', message: 'RAG öğesi nesne olmalıdır.' }));
    return out;
  }
  if (!isRecord(parsed)) {
    invalidRows.push({ rowNumber: 1, code: 'INVALID_ROW_SHAPE', message: 'JSON kökü dizi veya nesne olmalıdır.' });
    return out;
  }
  const listKey = ['documents', 'docs', 'items', 'knowledgeBase'].find((k) => Array.isArray(parsed[k]));
  if (listKey) {
    (parsed[listKey] as unknown[]).forEach((it, i) => isRecord(it) ? out.push(toDoc(i + 1, it)) : invalidRows.push({ rowNumber: i + 1, code: 'INVALID_ROW_SHAPE', message: `${listKey} öğesi nesne olmalıdır.` }));
    return out;
  }
  let row = 0;
  for (const [k, v] of Object.entries(parsed)) {
    row += 1;
    if (typeof v === 'string') out.push({ rowNumber: row, doc: { sourceKey: k, title: k, content: v } });
    else if (isRecord(v)) out.push(toDoc(row, v, k));
    else invalidRows.push({ rowNumber: row, code: 'INVALID_ROW_SHAPE', message: `${k} değeri metin veya nesne olmalıdır.` });
  }
  return out;
}

/** Bilgi tabanı verisini pazarlama metinlerinden arındırır, RAG parçalarına böler ve SHA-256 ile mühürler. */
export function normalizeRagKnowledgePayload(input: {
  format: 'json' | 'csv'; payloadText?: string; rawData?: unknown; chunkOptions?: RagChunkingOptions;
}): RagNormalizationResult {
  const warnings: CatalogRowIssue[] = [];
  const invalidRows: CatalogRowIssue[] = [];
  const rawDocs = collectRagDocs(input, invalidRows);
  const chunks: NormalizedRagKnowledgeChunk[] = [];
  let acceptedDocCount = 0;
  let skippedMarketingDocs = 0;

  for (const { rowNumber, doc } of rawDocs) {
    if (isPublicMarketingRagDocument(doc)) {
      skippedMarketingDocs += 1;
      warnings.push({ rowNumber, code: 'SKIPPED_PUBLIC_MARKETING_DOC', message: `Pazarlama/vitrin içeriği elendi: ${doc.sourceKey || doc.title || rowNumber}` });
      continue;
    }
    const title = normalizeTurkishWhitespace(doc.title ?? '');
    const content = typeof doc.content === 'string' ? cleanDocumentBody(doc.content) : '';
    if (!title || !content) {
      invalidRows.push({ rowNumber, code: 'MISSING_RAG_TITLE_OR_CONTENT', message: 'RAG dokümanı için başlık ve içerik zorunludur.' });
      continue;
    }
    const sourceKey = doc.sourceKey?.trim() || title;
    const docChunks = chunkKnowledgeDocumentForRag({ ...doc, sourceKey, title, content }, input.chunkOptions);
    if (docChunks.length > 0) {
      acceptedDocCount += 1;
      chunks.push(...docChunks);
    }
  }
  return {
    chunks, warnings, invalidRows,
    stats: { rawDocCount: rawDocs.length, acceptedDocCount, skippedMarketingDocs, chunkCount: chunks.length },
  };
}

/** Gelen hash mühürlü kayıtları mevcut Firestore hash haritasıyla karşılaştırarak create/update/unchanged özetini çıkarır. */
export function computeDryRunDiff<T extends HashableCatalogRecord>(
  incomingItems: readonly T[],
  existingHashMap: ReadonlyMap<string, string> | Readonly<Record<string, string>>,
  invalidCount = 0
): DryRunDiffResult<T> {
  const deduped = new Map<string, T>();
  for (const item of incomingItems) deduped.set(item.id, item);

  const isHashMap = (v: ReadonlyMap<string, string> | Readonly<Record<string, string>>): v is ReadonlyMap<string, string> =>
    v instanceof Map || (typeof (v as { get?: unknown }).get === 'function' && typeof (v as { has?: unknown }).has === 'function');
  const getExisting = (id: string): string | undefined => (isHashMap(existingHashMap) ? existingHashMap.get(id) : existingHashMap[id]);
  const createItems: T[] = [];
  const updateItems: T[] = [];
  const unchangedIds: string[] = [];

  for (const item of deduped.values()) {
    const prevHash = getExisting(item.id);
    if (prevHash === undefined) createItems.push(item);
    else if (prevHash === item.contentHash) unchangedIds.push(item.id);
    else updateItems.push(item);
  }
  return {
    summary: {
      toCreate: createItems.length, toUpdate: updateItems.length, unchanged: unchangedIds.length,
      invalid: Math.max(0, Math.trunc(invalidCount)), totalIncoming: deduped.size,
    },
    createItems, updateItems, unchangedIds,
  };
}
