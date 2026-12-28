// FILE: src/lib/utils/catalog-key-utils.ts

const TR_CHAR_MAP: Readonly<Record<string, string>> = {
  İ: 'i', I: 'i', ı: 'i', Ğ: 'g', ğ: 'g', Ü: 'u', ü: 'u',
  Ş: 's', ş: 's', Ö: 'o', ö: 'o', Ç: 'c', ç: 'c',
};

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const SHA256_INIT = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
] as const;

/** BOM ve sıfır genişlikli karakterleri siler, NFC normalizasyonu ve tek boşluk uygular. */
export function normalizeTurkishWhitespace(input: string): string {
  return input.replace(/[\uFEFF\u200B-\u200D]/g, '').normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** Türkçe karakterleri ASCII'ye çevirip `[a-z0-9-]` slug üretir; boşsa `''` döner. */
export function slugifyTurkishKey(input: string): string {
  const cleaned = normalizeTurkishWhitespace(input);
  if (!cleaned) return '';
  let mapped = '';
  for (const ch of cleaned) mapped += TR_CHAR_MAP[ch] ?? ch;
  return mapped
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function encodeUtf8Bytes(input: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(input);
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    let code = input.charCodeAt(i);
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      i += 1;
      code = 0x10000 + (((code & 0x3ff) << 10) | (input.charCodeAt(i) & 0x3ff));
      bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
  }
  return new Uint8Array(bytes);
}

const rotr = (v: number, bits: number): number => (v >>> bits) | (v << (32 - bits));

/** Saf TypeScript FIPS 180-4 SHA-256 uygulaması; tarayıcı ve Node'da senkron 64 karakter hex döner. */
export function sha256HexSync(input: string): string {
  const bytes = encodeUtf8Bytes(input);
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  const bitLen = bytes.length * 8;
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const h = new Uint32Array(SHA256_INIT);
  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + SHA256_K[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
  }

  let hex = '';
  for (let i = 0; i < 8; i += 1) hex += h[i].toString(16).padStart(8, '0');
  return hex;
}

/** Nesne anahtarlarını alfabetik sıralayarak deterministik JSON dizesi üretir. */
export function stableStringify(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') {
    return Number.isFinite(value) ? JSON.stringify(Object.is(value, -0) ? 0 : value) : 'null';
  }
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? JSON.stringify(value.toISOString()) : 'null';
  if (Array.isArray(value)) {
    return `[${value.map((x) => (x === undefined || typeof x === 'function' || typeof x === 'symbol' ? 'null' : stableStringify(x))).join(',')}]`;
  }
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    const entries: string[] = [];
    for (const key of Object.keys(rec).sort()) {
      const entry = rec[key];
      if (entry === undefined || typeof entry === 'function' || typeof entry === 'symbol') continue;
      entries.push(`${JSON.stringify(key)}:${stableStringify(entry)}`);
    }
    return `{${entries.join(',')}}`;
  }
  return 'null';
}

/** Kanonik nesnenin deterministik SHA-256 hex özetini döndürür. */
export function computeCanonicalSha256(value: unknown): string {
  return sha256HexSync(stableStringify(value));
}

/** Parçalardan Firestore uyumlu (`[a-z0-9_-]`) ve uzunluk sınırlı deterministik kimlik üretir. */
export function buildDeterministicCatalogId(prefix: string, parts: readonly string[], maxLength = 96): string {
  const cleanPrefix = slugifyTurkishKey(prefix).replace(/-/g, '_') || 'cat';
  const slugParts = parts.map((p) => slugifyTurkishKey(p)).filter((s) => s.length > 0);
  const rawId = [cleanPrefix, ...(slugParts.length > 0 ? slugParts : [sha256HexSync(parts.join('|')).slice(0, 12)])].join('_');
  const safeMax = Math.max(16, Math.trunc(maxLength));
  if (rawId.length <= safeMax) return rawId;
  const suffix = `_${sha256HexSync(rawId).slice(0, 8)}`;
  return `${rawId.slice(0, safeMax - suffix.length).replace(/[_-]+$/g, '')}${suffix}`;
}

export interface ParsedCsvRow { rowNumber: number; values: Record<string, string>; }
export interface ParsedCsvResult { delimiter: ',' | ';'; headers: string[]; rows: ParsedCsvRow[]; }

function detectCsvDelimiter(normalizedText: string): ',' | ';' {
  const headerLine = normalizedText.split('\n').find((l) => l.trim().length > 0) ?? '';
  let inQuotes = false;
  let semi = 0;
  let comma = 0;
  for (let i = 0; i < headerLine.length; i += 1) {
    const ch = headerLine[i];
    if (ch === '"') {
      if (inQuotes && headerLine[i + 1] === '"') i += 1;
      else inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ';') semi += 1;
      else if (ch === ',') comma += 1;
    }
  }
  return semi > comma ? ';' : ',';
}

/** Türkçe Excel (`;`) ve standart (`,`) CSV metnini tırnak/çok-satırlı hücre korumalı ayrıştırır. */
export function parseCsvRows(csvText: string): ParsedCsvResult {
  const text = csvText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const delimiter = detectCsvDelimiter(text);
  const records: Array<{ rowNumber: number; cells: string[] }> = [];
  let cells: string[] = [];
  let cell = '';
  let inQuotes = false;
  let line = 1;
  let startLine = 1;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 1; }
        else inQuotes = false;
      } else {
        if (ch === '\n') line += 1;
        cell += ch;
      }
      continue;
    }
    if (ch === '"') inQuotes = true;
    else if (ch === delimiter) { cells.push(cell); cell = ''; }
    else if (ch === '\n') {
      cells.push(cell);
      records.push({ rowNumber: startLine, cells });
      cells = []; cell = ''; line += 1; startLine = line;
    } else cell += ch;
  }
  if (cell.length > 0 || cells.length > 0) { cells.push(cell); records.push({ rowNumber: startLine, cells }); }

  const headerIndex = records.findIndex((r) => r.cells.some((c) => c.trim().length > 0));
  if (headerIndex < 0) return { delimiter, headers: [], rows: [] };
  const headers = records[headerIndex].cells.map((h) => normalizeTurkishWhitespace(h));
  const rows: ParsedCsvRow[] = [];
  for (let i = headerIndex + 1; i < records.length; i += 1) {
    const rec = records[i];
    if (!rec.cells.some((c) => c.trim().length > 0)) continue;
    const values: Record<string, string> = {};
    for (let col = 0; col < headers.length; col += 1) {
      if (headers[col]) values[headers[col]] = (rec.cells[col] ?? '').trim();
    }
    rows.push({ rowNumber: rec.rowNumber, values });
  }
  return { delimiter, headers, rows };
}
