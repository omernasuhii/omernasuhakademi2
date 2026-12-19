"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.processExpiredCoachingCycles = void 0;
// FILE: functions/src/coaching/cycle-scheduler.function.ts
const scheduler_1 = require("firebase-functions/v2/scheduler");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const DEFAULT_LOCKED_FEATURES = [
    'coaching_program',
    'coach_messaging',
    'coach_appointments',
    'coach_reports',
];
const BATCH_LIMIT = 200;
/**
 * Her 6 saatte bir çalışarak süresi dolan 28 günlük ön ödemeli koçluk
 * döngülerini `active -> grace_period -> frozen_locked` yaşam döngüsüne taşır.
 */
exports.processExpiredCoachingCycles = (0, scheduler_1.onSchedule)({
    schedule: 'every 6 hours',
    region: 'europe-west1',
    timeZone: 'Europe/Istanbul',
}, async () => {
    const now = firebase_admin_js_1.Timestamp.now();
    // 1. Aşama: active -> grace_period (currentPeriodEnd <= now)
    const activeExpiredSnap = await firebase_admin_js_1.db
        .collection('student_provider_links')
        .where('isDeleted', '==', false)
        .where('billingModel', '==', 'prepaid_28d_per_student')
        .where('accessStatus', '==', 'active')
        .where('currentPeriodEnd', '<=', now)
        .limit(BATCH_LIMIT)
        .get();
    if (!activeExpiredSnap.empty) {
        const graceBatch = firebase_admin_js_1.db.batch();
        for (const linkDoc of activeExpiredSnap.docs) {
            const data = linkDoc.data();
            const studentId = String(data.studentId ?? '');
            const providerId = String(data.providerId ?? '');
            const orgId = typeof data.orgId === 'string' ? data.orgId : null;
            const studentName = typeof data.studentSnapshot?.fullName === 'string'
                ? data.studentSnapshot.fullName
                : 'Öğrenci';
            graceBatch.update(linkDoc.ref, {
                accessStatus: 'grace_period',
                updatedAt: now,
            });
            if (providerId) {
                const coachNotifRef = firebase_admin_js_1.db.collection('notifications').doc();
                graceBatch.set(coachNotifRef, {
                    id: coachNotifRef.id,
                    userId: providerId,
                    orgId,
                    notifType: 'payment',
                    title: '28 Günlük Koçluk Dönemi Doldu (Ek Süre)',
                    message: `${studentName} için 28 günlük dönem sona erdi ve ek süre (grace period) başladı. Erişim kilitlenmeden yenileyin.`,
                    actionLink: `/koc/ogrenciler/${studentId}/cuzdan`,
                    isRead: false,
                    expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(90),
                    createdAt: now,
                });
            }
            const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
            graceBatch.set(auditRef, {
                id: auditRef.id,
                orgId,
                performedBy: 'system_scheduler',
                actionType: 'link_status_change',
                targetCollection: 'student_provider_links',
                targetDocId: linkDoc.id,
                changesDiff: {
                    accessStatus: { from: 'active', to: 'grace_period' },
                },
                expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
                createdAt: now,
            });
        }
        await graceBatch.commit();
    }
    // 2. Aşama: grace_period -> frozen_locked (gracePeriodEnd <= now)
    const graceExpiredSnap = await firebase_admin_js_1.db
        .collection('student_provider_links')
        .where('isDeleted', '==', false)
        .where('billingModel', '==', 'prepaid_28d_per_student')
        .where('accessStatus', '==', 'grace_period')
        .where('gracePeriodEnd', '<=', now)
        .limit(BATCH_LIMIT)
        .get();
    if (!graceExpiredSnap.empty) {
        const lockBatch = firebase_admin_js_1.db.batch();
        for (const linkDoc of graceExpiredSnap.docs) {
            const data = linkDoc.data();
            const studentId = String(data.studentId ?? '');
            const providerId = String(data.providerId ?? '');
            const orgId = typeof data.orgId === 'string' ? data.orgId : null;
            const studentName = typeof data.studentSnapshot?.fullName === 'string'
                ? data.studentSnapshot.fullName
                : 'Öğrenci';
            lockBatch.update(linkDoc.ref, {
                accessStatus: 'frozen_locked',
                lockedAt: now,
                lockedFeatures: [...DEFAULT_LOCKED_FEATURES],
                updatedAt: now,
            });
            if (providerId) {
                const coachNotifRef = firebase_admin_js_1.db.collection('notifications').doc();
                lockBatch.set(coachNotifRef, {
                    id: coachNotifRef.id,
                    userId: providerId,
                    orgId,
                    notifType: 'payment',
                    title: 'Koçluk Erişimi Donduruldu',
                    message: `${studentName} için ek süre sona erdi; koçluk modülleri yenileme yapılana kadar donduruldu.`,
                    actionLink: `/koc/ogrenciler/${studentId}/cuzdan`,
                    isRead: false,
                    expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(90),
                    createdAt: now,
                });
            }
            if (studentId) {
                const studentNotifRef = firebase_admin_js_1.db.collection('notifications').doc();
                lockBatch.set(studentNotifRef, {
                    id: studentNotifRef.id,
                    userId: studentId,
                    orgId,
                    notifType: 'coaching',
                    title: 'Koçluk Dönemi Duraklatıldı',
                    message: '28 günlük koçluk periyodunuz yenilenmediği için koçluk modülleri geçici olarak kilitlendi. Kişisel çalışma araçlarınız ücretsiz olarak açıktır.',
                    actionLink: '/ogrenci/abonelikler',
                    isRead: false,
                    expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(90),
                    createdAt: now,
                });
            }
            const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
            lockBatch.set(auditRef, {
                id: auditRef.id,
                orgId,
                performedBy: 'system_scheduler',
                actionType: 'link_status_change',
                targetCollection: 'student_provider_links',
                targetDocId: linkDoc.id,
                changesDiff: {
                    accessStatus: { from: 'grace_period', to: 'frozen_locked' },
                },
                expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
                createdAt: now,
            });
        }
        await lockBatch.commit();
    }
});
//# sourceMappingURL=cycle-scheduler.function.js.map