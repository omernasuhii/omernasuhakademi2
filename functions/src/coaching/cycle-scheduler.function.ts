// FILE: functions/src/coaching/cycle-scheduler.function.ts
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { Timestamp, db } from '../infra/firebase-admin.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';

const DEFAULT_LOCKED_FEATURES = [
  'coaching_program',
  'coach_messaging',
  'coach_appointments',
  'coach_reports',
] as const;

const BATCH_LIMIT = 200;

/**
 * Her 6 saatte bir çalışarak süresi dolan 28 günlük ön ödemeli koçluk
 * döngülerini `active -> grace_period -> frozen_locked` yaşam döngüsüne taşır.
 */
export const processExpiredCoachingCycles = onSchedule(
  {
    schedule: 'every 6 hours',
    region: 'europe-west1',
    timeZone: 'Europe/Istanbul',
  },
  async () => {
    const now = Timestamp.now();

    // 1. Aşama: active -> grace_period (currentPeriodEnd <= now)
    const activeExpiredSnap = await db
      .collection('student_provider_links')
      .where('isDeleted', '==', false)
      .where('billingModel', '==', 'prepaid_28d_per_student')
      .where('accessStatus', '==', 'active')
      .where('currentPeriodEnd', '<=', now)
      .limit(BATCH_LIMIT)
      .get();

    if (!activeExpiredSnap.empty) {
      const graceBatch = db.batch();
      for (const linkDoc of activeExpiredSnap.docs) {
        const data = linkDoc.data();
        const studentId = String(data.studentId ?? '');
        const providerId = String(data.providerId ?? '');
        const orgId = typeof data.orgId === 'string' ? data.orgId : null;
        const studentName =
          typeof data.studentSnapshot?.fullName === 'string'
            ? data.studentSnapshot.fullName
            : 'Öğrenci';

        graceBatch.update(linkDoc.ref, {
          accessStatus: 'grace_period',
          updatedAt: now,
        });

        if (providerId) {
          const coachNotifRef = db.collection('notifications').doc();
          graceBatch.set(coachNotifRef, {
            id: coachNotifRef.id,
            userId: providerId,
            orgId,
            notifType: 'payment',
            title: '28 Günlük Koçluk Dönemi Doldu (Ek Süre)',
            message: `${studentName} için 28 günlük dönem sona erdi ve ek süre (grace period) başladı. Erişim kilitlenmeden yenileyin.`,
            actionLink: `/koc/ogrenciler/${studentId}/cuzdan`,
            isRead: false,
            expiresAt: buildTtlTimestamp(90),
            createdAt: now,
          });
        }

        const auditRef = db.collection('audit_logs').doc();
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
          expiresAt: buildTtlTimestamp(365),
          createdAt: now,
        });
      }
      await graceBatch.commit();
    }

    // 2. Aşama: grace_period -> frozen_locked (gracePeriodEnd <= now)
    const graceExpiredSnap = await db
      .collection('student_provider_links')
      .where('isDeleted', '==', false)
      .where('billingModel', '==', 'prepaid_28d_per_student')
      .where('accessStatus', '==', 'grace_period')
      .where('gracePeriodEnd', '<=', now)
      .limit(BATCH_LIMIT)
      .get();

    if (!graceExpiredSnap.empty) {
      const lockBatch = db.batch();
      for (const linkDoc of graceExpiredSnap.docs) {
        const data = linkDoc.data();
        const studentId = String(data.studentId ?? '');
        const providerId = String(data.providerId ?? '');
        const orgId = typeof data.orgId === 'string' ? data.orgId : null;
        const studentName =
          typeof data.studentSnapshot?.fullName === 'string'
            ? data.studentSnapshot.fullName
            : 'Öğrenci';

        lockBatch.update(linkDoc.ref, {
          accessStatus: 'frozen_locked',
          lockedAt: now,
          lockedFeatures: [...DEFAULT_LOCKED_FEATURES],
          updatedAt: now,
        });

        if (providerId) {
          const coachNotifRef = db.collection('notifications').doc();
          lockBatch.set(coachNotifRef, {
            id: coachNotifRef.id,
            userId: providerId,
            orgId,
            notifType: 'payment',
            title: 'Koçluk Erişimi Donduruldu',
            message: `${studentName} için ek süre sona erdi; koçluk modülleri yenileme yapılana kadar donduruldu.`,
            actionLink: `/koc/ogrenciler/${studentId}/cuzdan`,
            isRead: false,
            expiresAt: buildTtlTimestamp(90),
            createdAt: now,
          });
        }

        if (studentId) {
          const studentNotifRef = db.collection('notifications').doc();
          lockBatch.set(studentNotifRef, {
            id: studentNotifRef.id,
            userId: studentId,
            orgId,
            notifType: 'coaching',
            title: 'Koçluk Dönemi Duraklatıldı',
            message:
              '28 günlük koçluk periyodunuz yenilenmediği için koçluk modülleri geçici olarak kilitlendi. Kişisel çalışma araçlarınız ücretsiz olarak açıktır.',
            actionLink: '/ogrenci/abonelikler',
            isRead: false,
            expiresAt: buildTtlTimestamp(90),
            createdAt: now,
          });
        }

        const auditRef = db.collection('audit_logs').doc();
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
          expiresAt: buildTtlTimestamp(365),
          createdAt: now,
        });
      }
      await lockBatch.commit();
    }
  }
);
