"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.nightlyAnalyticsRollupAndRiskCron = void 0;
exports.evaluateStudentRiskSignals = evaluateStudentRiskSignals;
exports.buildAnalyticsRollupDocId = buildAnalyticsRollupDocId;
// FILE: functions/src/analytics/rollups-and-risk.cron.ts
const v2_1 = require("firebase-functions/v2");
const scheduler_1 = require("firebase-functions/v2/scheduler");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const weekly_program_server_helpers_js_1 = require("../program/weekly-program-server-helpers.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const MAX_ACTIVE_LINKS_SCAN = 300;
const NOTIFICATION_TTL_DAYS = 30;
const formatIstanbulDateIso = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date(ms));
/**
 * Son 7 günlük program, çalışma oturumu ve deneme verilerinden deterministik
 * erken uyarı (risk_alerts) sinyalleri üretir.
 */
function evaluateStudentRiskSignals(telemetry) {
    const signals = [];
    if (telemetry.totalTasks7d >= 3) {
        const completionPct = Math.round((telemetry.completedTasks7d / telemetry.totalTasks7d) * 100);
        if (completionPct < 45) {
            signals.push({
                ruleCode: 'low_program_adherence',
                severity: completionPct < 25 ? 'high' : 'medium',
                title: 'Düşük Haftalık Program Uyumu',
                description: `Son 7 günde ${telemetry.totalTasks7d} görevden yalnızca ${telemetry.completedTasks7d} tanesi (%${completionPct}) tamamlandı.`,
            });
        }
    }
    if (telemetry.totalTasks7d >= 1 &&
        telemetry.completedTasksLast4d === 0 &&
        telemetry.studySecondsLast4d === 0) {
        signals.push({
            ruleCode: 'inactivity_streak_break',
            severity: 'high',
            title: '4 Günlük Çalışma Kesintisi',
            description: 'Öğrenci son 4 günde hiçbir program görevini tamamlamadı ve çalışma oturumu kaydetmedi.',
        });
    }
    if (telemetry.overdueAwaitingExamCount > 0) {
        signals.push({
            ruleCode: 'overdue_exam_result',
            severity: 'medium',
            title: 'Geciken Deneme Sonucu Girişi',
            description: `${telemetry.overdueAwaitingExamCount} adet deneme görevi 3 günden uzun süredir sonuç girişi bekliyor.`,
        });
    }
    return signals;
}
/** Deterministik `analytics_rollups` kimliği üretir: `{scopeType}_{scopeId}_{periodKey}`. */
function buildAnalyticsRollupDocId(scopeType, scopeId, periodKey) {
    return `${scopeType}_${scopeId.trim()}_${periodKey.trim()}`;
}
/**
 * Her gece 02:30 (Europe/Istanbul) çalışarak:
 * 1) Global ve kurum bazlı `analytics_rollups` özet dokümanlarını deterministik ID ile günceller.
 * 2) Aktif koçluk öğrencileri için erken risk sinyallerini tarayıp idempotent `risk_alerts` kayıtları açar.
 */
exports.nightlyAnalyticsRollupAndRiskCron = (0, scheduler_1.onSchedule)({
    schedule: '30 2 * * *',
    timeZone: 'Europe/Istanbul',
    region: 'europe-west1',
    timeoutSeconds: 300,
}, async () => {
    const todayIso = formatIstanbulDateIso(Date.now());
    const periodKey = (0, weekly_program_server_helpers_js_1.addDaysIsoServer)(todayIso, -1); // Dünün kapanmış verisi
    const windowStartIso = (0, weekly_program_server_helpers_js_1.addDaysIsoServer)(periodKey, -6);
    const last4StartIso = (0, weekly_program_server_helpers_js_1.addDaysIsoServer)(periodKey, -3);
    const overdueExamCutoffIso = (0, weekly_program_server_helpers_js_1.addDaysIsoServer)(periodKey, -3);
    const linksSnap = await firebase_admin_js_1.db
        .collection('student_provider_links')
        .where('providerRole', '==', 'coach')
        .where('accessStatus', '==', 'active')
        .limit(MAX_ACTIVE_LINKS_SCAN)
        .get();
    const orgCounters = new Map();
    let globalActiveStudents = 0;
    let globalTotalTasks = 0;
    let globalCompletedTasks = 0;
    let globalStudyMinutes = 0;
    let globalAlertsOpened = 0;
    for (const linkDoc of linksSnap.docs) {
        const link = linkDoc.data();
        const studentId = typeof link.studentId === 'string' ? link.studentId.trim() : '';
        const coachId = typeof link.providerId === 'string' ? link.providerId.trim() : '';
        const orgId = typeof link.orgId === 'string' && link.orgId.trim() ? link.orgId.trim() : null;
        if (!studentId || !coachId)
            continue;
        globalActiveStudents += 1;
        const dayRefs = Array.from({ length: 7 }, (_, i) => {
            const dateIso = (0, weekly_program_server_helpers_js_1.addDaysIsoServer)(windowStartIso, i);
            return { dateIso, ref: firebase_admin_js_1.db.collection('daily_programs').doc(`${studentId}_${dateIso}`) };
        });
        const [daySnaps, sessionsSnap] = await Promise.all([
            firebase_admin_js_1.db.getAll(...dayRefs.map((r) => r.ref)),
            firebase_admin_js_1.db.collection('study_sessions').where('studentId', '==', studentId).limit(50).get(),
        ]);
        let totalTasks7d = 0;
        let completedTasks7d = 0;
        let completedTasksLast4d = 0;
        let overdueAwaitingExamCount = 0;
        let actualMinutes7d = 0;
        daySnaps.forEach((snap, idx) => {
            if (!snap.exists)
                return;
            const d = snap.data();
            const tasks = Array.isArray(d.tasks) ? d.tasks : [];
            const dateIso = dayRefs[idx].dateIso;
            for (const rawTask of tasks) {
                if (!rawTask || typeof rawTask !== 'object')
                    continue;
                const task = rawTask;
                if (task.blockType === 'break')
                    continue;
                totalTasks7d += 1;
                actualMinutes7d += typeof task.actualMinutes === 'number' ? Math.max(0, task.actualMinutes) : 0;
                if (task.status === 'completed') {
                    completedTasks7d += 1;
                    if (dateIso >= last4StartIso)
                        completedTasksLast4d += 1;
                }
                if (task.status === 'awaiting_result' &&
                    typeof task.awaitingResultSinceIso === 'string' &&
                    task.awaitingResultSinceIso <= overdueExamCutoffIso) {
                    overdueAwaitingExamCount += 1;
                }
            }
        });
        let studySecondsLast4d = 0;
        let studySeconds7d = 0;
        for (const sDoc of sessionsSnap.docs) {
            const sd = sDoc.data();
            const sDate = typeof sd.sessionDate === 'string' ? sd.sessionDate : '';
            const dur = typeof sd.durationSeconds === 'number' ? Math.max(0, sd.durationSeconds) : 0;
            if (sDate >= windowStartIso && sDate <= periodKey)
                studySeconds7d += dur;
            if (sDate >= last4StartIso && sDate <= periodKey)
                studySecondsLast4d += dur;
        }
        const studyMinutes = Math.max(actualMinutes7d, Math.round(studySeconds7d / 60));
        globalTotalTasks += totalTasks7d;
        globalCompletedTasks += completedTasks7d;
        globalStudyMinutes += studyMinutes;
        const signals = evaluateStudentRiskSignals({
            totalTasks7d,
            completedTasks7d,
            completedTasksLast4d,
            studySecondsLast4d,
            overdueAwaitingExamCount,
        });
        let studentAlertsOpened = 0;
        for (const sig of signals) {
            const alertId = `risk_${studentId}_${sig.ruleCode}_${periodKey}`;
            const alertRef = firebase_admin_js_1.db.collection('risk_alerts').doc(alertId);
            const existing = await alertRef.get();
            if (existing.exists)
                continue;
            const batch = firebase_admin_js_1.db.batch();
            batch.set(alertRef, {
                id: alertId,
                orgId,
                studentId,
                coachId,
                alertType: sig.ruleCode,
                severity: sig.severity,
                title: sig.title,
                description: sig.description,
                status: 'open',
                metricsSnapshot: {
                    totalTasks7d,
                    completedTasks7d,
                    studyMinutes,
                    overdueAwaitingExamCount,
                },
                resolvedBy: null,
                resolvedAt: null,
                createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
            });
            const notifRef = firebase_admin_js_1.db.collection('notifications').doc();
            batch.set(notifRef, {
                id: notifRef.id,
                userId: coachId,
                orgId,
                category: 'risk_alert',
                title: `Risk Uyarısı: ${sig.title}`,
                body: sig.description,
                actionUrl: `/koc/ogrenciler/${studentId}/ozet`,
                isRead: false,
                createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(NOTIFICATION_TTL_DAYS),
            });
            await batch.commit();
            studentAlertsOpened += 1;
            globalAlertsOpened += 1;
        }
        if (orgId) {
            const prev = orgCounters.get(orgId) ?? {
                activeStudents: 0,
                totalTasks: 0,
                completedTasks: 0,
                studyMinutes: 0,
                alertsOpened: 0,
            };
            prev.activeStudents += 1;
            prev.totalTasks += totalTasks7d;
            prev.completedTasks += completedTasks7d;
            prev.studyMinutes += studyMinutes;
            prev.alertsOpened += studentAlertsOpened;
            orgCounters.set(orgId, prev);
        }
    }
    // Global & Org analytics_rollups yazımı
    const rollupBatch = firebase_admin_js_1.db.batch();
    const globalDocId = buildAnalyticsRollupDocId('global', 'platform', periodKey);
    rollupBatch.set(firebase_admin_js_1.db.collection('analytics_rollups').doc(globalDocId), {
        id: globalDocId,
        scopeType: 'global',
        scopeId: 'platform',
        periodType: 'daily',
        periodKey,
        metrics: {
            activeCoachedStudents: globalActiveStudents,
            totalTasks7d: globalTotalTasks,
            completedTasks7d: globalCompletedTasks,
            completionPercent7d: globalTotalTasks > 0 ? Math.round((globalCompletedTasks / globalTotalTasks) * 100) : 0,
            totalStudyMinutes7d: globalStudyMinutes,
            riskAlertsOpened: globalAlertsOpened,
        },
        updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
    }, { merge: true });
    for (const [orgId, c] of orgCounters.entries()) {
        const orgDocId = buildAnalyticsRollupDocId('org', orgId, periodKey);
        rollupBatch.set(firebase_admin_js_1.db.collection('analytics_rollups').doc(orgDocId), {
            id: orgDocId,
            scopeType: 'org',
            scopeId: orgId,
            periodType: 'daily',
            periodKey,
            metrics: {
                activeCoachedStudents: c.activeStudents,
                totalTasks7d: c.totalTasks,
                completedTasks7d: c.completedTasks,
                completionPercent7d: c.totalTasks > 0 ? Math.round((c.completedTasks / c.totalTasks) * 100) : 0,
                totalStudyMinutes7d: c.studyMinutes,
                riskAlertsOpened: c.alertsOpened,
            },
            updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        }, { merge: true });
    }
    await rollupBatch.commit();
    v2_1.logger.info('nightlyAnalyticsRollupAndRiskCron completed', {
        periodKey,
        globalActiveStudents,
        orgCount: orgCounters.size,
        globalAlertsOpened,
    });
});
//# sourceMappingURL=rollups-and-risk.cron.js.map