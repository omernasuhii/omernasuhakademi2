"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.openTutorParentConversation = exports.openParentCoachConversation = void 0;
// FILE: functions/src/family/parent-coach-chat.functions.ts
const https_1 = require("firebase-functions/v2/https");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const FUNCTION_OPTIONS = {
    region: 'europe-west1',
    cors: true,
};
function requireAuthUid(auth) {
    const uid = auth?.uid?.trim();
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Bu işlem için oturum açmanız gerekir.');
    }
    return uid;
}
function resolveFullName(userData, fallback) {
    const first = typeof userData.firstName === 'string' ? userData.firstName.trim() : '';
    const last = typeof userData.lastName === 'string' ? userData.lastName.trim() : '';
    const combined = `${first} ${last}`.trim();
    if (combined)
        return combined;
    if (typeof userData.displayName === 'string' && userData.displayName.trim()) {
        return userData.displayName.trim();
    }
    return fallback;
}
/**
 * Zero-Trust Veli–Koç Sohbet Başlatıcı:
 * - Yalnızca aktif + KVKK onaylı veli bağlantısı olan veliler çağırabilir.
 * - Yalnızca öğrencinin aktif (`active` | `grace_period`) koçuna karşı deterministik
 *   `parent_coach_${parentUid}_${coachId}_${studentId}` sohbetini açar veya mevcut olanı döner.
 */
exports.openParentCoachConversation = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    const parentUid = requireAuthUid(request.auth);
    const raw = (request.data ?? {});
    const studentId = (0, link_guards_js_1.assertValidSegment)(raw.studentId, 'studentId');
    const familyLinkId = `${parentUid}_${studentId}`;
    const familyLinkRef = firebase_admin_js_1.db.collection('family_links').doc(familyLinkId);
    const studentRef = firebase_admin_js_1.db.collection('users').doc(studentId);
    const parentRef = firebase_admin_js_1.db.collection('users').doc(parentUid);
    const [familyLinkSnap, studentSnap, parentSnap] = await Promise.all([
        familyLinkRef.get(),
        studentRef.get(),
        parentRef.get(),
    ]);
    if (!familyLinkSnap.exists) {
        throw new https_1.HttpsError('permission-denied', 'KVKK_CONSENT_REQUIRED');
    }
    const familyData = familyLinkSnap.data() ?? {};
    const kvkkConsent = (familyData.kvkkConsent ?? {});
    if (familyData.isDeleted === true ||
        familyData.status !== 'active' ||
        kvkkConsent.accepted !== true) {
        throw new https_1.HttpsError('permission-denied', 'KVKK_CONSENT_REQUIRED');
    }
    if (!studentSnap.exists) {
        throw new https_1.HttpsError('failed-precondition', 'NO_ACTIVE_COACH');
    }
    const studentData = studentSnap.data() ?? {};
    const activeCoachId = typeof studentData.activeCoachId === 'string'
        ? studentData.activeCoachId.trim()
        : '';
    const activeCoachLinkId = typeof studentData.activeCoachLinkId === 'string'
        ? studentData.activeCoachLinkId.trim()
        : '';
    if (!activeCoachId || !activeCoachLinkId) {
        throw new https_1.HttpsError('failed-precondition', 'NO_ACTIVE_COACH');
    }
    const coachLinkRef = firebase_admin_js_1.db
        .collection('student_provider_links')
        .doc(activeCoachLinkId);
    const coachUserRef = firebase_admin_js_1.db.collection('users').doc(activeCoachId);
    const [coachLinkSnap, coachUserSnap] = await Promise.all([
        coachLinkRef.get(),
        coachUserRef.get(),
    ]);
    if (!coachLinkSnap.exists) {
        throw new https_1.HttpsError('failed-precondition', 'NO_ACTIVE_COACH');
    }
    const coachLinkData = coachLinkSnap.data() ?? {};
    const linkStatus = String(coachLinkData.accessStatus ?? '');
    if (coachLinkData.isDeleted === true ||
        coachLinkData.studentId !== studentId ||
        coachLinkData.providerId !== activeCoachId ||
        (linkStatus !== 'active' && linkStatus !== 'grace_period')) {
        throw new https_1.HttpsError('failed-precondition', 'NO_ACTIVE_COACH');
    }
    const orgId = typeof coachLinkData.orgId === 'string' && coachLinkData.orgId.trim()
        ? coachLinkData.orgId.trim()
        : null;
    const conversationId = `parent_coach_${parentUid}_${activeCoachId}_${studentId}`;
    const convRef = firebase_admin_js_1.db.collection('conversations').doc(conversationId);
    const existingConvSnap = await convRef.get();
    if (existingConvSnap.exists) {
        return {
            conversationId,
            coachId: activeCoachId,
            orgId,
            created: false,
        };
    }
    const parentData = parentSnap.exists ? parentSnap.data() ?? {} : {};
    const coachData = coachUserSnap.exists ? coachUserSnap.data() ?? {} : {};
    const providerSnap = (coachLinkData.providerSnapshot ?? {});
    const parentFullName = resolveFullName(parentData, 'Veli');
    const coachFullName = resolveFullName(coachData, '') ||
        (typeof providerSnap.fullName === 'string' && providerSnap.fullName.trim()
            ? providerSnap.fullName.trim()
            : 'Eğitim Koçu');
    const studentFullName = resolveFullName(studentData, 'Öğrenci');
    const now = firebase_admin_js_1.Timestamp.now();
    const batch = firebase_admin_js_1.db.batch();
    batch.set(convRef, {
        id: conversationId,
        orgId,
        conversationType: 'parent_teacher',
        participantIds: [parentUid, activeCoachId],
        participantMeta: {
            [parentUid]: {
                uid: parentUid,
                fullName: parentFullName,
                roleId: 'parent',
                avatarUrl: typeof parentData.avatarUrl === 'string'
                    ? parentData.avatarUrl
                    : null,
            },
            [activeCoachId]: {
                uid: activeCoachId,
                fullName: coachFullName,
                roleId: 'coach',
                avatarUrl: typeof coachData.avatarUrl === 'string'
                    ? coachData.avatarUrl
                    : typeof providerSnap.avatarUrl === 'string'
                        ? providerSnap.avatarUrl
                        : null,
            },
        },
        unreadCounts: {
            [parentUid]: 0,
            [activeCoachId]: 0,
        },
        contactMaskingEnabled: false,
        lastMessageText: `${studentFullName} için veli–koç iletişim kanalı açıldı.`,
        lastMessageAt: now,
        createdAt: now,
        updatedAt: now,
    });
    const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
    batch.set(auditRef, {
        id: auditRef.id,
        orgId,
        performedBy: parentUid,
        actionType: 'create',
        targetCollection: 'conversations',
        targetDocId: conversationId,
        changesDiff: {
            conversationType: { from: null, to: 'parent_teacher' },
            studentId: { from: null, to: studentId },
            coachId: { from: null, to: activeCoachId },
        },
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        createdAt: now,
    });
    await batch.commit();
    return {
        conversationId,
        coachId: activeCoachId,
        orgId,
        created: true,
    };
});
/**
 * Zero-Trust Özel Ders Hocası – Veli Sohbet Başlatıcı:
 * - Yalnızca öğrenciyle aktif (`active` | `grace_period`) özel ders bağı olan öğretmen çağırabilir.
 * - Hedef veli ile öğrenci arasında aktif + KVKK onaylı `family_links` bulunmasını zorunlu kılar.
 * - Deterministik `parent_tutor_${parentUserId}_${tutorUid}_${studentId}` sohbetini açar veya mevcut olanı döner.
 */
exports.openTutorParentConversation = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    const tutorUid = requireAuthUid(request.auth);
    const raw = (request.data ?? {});
    const studentId = (0, link_guards_js_1.assertValidSegment)(raw.studentId, 'studentId');
    const parentUserId = (0, link_guards_js_1.assertValidSegment)(raw.parentUserId, 'parentUserId');
    const familyLinkId = `${parentUserId}_${studentId}`;
    const tutorLinkId = `${studentId}_${tutorUid}_private_tutor_independent`;
    const [familyLinkSnap, tutorLinkSnap, studentSnap, parentSnap, tutorSnap,] = await Promise.all([
        firebase_admin_js_1.db.collection('family_links').doc(familyLinkId).get(),
        firebase_admin_js_1.db.collection('student_provider_links').doc(tutorLinkId).get(),
        firebase_admin_js_1.db.collection('users').doc(studentId).get(),
        firebase_admin_js_1.db.collection('users').doc(parentUserId).get(),
        firebase_admin_js_1.db.collection('users').doc(tutorUid).get(),
    ]);
    let activeTutorLinkData = tutorLinkSnap.exists ? tutorLinkSnap.data() ?? null : null;
    if (!activeTutorLinkData ||
        activeTutorLinkData.isDeleted === true ||
        (activeTutorLinkData.accessStatus !== 'active' &&
            activeTutorLinkData.accessStatus !== 'grace_period')) {
        const fallbackLinks = await firebase_admin_js_1.db
            .collection('student_provider_links')
            .where('providerId', '==', tutorUid)
            .where('studentId', '==', studentId)
            .where('providerRole', '==', 'private_tutor')
            .where('isDeleted', '==', false)
            .limit(5)
            .get();
        const matched = fallbackLinks.docs.find((d) => {
            const s = String(d.data().accessStatus ?? '');
            return s === 'active' || s === 'grace_period';
        });
        activeTutorLinkData = matched?.data() ?? null;
    }
    if (!activeTutorLinkData) {
        throw new https_1.HttpsError('permission-denied', 'Bu öğrenciyle aktif bir özel ders bağlantınız bulunmuyor.');
    }
    if (!familyLinkSnap.exists) {
        throw new https_1.HttpsError('permission-denied', 'KVKK_CONSENT_REQUIRED');
    }
    const familyData = familyLinkSnap.data() ?? {};
    const kvkkConsent = (familyData.kvkkConsent ?? {});
    if (familyData.isDeleted === true ||
        familyData.status !== 'active' ||
        kvkkConsent.accepted !== true) {
        throw new https_1.HttpsError('permission-denied', 'KVKK_CONSENT_REQUIRED');
    }
    const orgId = typeof activeTutorLinkData.orgId === 'string' && activeTutorLinkData.orgId.trim()
        ? activeTutorLinkData.orgId.trim()
        : null;
    const conversationId = `parent_tutor_${parentUserId}_${tutorUid}_${studentId}`;
    const convRef = firebase_admin_js_1.db.collection('conversations').doc(conversationId);
    const existingConvSnap = await convRef.get();
    if (existingConvSnap.exists) {
        return {
            conversationId,
            tutorId: tutorUid,
            parentUserId,
            orgId,
            created: false,
        };
    }
    const parentData = parentSnap.exists ? parentSnap.data() ?? {} : {};
    const tutorData = tutorSnap.exists ? tutorSnap.data() ?? {} : {};
    const studentData = studentSnap.exists ? studentSnap.data() ?? {} : {};
    const parentFullName = resolveFullName(parentData, 'Veli');
    const tutorFullName = resolveFullName(tutorData, 'Özel Ders Öğretmeni');
    const studentFullName = resolveFullName(studentData, 'Öğrenci');
    const now = firebase_admin_js_1.Timestamp.now();
    const batch = firebase_admin_js_1.db.batch();
    batch.set(convRef, {
        id: conversationId,
        orgId,
        conversationType: 'parent_teacher',
        participantIds: [parentUserId, tutorUid],
        participantMeta: {
            [parentUserId]: {
                uid: parentUserId,
                fullName: parentFullName,
                roleId: 'parent',
                avatarUrl: typeof parentData.avatarUrl === 'string' ? parentData.avatarUrl : null,
            },
            [tutorUid]: {
                uid: tutorUid,
                fullName: tutorFullName,
                roleId: 'private_tutor',
                avatarUrl: typeof tutorData.avatarUrl === 'string' ? tutorData.avatarUrl : null,
            },
        },
        unreadCounts: {
            [parentUserId]: 0,
            [tutorUid]: 0,
        },
        contactMaskingEnabled: false,
        lastMessageText: `${studentFullName} için özel ders veli–öğretmen kanalı açıldı.`,
        lastMessageAt: now,
        createdAt: now,
        updatedAt: now,
    });
    const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
    batch.set(auditRef, {
        id: auditRef.id,
        orgId,
        performedBy: tutorUid,
        actionType: 'create',
        targetCollection: 'conversations',
        targetDocId: conversationId,
        changesDiff: {
            conversationType: { from: null, to: 'parent_teacher' },
            studentId: { from: null, to: studentId },
            parentUserId: { from: null, to: parentUserId },
        },
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        createdAt: now,
    });
    await batch.commit();
    return {
        conversationId,
        tutorId: tutorUid,
        parentUserId,
        orgId,
        created: true,
    };
});
//# sourceMappingURL=parent-coach-chat.functions.js.map