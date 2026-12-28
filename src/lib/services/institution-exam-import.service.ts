// FILE: src/lib/services/institution-exam-import.service.ts
import { doc, serverTimestamp, Timestamp } from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import { auditService } from '@/lib/services/audit.service';
import { curriculumService } from '@/lib/services/curriculum.service';
import { parseCsvText } from '@/lib/services/curriculum-import.service';
import { AppError } from '@/lib/services/error.service';
import { firestoreService } from '@/lib/services/firestore.service';
import { AUDIT_ACTION_TYPES } from '@/lib/types/constants';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
  ExamSubjectScore,
} from '@/lib/types/domains/academic';
import type { MembershipDoc } from '@/lib/types/domains/identity';
import type { ISODateString } from '@/lib/types/primitives';
import {
  computeExamTotals,
  examTypeToLevelId,
  type SubjectScoreInputRow,
} from '@/lib/utils/exam-analytics';
import {
  resolveLevelSubjectsForStudent,
  validateAndCompleteSubjectRow,
} from '@/lib/utils/exam-blueprint';
import { resolveExamRulesForLevel } from '@/lib/utils/taxonomy-resolver';

export interface ValidatedOrgMockExamRow {
  rowNumber: number;
  deterministicId: string;
  studentIdentifier: string;
  resolvedStudentId: string | null;
  resolvedStudentName: string | null;
  examName: string;
  examType: string;
  examDate: ISODateString;
  rankPosition: number | null;
  percentile: number | null;
  participantCount: number | null;
  scores: Record<string, ExamSubjectScore>;
  totalCorrect: number;
  totalWrong: number;
  totalEmpty: number;
  totalNet: number;
  isValid: boolean;
  errors: string[];
}

export interface OrgMockExamDryRunReport {
  rows: ValidatedOrgMockExamRow[];
  validRows: ValidatedOrgMockExamRow[];
  totalCount: number;
  validCount: number;
  errorCount: number;
  averageNet: number;
  detectedSubjects: CurriculumSubjectDoc[];
}

export interface OrgMockExamCommitResult {
  committedCount: number;
  batchCount: number;
  examName: string;
  examType: string;
  examDate: ISODateString;
}

const BATCH_CHUNK_SIZE = 450;

function slugifyExamSegment(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

function resolveLevelDocForExamType(
  examType: string,
  levels: readonly CurriculumLevelDoc[]
): CurriculumLevelDoc | null {
  const normalized = examType.trim().toLowerCase();
  const levelId = examTypeToLevelId(examType);
  return (
    levels.find((l) => l.id.trim().toLowerCase() === normalized) ??
    levels.find((l) => l.id.trim().toLowerCase() === levelId) ??
    levels.find((l) => l.shortName.trim().toLowerCase() === levelId) ??
    null
  );
}

function getDefaultSubjectsForExamType(
  examType: string,
  allSubjects: CurriculumSubjectDoc[],
  levelDoc?: CurriculumLevelDoc | null
): CurriculumSubjectDoc[] {
  const levelId = levelDoc?.id ?? examTypeToLevelId(examType);
  const resolved = resolveLevelSubjectsForStudent(
    levelDoc ?? { id: levelId },
    allSubjects
  );
  if (resolved.length > 0) {
    const byId = new Map<string, CurriculumSubjectDoc>();
    for (const s of allSubjects) {
      byId.set(s.id, s);
    }
    const nowTs = Timestamp.now();
    return resolved.map((item) => {
      const existing = byId.get(item.subjectId);
      if (existing) return existing;
      return {
        id: item.subjectId,
        name: item.subjectName,
        color: null,
        sortOrder: item.orderIndex,
        levelIds: [levelId],
        taskTypeIds: [],
        branchCodesByLevel: {},
        isActive: true,
        updatedAt: nowTs,
      };
    });
  }

  const nowTs = Timestamp.now();
  return [
    {
      id: `${levelId}_genel`,
      name: `${levelDoc?.shortName || examType.toUpperCase()} Genel`,
      color: null,
      sortOrder: 10,
      levelIds: [levelId],
      taskTypeIds: [],
      branchCodesByLevel: {},
      isActive: true,
      updatedAt: nowTs,
    },
  ];
}

class InstitutionExamImportService {
  /**
   * 1. generateOrgMockExamCsvTemplate
   * Seçili sınav türüne (`TYT`, `AYT`, `LGS` vb.) ait aktif müfredat derslerini okuyup dinamik CSV şablonu üretir.
   */
  async generateOrgMockExamCsvTemplate(
    examType: string,
    defaultExamName = 'Kurumsal Genel Deneme - 1',
    defaultExamDate?: ISODateString
  ): Promise<string> {
    const [allSubjects, allLevels] = await Promise.all([
      curriculumService
        .listSubjects()
        .catch(() => [] as CurriculumSubjectDoc[]),
      curriculumService
        .listLevels()
        .catch(() => [] as CurriculumLevelDoc[]),
    ]);
    const matchedLevel = resolveLevelDocForExamType(examType, allLevels);
    const subjects = getDefaultSubjectsForExamType(
      examType,
      allSubjects,
      matchedLevel
    );
    const todayIso =
      defaultExamDate || new Date().toISOString().slice(0, 10);

    const baseHeaders = [
      'studentEmailOrUid',
      'examName',
      'examType',
      'examDate',
      'rankPosition',
      'percentile',
      'participantCount',
    ];

    const subjectHeaders: string[] = [];
    for (const subj of subjects) {
      subjectHeaders.push(`${subj.id}_correct`);
      subjectHeaders.push(`${subj.id}_wrong`);
      subjectHeaders.push(`${subj.id}_empty`);
    }

    const headerRow = [...baseHeaders, ...subjectHeaders].join(',');

    const levelLimits =
      resolveExamRulesForLevel(matchedLevel ?? null).subjectQuestionLimits ?? {};
    const buildSampleTuple = (
      subjId: string,
      ratioCorrect: number,
      ratioWrong: number
    ): [string, string, string] => {
      const limit = levelLimits[subjId] ?? 20;
      const c = Math.max(1, Math.min(limit, Math.round(limit * ratioCorrect)));
      const w = Math.max(0, Math.min(limit - c, Math.round(limit * ratioWrong)));
      const e = Math.max(0, limit - c - w);
      return [String(c), String(w), String(e)];
    };

    const sampleSubjectValues1 = subjects.flatMap((subj) =>
      buildSampleTuple(subj.id, 0.78, 0.14)
    );
    const sampleSubjectValues2 = subjects.flatMap((subj) =>
      buildSampleTuple(subj.id, 0.65, 0.2)
    );

    const sampleRow1 = [
      'ogrenci1@ornek.com',
      `"${defaultExamName}"`,
      examType,
      todayIso,
      '12',
      '94.5',
      '240',
      ...sampleSubjectValues1,
    ].join(',');

    const sampleRow2 = [
      'ogrenci2@ornek.com',
      `"${defaultExamName}"`,
      examType,
      todayIso,
      '45',
      '81.2',
      '240',
      ...sampleSubjectValues2,
    ].join(',');

    return `${headerRow}\n${sampleRow1}\n${sampleRow2}\n`;
  }

  /**
   * 2. validateOrgMockExamCsvRows
   * CSV metnini ayrıştırır, öğrencilerin bu kurumun aktif üyesi olduğunu doğrular
   * ve `computeExamTotals` ile ders netlerini + toplam neti hesaplayarak Dry-Run raporu döner.
   */
  async validateOrgMockExamCsvRows(
    orgId: string,
    rawCsvText: string,
    defaultExamType: string
  ): Promise<OrgMockExamDryRunReport> {
    const cleanOrgId = orgId.trim();
    const matrix = parseCsvText(rawCsvText);
    if (matrix.length < 2) {
      throw new AppError(
        'CSV_EMPTY',
        'CSV verisi en az 1 başlık satırı ve 1 öğrenci veri satırı içermelidir.',
        'warning'
      );
    }

    const [allSubjects, allLevels, membershipsPage] = await Promise.all([
      curriculumService
        .listSubjects()
        .catch(() => [] as CurriculumSubjectDoc[]),
      curriculumService
        .listLevels()
        .catch(() => [] as CurriculumLevelDoc[]),
      firestoreService.getPaginated('memberships', {
        where: [
          { field: 'orgId', op: '==', value: cleanOrgId },
          { field: 'roleId', op: '==', value: 'student' },
        ],
        limit: 100,
        enforceActiveOrg: false,
      }),
    ]);

    const activeStudentMembers = membershipsPage.items.filter(
      (m) => !m.isDeleted && m.status === 'active' && m.roleId === 'student'
    );

    const byUid = new Map<string, MembershipDoc>();
    const byEmail = new Map<string, MembershipDoc>();
    for (const mem of activeStudentMembers) {
      byUid.set(mem.userId.trim(), mem);
      const email = mem.userSnapshot?.email?.trim().toLowerCase();
      if (email) {
        byEmail.set(email, mem);
      }
    }

    const headers = (matrix[0] ?? []).map((h) => h.trim());
    const colIndex = new Map<string, number>();
    headers.forEach((h, idx) => {
      colIndex.set(h.toLowerCase(), idx);
    });

    const defaultLevelDoc = resolveLevelDocForExamType(defaultExamType, allLevels);
    const subjects = getDefaultSubjectsForExamType(
      defaultExamType,
      allSubjects,
      defaultLevelDoc
    );

    const csvSubjectIds = new Set<string>(subjects.map((s) => s.id));
    for (const h of headers) {
      if (h.toLowerCase().endsWith('_correct')) {
        const subjId = h.slice(0, -'_correct'.length).trim();
        if (subjId) csvSubjectIds.add(subjId);
      }
    }

    const validatedRows: ValidatedOrgMockExamRow[] = [];

    for (let r = 1; r < matrix.length; r += 1) {
      const cells = matrix[r] ?? [];
      const rowNumber = r + 1;
      const errors: string[] = [];

      const readCol = (name: string): string => {
        const idx = colIndex.get(name.toLowerCase());
        return idx !== undefined ? (cells[idx] ?? '').trim() : '';
      };

      const studentIdentifier =
        readCol('studentEmailOrUid') ||
        readCol('studentEmail') ||
        readCol('studentId') ||
        (cells[0] ?? '').trim();

      const examName =
        readCol('examName') || 'Kurumsal Deneme Sınavı';
      const examType =
        readCol('examType') || defaultExamType || 'tyt_genel';
      const examDate = (readCol('examDate') ||
        new Date().toISOString().slice(0, 10)) as ISODateString;

      if (!studentIdentifier) {
        errors.push('Öğrenci e-posta veya UID alanı boş.');
      }

      const matchedMem =
        byUid.get(studentIdentifier) ??
        byEmail.get(studentIdentifier.toLowerCase()) ??
        null;

      if (studentIdentifier && !matchedMem) {
        errors.push(
          `"${studentIdentifier}" bu kurumun aktif öğrenci listesinde bulunamadı.`
        );
      }

      if (!/^\d{4}-\d{2}-\d{2}$/.test(examDate)) {
        errors.push(`Geçersiz sınav tarihi formatı (${examDate}). YYYY-AA-GG olmalıdır.`);
      }

      const rankRaw = readCol('rankPosition');
      const percentileRaw = readCol('percentile');
      const participantRaw = readCol('participantCount');

      const rankPosition =
        rankRaw && Number.isFinite(Number(rankRaw)) && Number(rankRaw) > 0
          ? Math.round(Number(rankRaw))
          : null;
      const percentile =
        percentileRaw && Number.isFinite(Number(percentileRaw))
          ? Math.max(0, Math.min(100, Number(percentileRaw)))
          : null;
      const participantCount =
        participantRaw &&
        Number.isFinite(Number(participantRaw)) &&
        Number(participantRaw) > 0
          ? Math.round(Number(participantRaw))
          : null;

      const rowLevelDoc =
        resolveLevelDocForExamType(examType, allLevels) ?? defaultLevelDoc;
      const resolvedRowSubjects = resolveLevelSubjectsForStudent(
        rowLevelDoc,
        allSubjects
      );
      const questionLimits: Record<string, number> = {
        ...(resolveExamRulesForLevel(rowLevelDoc).subjectQuestionLimits ?? {}),
      };
      for (const item of resolvedRowSubjects) {
        if (item.maxQuestions > 0) {
          questionLimits[item.subjectId] = item.maxQuestions;
        }
      }

      const subjectScoreInputs: SubjectScoreInputRow[] = [];
      for (const subjectId of csvSubjectIds) {
        const cRaw = readCol(`${subjectId}_correct`);
        const wRaw = readCol(`${subjectId}_wrong`);
        const eRaw = readCol(`${subjectId}_empty`);

        if (!cRaw && !wRaw && !eRaw) continue;

        const cNum = Number(cRaw || '0');
        const wNum = Number(wRaw || '0');
        const hasExplicitEmpty = eRaw !== '';
        const eNum = hasExplicitEmpty ? Number(eRaw) : 0;

        if (
          !Number.isFinite(cNum) ||
          !Number.isFinite(wNum) ||
          !Number.isFinite(eNum) ||
          cNum < 0 ||
          wNum < 0 ||
          eNum < 0
        ) {
          errors.push(`${subjectId} dersinde negatif veya geçersiz D/Y/B değeri.`);
          continue;
        }

        const maxLimit = questionLimits[subjectId] ?? 0;
        const rowCheck = validateAndCompleteSubjectRow({
          correct: cNum,
          wrong: wNum,
          maxQuestions: maxLimit,
        });
        if (!rowCheck.valid) {
          errors.push(
            `${subjectId} Doğru + Yanlış toplamı (${Math.round(cNum) + Math.round(wNum)}) sınav kuralı limitini (${maxLimit}) aşıyor.`
          );
          continue;
        }

        const resolvedEmpty =
          maxLimit > 0
            ? hasExplicitEmpty
              ? Math.round(eNum)
              : rowCheck.blank
            : Math.round(eNum);

        if (
          maxLimit > 0 &&
          rowCheck.correct + rowCheck.wrong + resolvedEmpty > maxLimit
        ) {
          errors.push(
            `${subjectId} toplam soru sayısı (${rowCheck.correct + rowCheck.wrong + resolvedEmpty}) sınav kuralı limitini (${maxLimit}) aşıyor.`
          );
          continue;
        }

        subjectScoreInputs.push({
          subjectId,
          correct: rowCheck.correct,
          wrong: rowCheck.wrong,
          empty: resolvedEmpty,
        });
      }

      if (subjectScoreInputs.length === 0) {
        errors.push('En az 1 ders için Doğru/Yanlış/Boş verisi girilmelidir.');
      }

      const totals = computeExamTotals(examType, subjectScoreInputs, rowLevelDoc);
      const resolvedStudentId = matchedMem?.userId ?? null;
      const resolvedStudentName =
        matchedMem?.userSnapshot?.fullName ?? null;

      const examSlug = slugifyExamSegment(examName) || 'deneme';
      const deterministicId = `${cleanOrgId}_${resolvedStudentId ?? 'unknown'}_${examDate}_${examSlug}`;

      validatedRows.push({
        rowNumber,
        deterministicId,
        studentIdentifier,
        resolvedStudentId,
        resolvedStudentName,
        examName,
        examType,
        examDate,
        rankPosition,
        percentile,
        participantCount,
        scores: totals.scores,
        totalCorrect: totals.totalCorrect,
        totalWrong: totals.totalWrong,
        totalEmpty: totals.totalEmpty,
        totalNet: totals.totalNet,
        isValid: errors.length === 0 && resolvedStudentId !== null,
        errors,
      });
    }

    const validRows = validatedRows.filter((r) => r.isValid);
    const avgNet =
      validRows.length > 0
        ? Math.round(
            (validRows.reduce((acc, r) => acc + r.totalNet, 0) /
              validRows.length) *
              100
          ) / 100
        : 0;

    return {
      rows: validatedRows,
      validRows,
      totalCount: validatedRows.length,
      validCount: validRows.length,
      errorCount: validatedRows.length - validRows.length,
      averageNet: avgNet,
      detectedSubjects: subjects,
    };
  }

  /**
   * 3. commitOrgMockExamBatch
   * Doğrulanan geçerli satırları 450'şerlik `WriteBatch` dilimleriyle `exam_results` koleksiyonuna yazar.
   */
  async commitOrgMockExamBatch(
    orgId: string,
    validRows: readonly ValidatedOrgMockExamRow[],
    actorId: string
  ): Promise<OrgMockExamCommitResult> {
    const cleanOrgId = orgId.trim();
    const safeRows = validRows.filter(
      (r) => r.isValid && r.resolvedStudentId !== null
    );

    if (safeRows.length === 0) {
      throw new AppError(
        'NO_VALID_EXAM_ROWS',
        'Kaydedilecek geçerli öğrenci sınav satırı bulunamadı.',
        'warning'
      );
    }

    let batchCount = 0;
    for (let i = 0; i < safeRows.length; i += BATCH_CHUNK_SIZE) {
      const chunk = safeRows.slice(i, i + BATCH_CHUNK_SIZE);
      batchCount += 1;

      const { batch, commit } = firestoreService.createWriteBatch();
      for (const row of chunk) {
        if (!row.resolvedStudentId) continue;
        const examRef = doc(db, 'exam_results', row.deterministicId);
        batch.set(
          examRef,
          {
            id: row.deterministicId,
            orgId: cleanOrgId,
            studentId: row.resolvedStudentId,
            resourceId: null,
            examName: row.examName,
            examType: row.examType,
            examDate: row.examDate,
            scores: row.scores,
            totalNet: row.totalNet,
            rankPosition: row.rankPosition,
            percentile: row.percentile,
            participantCount: row.participantCount,
            isAnalyzed: false,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
      await commit(`commitOrgMockExamBatch.chunk_${batchCount}`);
    }

    const firstRow = safeRows[0];
    await auditService.record({
      orgId: cleanOrgId,
      performedBy: actorId,
      actionType: AUDIT_ACTION_TYPES.CREATE,
      targetCollection: 'exam_results',
      targetDocId: `bulk_import_${cleanOrgId}_${firstRow.examDate}`,
      changesDiff: {
        committedCount: {
          from: 0,
          to: safeRows.length,
        },
        examName: {
          from: null,
          to: firstRow.examName,
        },
      },
    });

    return {
      committedCount: safeRows.length,
      batchCount,
      examName: firstRow.examName,
      examType: firstRow.examType,
      examDate: firstRow.examDate,
    };
  }
}

export const institutionExamImportService = new InstitutionExamImportService();
