// FILE: functions/src/reports/periodic-report.functions.ts
import { randomUUID } from 'node:crypto';
import { getStorage } from 'firebase-admin/storage';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { adminApp, db, Timestamp } from '../infra/firebase-admin.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';
import {
  buildPeriodicReportPdfBuffer,
  type PeriodicReportPdfMetricRow,
} from '../utils/minimal-pdf-builder.js';

const FUNCTION_OPTIONS = {
  region: 'europe-west1' as const,
  cors: true,
};

const TARGETS_MARKER = '[Gelecek Dönem Hedefleri]';

function parseEvaluationAndTargets(rawEvaluation: unknown): {
  comment: string | null;
  targets: string[];
} {
  if (typeof rawEvaluation !== 'string' || !rawEvaluation.trim()) {
    return { comment: null, targets: [] };
  }
  const idx = rawEvaluation.indexOf(TARGETS_MARKER);
  if (idx === -1) {
    return { comment: rawEvaluation.trim(), targets: [] };
  }
  const commentPart = rawEvaluation.slice(0, idx).trim();
  const targetSection = rawEvaluation
    .slice(idx + TARGETS_MARKER.length)
    .trim();
  const targets = targetSection
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter((line) => line.length > 0);

  return {
    comment: commentPart || null,
    targets,
  };
}

function buildUserDisplayName(data: Record<string, unknown> | undefined, fallback: string): string {
  if (!data) return fallback;
  const first = typeof data.firstName === 'string' ? data.firstName.trim() : '';
  const last = typeof data.lastName === 'string' ? data.lastName.trim() : '';
  const full = `${first} ${last}`.trim();
  if (full) return full;
  if (typeof data.username === 'string' && data.username.trim()) {
    return data.username.trim();
  }
  return fallback;
}

function resolveStorageBucketName(): string | undefined {
  const fromApp = adminApp.options.storageBucket?.trim();
  if (fromApp) return fromApp;
  const fromEnv = process.env.FIREBASE_STORAGE_BUCKET?.trim();
  if (fromEnv) return fromEnv;
  const projectId =
    process.env.GCLOUD_PROJECT?.trim() ||
    process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
    adminApp.options.projectId?.trim();
  if (projectId) {
    return `${projectId}.firebasestorage.app`;
  }
  return undefined;
}

function buildStorageDownloadUrl(
  bucketName: string,
  storagePath: string,
  token: string
): string {
  const encodedPath = encodeURIComponent(storagePath);
  const storageEmulatorHost = process.env.FIREBASE_STORAGE_EMULATOR_HOST?.trim();
  if (storageEmulatorHost) {
    return `http://${storageEmulatorHost}/v0/b/${bucketName}/o/${encodedPath}?alt=media&token=${token}`;
  }
  return `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodedPath}?alt=media&token=${token}`;
}

function buildMetricsList(
  snapshot: Record<string, unknown> | undefined
): PeriodicReportPdfMetricRow[] {
  const s = snapshot ?? {};
  const numOrDash = (key: string, suffix = ''): string => {
    const val = s[key];
    return typeof val === 'number' && Number.isFinite(val)
      ? `${val}${suffix}`
      : '-';
  };

  return [
    { label: 'Tamamlanan Gorev Sayisi', value: numOrDash('completedTaskCount') },
    { label: 'Toplam Odak / Calisma Suresi', value: numOrDash('totalStudyMinutes', ' dk') },
    { label: 'Cozulen Soru Sayisi', value: numOrDash('solvedQuestionCount') },
    { label: 'Girilen Deneme Sayisi', value: numOrDash('examCount') },
    { label: 'Ortalama Deneme Neti', value: numOrDash('averageNet') },
    { label: 'Katilim / Program Uyumu', value: numOrDash('attendanceRate', '%') },
  ];
}

export const generatePeriodicReportPdf = onCall(
  FUNCTION_OPTIONS,
  async (request) => {
    const uid = request.auth?.uid?.trim();
    if (!uid) {
      throw new HttpsError(
        'unauthenticated',
        'PDF oluşturmak için oturum açmalısınız.'
      );
    }

    const raw = (request.data ?? {}) as { reportId?: unknown };
    const reportId = typeof raw.reportId === 'string' ? raw.reportId.trim() : '';
    if (!reportId || reportId.includes('/')) {
      throw new HttpsError('invalid-argument', 'Geçerli bir reportId zorunludur.');
    }

    const reportRef = db.collection('periodic_reports').doc(reportId);
    const reportSnap = await reportRef.get();
    if (!reportSnap.exists) {
      throw new HttpsError('not-found', 'Rapor kaydı bulunamadı.');
    }

    const reportData = (reportSnap.data() ?? {}) as Record<string, unknown>;
    const tokenClaims = (request.auth?.token ?? {}) as Record<string, unknown>;
    const isSuperAdmin =
      tokenClaims.isSuperAdmin === true ||
      tokenClaims.role === 'super_admin' ||
      tokenClaims.super_admin === true;
    const isHqAdmin =
      isSuperAdmin ||
      tokenClaims.isHqAdmin === true ||
      tokenClaims.role === 'hq_admin';

    const coachId = typeof reportData.coachId === 'string' ? reportData.coachId : null;
    const studentId =
      typeof reportData.studentId === 'string' ? reportData.studentId : '';

    if (!studentId) {
      throw new HttpsError('failed-precondition', 'Raporda öğrenci kimliği eksik.');
    }

    if (!isHqAdmin && coachId !== uid) {
      throw new HttpsError(
        'permission-denied',
        'Bu rapor için yalnızca ilgili koç veya yönetici PDF üretebilir.'
      );
    }

    const [studentSnap, coachSnap] = await Promise.all([
      db.collection('users').doc(studentId).get(),
      coachId ? db.collection('users').doc(coachId).get() : Promise.resolve(null),
    ]);

    const studentName = buildUserDisplayName(
      studentSnap.exists ? (studentSnap.data() as Record<string, unknown>) : undefined,
      `Öğrenci (${studentId.slice(0, 8)})`
    );
    const coachName = buildUserDisplayName(
      coachSnap && coachSnap.exists
        ? (coachSnap.data() as Record<string, unknown>)
        : undefined,
      coachId ? `Koç (${coachId.slice(0, 8)})` : 'Akademi Koçu'
    );

    const parsedEval = parseEvaluationAndTargets(reportData.coachEvaluation);
    const generatedAtIso = new Date().toISOString();

    const pdfBuffer = buildPeriodicReportPdfBuffer({
      reportId,
      studentName,
      coachName,
      periodType:
        typeof reportData.periodType === 'string' ? reportData.periodType : 'weekly',
      periodStart:
        typeof reportData.periodStart === 'string' ? reportData.periodStart : '',
      periodEnd:
        typeof reportData.periodEnd === 'string' ? reportData.periodEnd : '',
      metrics: buildMetricsList(
        typeof reportData.metricsSnapshot === 'object' &&
          reportData.metricsSnapshot !== null
          ? (reportData.metricsSnapshot as Record<string, unknown>)
          : undefined
      ),
      coachEvaluation: parsedEval.comment,
      nextPeriodTargets: parsedEval.targets,
      generatedAtIso,
    });

    const pdfStoragePath = `reports/${studentId}/${reportId}.pdf`;
    const downloadToken = randomUUID();
    const explicitBucketName = resolveStorageBucketName();
    const bucket = explicitBucketName
      ? getStorage(adminApp).bucket(explicitBucketName)
      : getStorage(adminApp).bucket();

    const file = bucket.file(pdfStoragePath);
    await file.save(pdfBuffer, {
      resumable: false,
      contentType: 'application/pdf',
      metadata: {
        cacheControl: 'private, max-age=3600',
        metadata: {
          firebaseStorageDownloadTokens: downloadToken,
          reportId,
          studentId,
          generatedBy: uid,
        },
      },
    });

    const pdfDownloadUrl = buildStorageDownloadUrl(
      bucket.name,
      pdfStoragePath,
      downloadToken
    );

    const auditRef = db.collection('audit_logs').doc();
    const now = Timestamp.now();

    await db.runTransaction(async (tx) => {
      tx.update(reportRef, {
        pdfStoragePath,
        pdfDownloadUrl,
      });
      tx.set(auditRef, {
        id: auditRef.id,
        orgId: typeof reportData.orgId === 'string' ? reportData.orgId : null,
        performedBy: uid,
        actionType: 'update',
        targetCollection: 'periodic_reports',
        targetDocId: reportId,
        changesDiff: {
          pdfStoragePath: {
            from: reportData.pdfStoragePath ?? null,
            to: pdfStoragePath,
            before: reportData.pdfStoragePath ?? null,
            after: pdfStoragePath,
          },
        },
        createdAt: now,
        expiresAt: buildTtlTimestamp(365),
      });
    });

    return {
      pdfStoragePath,
      pdfDownloadUrl,
    };
  }
);
