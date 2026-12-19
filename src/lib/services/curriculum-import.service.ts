// FILE: src/lib/services/curriculum-import.service.ts
import { doc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
} from '@/lib/types/domains/academic';
import { auditService } from './audit.service';
import { slugifyCurriculumId } from './curriculum.service';
import { AppError, errorService } from './error.service';
import { firestoreService, getActiveActorContext } from './firestore.service';

export type ImportSourceType = 'google_sheets' | 'csv';

export interface RawTopicImportRow {
  rowNumber: number;
  levelId: string;
  subjectId: string;
  topicId: string;
  name: string;
  subtopicsRaw: string;
  outcomesRaw: string;
  importanceWeightRaw: string;
  sortOrderRaw: string;
  yearlyRaw: Record<string, string>;
}

export interface ValidatedTopicImportRow {
  rowNumber: number;
  resolvedTopicId: string;
  levelId: string;
  subjectId: string;
  name: string;
  subtopics: string[];
  outcomes: string[];
  importanceWeight: number | null;
  sortOrder: number;
  yearlyQuestionDistribution: Record<string, number>;
  action: 'create' | 'update' | 'invalid';
  errors: string[];
}

export interface TopicImportValidationReport {
  rows: ValidatedTopicImportRow[];
  validRows: ValidatedTopicImportRow[];
  totalCount: number;
  createCount: number;
  updateCount: number;
  errorCount: number;
}

export interface TopicImportCommitResult {
  importedCount: number;
  createdCount: number;
  updatedCount: number;
  batchCount: number;
  source: ImportSourceType;
}

const SHEETS_READONLY_SCOPE =
  'https://www.googleapis.com/auth/spreadsheets.readonly';
const YEAR_COLUMNS = ['y2022', 'y2023', 'y2024', 'y2025', 'y2026'] as const;
const BATCH_CHUNK_SIZE = 450;

/**
 * RFC-4180 uyumlu, tırnak içi virgül/yeni satır ve sekme (TSV) destekli saf CSV ayrıştırıcı.
 */
export function parseCsvText(rawText: string): string[][] {
  const cleanText = rawText.replace(/^\uFEFF/, '');
  if (!cleanText.trim()) {
    return [];
  }

  const firstLine = cleanText.split(/\r?\n/, 1)[0] ?? '';
  const delimiter =
    firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i += 1) {
    const ch = cleanText[i] ?? '';
    const nextCh = cleanText[i + 1] ?? '';

    if (inQuotes) {
      if (ch === '"' && nextCh === '"') {
        currentCell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      continue;
    }

    if (ch === delimiter) {
      currentRow.push(currentCell.trim());
      currentCell = '';
      continue;
    }

    if (ch === '\r' && nextCh === '\n') {
      currentRow.push(currentCell.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
      i += 1;
      continue;
    }

    if (ch === '\n' || ch === '\r') {
      currentRow.push(currentCell.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
      continue;
    }

    currentCell += ch;
  }

  currentRow.push(currentCell.trim());
  if (currentRow.some((cell) => cell.length > 0)) {
    rows.push(currentRow);
  }

  return rows;
}

/**
 * İndirilebilir UTF-8 BOM örnek CSV şablonu üretir.
 */
export function generateTopicsCsvTemplate(): string {
  const headers = [
    'levelId',
    'subjectId',
    'topicId',
    'name',
    'subtopics',
    'outcomes',
    'importanceWeight',
    'sortOrder',
    'y2022',
    'y2023',
    'y2024',
    'y2025',
    'y2026',
  ];

  const sampleRows = [
    [
      'tyt',
      'tyt_matematik',
      'tyt_matematik_problemler',
      'Problemler',
      'Sayı Problemleri|Yaş Problemleri|Yüzde ve Kar-Zarar',
      'Denklem kurarak günlük hayat problemlerini çözer|Oran-orantı modellerini uygular',
      '5',
      '10',
      '11',
      '12',
      '12',
      '13',
      '12',
    ],
    [
      'tyt',
      'tyt_matematik',
      '',
      'Üslü ve Köklü Sayılar',
      'Üslü İfadeler|Köklü İfadeler|Denklemler',
      'Üslü ve köklü ifade kurallarını uygular|Sayısal kıyaslama yapar',
      '4',
      '20',
      '2',
      '3',
      '2',
      '3',
      '3',
    ],
  ];

  const escapeCell = (val: string): string => {
    if (val.includes(',') || val.includes('"') || val.includes('\n')) {
      return `"${val.replace(/"/g, '""')}"`;
    }
    return val;
  };

  const lines = [
    headers.join(','),
    ...sampleRows.map((r) => r.map(escapeCell).join(',')),
  ];

  return `\uFEFF${lines.join('\r\n')}`;
}

export function mapRawMatrixToTopicImportRows(
  matrix: readonly (readonly string[])[]
): RawTopicImportRow[] {
  if (matrix.length < 2) {
    return [];
  }

  const headerRow = matrix[0] ?? [];
  const headerIndexMap = new Map<string, number>();
  headerRow.forEach((col, idx) => {
    headerIndexMap.set(col.trim().toLowerCase(), idx);
  });

  const colIdx = (key: string, fallbackIdx: number): number =>
    headerIndexMap.get(key.toLowerCase()) ?? fallbackIdx;

  const idxLevelId = colIdx('levelid', 0);
  const idxSubjectId = colIdx('subjectid', 1);
  const idxTopicId = colIdx('topicid', 2);
  const idxName = colIdx('name', 3);
  const idxSubtopics = colIdx('subtopics', 4);
  const idxOutcomes = colIdx('outcomes', 5);
  const idxWeight = colIdx('importanceweight', 6);
  const idxSortOrder = colIdx('sortorder', 7);

  const yearIdxMap: Record<string, number> = {};
  YEAR_COLUMNS.forEach((yk, offset) => {
    yearIdxMap[yk] = colIdx(yk, 8 + offset);
  });

  const rows: RawTopicImportRow[] = [];
  for (let i = 1; i < matrix.length; i += 1) {
    const cells = matrix[i] ?? [];
    const getCell = (idx: number): string => (cells[idx] ?? '').trim();

    const yearlyRaw: Record<string, string> = {};
    for (const yk of YEAR_COLUMNS) {
      yearlyRaw[yk] = getCell(yearIdxMap[yk] ?? -1);
    }

    rows.push({
      rowNumber: i + 1,
      levelId: getCell(idxLevelId),
      subjectId: getCell(idxSubjectId),
      topicId: getCell(idxTopicId),
      name: getCell(idxName),
      subtopicsRaw: getCell(idxSubtopics),
      outcomesRaw: getCell(idxOutcomes),
      importanceWeightRaw: getCell(idxWeight),
      sortOrderRaw: getCell(idxSortOrder),
      yearlyRaw,
    });
  }

  return rows;
}

function splitPipeList(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split('|')
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
    )
  );
}

/**
 * Satırları kilitli müfredat şeması ve mevcut seviye/ders/konu sözleşmesine göre doğrular (Dry-Run).
 */
export function validateTopicImportRows(
  rawRows: readonly RawTopicImportRow[],
  existingLevels: readonly CurriculumLevelDoc[],
  existingSubjects: readonly CurriculumSubjectDoc[],
  existingTopicIds: ReadonlySet<string>
): TopicImportValidationReport {
  const levelMap = new Map(existingLevels.map((lvl) => [lvl.id, lvl]));
  const subjectMap = new Map(existingSubjects.map((subj) => [subj.id, subj]));
  const seenBatchIds = new Set<string>();

  const rows: ValidatedTopicImportRow[] = rawRows.map((raw) => {
    const errors: string[] = [];
    const cleanLevelId = raw.levelId.trim();
    const cleanSubjectId = raw.subjectId.trim();
    const cleanName = raw.name.trim();

    if (!cleanLevelId) {
      errors.push('levelId boş olamaz.');
    } else if (!levelMap.has(cleanLevelId)) {
      errors.push(`Geçersiz levelId: "${cleanLevelId}".`);
    }

    const matchedSubject = cleanSubjectId ? subjectMap.get(cleanSubjectId) : null;
    if (!cleanSubjectId) {
      errors.push('subjectId boş olamaz.');
    } else if (!matchedSubject) {
      errors.push(`Geçersiz subjectId: "${cleanSubjectId}".`);
    } else if (
      cleanLevelId &&
      matchedSubject.levelIds.length > 0 &&
      !matchedSubject.levelIds.includes(cleanLevelId)
    ) {
      errors.push(
        `"${cleanSubjectId}" dersi "${cleanLevelId}" seviyesine bağlı değil.`
      );
    }

    if (!cleanName) {
      errors.push('Konu adı (name) boş olamaz.');
    }

    let importanceWeight: number | null = null;
    if (raw.importanceWeightRaw !== '') {
      const parsedWeight = Number(raw.importanceWeightRaw);
      if (
        !Number.isInteger(parsedWeight) ||
        parsedWeight < 1 ||
        parsedWeight > 5
      ) {
        errors.push(
          `importanceWeight 1–5 tam sayı olmalıdır (girilen: "${raw.importanceWeightRaw}").`
        );
      } else {
        importanceWeight = parsedWeight;
      }
    }

    let sortOrder = raw.rowNumber * 10;
    if (raw.sortOrderRaw !== '') {
      const parsedSort = Number(raw.sortOrderRaw);
      if (!Number.isInteger(parsedSort) || parsedSort < 0) {
        errors.push(
          `sortOrder 0 veya pozitif tam sayı olmalıdır (girilen: "${raw.sortOrderRaw}").`
        );
      } else {
        sortOrder = parsedSort;
      }
    }

    const yearlyQuestionDistribution: Record<string, number> = {};
    for (const yk of YEAR_COLUMNS) {
      const valStr = raw.yearlyRaw[yk] ?? '';
      if (valStr === '') continue;
      const parsedCount = Number(valStr);
      if (!Number.isInteger(parsedCount) || parsedCount < 0) {
        errors.push(`${yk} değeri negatif olmayan tam sayı olmalıdır.`);
      } else {
        yearlyQuestionDistribution[yk.slice(1)] = parsedCount;
      }
    }

    const resolvedTopicId = raw.topicId.trim()
      ? slugifyCurriculumId(raw.topicId)
      : slugifyCurriculumId(`${cleanLevelId}_${cleanSubjectId}_${cleanName}`);

    if (!resolvedTopicId) {
      errors.push('Geçerli bir topicId üretilemedi.');
    } else if (seenBatchIds.has(resolvedTopicId)) {
      errors.push(`Aynı dosya içinde mükerrer topicId: "${resolvedTopicId}".`);
    } else {
      seenBatchIds.add(resolvedTopicId);
    }

    const action: ValidatedTopicImportRow['action'] =
      errors.length > 0
        ? 'invalid'
        : existingTopicIds.has(resolvedTopicId)
          ? 'update'
          : 'create';

    return {
      rowNumber: raw.rowNumber,
      resolvedTopicId,
      levelId: cleanLevelId,
      subjectId: cleanSubjectId,
      name: cleanName,
      subtopics: splitPipeList(raw.subtopicsRaw),
      outcomes: splitPipeList(raw.outcomesRaw),
      importanceWeight,
      sortOrder,
      yearlyQuestionDistribution,
      action,
      errors,
    };
  });

  const validRows = rows.filter((r) => r.action !== 'invalid');
  const createCount = validRows.filter((r) => r.action === 'create').length;
  const updateCount = validRows.filter((r) => r.action === 'update').length;
  const errorCount = rows.filter((r) => r.action === 'invalid').length;

  return {
    rows,
    validRows,
    totalCount: rows.length,
    createCount,
    updateCount,
    errorCount,
  };
}

class CurriculumImportService {
  /**
   * Google Sheets adaptörünü ve Incremental OAuth motorunu YALNIZCA kullanıcı
   * "Google Sheets'ten Çek" aksiyonunu tetiklediğinde dinamik `import()` ile yükler.
   */
  async fetchGoogleSheetsTopicRows(
    spreadsheetUrlOrId: string,
    range: string
  ): Promise<RawTopicImportRow[]> {
    const actor = getActiveActorContext();

    try {
      const [registryMod, oauthMod, firebaseInfra] = await Promise.all([
        import('@/lib/integrations/google/registry'),
        import('@/lib/integrations/google/incremental-oauth'),
        import('@/lib/infra/firebase'),
      ]);

      let accessToken = firebaseInfra.getAccessToken();
      if (
        !accessToken ||
        !oauthMod.hasGrantedGoogleScopes([SHEETS_READONLY_SCOPE])
      ) {
        const oauthResult = await oauthMod.requestIncrementalGoogleScopes([
          SHEETS_READONLY_SCOPE,
        ]);
        accessToken = oauthResult.accessToken;
      }

      if (!accessToken) {
        throw new AppError(
          'UNAUTHENTICATED',
          'Google Sheets salt okunur erişim izni alınamadı.',
          'warning'
        );
      }

      const sheetsAdapter = await registryMod.loadGoogleIntegration('sheets');
      const matrix = await sheetsAdapter.getSheetValues(
        accessToken,
        spreadsheetUrlOrId,
        range
      );

      if (matrix.length < 2) {
        throw new AppError(
          'INVALID_ARGUMENT',
          'Seçili Google Sheets aralığında başlık ve veri satırı bulunamadı.'
        );
      }

      return mapRawMatrixToTopicImportRows(matrix);
    } catch (error) {
      throw await errorService.capture(error, {
        userId: actor?.uid ?? null,
        routePath: actor?.routePath ?? null,
        operation: 'curriculumImportService.fetchGoogleSheetsTopicRows',
      });
    }
  }

  /**
   * Doğrulanmış geçerli satırları 450'lik `WriteBatch` parçalarıyla idempotent
   * (`merge: true`) olarak `curriculum_topics` koleksiyonuna yazar ve özet `audit_logs` düşer.
   */
  async commitTopicImportBatch(
    validatedRows: readonly ValidatedTopicImportRow[],
    source: ImportSourceType
  ): Promise<TopicImportCommitResult> {
    const actor = getActiveActorContext();
    const validRows = validatedRows.filter((row) => row.action !== 'invalid');

    if (validRows.length === 0) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'İçe aktarılacak geçerli konu satırı bulunmuyor.'
      );
    }

    let batchCount = 0;
    for (let i = 0; i < validRows.length; i += BATCH_CHUNK_SIZE) {
      const chunk = validRows.slice(i, i + BATCH_CHUNK_SIZE);
      const { batch, commit } = firestoreService.createWriteBatch();

      for (const row of chunk) {
        const ref = doc(db, 'curriculum_topics', row.resolvedTopicId);
        batch.set(
          ref,
          {
            id: row.resolvedTopicId,
            levelId: row.levelId,
            subjectId: row.subjectId,
            name: row.name,
            subtopics: row.subtopics,
            outcomes: row.outcomes,
            yearlyQuestionDistribution: row.yearlyQuestionDistribution,
            importanceWeight: row.importanceWeight,
            sortOrder: row.sortOrder,
            isActive: true,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }

      await commit(`curriculumImportService.commitTopicImportBatch#${batchCount + 1}`);
      batchCount += 1;
    }

    const createdCount = validRows.filter((r) => r.action === 'create').length;
    const updatedCount = validRows.filter((r) => r.action === 'update').length;

    await auditService.record({
      orgId: null,
      performedBy: actor?.uid ?? null,
      actionType: 'update',
      targetCollection: 'curriculum_topics',
      targetDocId: 'bulk_import_topics',
      changesDiff: {
        importedCount: {
          from: 0,
          to: validRows.length,
          before: 0,
          after: validRows.length,
        },
        createdCount: {
          from: 0,
          to: createdCount,
          before: 0,
          after: createdCount,
        },
        updatedCount: {
          from: 0,
          to: updatedCount,
          before: 0,
          after: updatedCount,
        },
        source: {
          from: null,
          to: source,
          before: null,
          after: source,
        },
      },
    });

    return {
      importedCount: validRows.length,
      createdCount,
      updatedCount,
      batchCount,
      source,
    };
  }
}

export const curriculumImportService = new CurriculumImportService();
