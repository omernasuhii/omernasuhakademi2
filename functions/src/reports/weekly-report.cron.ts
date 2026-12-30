// FILE: functions/src/reports/weekly-report.cron.ts
import { randomUUID } from 'node:crypto';
import { getStorage } from 'firebase-admin/storage';
import { logger } from 'firebase-functions/v2';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { adminApp, db, FieldValue, Timestamp } from '../infra/firebase-admin.js';
import { addDaysIsoServer } from '../program/weekly-program-server-helpers.js';

const formatIstanbulDateIsoServer = (ms: number): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date(ms));
import { buildTtlTimestamp } from '../utils/link-guards.js';
import { buildTurkishPeriodicReportPdfBuffer } from '../utils/turkish-ttf-pdf-builder.js';

const MAX_ACTIVE_LINKS_PER_RUN = 250;
const NOTIFICATION_TTL_DAYS = 30;

function resolveStorageBucketName(): string | undefined {
  const fromApp = adminApp.options.storageBucket?.trim();
  if (fromApp) return fromApp;
  const fromEnv = process.env.FIREBASE_STORAGE_BUCKET?.trim();
  if (fromEnv) return fromEnv;
  const projectId =
    process.env.GCLOUD_PROJECT?.trim() ||
    process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
    adminApp.options.projectId?.trim();
  return projectId ? `${projectId}.firebasestorage.app` : undefined;
}

function buildDisplayName(data: Record<string, unknown> | undefined, fallback: string): string {
  if (!data) return fallback;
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
export const weeklyMondayPeriodicReportCron = onSchedule(
  {
    schedule: '0 10 * * 1',
    timeZone: 'Europe/Istanbul',
    region: 'europe-west1',
    timeoutSeconds: 300,
  },
  async () => {
    const todayIso = formatIstanbulDateIsoServer(Date.now());
    const periodStart = addDaysIsoServer(todayIso, -7);
    const periodEnd = addDaysIsoServer(todayIso, -1);

    const linksSnap = await db
      .collection('student_provider_links')
      .where('providerRole', '==', 'coach')
      .where('accessStatus', '==', 'active')
      .limit(MAX_ACTIVE_LINKS_PER_RUN)
      .get();

    let createdCount = 0;
    let skippedExistingCount = 0;
    let failedCount = 0;

    const bucketName = resolveStorageBucketName();
    const bucket = bucketName ? getStorage(adminApp).bucket(bucketName) : null;

    for (const linkDoc of linksSnap.docs) {
      const link = linkDoc.data() as Record<string, unknown>;
      const studentId = typeof link.studentId === 'string' ? link.studentId.trim() : '';
      const coachId = typeof link.providerId === 'string' ? link.providerId.trim() : '';
      const orgId = typeof link.orgId === 'string' && link.orgId.trim() ? link.orgId.trim() : null;
      if (!studentId || !coachId) continue;

      const reportId = `weekly_${studentId}_${periodStart}`;
      const reportRef = db.collection('periodic_reports').doc(reportId);

      try {
        const existingSnap = await reportRef.get();
        if (existingSnap.exists) {
          skippedExistingCount += 1;
          continue;
        }

        const [studentSnap, coachSnap, examsSnap, sessionsSnap, familySnap] = await Promise.all([
          db.collection('users').doc(studentId).get(),
          db.collection('users').doc(coachId).get(),
          db.collection('exam_results').where('studentId', '==', studentId).limit(30).get(),
          db.collection('study_sessions').where('studentId', '==', studentId).limit(60).get(),
          db.collection('family_links').where('studentUserId', '==', studentId).limit(5).get(),
        ]);

        const dayRefs = Array.from({ length: 7 }, (_, i) =>
          db.collection('daily_programs').doc(`${studentId}_${addDaysIsoServer(periodStart, i)}`)
        );
        const daySnaps = await db.getAll(...dayRefs);

        let totalTasks = 0;
        let completedTasks = 0;
        let totalQuestions = 0;
        let plannedMinutes = 0;
        let actualMinutes = 0;

        for (const snap of daySnaps) {
          if (!snap.exists) continue;
          const d = snap.data() as Record<string, unknown>;
          const tasks = Array.isArray(d.tasks) ? d.tasks : [];
          for (const rawTask of tasks) {
            if (!rawTask || typeof rawTask !== 'object') continue;
            const task = rawTask as Record<string, unknown>;
            if (task.blockType === 'break') continue;
            totalTasks += 1;
            if (task.status === 'completed') completedTasks += 1;
            totalQuestions += typeof task.completedQuestions === 'number' ? Math.max(0, task.completedQuestions) : 0;
            plannedMinutes += typeof task.plannedMinutes === 'number' ? Math.max(0, task.plannedMinutes) : 0;
            actualMinutes += typeof task.actualMinutes === 'number' ? Math.max(0, task.actualMinutes) : 0;
          }
        }

        let weeklyStudySeconds = 0;
        for (const sDoc of sessionsSnap.docs) {
          const sd = sDoc.data() as Record<string, unknown>;
          const sDate = typeof sd.sessionDate === 'string' ? sd.sessionDate : '';
          if (sDate >= periodStart && sDate <= periodEnd) {
            weeklyStudySeconds += typeof sd.durationSeconds === 'number' ? Math.max(0, sd.durationSeconds) : 0;
          }
        }

        let weeklyExamsCount = 0;
        let latestExamNet: number | null = null;
        for (const eDoc of examsSnap.docs) {
          const ed = eDoc.data() as Record<string, unknown>;
          if (ed.isDeleted === true) continue;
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
        const studentName = buildDisplayName(studentSnap.data() as Record<string, unknown> | undefined, 'Öğrenci');
        const coachName = buildDisplayName(coachSnap.data() as Record<string, unknown> | undefined, 'Eğitim Koçu');

        const evaluationText =
          `${periodStart} – ${periodEnd} haftasında ${totalTasks} çalışma görevinden ${completedTasks} tanesi (%${completionPercent}) tamamlandı. ` +
          `Toplam ${totalQuestions} soru çözüldü ve ${studyHours} saat odaklanmış çalışma kaydedildi.`;

        const nextTargets = [
          completionPercent < 80
            ? 'Haftalık görev tamamlama oranını %85 ve üzerine çıkarmak'
            : 'Yüksek görev disiplinini koruyarak deneme analizlerine odaklanmak',
          weeklyExamsCount === 0
            ? 'Bu hafta en az 1 genel deneme sınavı çözüp sonuç girişi yapmak'
            : 'Deneme yanlışlarını Soru Kasası ve aralıklı tekrar planına aktarmak',
        ];

        const pdfBuffer = await buildTurkishPeriodicReportPdfBuffer({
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

        let pdfUrl: string | null = null;
        if (bucket && bucketName) {
          try {
            const storagePath = `periodic_reports/${studentId}/${reportId}.pdf`;
            const downloadToken = randomUUID();
            await bucket.file(storagePath).save(pdfBuffer, {
              contentType: 'application/pdf',
              metadata: {
                metadata: { firebaseStorageDownloadTokens: downloadToken },
              },
            });
            pdfUrl = `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(storagePath)}?alt=media&token=${downloadToken}`;
          } catch (uploadErr) {
            logger.warn('weeklyMondayPeriodicReportCron PDF upload skipped', {
              reportId,
              error: uploadErr instanceof Error ? uploadErr.message : String(uploadErr),
            });
          }
        }

        const batch = db.batch();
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
          sharedAt: Timestamp.now(),
          createdAt: FieldValue.serverTimestamp(),
        });

        const notifyUids = new Set<string>([studentId]);
        for (const fDoc of familySnap.docs) {
          const fd = fDoc.data() as Record<string, unknown>;
          if (fd.status === 'active' && typeof fd.parentUserId === 'string' && fd.parentUserId.trim()) {
            notifyUids.add(fd.parentUserId.trim());
          }
        }

        for (const targetUid of notifyUids) {
          const notifRef = db.collection('notifications').doc();
          batch.set(notifRef, {
            id: notifRef.id,
            userId: targetUid,
            orgId,
            category: 'academic',
            title: 'Haftalık Gelişim Raporunuz Hazır',
            body: `${studentName} için ${periodStart} – ${periodEnd} haftalık gelişim raporu oluşturuldu (%${completionPercent} tamamlama).`,
            actionUrl: targetUid === studentId ? '/ogrenci/denemeler' : '/veli/raporlar',
            isRead: false,
            createdAt: FieldValue.serverTimestamp(),
            expiresAt: buildTtlTimestamp(NOTIFICATION_TTL_DAYS),
          });
        }

        await batch.commit();
        createdCount += 1;
      } catch (err) {
        failedCount += 1;
        logger.error('weeklyMondayPeriodicReportCron student report failed', {
          studentId,
          reportId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    logger.info('weeklyMondayPeriodicReportCron completed', {
      periodStart,
      periodEnd,
      scannedLinks: linksSnap.size,
      createdCount,
      skippedExistingCount,
      failedCount,
    });
  }
);
