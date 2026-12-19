"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.generatePeriodicReportPdf = void 0;
// FILE: functions/src/reports/periodic-report.functions.ts
const node_crypto_1 = require("node:crypto");
const storage_1 = require("firebase-admin/storage");
const https_1 = require("firebase-functions/v2/https");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const minimal_pdf_builder_js_1 = require("../utils/minimal-pdf-builder.js");
const FUNCTION_OPTIONS = {
    region: 'europe-west1',
    cors: true,
};
const TARGETS_MARKER = '[Gelecek Dönem Hedefleri]';
function parseEvaluationAndTargets(rawEvaluation) {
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
function buildUserDisplayName(data, fallback) {
    if (!data)
        return fallback;
    const first = typeof data.firstName === 'string' ? data.firstName.trim() : '';
    const last = typeof data.lastName === 'string' ? data.lastName.trim() : '';
    const full = `${first} ${last}`.trim();
    if (full)
        return full;
    if (typeof data.username === 'string' && data.username.trim()) {
        return data.username.trim();
    }
    return fallback;
}
function resolveStorageBucketName() {
    const fromApp = firebase_admin_js_1.adminApp.options.storageBucket?.trim();
    if (fromApp)
        return fromApp;
    const fromEnv = process.env.FIREBASE_STORAGE_BUCKET?.trim();
    if (fromEnv)
        return fromEnv;
    const projectId = process.env.GCLOUD_PROJECT?.trim() ||
        process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
        firebase_admin_js_1.adminApp.options.projectId?.trim();
    if (projectId) {
        return `${projectId}.firebasestorage.app`;
    }
    return undefined;
}
function buildStorageDownloadUrl(bucketName, storagePath, token) {
    const encodedPath = encodeURIComponent(storagePath);
    const storageEmulatorHost = process.env.FIREBASE_STORAGE_EMULATOR_HOST?.trim();
    if (storageEmulatorHost) {
        return `http://${storageEmulatorHost}/v0/b/${bucketName}/o/${encodedPath}?alt=media&token=${token}`;
    }
    return `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodedPath}?alt=media&token=${token}`;
}
function buildMetricsList(snapshot) {
    const s = snapshot ?? {};
    const numOrDash = (key, suffix = '') => {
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
exports.generatePeriodicReportPdf = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    const uid = request.auth?.uid?.trim();
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'PDF oluşturmak için oturum açmalısınız.');
    }
    const raw = (request.data ?? {});
    const reportId = typeof raw.reportId === 'string' ? raw.reportId.trim() : '';
    if (!reportId || reportId.includes('/')) {
        throw new https_1.HttpsError('invalid-argument', 'Geçerli bir reportId zorunludur.');
    }
    const reportRef = firebase_admin_js_1.db.collection('periodic_reports').doc(reportId);
    const reportSnap = await reportRef.get();
    if (!reportSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Rapor kaydı bulunamadı.');
    }
    const reportData = (reportSnap.data() ?? {});
    const tokenClaims = (request.auth?.token ?? {});
    const isSuperAdmin = tokenClaims.isSuperAdmin === true ||
        tokenClaims.role === 'super_admin' ||
        tokenClaims.super_admin === true;
    const isHqAdmin = isSuperAdmin ||
        tokenClaims.isHqAdmin === true ||
        tokenClaims.role === 'hq_admin';
    const coachId = typeof reportData.coachId === 'string' ? reportData.coachId : null;
    const studentId = typeof reportData.studentId === 'string' ? reportData.studentId : '';
    if (!studentId) {
        throw new https_1.HttpsError('failed-precondition', 'Raporda öğrenci kimliği eksik.');
    }
    if (!isHqAdmin && coachId !== uid) {
        throw new https_1.HttpsError('permission-denied', 'Bu rapor için yalnızca ilgili koç veya yönetici PDF üretebilir.');
    }
    const [studentSnap, coachSnap] = await Promise.all([
        firebase_admin_js_1.db.collection('users').doc(studentId).get(),
        coachId ? firebase_admin_js_1.db.collection('users').doc(coachId).get() : Promise.resolve(null),
    ]);
    const studentName = buildUserDisplayName(studentSnap.exists ? studentSnap.data() : undefined, `Öğrenci (${studentId.slice(0, 8)})`);
    const coachName = buildUserDisplayName(coachSnap && coachSnap.exists
        ? coachSnap.data()
        : undefined, coachId ? `Koç (${coachId.slice(0, 8)})` : 'Akademi Koçu');
    const parsedEval = parseEvaluationAndTargets(reportData.coachEvaluation);
    const generatedAtIso = new Date().toISOString();
    const pdfBuffer = (0, minimal_pdf_builder_js_1.buildPeriodicReportPdfBuffer)({
        reportId,
        studentName,
        coachName,
        periodType: typeof reportData.periodType === 'string' ? reportData.periodType : 'weekly',
        periodStart: typeof reportData.periodStart === 'string' ? reportData.periodStart : '',
        periodEnd: typeof reportData.periodEnd === 'string' ? reportData.periodEnd : '',
        metrics: buildMetricsList(typeof reportData.metricsSnapshot === 'object' &&
            reportData.metricsSnapshot !== null
            ? reportData.metricsSnapshot
            : undefined),
        coachEvaluation: parsedEval.comment,
        nextPeriodTargets: parsedEval.targets,
        generatedAtIso,
    });
    const pdfStoragePath = `reports/${studentId}/${reportId}.pdf`;
    const downloadToken = (0, node_crypto_1.randomUUID)();
    const explicitBucketName = resolveStorageBucketName();
    const bucket = explicitBucketName
        ? (0, storage_1.getStorage)(firebase_admin_js_1.adminApp).bucket(explicitBucketName)
        : (0, storage_1.getStorage)(firebase_admin_js_1.adminApp).bucket();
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
    const pdfDownloadUrl = buildStorageDownloadUrl(bucket.name, pdfStoragePath, downloadToken);
    const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
    const now = firebase_admin_js_1.Timestamp.now();
    await firebase_admin_js_1.db.runTransaction(async (tx) => {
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
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        });
    });
    return {
        pdfStoragePath,
        pdfDownloadUrl,
    };
});
//# sourceMappingURL=periodic-report.functions.js.map