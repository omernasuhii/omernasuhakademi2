// FILE: src/lib/services/catalog-import-orchestrator.service.ts
import {
  normalizeCurriculumImportPayload, normalizeRagKnowledgePayload, normalizeTercihDepartmentsPayload, normalizeYoutubeResourcesPayload,
  type CatalogImportDomain, type CatalogRowIssue, type CurriculumNormalizationResult, type ImportRowIssue,
  type RagNormalizationResult, type TercihNormalizationResult, type YoutubeNormalizationResult,
} from '@/lib/utils/legacy-data-normalizer';
import { invalidateDynamicCatalogCache } from './dynamic-catalog.service';
import {
  callCommitCatalogImportBatch, callPreviewCatalogImportDryRun, type CatalogImportCollectionPreviewDto,
  type CatalogImportDiffSampleItem, type CatalogImportServerIssueDto, type CommitCatalogImportBatchCollectionResultDto,
  type PreviewCatalogImportDryRunInput, type PreviewCatalogImportDryRunResult,
} from './functions-client.service';

export const DEFAULT_IMPORT_CHUNK_SIZE = 1000;
const MIN_IMPORT_CHUNK_SIZE = 100;
const MAX_IMPORT_CHUNK_SIZE = 1200;

export interface CatalogImportPayloadInput {
  domain: CatalogImportDomain;
  format: 'json' | 'csv';
  payloadText?: string;
  rawData?: unknown;
  sourceLabel?: string | null;
  chunkSize?: number;
}

export interface CatalogImportChunkRequest {
  chunkIndex: number;
  totalChunks: number;
  recordCount: number;
  input: PreviewCatalogImportDryRunInput;
}

export interface PreparedCatalogImportPlan {
  domain: CatalogImportDomain;
  sourceLabel: string | null;
  chunkSize: number;
  totalNormalizedRecords: number;
  chunks: CatalogImportChunkRequest[];
  clientWarnings: ReadonlyArray<ImportRowIssue | CatalogRowIssue>;
  clientInvalidRows: ReadonlyArray<ImportRowIssue | CatalogRowIssue>;
  stats: Record<string, unknown>;
}

export interface AggregatedDryRunPreview {
  domain: CatalogImportDomain;
  totals: { toCreate: number; toUpdate: number; unchanged: number; invalid: number; totalIncoming: number };
  collections: CatalogImportCollectionPreviewDto[];
  chunkDigests: string[];
  chunkPreviews: PreviewCatalogImportDryRunResult[];
  invalidCount: number;
  issues: CatalogImportServerIssueDto[];
  hasMoreIssues: boolean;
}

export interface AggregatedCommitResult {
  committed: boolean;
  domain: CatalogImportDomain;
  totals: { created: number; updated: number; unchanged: number; invalid: number; written: number };
  collections: CommitCatalogImportBatchCollectionResultDto[];
  auditLogIds: string[];
  chunkDigests: string[];
  invalidCount: number;
  issues: CatalogImportServerIssueDto[];
}

export interface CatalogImportProgressEvent {
  phase: 'preview' | 'commit';
  chunkIndex: number;
  totalChunks: number;
  completedChunks: number;
  percent: number;
}

function clampChunkSize(requested?: number): number {
  if (typeof requested !== 'number' || !Number.isFinite(requested)) return DEFAULT_IMPORT_CHUNK_SIZE;
  return Math.min(MAX_IMPORT_CHUNK_SIZE, Math.max(MIN_IMPORT_CHUNK_SIZE, Math.trunc(requested)));
}

function toPlainRecords<T extends object>(items: readonly T[]): Record<string, unknown>[] {
  return items.map((item) => ({ ...item }) as Record<string, unknown>);
}

function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function buildCurriculumChunkInputs(
  res: CurriculumNormalizationResult, safeSize: number, sourceLabel: string | null
): Array<{ recordCount: number; input: PreviewCatalogImportDryRunInput }> {
  const levels = toPlainRecords(res.levels);
  const subjects = toPlainRecords(res.subjects);
  const topics = toPlainRecords(res.topics);
  const total = levels.length + subjects.length + topics.length;
  if (total === 0) return [];
  if (total <= safeSize) {
    return [{ recordCount: total, input: { domain: 'curriculum', curriculum: { levels, subjects, topics }, sourceLabel } }];
  }
  const chunks: Array<{ recordCount: number; input: PreviewCatalogImportDryRunInput }> = [];
  if (levels.length + subjects.length <= safeSize) {
    const firstCap = Math.max(0, safeSize - levels.length - subjects.length);
    const firstTopics = topics.slice(0, firstCap);
    chunks.push({ recordCount: levels.length + subjects.length + firstTopics.length, input: { domain: 'curriculum', curriculum: { levels, subjects, topics: firstTopics }, sourceLabel } });
    for (const part of chunkArray(topics.slice(firstCap), safeSize)) {
      chunks.push({ recordCount: part.length, input: { domain: 'curriculum', curriculum: { levels: [], subjects: [], topics: part }, sourceLabel } });
    }
    return chunks;
  }
  for (const part of chunkArray(levels, safeSize)) chunks.push({ recordCount: part.length, input: { domain: 'curriculum', curriculum: { levels: part, subjects: [], topics: [] }, sourceLabel } });
  for (const part of chunkArray(subjects, safeSize)) chunks.push({ recordCount: part.length, input: { domain: 'curriculum', curriculum: { levels: [], subjects: part, topics: [] }, sourceLabel } });
  for (const part of chunkArray(topics, safeSize)) chunks.push({ recordCount: part.length, input: { domain: 'curriculum', curriculum: { levels: [], subjects: [], topics: part }, sourceLabel } });
  return chunks;
}

/** Ham JSON/CSV içeriğini istemci tarafında normalize edip sunucu 1200 sınırına uygun 1000'lik dilimlere böler. */
export function prepareCatalogImportPlan(input: CatalogImportPayloadInput): PreparedCatalogImportPlan {
  const chunkSize = clampChunkSize(input.chunkSize);
  const sourceLabel = input.sourceLabel?.trim() ? input.sourceLabel.trim().slice(0, 120) : null;

  if (input.domain === 'curriculum') {
    const res = normalizeCurriculumImportPayload({ format: input.format, payloadText: input.payloadText, rawData: input.rawData });
    const rawChunks = buildCurriculumChunkInputs(res, chunkSize, sourceLabel);
    return {
      domain: 'curriculum', sourceLabel, chunkSize,
      totalNormalizedRecords: res.levels.length + res.subjects.length + res.topics.length,
      chunks: rawChunks.map((c, idx) => ({ chunkIndex: idx, totalChunks: rawChunks.length, recordCount: c.recordCount, input: c.input })),
      clientWarnings: res.warnings, clientInvalidRows: res.invalidRows, stats: { ...res.stats },
    };
  }

  let items: Record<string, unknown>[] = [];
  let warnings: ReadonlyArray<ImportRowIssue | CatalogRowIssue> = [];
  let invalidRows: ReadonlyArray<ImportRowIssue | CatalogRowIssue> = [];
  let stats: Record<string, unknown> = {};

  if (input.domain === 'youtube') {
    const res: YoutubeNormalizationResult = normalizeYoutubeResourcesPayload({ format: input.format, payloadText: input.payloadText, rawData: input.rawData });
    items = toPlainRecords(res.items); warnings = res.warnings; invalidRows = res.invalidRows; stats = { ...res.stats };
  } else if (input.domain === 'tercih') {
    const res: TercihNormalizationResult = normalizeTercihDepartmentsPayload({ format: input.format, payloadText: input.payloadText, rawData: input.rawData });
    items = toPlainRecords(res.items); warnings = res.warnings; invalidRows = res.invalidRows; stats = { ...res.stats };
  } else {
    const res: RagNormalizationResult = normalizeRagKnowledgePayload({ format: input.format, payloadText: input.payloadText, rawData: input.rawData });
    items = toPlainRecords(res.chunks); warnings = res.warnings; invalidRows = res.invalidRows; stats = { ...res.stats };
  }

  const slices = chunkArray(items, chunkSize);
  const chunks: CatalogImportChunkRequest[] = slices.map((slice, idx) => ({
    chunkIndex: idx, totalChunks: slices.length, recordCount: slice.length,
    input: input.domain === 'youtube' ? { domain: 'youtube', youtube: { items: slice }, sourceLabel }
      : input.domain === 'tercih' ? { domain: 'tercih', tercih: { items: slice }, sourceLabel }
        : { domain: 'rag', rag: { chunks: slice }, sourceLabel },
  }));
  return { domain: input.domain, sourceLabel, chunkSize, totalNormalizedRecords: items.length, chunks, clientWarnings: warnings, clientInvalidRows: invalidRows, stats };
}

function mergeSampleItems(target: CatalogImportDiffSampleItem[], incoming: readonly CatalogImportDiffSampleItem[]): void {
  const seen = new Set(target.map((x) => x.id));
  for (const item of incoming) {
    if (target.length >= 5) break;
    if (!seen.has(item.id)) { seen.add(item.id); target.push(item); }
  }
}

/** Hazırlanan içe aktarım planının tüm dilimleri için sunucu Dry-Run önizlemesini çalıştırır ve birleştirir. */
export async function runCatalogImportDryRun(
  plan: PreparedCatalogImportPlan,
  options: { onProgress?: (event: CatalogImportProgressEvent) => void } = {}
): Promise<AggregatedDryRunPreview> {
  if (plan.chunks.length === 0) {
    return {
      domain: plan.domain, totals: { toCreate: 0, toUpdate: 0, unchanged: 0, invalid: 0, totalIncoming: 0 },
      collections: [], chunkDigests: [], chunkPreviews: [], invalidCount: 0, issues: [], hasMoreIssues: false,
    };
  }
  const chunkDigests: string[] = [];
  const chunkPreviews: PreviewCatalogImportDryRunResult[] = [];
  const byCollection = new Map<string, CatalogImportCollectionPreviewDto>();
  const issues: CatalogImportServerIssueDto[] = [];
  let totalInvalid = 0;
  let hasMoreIssues = false;

  for (let i = 0; i < plan.chunks.length; i += 1) {
    const res = await callPreviewCatalogImportDryRun(plan.chunks[i].input);
    chunkDigests.push(res.previewDigest);
    chunkPreviews.push(res);
    totalInvalid += res.invalidCount;
    if (res.hasMoreIssues || issues.length >= 50) hasMoreIssues = true;
    for (const issue of res.issues) { if (issues.length < 50) issues.push(issue); else hasMoreIssues = true; }
    for (const col of res.collections) {
      const existing = byCollection.get(col.collectionName);
      if (!existing) {
        byCollection.set(col.collectionName, {
          collectionName: col.collectionName, summary: { ...col.summary },
          sampleCreates: [...col.sampleCreates.slice(0, 5)], sampleUpdates: [...col.sampleUpdates.slice(0, 5)],
        });
      } else {
        existing.summary.toCreate += col.summary.toCreate;
        existing.summary.toUpdate += col.summary.toUpdate;
        existing.summary.unchanged += col.summary.unchanged;
        existing.summary.invalid += col.summary.invalid;
        existing.summary.totalIncoming += col.summary.totalIncoming;
        mergeSampleItems(existing.sampleCreates, col.sampleCreates);
        mergeSampleItems(existing.sampleUpdates, col.sampleUpdates);
      }
    }
    options.onProgress?.({ phase: 'preview', chunkIndex: i, totalChunks: plan.chunks.length, completedChunks: i + 1, percent: Math.round(((i + 1) / plan.chunks.length) * 100) });
  }

  const collections = Array.from(byCollection.values());
  const totals = collections.reduce(
    (acc, c) => ({
      toCreate: acc.toCreate + c.summary.toCreate, toUpdate: acc.toUpdate + c.summary.toUpdate,
      unchanged: acc.unchanged + c.summary.unchanged, invalid: acc.invalid + c.summary.invalid, totalIncoming: acc.totalIncoming + c.summary.totalIncoming,
    }),
    { toCreate: 0, toUpdate: 0, unchanged: 0, invalid: 0, totalIncoming: 0 }
  );
  return { domain: plan.domain, totals, collections, chunkDigests, chunkPreviews, invalidCount: totalInvalid, issues, hasMoreIssues };
}

/** Dry-Run özeti ve `previewDigest` kilidi doğrulanmış dilimleri sırayla işleyip katalog önbelleğini temizler. */
export async function runCatalogImportCommit(
  plan: PreparedCatalogImportPlan,
  preview: AggregatedDryRunPreview,
  options: { onProgress?: (event: CatalogImportProgressEvent) => void } = {}
): Promise<AggregatedCommitResult> {
  if (preview.domain !== plan.domain) throw new Error('Önizleme ve içe aktarım planı alanları eşleşmiyor.');
  if (plan.chunks.length === 0 || (preview.totals.toCreate === 0 && preview.totals.toUpdate === 0)) {
    return {
      committed: false, domain: plan.domain,
      totals: { created: 0, updated: 0, unchanged: preview.totals.unchanged, invalid: preview.totals.invalid, written: 0 },
      collections: [], auditLogIds: [], chunkDigests: [...preview.chunkDigests], invalidCount: preview.invalidCount, issues: [...preview.issues],
    };
  }
  if (preview.chunkDigests.length !== plan.chunks.length) {
    throw new Error('Önizleme doğrulama özeti (previewDigest) dilim sayısıyla uyuşmuyor. Lütfen yeniden önizleme alın.');
  }

  const byCollection = new Map<string, CommitCatalogImportBatchCollectionResultDto>();
  const auditLogIds: string[] = [];
  const issues: CatalogImportServerIssueDto[] = [];
  let totalInvalid = 0;

  for (let i = 0; i < plan.chunks.length; i += 1) {
    const chunkPreview = preview.chunkPreviews[i];
    if (chunkPreview && chunkPreview.totals.toCreate === 0 && chunkPreview.totals.toUpdate === 0) {
      options.onProgress?.({ phase: 'commit', chunkIndex: i, totalChunks: plan.chunks.length, completedChunks: i + 1, percent: Math.round(((i + 1) / plan.chunks.length) * 100) });
      continue;
    }
    const res = await callCommitCatalogImportBatch({
      ...plan.chunks[i].input, expectedPreviewDigest: preview.chunkDigests[i], chunkIndex: i + 1, totalChunks: plan.chunks.length,
    });
    if (res.auditLogId) auditLogIds.push(res.auditLogId);
    totalInvalid += res.invalidCount;
    for (const issue of res.issues) if (issues.length < 50) issues.push(issue);
    for (const col of res.collections) {
      const existing = byCollection.get(col.collectionName);
      if (!existing) byCollection.set(col.collectionName, { ...col });
      else {
        existing.created += col.created; existing.updated += col.updated; existing.unchanged += col.unchanged;
        existing.invalid += col.invalid; existing.written += col.written; existing.batchCount += col.batchCount;
      }
    }
    options.onProgress?.({ phase: 'commit', chunkIndex: i, totalChunks: plan.chunks.length, completedChunks: i + 1, percent: Math.round(((i + 1) / plan.chunks.length) * 100) });
  }

  const collections = Array.from(byCollection.values());
  const totals = collections.reduce(
    (acc, c) => ({ created: acc.created + c.created, updated: acc.updated + c.updated, unchanged: acc.unchanged + c.unchanged, invalid: acc.invalid + c.invalid, written: acc.written + c.written }),
    { created: 0, updated: 0, unchanged: 0, invalid: 0, written: 0 }
  );
  if (totals.written > 0 && plan.domain !== 'rag') invalidateDynamicCatalogCache(plan.domain);

  return { committed: totals.written > 0, domain: plan.domain, totals, collections, auditLogIds, chunkDigests: [...preview.chunkDigests], invalidCount: totalInvalid, issues };
}
