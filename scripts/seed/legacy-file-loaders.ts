// FILE: scripts/seed/legacy-file-loaders.ts
import { access, readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CATALOG_IMPORT_DOMAINS, isCatalogImportDomain, type CatalogImportDomain,
} from '../../src/lib/utils/legacy-data-normalizer';

export interface MigrationCliOptions {
  help: boolean; legacyRoot: string; domains: CatalogImportDomain[]; dryRun: boolean; emulator: boolean;
  emulatorHost: string; projectId?: string; databaseId: string; batchSize: number; reportJsonPath?: string;
}
export type DiscoveredLegacyAssets = Record<CatalogImportDomain, string[]>;
export interface LoadedLegacySource {
  format: 'json' | 'csv'; payloadText?: string; rawData?: unknown; sourcePath: string; fileName: string;
}
export interface DomainLoadResult { inputs: LoadedLegacySource[]; warnings: string[]; }

const SEARCH_SUBDIRS = ['', 'data', 'src/data', 'src/lib/data', 'src/constants', 'seed', 'public', 'assets'] as const;
const DOMAIN_CANDIDATES: Readonly<Record<CatalogImportDomain, readonly string[]>> = {
  curriculum: ['curriculum.csv', 'curriculum.json', 'curriculum.ts', 'subtopics.ts', 'subtopics.json', 'branchConfig.ts'],
  youtube: ['youtube.csv', 'youtube.json', 'youtubeChannels.ts', 'youtubeChannels.json', 'curatedPlaylists.ts', 'curatedPlaylists.json'],
  tercih: ['tercih.csv', 'tercih.json', 'tercihData.ts', 'tercihData.json'],
  rag: ['rag.csv', 'ragKnowledge.json', 'rag.json', 'focusonKnowledgeBase.ts', 'completeSiteRag.ts'],
};
const MODULE_EXPORTS: Readonly<Record<CatalogImportDomain, readonly string[]>> = {
  curriculum: ['curriculum', 'CURRICULUM', 'subtopics', 'SUBTOPICS', 'branchConfig', 'BRANCH_CONFIG'],
  youtube: ['youtubeChannels', 'YOUTUBE_CHANNELS', 'curatedPlaylists', 'CURATED_PLAYLISTS', 'youtube', 'resources'],
  tercih: ['tercihData', 'TERCIH_DATA', 'departments', 'programs'],
  rag: ['knowledgeBase', 'FOCUSON_KNOWLEDGE_BASE', 'SITE_RAG_DOCS', 'completeSiteRag', 'ragDocs'],
};

export const MIGRATION_CLI_USAGE = `Kullanım:
  npm run seed:legacy -- --legacy-root "<klasor>" [seçenekler]
Seçenekler:
  --legacy-root <klasor>      Eski statik dosyaların kök dizini (zorunlu)
  --only <alanlar>            all veya curriculum,youtube,tercih,rag (varsayılan: all)
  --dry-run                   Yazmadan yalnızca diff ve özet raporu üretir
  --emulator                  Yerel Firestore Emulator modunu etkinleştirir
  --emulator-host <host:port> Emulator adresi (varsayılan: 127.0.0.1:8080)
  --project-id <id>           Firebase Proje ID (varsayılan: env veya demo-focuson)
  --database-id <id>          Firestore Veritabanı ID (varsayılan: omernasuhakademi2)
  --batch-size <1..400>       WriteBatch boyutu (varsayılan: 400, maks: 400)
  --report-json <dosya>       Çalıştırma özetini JSON olarak diske yazar
  --help, -h                  Yardım metnini gösterir
PowerShell Örneği:
  npm run seed:legacy -- --legacy-root "C:\\path\\to\\legacy" --only all --dry-run --emulator`;

const isPlainObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const parseSourceJson = (src: LoadedLegacySource): unknown => {
  if (src.rawData !== undefined) return src.rawData;
  if (src.payloadText) { try { return JSON.parse(src.payloadText); } catch { return undefined; } }
  return undefined;
};

/** CLI argümanlarını (`--flag value` ve `--flag=value`) sıfır dış bağımlılıkla ayrıştırır. */
export function parseMigrationCliArgs(argv: readonly string[]): MigrationCliOptions {
  let help = false;
  let legacyRoot = '';
  let onlyRaw = 'all';
  let dryRun = false;
  let emulator = false;
  let emulatorHost = process.env.FIRESTORE_EMULATOR_HOST?.trim() || '127.0.0.1:8080';
  let projectId: string | undefined;
  let databaseId = process.env.FIRESTORE_DATABASE_ID?.trim() || 'omernasuhakademi2';
  let batchSize = 400;
  let reportJsonPath: string | undefined;

  const readVal = (idx: number, eqVal: string | undefined, flag: string): { value: string; nextIdx: number } => {
    if (eqVal !== undefined) return { value: eqVal, nextIdx: idx };
    const next = argv[idx + 1];
    if (!next || next.startsWith('--')) throw new Error(`${flag} parametresi için değer eksik.`);
    return { value: next, nextIdx: idx + 1 };
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i] ?? '';
    if (token === '--') continue;
    if (token === '--help' || token === '-h') { help = true; continue; }
    if (token === '--dry-run') { dryRun = true; continue; }
    if (token === '--emulator') { emulator = true; continue; }
    const eqIndex = token.indexOf('=');
    const flag = eqIndex >= 0 ? token.slice(0, eqIndex) : token;
    const eqVal = eqIndex >= 0 ? token.slice(eqIndex + 1) : undefined;
    if (flag === '--legacy-root') { const r = readVal(i, eqVal, flag); legacyRoot = r.value.trim(); i = r.nextIdx; }
    else if (flag === '--only') { const r = readVal(i, eqVal, flag); onlyRaw = r.value.trim(); i = r.nextIdx; }
    else if (flag === '--emulator-host') { const r = readVal(i, eqVal, flag); emulatorHost = r.value.trim() || emulatorHost; i = r.nextIdx; }
    else if (flag === '--project-id') { const r = readVal(i, eqVal, flag); projectId = r.value.trim() || undefined; i = r.nextIdx; }
    else if (flag === '--database-id') { const r = readVal(i, eqVal, flag); databaseId = r.value.trim() || databaseId; i = r.nextIdx; }
    else if (flag === '--report-json') { const r = readVal(i, eqVal, flag); reportJsonPath = r.value.trim() || undefined; i = r.nextIdx; }
    else if (flag === '--batch-size') {
      const r = readVal(i, eqVal, flag); const parsed = Number(r.value.trim());
      if (!Number.isFinite(parsed) || parsed < 1) throw new Error(`Geçersiz --batch-size değeri: ${r.value}`);
      batchSize = Math.min(400, Math.max(1, Math.trunc(parsed))); i = r.nextIdx;
    } else if (token.startsWith('-')) throw new Error(`Bilinmeyen CLI parametresi: ${token}`);
  }
  let domains: CatalogImportDomain[] = [...CATALOG_IMPORT_DOMAINS];
  if (onlyRaw.toLowerCase() !== 'all') {
    const selected = new Set<CatalogImportDomain>();
    for (const part of onlyRaw.split(',').map((p) => p.trim()).filter(Boolean)) {
      if (!isCatalogImportDomain(part)) throw new Error(`Geçersiz --only alanı: "${part}". Geçerli: all, ${CATALOG_IMPORT_DOMAINS.join(', ')}`);
      selected.add(part);
    }
    if (selected.size === 0) throw new Error('--only parametresi en az bir alan içermelidir.');
    domains = Array.from(selected);
  }
  if (!help && !legacyRoot) throw new Error(`--legacy-root <klasor> parametresi zorunludur.\n\n${MIGRATION_CLI_USAGE}`);
  const resolvedProject = projectId || process.env.FIREBASE_PROJECT_ID?.trim() || process.env.GCLOUD_PROJECT?.trim() || (emulator ? 'demo-focuson' : undefined);
  return { help, legacyRoot: legacyRoot ? resolve(legacyRoot) : '', domains, dryRun, emulator, emulatorHost, projectId: resolvedProject, databaseId, batchSize, reportJsonPath };
}

/** Verilen kök dizin ve yaygın alt klasörlerdeki eski veri dosyalarını alan bazlı tarar. */
export async function discoverLegacyDomainFiles(legacyRoot: string): Promise<DiscoveredLegacyAssets> {
  const root = resolve(legacyRoot);
  const discovered: DiscoveredLegacyAssets = { curriculum: [], youtube: [], tercih: [], rag: [] };
  const seen: Record<CatalogImportDomain, Set<string>> = { curriculum: new Set(), youtube: new Set(), tercih: new Set(), rag: new Set() };
  for (const domain of CATALOG_IMPORT_DOMAINS) {
    for (const subdir of SEARCH_SUBDIRS) {
      const baseDir = subdir ? join(root, subdir) : root;
      for (const fileName of DOMAIN_CANDIDATES[domain]) {
        const candidate = resolve(join(baseDir, fileName));
        if (seen[domain].has(candidate)) continue;
        try { await access(candidate); seen[domain].add(candidate); discovered[domain].push(candidate); } catch { /* yok */ }
      }
    }
  }
  return discovered;
}

function extractPayloadFromLegacyModule(mod: Record<string, unknown>, domain: CatalogImportDomain): unknown {
  if (Array.isArray(mod['default']) || isPlainObj(mod['default'])) return mod['default'];
  for (const key of MODULE_EXPORTS[domain]) if (Array.isArray(mod[key]) || isPlainObj(mod[key])) return mod[key];
  for (const [key, val] of Object.entries(mod)) {
    if (key !== 'default' && key !== '__esModule' && (Array.isArray(val) || isPlainObj(val))) return val;
  }
  return undefined;
}

/** CSV, JSON veya ESM/TS modül dosyasını Windows `pathToFileURL` uyumlu biçimde yükler. */
export async function loadLegacySourceFile(filePath: string, domain: CatalogImportDomain): Promise<{ source: LoadedLegacySource | null; warning?: string }> {
  const absPath = resolve(filePath);
  const ext = extname(absPath).toLowerCase();
  const fileName = absPath.split(/[\\/]/).pop() ?? absPath;
  if (ext === '.csv' || ext === '.json') {
    return { source: { format: ext === '.csv' ? 'csv' : 'json', payloadText: await readFile(absPath, 'utf8'), sourcePath: absPath, fileName } };
  }
  try {
    const mod = (await import(pathToFileURL(absPath).href)) as Record<string, unknown>;
    const rawData = extractPayloadFromLegacyModule(mod, domain);
    return rawData === undefined
      ? { source: null, warning: `${fileName}: Modülde dışa aktarılan dizi/nesne bulunamadı.` }
      : { source: { format: 'json', rawData, sourcePath: absPath, fileName } };
  } catch (err) {
    return { source: null, warning: `${fileName}: Doğrudan import edilemedi; JSON/CSV dışa aktarımıyla deneyin. (${err instanceof Error ? err.message : String(err)})` };
  }
}

function collectSubtopicsMap(subData: unknown): Map<string, unknown[]> {
  const byTopic = new Map<string, unknown[]>();
  const push = (topic: string, subs: unknown) => {
    const k = topic.trim().toLowerCase();
    if (!k) return;
    byTopic.set(k, [...(byTopic.get(k) ?? []), ...(Array.isArray(subs) ? subs : typeof subs === 'string' ? [subs] : [])]);
  };
  if (Array.isArray(subData)) {
    for (const row of subData) if (isPlainObj(row)) push(String(row['topic'] ?? row['topicTitle'] ?? row['konu'] ?? row['title'] ?? ''), row['subtopics'] ?? row['alt_konular'] ?? row['alt_konu']);
  } else if (isPlainObj(subData)) {
    for (const [k, v] of Object.entries(subData)) {
      if (Array.isArray(v)) push(k, v);
      else if (isPlainObj(v)) for (const [sk, sv] of Object.entries(v)) {
        if (Array.isArray(sv)) push(sk, sv);
        else if (isPlainObj(sv)) for (const [tk, tv] of Object.entries(sv)) push(tk, tv);
      }
    }
  }
  return byTopic;
}

export async function loadCurriculumDomainInput(files: readonly string[]): Promise<DomainLoadResult> {
  const warnings: string[] = [];
  const primary: LoadedLegacySource[] = [];
  const subs: LoadedLegacySource[] = [];
  for (const f of files) {
    const res = await loadLegacySourceFile(f, 'curriculum');
    if (res.warning) warnings.push(res.warning);
    if (!res.source) continue;
    if (res.source.fileName.toLowerCase().startsWith('subtopics')) subs.push(res.source);
    else primary.push(res.source);
  }
  if (subs.length === 0) return { inputs: primary, warnings };
  if (primary.length === 0) return { inputs: subs, warnings };

  const extraSubs = new Map<string, unknown[]>();
  for (const s of subs) for (const [k, v] of collectSubtopicsMap(parseSourceJson(s))) extraSubs.set(k, [...(extraSubs.get(k) ?? []), ...v]);
  let mergedAny = false;
  for (const src of primary) {
    if (src.format !== 'json') continue;
    const data = parseSourceJson(src);
    if (data !== undefined) { src.rawData = data; src.payloadText = undefined; }
    if (Array.isArray(src.rawData)) {
      src.rawData = src.rawData.map((row) => {
        if (!isPlainObj(row)) return row;
        const more = extraSubs.get(String(row['topic'] ?? row['topicTitle'] ?? row['konu'] ?? row['title'] ?? '').trim().toLowerCase());
        if (!more) return row;
        mergedAny = true;
        return { ...row, subtopics: [...(Array.isArray(row['subtopics']) ? row['subtopics'] : []), ...more] };
      });
        } else if (isPlainObj(src.rawData)) {
      for (const subsVal of Object.values(src.rawData)) {
        if (!isPlainObj(subsVal)) continue;
        for (const [subKey, topicsVal] of Object.entries(subsVal)) {
          if (!Array.isArray(topicsVal)) continue;
          subsVal[subKey] = topicsVal.map((entry) => {
            const title = typeof entry === 'string' ? entry : isPlainObj(entry) ? String(entry['title'] ?? entry['topic'] ?? '') : '';
            const more = extraSubs.get(title.trim().toLowerCase());
            if (!more) return entry;
            mergedAny = true;
            const base = typeof entry === 'string' ? { title: entry } : entry;
            return { ...base, subtopics: [...(Array.isArray(base['subtopics']) ? base['subtopics'] : []), ...more] };
          });
        }
      }
    }
  }
  return { inputs: mergedAny ? primary : [...primary, ...subs], warnings };
}

export async function loadYoutubeDomainInput(files: readonly string[]): Promise<DomainLoadResult> {
  const warnings: string[] = [];
  const inputs: LoadedLegacySource[] = [];
  const channels: unknown[] = [];
  const playlists: unknown[] = [];
  for (const f of files) {
    const res = await loadLegacySourceFile(f, 'youtube');
    if (res.warning) warnings.push(res.warning);
    if (!res.source) continue;
    const lower = res.source.fileName.toLowerCase();
    const parsed = res.source.format === 'json' ? parseSourceJson(res.source) : undefined;
    if (lower.includes('channel') && Array.isArray(parsed)) channels.push(...parsed);
    else if (lower.includes('playlist') && Array.isArray(parsed)) playlists.push(...parsed);
    else inputs.push(res.source);
  }
  if (channels.length > 0 || playlists.length > 0) inputs.unshift({ format: 'json', rawData: { channels, playlists }, sourcePath: files[0] ?? 'youtube', fileName: 'combined-youtube' });
  return { inputs, warnings };
}

async function loadGenericDomainInput(files: readonly string[], domain: CatalogImportDomain): Promise<DomainLoadResult> {
  const warnings: string[] = [];
  const inputs: LoadedLegacySource[] = [];
  for (const f of files) {
    const res = await loadLegacySourceFile(f, domain);
    if (res.warning) warnings.push(res.warning);
    if (res.source) inputs.push(res.source);
  }
  return { inputs, warnings };
}
export const loadTercihDomainInput = (files: readonly string[]) => loadGenericDomainInput(files, 'tercih');
export const loadRagDomainInput = (files: readonly string[]) => loadGenericDomainInput(files, 'rag');
