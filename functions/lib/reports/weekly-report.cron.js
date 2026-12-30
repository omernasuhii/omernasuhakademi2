"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.weeklyMondayPeriodicReportCron = void 0;
// FILE: functions/src/reports/weekly-report.cron.ts
const node_crypto_1 = require("node:crypto");
const storage_1 = require("firebase-admin/storage");
const v2_1 = require("firebase-functions/v2");
const scheduler_1 = require("firebase-functions/v2/scheduler");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const weekly_program_server_helpers_js_1 = require("../program/weekly-program-server-helpers.js");
const formatIstanbulDateIsoServer = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date(ms));
const link_guards_js_1 = require("../utils/link-guards.js");
const turkish_ttf_pdf_builder_js_1 = require("../utils/turkish-ttf-pdf-builder.js");
const MAX_ACTIVE_LINKS_PER_RUN = 250;
const NOTIFICATION_TTL_DAYS = 30;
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
    return projectId ? `${projectId}.firebasestorage.app` : undefined;
}
function buildDisplayName(data, fallback) {
    if (!data)
        return fallback;
    const first = typeof data.firstName === 'string' ? data.firstName.trim() : '';
    const last = typeof data.lastName === 'string' ? data.lastName.trim() : '';
    const full = `${first} ${last}`.trim();
    return full || (typeof data.username === 'string' && data.username.trim() ? data.username.trim() : fallback);
}
/**
 * Her Pazartesi saat 10:00 (Europe/Istanbul) aktif koçluk bağı bulunan öğrenciler için
 * son 7 günün (`daily_programs`, `exam_results`, `study_sessions`) özetini idempotent olarak
 * `periodic_reports/weekly_{studentId}_{periodStart}` kaydına ve Türkçe TTF PDF'e dönüştürür.
 */
exports.weeklyMondayPeriodicReportCron = (0, scheduler_1.onSchedule)({
    schedule: '0 10 * * 1',
    timeZone: 'Europe/Istanbul',
    region: 'europe-west1',
    timeoutSeconds: 300,
}, async () => {
    const todayIso = formatIstanbulDateIsoServer(Date.now());
    const periodStart = (0, weekly_program_server_helpers_js_1.addDaysIsoServer)(todayIso, -7);
    const periodEnd = (0, weekly_program_server_helpers_js_1.addDaysIsoServer)(todayIso, -1);
    const linksSnap = await firebase_admin_js_1.db
        .collection('student_provider_links')
        .where('providerRole', '==', 'coach')
        .where('accessStatus', '==', 'active')
        .limit(MAX_ACTIVE_LINKS_PER_RUN)
        .get();
    let createdCount = 0;
    let skippedExistingCount = 0;
    let failedCount = 0;
    const bucketName = resolveStorageBucketName();
    const bucket = bucketName ? (0, storage_1.getStorage)(firebase_admin_js_1.adminApp).bucket(bucketName) : null;
    for (const linkDoc of linksSnap.docs) {
        const link = linkDoc.data();
        const studentId = typeof link.studentId === 'string' ? link.studentId.trim() : '';
        const coachId = typeof link.providerId === 'string' ? link.providerId.trim() : '';
        const orgId = typeof link.orgId === 'string' && link.orgId.trim() ? link.orgId.trim() : null;
        if (!studentId || !coachId)
            continue;
        const reportId = `weekly_${studentId}_${periodStart}`;
        const reportRef = firebase_admin_js_1.db.collection('periodic_reports').doc(reportId);
        try {
            const existingSnap = await reportRef.get();
            if (existingSnap.exists) {
                skippedExistingCount += 1;
                continue;
            }
            const [studentSnap, coachSnap, examsSnap, sessionsSnap, familySnap] = await Promise.all([
                firebase_admin_js_1.db.collection('users').doc(studentId).get(),
                firebase_admin_js_1.db.collection('users').doc(coachId).get(),
                firebase_admin_js_1.db.collection('exam_results').where('studentId', '==', studentId).limit(30).get(),
                firebase_admin_js_1.db.collection('study_sessions').where('studentId', '==', studentId).limit(60).get(),
                firebase_admin_js_1.db.collection('family_links').where('studentUserId', '==', studentId).limit(5).get(),
            ]);
            const dayRefs = Array.from({ length: 7 }, (_, i) => firebase_admin_js_1.db.collection('daily_programs').doc(`${studentId}_${(0, weekly_program_server_helpers_js_1.addDaysIsoServer)(periodStart, i)}`));
            const daySnaps = await firebase_admin_js_1.db.getAll(...dayRefs);
            let totalTasks = 0;
            let completedTasks = 0;
            let totalQuestions = 0;
            let plannedMinutes = 0;
            let actualMinutes = 0;
            for (const snap of daySnaps) {
                if (!snap.exists)
                    continue;
                const d = snap.data();
                const tasks = Array.isArray(d.tasks) ? d.tasks : [];
                for (const rawTask of tasks) {
                    if (!rawTask || typeof rawTask !== 'object')
                        continue;
                    const task = rawTask;
                    if (task.blockType === 'break')
                        continue;
                    totalTasks += 1;
                    if (task.status === 'completed')
                        completedTasks += 1;
                    totalQuestions += typeof task.completedQuestions === 'number' ? Math.max(0, task.completedQuestions) : 0;
                    plannedMinutes += typeof task.plannedMinutes === 'number' ? Math.max(0, task.plannedMinutes) : 0;
                    actualMinutes += typeof task.actualMinutes === 'number' ? Math.max(0, task.actualMinutes) : 0;
                }
            }
            let weeklyStudySeconds = 0;
            for (const sDoc of sessionsSnap.docs) {
                const sd = sDoc.data();
                const sDate = typeof sd.sessionDate === 'string' ? sd.sessionDate : '';
                if (sDate >= periodStart && sDate <= periodEnd) {
                    weeklyStudySeconds += typeof sd.durationSeconds === 'number' ? Math.max(0, sd.durationSeconds) : 0;
                }
            }
            let weeklyExamsCount = 0;
            let latestExamNet = null;
            for (const eDoc of examsSnap.docs) {
                const ed = eDoc.data();
                if (ed.isDeleted === true)
                    continue;
                const eDate = typeof ed.examDate === 'string' ? ed.examDate : '';
                if (eDate >= periodStart && eDate <= periodEnd) {
                    weeklyExamsCount += 1;
                    if (typeof ed.totalNet === 'number' && Number.isFinite(ed.totalNet)) {
                        latestExamNet = ed.totalNet;
                    }
                }
            }
            const completionPercent = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
            const studyHours = Math.round(((Math.max(actualMinutes * 60, weeklyStudySeconds)) / 3600) * 10) / 10;
            const studentName = buildDisplayName(studentSnap.data(), 'Öğrenci');
            const coachName = buildDisplayName(coachSnap.data(), 'Eğitim Koçu');
            const evaluationText = `${periodStart} – ${periodEnd} haftasında ${totalTasks} çalışma görevinden ${completedTasks} tanesi (%${completionPercent}) tamamlandı. ` +
                `Toplam ${totalQuestions} soru çözüldü ve ${studyHours} saat odaklanmış çalışma kaydedildi.`;
            const nextTargets = [
                completionPercent < 80
                    ? 'Haftalık görev tamamlama oranını %85 ve üzerine çıkarmak'
                    : 'Yüksek görev disiplinini koruyarak deneme analizlerine odaklanmak',
                weeklyExamsCount === 0
                    ? 'Bu hafta en az 1 genel deneme sınavı çözüp sonuç girişi yapmak'
                    : 'Deneme yanlışlarını Soru Kasası ve aralıklı tekrar planına aktarmak',
            ];
            const pdfBuffer = await (0, turkish_ttf_pdf_builder_js_1.buildTurkishPeriodicReportPdfBuffer)({
                reportId,
                studentName,
                coachName,
                periodType: 'weekly',
                periodStart,
                periodEnd,
                metrics: [
                    { label: 'Program Tamamlama Oranı', value: `%${completionPercent} (${completedTasks}/${totalTasks})` },
                    { label: 'Toplam Odaklanma Süresi', value: `${studyHours} saat (Plan: ${Math.round(plannedMinutes / 60)} sa)` },
                    { label: 'Çözülen Toplam Soru', value: `${totalQuestions} soru` },
                    {
                        label: 'Haftalık Deneme Sayısı',
                        value: latestExamNet !== null ? `${weeklyExamsCount} deneme (Son: ${latestExamNet} net)` : `${weeklyExamsCount} deneme`,
                    },
                ],
                coachEvaluation: evaluationText,
                nextPeriodTargets: nextTargets,
                generatedAtIso: new Date().toISOString().slice(0, 10),
            });
            let pdfUrl = null;
            if (bucket && bucketName) {
                try {
                    const storagePath = `periodic_reports/${studentId}/${reportId}.pdf`;
                    const downloadToken = (0, node_crypto_1.randomUUID)();
                    await bucket.file(storagePath).save(pdfBuffer, {
                        contentType: 'application/pdf',
                        metadata: {
                            metadata: { firebaseStorageDownloadTokens: downloadToken },
                        },
                    });
                    pdfUrl = `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(storagePath)}?alt=media&token=${downloadToken}`;
                }
                catch (uploadErr) {
                    v2_1.logger.warn('weeklyMondayPeriodicReportCron PDF upload skipped', {
                        reportId,
                        error: uploadErr instanceof Error ? uploadErr.message : String(uploadErr),
                    });
                }
            }
            const batch = firebase_admin_js_1.db.batch();
            batch.set(reportRef, {
                id: reportId,
                orgId,
                studentId,
                coachId,
                periodType: 'weekly',
                periodStart,
                periodEnd,
                metricsSnapshot: {
                    completionPercent,
                    totalTasks,
                    completedTasks,
                    totalQuestions,
                    studyHours,
                    weeklyExamsCount,
                    latestExamNet,
                },
                coachEvaluation: `${evaluationText}\n\n[Gelecek Dönem Hedefleri]\n- ${nextTargets.join('\n- ')}`,
                pdfUrl,
                sharedWithParent: true,
                sharedAt: firebase_admin_js_1.Timestamp.now(),
                createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
            });
            const notifyUids = new Set([studentId]);
            for (const fDoc of familySnap.docs) {
                const fd = fDoc.data();
                if (fd.status === 'active' && typeof fd.parentUserId === 'string' && fd.parentUserId.trim()) {
                    notifyUids.add(fd.parentUserId.trim());
                }
            }
            for (const targetUid of notifyUids) {
                const notifRef = firebase_admin_js_1.db.collection('notifications').doc();
                batch.set(notifRef, {
                    id: notifRef.id,
                    userId: targetUid,
                    orgId,
                    category: 'academic',
                    title: 'Haftalık Gelişim Raporunuz Hazır',
                    body: `${studentName} için ${periodStart} – ${periodEnd} haftalık gelişim raporu oluşturuldu (%${completionPercent} tamamlama).`,
                    actionUrl: targetUid === studentId ? '/ogrenci/denemeler' : '/veli/raporlar',
                    isRead: false,
                    createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                    expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(NOTIFICATION_TTL_DAYS),
                });
            }
            await batch.commit();
            createdCount += 1;
        }
        catch (err) {
            failedCount += 1;
            v2_1.logger.error('weeklyMondayPeriodicReportCron student report failed', {
                studentId,
                reportId,
                error: err instanceof Error ? err.message : String(err),
            });
        }
    }
    v2_1.logger.info('weeklyMondayPeriodicReportCron completed', {
        periodStart,
        periodEnd,
        scannedLinks: linksSnap.size,
        createdCount,
        skippedExistingCount,
        failedCount,
    });
});
//# sourceMappingURL=weekly-report.cron.js.map