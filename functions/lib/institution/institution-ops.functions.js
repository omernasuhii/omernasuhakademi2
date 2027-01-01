"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateOrUpdateOrgExternalCoachingCode = exports.removeOrgMemberSafe = exports.assignOrgCoachToStudent = exports.manageOrgStaffMembership = exports.enrollOrgStudent = void 0;
exports.assertInstitutionAdmin = assertInstitutionAdmin;
const https_1 = require("firebase-functions/v2/https");
const staff_permissions_js_1 = require("../auth/staff-permissions.js");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const FUNCTION_OPTIONS = {
    region: 'europe-west1',
    cors: true,
};
const ALLOWED_STAFF_ROLES = new Set([
    'coach',
    'private_tutor',
    'counselor',
    'receptionist',
    'institution_admin',
]);
const FORBIDDEN_PRIVILEGED_ROLES = new Set([
    'super_admin',
    'hq_admin',
    'hq_support',
    'hq_finance',
]);
function requireAuthUid(auth) {
    const uid = auth?.uid?.trim();
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Bu işlem için oturum açmanız gerekir.');
    }
    return uid;
}
function resolveFullName(userData, fallback = 'Kullanıcı') {
    const first = typeof userData?.firstName === 'string' ? userData.firstName.trim() : '';
    const last = typeof userData?.lastName === 'string' ? userData.lastName.trim() : '';
    const combined = `${first} ${last}`.trim();
    return combined || fallback;
}
/**
 * Ortak Yetki & Kiracı Doğrulayıcı
 * Çağıran kullanıcının `super_admin` olduğunu VEYA `memberships/{orgId}_{actorUid}`
 * dokümanında aktif `institution_admin` / `org.manage` yetkisine sahip olduğunu doğrular.
 */
async function assertInstitutionAdmin(firestoreDb, actorUid, actorClaims, orgId) {
    const cleanOrgId = (0, link_guards_js_1.assertValidSegment)(orgId, 'orgId');
    const orgRef = firestoreDb.collection('organizations').doc(cleanOrgId);
    const actorUserRef = firestoreDb.collection('users').doc(actorUid);
    const membershipRef = firestoreDb
        .collection('memberships')
        .doc(`${cleanOrgId}_${actorUid}`);
    const [orgSnap, actorUserSnap, membershipSnap] = await Promise.all([
        orgRef.get(),
        actorUserRef.get(),
        membershipRef.get(),
    ]);
    if (!orgSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Kurum kaydı bulunamadı.');
    }
    const orgData = orgSnap.data() ?? {};
    if (orgData.isDeleted === true) {
        throw new https_1.HttpsError('not-found', 'Kurum kaydı silinmiş.');
    }
    if (orgData.status === 'suspended') {
        throw new https_1.HttpsError('failed-precondition', 'ORG_SUSPENDED: Kurum hesabı askıya alınmış durumda; kurumsal mutasyon yapılamaz.');
    }
    const actorUserData = actorUserSnap.exists ? (actorUserSnap.data() ?? {}) : {};
    const isSuperAdmin = actorUserData.primaryRoleId === 'super_admin' ||
        (await (0, staff_permissions_js_1.isSuperAdminActor)(firestoreDb, actorUid, actorClaims));
    if (isSuperAdmin) {
        return { orgId: cleanOrgId, orgData, isSuperAdmin: true };
    }
    if (!membershipSnap.exists) {
        throw new https_1.HttpsError('permission-denied', 'INSTITUTION_ADMIN_REQUIRED: Bu kurumda aktif yönetici üyeliğiniz bulunmamaktadır.');
    }
    const memData = membershipSnap.data() ?? {};
    const isMemActive = memData.isDeleted !== true && memData.status === 'active';
    const roleId = typeof memData.roleId === 'string' ? memData.roleId : '';
    const overrides = (memData.permissionOverrides ?? {});
    const grantedList = Array.isArray(overrides.grant)
        ? overrides.grant.filter((g) => typeof g === 'string')
        : [];
    const hasAdminRoleOrPerm = roleId === 'institution_admin' ||
        grantedList.includes('org.manage') ||
        grantedList.includes('org.members.manage');
    if (!isMemActive || !hasAdminRoleOrPerm) {
        throw new https_1.HttpsError('permission-denied', 'INSTITUTION_ADMIN_REQUIRED: Bu işlem için Kurum Yöneticisi (institution_admin) yetkisi gereklidir.');
    }
    return { orgId: cleanOrgId, orgData, isSuperAdmin: false };
}
async function findTargetUserByEmailOrCode(rawIdentifier) {
    const clean = rawIdentifier.trim();
    if (!clean)
        return null;
    // 1. Doğrudan UID ile kontrol
    if (!clean.includes('@')) {
        const directSnap = await firebase_admin_js_1.db.collection('users').doc(clean).get();
        if (directSnap.exists) {
            const d = directSnap.data() ?? {};
            if (d.isDeleted !== true) {
                return { uid: directSnap.id, data: d };
            }
        }
    }
    // 2. E-posta ile kontrol (küçük harf normalize)
    const emailCandidate = clean.toLowerCase();
    const byEmailSnap = await firebase_admin_js_1.db
        .collection('users')
        .where('email', '==', emailCandidate)
        .limit(5)
        .get();
    for (const docSnap of byEmailSnap.docs) {
        const d = docSnap.data() ?? {};
        if (d.isDeleted !== true) {
            return { uid: docSnap.id, data: d };
        }
    }
    // 3. Orijinal case e-posta ile kontrol
    if (emailCandidate !== clean) {
        const byExactEmailSnap = await firebase_admin_js_1.db
            .collection('users')
            .where('email', '==', clean)
            .limit(5)
            .get();
        for (const docSnap of byExactEmailSnap.docs) {
            const d = docSnap.data() ?? {};
            if (d.isDeleted !== true) {
                return { uid: docSnap.id, data: d };
            }
        }
    }
    return null;
}
/**
 * 1. enrollOrgStudent
 * Kuruma öğrenci kaydı:
 * - Tek aktif dershane kuralı (`users.activeCourseOrgId`)
 * - Kurum lisans öğrenci koltuk kotası (`organizations.license.maxStudents`)
 * - Deterministik üyelik (`memberships/{orgId}_{studentUid}`)
 */
exports.enrollOrgStudent = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    const actorUid = requireAuthUid(request.auth);
    const raw = (request.data ?? {});
    const orgId = (0, link_guards_js_1.assertValidSegment)(raw.orgId, 'orgId');
    const studentEmailOrCode = typeof raw.studentEmailOrCode === 'string'
        ? raw.studentEmailOrCode.trim()
        : '';
    if (!studentEmailOrCode) {
        throw new https_1.HttpsError('invalid-argument', 'Öğrenci e-posta adresi veya kullanıcı kodu zorunludur.');
    }
    const branchId = typeof raw.branchId === 'string' && raw.branchId.trim()
        ? raw.branchId.trim()
        : null;
    const classId = typeof raw.classId === 'string' && raw.classId.trim()
        ? raw.classId.trim()
        : null;
    await assertInstitutionAdmin(firebase_admin_js_1.db, actorUid, request.auth?.token, orgId);
    const targetUser = await findTargetUserByEmailOrCode(studentEmailOrCode);
    if (!targetUser) {
        throw new https_1.HttpsError('not-found', 'STUDENT_NOT_FOUND: Girilen e-posta adresi veya kod ile eşleşen aktif bir öğrenci hesabı bulunamadı.');
    }
    const studentUid = targetUser.uid;
    const primaryRole = typeof targetUser.data.primaryRoleId === 'string'
        ? targetUser.data.primaryRoleId
        : 'student';
    if (primaryRole !== 'student') {
        throw new https_1.HttpsError('failed-precondition', 'STUDENT_NOT_FOUND: Belirtilen kullanıcı bir öğrenci hesabına sahip değil.');
    }
    const membershipId = `${orgId}_${studentUid}`;
    const orgRef = firebase_admin_js_1.db.collection('organizations').doc(orgId);
    const studentRef = firebase_admin_js_1.db.collection('users').doc(studentUid);
    const membershipRef = firebase_admin_js_1.db.collection('memberships').doc(membershipId);
    const activeStudentsQuery = firebase_admin_js_1.db
        .collection('memberships')
        .where('orgId', '==', orgId)
        .where('roleId', '==', 'student')
        .where('status', '==', 'active');
    const result = await firebase_admin_js_1.db.runTransaction(async (tx) => {
        const [orgSnap, studentSnap, existingMemSnap, activeMembersSnap] = await Promise.all([
            tx.get(orgRef),
            tx.get(studentRef),
            tx.get(membershipRef),
            tx.get(activeStudentsQuery),
        ]);
        if (!orgSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Kurum kaydı bulunamadı.');
        }
        const orgData = orgSnap.data() ?? {};
        if (orgData.status === 'suspended' || orgData.isDeleted === true) {
            throw new https_1.HttpsError('failed-precondition', 'ORG_SUSPENDED: Kurum hesabı askıda olduğu için öğrenci kaydı yapılamaz.');
        }
        if (!studentSnap.exists) {
            throw new https_1.HttpsError('not-found', 'STUDENT_NOT_FOUND: Öğrenci bulunamadı.');
        }
        const studentData = studentSnap.data() ?? {};
        // Tek Aktif Dershane Kuralı
        const currentActiveOrgId = typeof studentData.activeCourseOrgId === 'string' &&
            studentData.activeCourseOrgId.trim()
            ? studentData.activeCourseOrgId.trim()
            : null;
        if (currentActiveOrgId && currentActiveOrgId !== orgId) {
            const otherMemRef = firebase_admin_js_1.db
                .collection('memberships')
                .doc(`${currentActiveOrgId}_${studentUid}`);
            const otherMemSnap = await tx.get(otherMemRef);
            const otherMemData = otherMemSnap.data() ?? {};
            if (otherMemSnap.exists &&
                otherMemData.isDeleted !== true &&
                otherMemData.status === 'active') {
                throw new https_1.HttpsError('failed-precondition', 'STUDENT_ALREADY_IN_ANOTHER_ORG: Bu öğrenci şu anda başka bir aktif eğitim kurumuna (dershane/kolej) kayıtlıdır. Aynı anda yalnızca 1 aktif kurum üyeliği olabilir.');
            }
        }
        const existingMemData = existingMemSnap.exists
            ? (existingMemSnap.data() ?? {})
            : null;
        const isAlreadyActiveInOrg = existingMemData !== null &&
            existingMemData.isDeleted !== true &&
            existingMemData.status === 'active';
        // Aktif öğrenci sayısını hesapla (isDeleted !== true)
        const activeStudentDocs = activeMembersSnap.docs.filter((d) => {
            const data = d.data();
            return data.isDeleted !== true && d.id !== membershipId;
        });
        const currentActiveStudentsCount = activeStudentDocs.length;
        const licenseObj = (orgData.license ?? {});
        const maxStudents = typeof licenseObj.maxStudents === 'number' &&
            Number.isFinite(licenseObj.maxStudents)
            ? licenseObj.maxStudents
            : 100;
        if (!isAlreadyActiveInOrg && currentActiveStudentsCount >= maxStudents) {
            throw new https_1.HttpsError('resource-exhausted', `ORG_STUDENT_QUOTA_EXCEEDED: Kurum öğrenci lisans kotası (${currentActiveStudentsCount}/${maxStudents}) dolmuştur.`);
        }
        const now = firebase_admin_js_1.Timestamp.now();
        const fullName = resolveFullName(studentData, 'Öğrenci');
        const email = typeof studentData.email === 'string' ? studentData.email : null;
        const avatarUrl = typeof studentData.avatarUrl === 'string' ? studentData.avatarUrl : null;
        const previousClassId = existingMemData && typeof existingMemData.classId === 'string'
            ? existingMemData.classId
            : null;
        tx.set(membershipRef, {
            id: membershipId,
            orgId,
            userId: studentUid,
            userSnapshot: {
                fullName,
                email,
                avatarUrl,
            },
            roleId: 'student',
            membershipScope: 'full_course',
            secondaryRoleIds: [],
            branchId,
            classId,
            permissionOverrides: existingMemData?.permissionOverrides ?? {
                grant: [],
                revoke: [],
            },
            status: 'active',
            joinedAt: existingMemData?.joinedAt ?? now,
            isDeleted: false,
            createdAt: existingMemData?.createdAt ?? now,
            updatedAt: now,
        }, { merge: true });
        tx.set(studentRef, {
            activeCourseOrgId: orgId,
            defaultOrgId: typeof studentData.defaultOrgId === 'string' &&
                studentData.defaultOrgId
                ? studentData.defaultOrgId
                : orgId,
            updatedAt: now,
        }, { merge: true });
        if (classId && classId !== previousClassId) {
            const newClassRef = firebase_admin_js_1.db.collection('organization_classes').doc(classId);
            tx.set(newClassRef, {
                studentCount: firebase_admin_js_1.FieldValue.increment(1),
                updatedAt: now,
            }, { merge: true });
        }
        const orgName = typeof orgData.name === 'string' ? orgData.name : 'Eğitim Kurumu';
        const notifRef = firebase_admin_js_1.db.collection('notifications').doc();
        tx.set(notifRef, {
            id: notifRef.id,
            userId: studentUid,
            orgId,
            title: 'Kurumsal Öğrenci Kaydınız Tamamlandı',
            body: `${orgName} kurumuna öğrenci kaydınız aktif edildi.`,
            type: 'institution_enrollment',
            actionUrl: '/ogrenci/ozet',
            isRead: false,
            createdAt: now,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(60),
        });
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        tx.set(auditRef, {
            id: auditRef.id,
            orgId,
            actorId: actorUid,
            actionType: 'ENROLL_ORG_STUDENT',
            targetCollection: 'memberships',
            targetId: membershipId,
            changes: {
                before: existingMemData
                    ? { status: existingMemData.status, isDeleted: existingMemData.isDeleted }
                    : null,
                after: {
                    studentUid,
                    roleId: 'student',
                    branchId,
                    classId,
                    status: 'active',
                },
            },
            ipHash: null,
            userAgent: 'cloud-functions/enrollOrgStudent',
            createdAt: now,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        });
        return {
            membershipId,
            studentId: studentUid,
            studentName: fullName,
            activeStudentCount: currentActiveStudentsCount + 1,
            maxStudents,
        };
    });
    return result;
});
/**
 * 2. manageOrgStaffMembership
 * Kurum eğitimci ve personel kadro yönetimi + `provider_profiles.affiliatedOrgIds` anti-poaching senkronizasyonu.
 */
exports.manageOrgStaffMembership = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    const actorUid = requireAuthUid(request.auth);
    const raw = (request.data ?? {});
    const orgId = (0, link_guards_js_1.assertValidSegment)(raw.orgId, 'orgId');
    const targetEmailOrUid = typeof raw.targetEmailOrUid === 'string'
        ? raw.targetEmailOrUid.trim()
        : '';
    if (!targetEmailOrUid) {
        throw new https_1.HttpsError('invalid-argument', 'Personel e-posta adresi veya kullanıcı ID zorunludur.');
    }
    const roleId = typeof raw.roleId === 'string' ? raw.roleId.trim() : '';
    if (FORBIDDEN_PRIVILEGED_ROLES.has(roleId) ||
        !ALLOWED_STAFF_ROLES.has(roleId)) {
        throw new https_1.HttpsError('invalid-argument', 'ROLE_NOT_ALLOWED: Kurum kadrosuna yalnızca coach, private_tutor, counselor, receptionist veya institution_admin rolleri atanabilir.');
    }
    const secondaryRoleIds = Array.isArray(raw.secondaryRoleIds)
        ? Array.from(new Set(raw.secondaryRoleIds
            .filter((r) => typeof r === 'string')
            .map((r) => r.trim())
            .filter((r) => ALLOWED_STAFF_ROLES.has(r) &&
            !FORBIDDEN_PRIVILEGED_ROLES.has(r) &&
            r !== roleId)))
        : [];
    const branchId = typeof raw.branchId === 'string' && raw.branchId.trim()
        ? raw.branchId.trim()
        : null;
    const status = raw.status === 'suspended' ? 'suspended' : 'active';
    const { orgData } = await assertInstitutionAdmin(firebase_admin_js_1.db, actorUid, request.auth?.token, orgId);
    const targetUser = await findTargetUserByEmailOrCode(targetEmailOrUid);
    if (!targetUser) {
        throw new https_1.HttpsError('not-found', 'STAFF_USER_NOT_FOUND: Girilen e-posta veya kullanıcı ID ile eşleşen aktif bir hesap bulunamadı.');
    }
    const targetUid = targetUser.uid;
    if (status === 'suspended' &&
        typeof orgData.ownerUserId === 'string' &&
        orgData.ownerUserId === targetUid) {
        throw new https_1.HttpsError('failed-precondition', 'OWNER_SELF_LOCKOUT_PREVENTED: Kurum sahibinin kadro üyeliği askıya alınamaz.');
    }
    const membershipId = `${orgId}_${targetUid}`;
    const membershipRef = firebase_admin_js_1.db.collection('memberships').doc(membershipId);
    const providerProfileRef = firebase_admin_js_1.db.collection('provider_profiles').doc(targetUid);
    const userRef = firebase_admin_js_1.db.collection('users').doc(targetUid);
    const [existingMemSnap, providerProfileSnap] = await Promise.all([
        membershipRef.get(),
        providerProfileRef.get(),
    ]);
    const existingMemData = existingMemSnap.exists
        ? (existingMemSnap.data() ?? {})
        : null;
    const now = firebase_admin_js_1.Timestamp.now();
    const fullName = resolveFullName(targetUser.data, 'Eğitimci / Personel');
    const email = typeof targetUser.data.email === 'string' ? targetUser.data.email : null;
    const avatarUrl = typeof targetUser.data.avatarUrl === 'string'
        ? targetUser.data.avatarUrl
        : null;
    const batch = firebase_admin_js_1.db.batch();
    batch.set(membershipRef, {
        id: membershipId,
        orgId,
        userId: targetUid,
        userSnapshot: {
            fullName,
            email,
            avatarUrl,
        },
        roleId,
        secondaryRoleIds,
        branchId,
        classId: null,
        permissionOverrides: existingMemData?.permissionOverrides ?? {
            grant: [],
            revoke: [],
        },
        status,
        joinedAt: existingMemData?.joinedAt ?? now,
        isDeleted: false,
        createdAt: existingMemData?.createdAt ?? now,
        updatedAt: now,
    }, { merge: true });
    if (!targetUser.data.defaultOrgId && status === 'active') {
        batch.set(userRef, {
            defaultOrgId: orgId,
            updatedAt: now,
        }, { merge: true });
    }
    // Anti-Poaching Senkronizasyonu: coach veya private_tutor ise provider_profiles.affiliatedOrgIds güncelle
    const allAssignedRoles = new Set([roleId, ...secondaryRoleIds]);
    const isEducatorRole = allAssignedRoles.has('coach') ||
        allAssignedRoles.has('private_tutor') ||
        allAssignedRoles.has('counselor');
    let affiliatedSynced = false;
    if (status === 'active' && isEducatorRole) {
        affiliatedSynced = true;
        if (providerProfileSnap.exists) {
            batch.set(providerProfileRef, {
                affiliatedOrgIds: firebase_admin_js_1.FieldValue.arrayUnion(orgId),
                updatedAt: now,
            }, { merge: true });
        }
        else {
            batch.set(providerProfileRef, {
                id: targetUid,
                providerTypes: Array.from(allAssignedRoles).filter((r) => ['coach', 'private_tutor', 'counselor'].includes(r)),
                headline: `${fullName} — Kurumsal Eğitimci`,
                bio: null,
                city: typeof orgData.city === 'string'
                    ? orgData.city
                    : typeof targetUser.data.city === 'string'
                        ? targetUser.data.city
                        : 'İstanbul',
                district: typeof orgData.district === 'string' ? orgData.district : null,
                geoLat: null,
                geoLng: null,
                deliveryModes: ['online', 'face_to_face'],
                levelIds: ['tyt', 'ayt', 'lgs'],
                subjectIds: [],
                experienceYears: 1,
                displayHourlyRate: null,
                ratingAvg: 5,
                reviewCount: 0,
                activeStudentCount: 0,
                affiliatedOrgIds: [orgId],
                isVerified: true,
                isDiscoverable: true,
                isDeleted: false,
                createdAt: now,
                updatedAt: now,
            }, { merge: true });
        }
    }
    else if (providerProfileSnap.exists) {
        batch.set(providerProfileRef, {
            affiliatedOrgIds: firebase_admin_js_1.FieldValue.arrayRemove(orgId),
            updatedAt: now,
        }, { merge: true });
    }
    const orgName = typeof orgData.name === 'string' ? orgData.name : 'Eğitim Kurumu';
    const notifRef = firebase_admin_js_1.db.collection('notifications').doc();
    batch.set(notifRef, {
        id: notifRef.id,
        userId: targetUid,
        orgId,
        title: status === 'active'
            ? 'Kurumsal Kadro Atamanız Güncellendi'
            : 'Kurumsal Kadro Üyeliğiniz Askıya Alındı',
        body: `${orgName} kurumundaki kadro rolünüz (${roleId}) ${status === 'active' ? 'aktif edildi' : 'askıya alındı'}.`,
        type: 'institution_staff_update',
        actionUrl: '/kurum/ozet',
        isRead: false,
        createdAt: now,
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(60),
    });
    const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
    batch.set(auditRef, {
        id: auditRef.id,
        orgId,
        actorId: actorUid,
        actionType: 'MANAGE_ORG_STAFF_MEMBERSHIP',
        targetCollection: 'memberships',
        targetId: membershipId,
        changes: {
            before: existingMemData
                ? {
                    roleId: existingMemData.roleId,
                    status: existingMemData.status,
                    branchId: existingMemData.branchId,
                }
                : null,
            after: {
                targetUid,
                roleId,
                secondaryRoleIds,
                branchId,
                status,
                affiliatedSynced,
            },
        },
        ipHash: null,
        userAgent: 'cloud-functions/manageOrgStaffMembership',
        createdAt: now,
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
    });
    await batch.commit();
    return {
        membershipId,
        targetUid,
        staffName: fullName,
        roleId,
        secondaryRoleIds,
        status,
        affiliatedSynced,
    };
});
/**
 * 3. assignOrgCoachToStudent
 * Kurum içi öğrenciye kurumsal koç atama (Bireysel 28 günlük ön ödemeli cüzdandan KESİNLİKLE düşmez,
 * `contextType: 'organization'`, `billingModel: 'org_quota'`).
 */
exports.assignOrgCoachToStudent = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    const actorUid = requireAuthUid(request.auth);
    const raw = (request.data ?? {});
    const orgId = (0, link_guards_js_1.assertValidSegment)(raw.orgId, 'orgId');
    const studentId = (0, link_guards_js_1.assertValidSegment)(raw.studentId, 'studentId');
    const coachId = (0, link_guards_js_1.assertValidSegment)(raw.coachId, 'coachId');
    const subjectIds = Array.isArray(raw.subjectIds)
        ? Array.from(new Set(raw.subjectIds
            .filter((s) => typeof s === 'string' && s.trim().length > 0)
            .map((s) => s.trim())))
        : [];
    await assertInstitutionAdmin(firebase_admin_js_1.db, actorUid, request.auth?.token, orgId);
    const orgRef = firebase_admin_js_1.db.collection('organizations').doc(orgId);
    const studentMemRef = firebase_admin_js_1.db
        .collection('memberships')
        .doc(`${orgId}_${studentId}`);
    const coachMemRef = firebase_admin_js_1.db.collection('memberships').doc(`${orgId}_${coachId}`);
    const studentUserRef = firebase_admin_js_1.db.collection('users').doc(studentId);
    const coachUserRef = firebase_admin_js_1.db.collection('users').doc(coachId);
    const linkId = (0, link_guards_js_1.buildDeterministicLinkId)(studentId, coachId, 'coach', orgId);
    const linkRef = firebase_admin_js_1.db.collection('student_provider_links').doc(linkId);
    const activeCoachLinksQuery = firebase_admin_js_1.db
        .collection('student_provider_links')
        .where('studentId', '==', studentId)
        .where('providerRole', '==', 'coach')
        .where('accessStatus', '==', 'active');
    const result = await firebase_admin_js_1.db.runTransaction(async (tx) => {
        const [orgSnap, studentMemSnap, coachMemSnap, studentUserSnap, coachUserSnap, existingLinkSnap, activeCoachLinksSnap,] = await Promise.all([
            tx.get(orgRef),
            tx.get(studentMemRef),
            tx.get(coachMemRef),
            tx.get(studentUserRef),
            tx.get(coachUserRef),
            tx.get(linkRef),
            tx.get(activeCoachLinksQuery),
        ]);
        if (!orgSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Kurum kaydı bulunamadı.');
        }
        const orgData = orgSnap.data() ?? {};
        const enabledModules = (orgData.enabledModules ?? {});
        if (enabledModules.coaching === false) {
            throw new https_1.HttpsError('failed-precondition', 'Kurum paketinde Koçluk (coaching) modülü aktif değildir.');
        }
        if (!studentMemSnap.exists) {
            throw new https_1.HttpsError('failed-precondition', 'Öğrenci bu kurumun aktif üyesi değildir.');
        }
        const studentMemData = studentMemSnap.data() ?? {};
        if (studentMemData.isDeleted === true ||
            studentMemData.status !== 'active' ||
            studentMemData.roleId !== 'student') {
            throw new https_1.HttpsError('failed-precondition', 'Öğrencinin kurum üyeliği aktif durumda değildir.');
        }
        if (!coachMemSnap.exists) {
            throw new https_1.HttpsError('failed-precondition', 'Seçilen eğitimci bu kurumun aktif kadrosunda yer almamaktadır.');
        }
        const coachMemData = coachMemSnap.data() ?? {};
        const coachRole = typeof coachMemData.roleId === 'string' ? coachMemData.roleId : '';
        const coachSecRoles = Array.isArray(coachMemData.secondaryRoleIds)
            ? coachMemData.secondaryRoleIds
            : [];
        const isCoachCapable = coachRole === 'coach' ||
            coachRole === 'counselor' ||
            coachSecRoles.includes('coach') ||
            coachSecRoles.includes('counselor');
        if (coachMemData.isDeleted === true ||
            coachMemData.status !== 'active' ||
            !isCoachCapable) {
            throw new https_1.HttpsError('failed-precondition', 'Seçilen personel aktif bir koç veya rehber öğretmen rolüne sahip değildir.');
        }
        // Tek Aktif Koç Kontrolü
        const conflictingCoachLink = activeCoachLinksSnap.docs.find((docSnap) => {
            const d = docSnap.data();
            return d.providerId !== coachId;
        });
        if (conflictingCoachLink) {
            throw new https_1.HttpsError('failed-precondition', 'STUDENT_ALREADY_HAS_ACTIVE_COACH: Bu öğrenci şu anda başka bir aktif koç ile çalışmaktadır. Yeni atama için mevcut koçluk bağı sonlandırılmalıdır.');
        }
        const studentUserData = studentUserSnap.exists
            ? (studentUserSnap.data() ?? {})
            : {};
        const coachUserData = coachUserSnap.exists
            ? (coachUserSnap.data() ?? {})
            : {};
        const studentName = resolveFullName(studentUserData, 'Öğrenci');
        const coachName = resolveFullName(coachUserData, 'Eğitim Koçu');
        const studentGrade = studentUserData.studentProfile &&
            typeof studentUserData.studentProfile
                .gradeLevel === 'string'
            ? (studentUserData.studentProfile.gradeLevel)
            : null;
        const existingLinkData = existingLinkSnap.exists
            ? (existingLinkSnap.data() ?? {})
            : null;
        const now = firebase_admin_js_1.Timestamp.now();
        // Sıfır Cüzdan Kesintisi: wallets/{coachId} dokunulmaz, billingModel: 'org_quota' yazılır
        tx.set(linkRef, {
            id: linkId,
            studentId,
            studentSnapshot: {
                fullName: studentName,
                avatarUrl: typeof studentUserData.avatarUrl === 'string'
                    ? studentUserData.avatarUrl
                    : null,
                gradeId: studentGrade,
            },
            providerId: coachId,
            providerRole: 'coach',
            contextType: 'organization',
            orgId,
            subjectIds,
            billingModel: 'org_quota',
            appliedTier: null,
            cycleFeePaid: 0,
            cycleNumber: typeof existingLinkData?.cycleNumber === 'number'
                ? existingLinkData.cycleNumber
                : 1,
            accessStatus: 'active',
            startedAt: existingLinkData?.startedAt ?? now,
            cycleStartsAt: now,
            cycleEndsAt: null,
            autoRenew: false,
            endedAt: null,
            endReason: null,
            createdAt: existingLinkData?.createdAt ?? now,
            updatedAt: now,
        }, { merge: true });
        tx.set(studentUserRef, {
            activeCoachId: coachId,
            activeCoachContext: 'organization',
            activeCoachOrgId: orgId,
            activeCoachLinkId: linkId,
            updatedAt: now,
        }, { merge: true });
        const orgName = typeof orgData.name === 'string' ? orgData.name : 'Eğitim Kurumu';
        const studentNotifRef = firebase_admin_js_1.db.collection('notifications').doc();
        tx.set(studentNotifRef, {
            id: studentNotifRef.id,
            userId: studentId,
            orgId,
            title: 'Kurumsal Eğitim Koçunuz Atandı',
            body: `${orgName} bünyesinde eğitim koçunuz olarak ${coachName} atandı.`,
            type: 'org_coach_assigned',
            actionUrl: '/ogrenci/ozet',
            isRead: false,
            createdAt: now,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(60),
        });
        const coachNotifRef = firebase_admin_js_1.db.collection('notifications').doc();
        tx.set(coachNotifRef, {
            id: coachNotifRef.id,
            userId: coachId,
            orgId,
            title: 'Yeni Kurumsal Öğrenci Ataması',
            body: `${orgName} yönetimi tarafından ${studentName} portföyünüze kurumsal öğrenci olarak atandı.`,
            type: 'org_coach_assigned',
            actionUrl: '/koc/ogrenciler',
            isRead: false,
            createdAt: now,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(60),
        });
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        tx.set(auditRef, {
            id: auditRef.id,
            orgId,
            actorId: actorUid,
            actionType: 'ASSIGN_ORG_COACH_TO_STUDENT',
            targetCollection: 'student_provider_links',
            targetId: linkId,
            changes: {
                before: existingLinkData
                    ? { accessStatus: existingLinkData.accessStatus }
                    : null,
                after: {
                    studentId,
                    coachId,
                    contextType: 'organization',
                    billingModel: 'org_quota',
                    cycleFeePaid: 0,
                    accessStatus: 'active',
                },
            },
            ipHash: null,
            userAgent: 'cloud-functions/assignOrgCoachToStudent',
            createdAt: now,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        });
        return {
            linkId,
            studentId,
            coachId,
            studentName,
            coachName,
            billingModel: 'org_quota',
        };
    });
    return result;
});
/**
 * 4. removeOrgMemberSafe
 * Kurumdan öğrenci veya personel çıkarma (Soft Delete + Aktif Bağ ve `affiliatedOrgIds` Temizliği).
 */
exports.removeOrgMemberSafe = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    const actorUid = requireAuthUid(request.auth);
    const raw = (request.data ?? {});
    const orgId = (0, link_guards_js_1.assertValidSegment)(raw.orgId, 'orgId');
    const targetUserId = (0, link_guards_js_1.assertValidSegment)(raw.targetUserId, 'targetUserId');
    const reason = typeof raw.reason === 'string' && raw.reason.trim()
        ? raw.reason.trim().slice(0, 300)
        : 'Kurum yöneticisi tarafından üyelik sonlandırıldı.';
    const { orgData } = await assertInstitutionAdmin(firebase_admin_js_1.db, actorUid, request.auth?.token, orgId);
    if (typeof orgData.ownerUserId === 'string' &&
        orgData.ownerUserId === targetUserId) {
        throw new https_1.HttpsError('failed-precondition', 'OWNER_SELF_LOCKOUT_PREVENTED: Kurum sahibi (ownerUserId) kendi kurumsal üyeliğini silemez.');
    }
    const membershipId = `${orgId}_${targetUserId}`;
    const membershipRef = firebase_admin_js_1.db.collection('memberships').doc(membershipId);
    const targetUserRef = firebase_admin_js_1.db.collection('users').doc(targetUserId);
    const providerProfileRef = firebase_admin_js_1.db
        .collection('provider_profiles')
        .doc(targetUserId);
    const [memSnap, targetUserSnap, providerProfileSnap, studentLinksSnap, providerLinksSnap] = await Promise.all([
        membershipRef.get(),
        targetUserRef.get(),
        providerProfileRef.get(),
        firebase_admin_js_1.db
            .collection('student_provider_links')
            .where('orgId', '==', orgId)
            .where('studentId', '==', targetUserId)
            .where('accessStatus', '==', 'active')
            .get(),
        firebase_admin_js_1.db
            .collection('student_provider_links')
            .where('orgId', '==', orgId)
            .where('providerId', '==', targetUserId)
            .where('accessStatus', '==', 'active')
            .get(),
    ]);
    if (!memSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Kurum üyelik kaydı bulunamadı.');
    }
    const memData = memSnap.data() ?? {};
    const now = firebase_admin_js_1.Timestamp.now();
    const batch = firebase_admin_js_1.db.batch();
    // 1. Üyeliği Soft-Delete olarak işaretle
    batch.set(membershipRef, {
        status: 'suspended',
        isDeleted: true,
        updatedAt: now,
    }, { merge: true });
    // 2. Sınıf öğrenci sayacını düşür
    if (memData.roleId === 'student' &&
        typeof memData.classId === 'string' &&
        memData.classId.trim()) {
        const classRef = firebase_admin_js_1.db
            .collection('organization_classes')
            .doc(memData.classId.trim());
        batch.set(classRef, {
            studentCount: firebase_admin_js_1.FieldValue.increment(-1),
            updatedAt: now,
        }, { merge: true });
    }
    // 3. Kullanıcı dokümanındaki kurumsal bağları temizle
    if (targetUserSnap.exists) {
        const uData = targetUserSnap.data() ?? {};
        const userUpdates = { updatedAt: now };
        if (uData.activeCourseOrgId === orgId) {
            userUpdates.activeCourseOrgId = null;
        }
        if (uData.activeCoachOrgId === orgId) {
            userUpdates.activeCoachId = null;
            userUpdates.activeCoachContext = null;
            userUpdates.activeCoachOrgId = null;
        }
        batch.set(targetUserRef, userUpdates, { merge: true });
    }
    // 4. Öğrencinin bu kuruma ait aktif student_provider_links kayıtlarını kapat
    let closedLinksCount = 0;
    for (const linkDoc of studentLinksSnap.docs) {
        batch.set(linkDoc.ref, {
            accessStatus: 'ended_by_provider',
            endedAt: now,
            endReason: reason,
            updatedAt: now,
        }, { merge: true });
        closedLinksCount += 1;
    }
    // 5. Eğitimcinin bu kuruma ait aktif student_provider_links kayıtlarını kapat ve öğrencilerin activeCoachId'sini sıfırla
    for (const linkDoc of providerLinksSnap.docs) {
        const lData = linkDoc.data() ?? {};
        batch.set(linkDoc.ref, {
            accessStatus: 'ended_by_provider',
            endedAt: now,
            endReason: reason,
            updatedAt: now,
        }, { merge: true });
        closedLinksCount += 1;
        if (typeof lData.studentId === 'string' &&
            lData.studentId.trim() &&
            lData.providerRole === 'coach') {
            const affectedStudentRef = firebase_admin_js_1.db
                .collection('users')
                .doc(lData.studentId.trim());
            batch.set(affectedStudentRef, {
                activeCoachId: null,
                activeCoachContext: null,
                activeCoachOrgId: null,
                updatedAt: now,
            }, { merge: true });
        }
    }
    // 6. provider_profiles.affiliatedOrgIds içinden orgId çıkar
    if (providerProfileSnap.exists) {
        batch.set(providerProfileRef, {
            affiliatedOrgIds: firebase_admin_js_1.FieldValue.arrayRemove(orgId),
            updatedAt: now,
        }, { merge: true });
    }
    // 7. Audit Log
    const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
    batch.set(auditRef, {
        id: auditRef.id,
        orgId,
        actorId: actorUid,
        actionType: 'REMOVE_ORG_MEMBER_SAFE',
        targetCollection: 'memberships',
        targetId: membershipId,
        changes: {
            before: {
                roleId: memData.roleId,
                status: memData.status,
                isDeleted: memData.isDeleted ?? false,
            },
            after: {
                status: 'suspended',
                isDeleted: true,
                closedLinksCount,
                reason,
            },
        },
        ipHash: null,
        userAgent: 'cloud-functions/removeOrgMemberSafe',
        createdAt: now,
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
    });
    await batch.commit();
    return {
        membershipId,
        targetUserId,
        closedLinksCount,
    };
});
const EXT_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function createExternalCoachingCodeCandidate() {
    let suffix = '';
    for (let i = 0; i < 6; i += 1) {
        const idx = Math.floor(Math.random() * EXT_CODE_ALPHABET.length);
        suffix += EXT_CODE_ALPHABET[idx];
    }
    return `KKOC-${suffix}`;
}
async function generateUniqueExternalCoachingCode(excludeOrgId) {
    for (let attempt = 0; attempt < 8; attempt += 1) {
        const candidate = createExternalCoachingCodeCandidate();
        const existing = await firebase_admin_js_1.db
            .collection('organizations')
            .where('externalCoachingCode', '==', candidate)
            .where('isDeleted', '==', false)
            .limit(1)
            .get();
        if (existing.empty || existing.docs[0].id === excludeOrgId) {
            return candidate;
        }
    }
    return `KKOC-${Date.now().toString(36).slice(-6).toUpperCase()}`;
}
/**
 * 5. generateOrUpdateOrgExternalCoachingCode (Faz 6.13)
 * Kurum yöneticisinin dış kurumsal koçluk kodunu (`KKOC-XXXXXX`), varsayılan koçunu,
 * dış koçluk satış iznini ve kapalı bahçe (`blockExternalCoachingCodes`) politikasını yönetir.
 */
exports.generateOrUpdateOrgExternalCoachingCode = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    const actorUid = requireAuthUid(request.auth);
    const raw = (request.data ?? {});
    const orgId = (0, link_guards_js_1.assertValidSegment)(raw.orgId, 'orgId');
    await assertInstitutionAdmin(firebase_admin_js_1.db, actorUid, request.auth?.token, orgId);
    const orgRef = firebase_admin_js_1.db.collection('organizations').doc(orgId);
    const orgSnap = await orgRef.get();
    if (!orgSnap.exists || orgSnap.data()?.isDeleted === true) {
        throw new https_1.HttpsError('not-found', 'Kurum kaydı bulunamadı.');
    }
    const orgData = orgSnap.data() ?? {};
    const defaultCoachId = raw.externalCoachingDefaultCoachId === undefined
        ? (typeof orgData.externalCoachingDefaultCoachId === 'string'
            ? orgData.externalCoachingDefaultCoachId
            : null)
        : typeof raw.externalCoachingDefaultCoachId === 'string' &&
            raw.externalCoachingDefaultCoachId.trim()
            ? raw.externalCoachingDefaultCoachId.trim()
            : null;
    if (defaultCoachId) {
        const coachMemSnap = await firebase_admin_js_1.db
            .collection('memberships')
            .doc(`${orgId}_${defaultCoachId}`)
            .get();
        const cMem = coachMemSnap.exists ? (coachMemSnap.data() ?? {}) : null;
        const roleId = String(cMem?.roleId ?? '');
        const secondary = Array.isArray(cMem?.secondaryRoleIds)
            ? cMem.secondaryRoleIds
            : [];
        const isValidCoach = cMem &&
            cMem.isDeleted !== true &&
            cMem.status === 'active' &&
            (roleId === 'coach' ||
                roleId === 'counselor' ||
                roleId === 'institution_admin' ||
                secondary.includes('coach') ||
                secondary.includes('counselor'));
        if (!isValidCoach) {
            throw new https_1.HttpsError('failed-precondition', 'Varsayılan dış koçluk koçu bu kurumda aktif bir koç/rehber personel olmalıdır.');
        }
    }
    const allowExternalCoachingSales = typeof raw.allowExternalCoachingSales === 'boolean'
        ? raw.allowExternalCoachingSales
        : orgData.allowExternalCoachingSales !== false;
    const existingCode = typeof orgData.externalCoachingCode === 'string' &&
        orgData.externalCoachingCode.trim()
        ? orgData.externalCoachingCode.trim()
        : null;
    const shouldGenerateCode = raw.regenerateCode === true ||
        (!existingCode && allowExternalCoachingSales);
    const nextCode = shouldGenerateCode
        ? await generateUniqueExternalCoachingCode(orgId)
        : existingCode;
    const currentUiPolicy = orgData.uiPolicy && typeof orgData.uiPolicy === 'object'
        ? orgData.uiPolicy
        : {};
    const nextBlockExternal = typeof raw.blockExternalCoachingCodes === 'boolean'
        ? raw.blockExternalCoachingCodes
        : currentUiPolicy.blockExternalCoachingCodes === true;
    const now = firebase_admin_js_1.Timestamp.now();
    const batch = firebase_admin_js_1.db.batch();
    batch.set(orgRef, {
        externalCoachingCode: nextCode,
        allowExternalCoachingSales,
        externalCoachingDefaultCoachId: defaultCoachId,
        uiPolicy: {
            ...currentUiPolicy,
            blockExternalCoachingCodes: nextBlockExternal,
        },
        updatedAt: now,
    }, { merge: true });
    const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
    batch.set(auditRef, {
        id: auditRef.id,
        orgId,
        performedBy: actorUid,
        actionType: 'UPDATE_ORG_EXTERNAL_COACHING_CODE',
        targetCollection: 'organizations',
        targetDocId: orgId,
        changesDiff: {
            externalCoachingCode: { before: existingCode, after: nextCode },
            allowExternalCoachingSales,
            externalCoachingDefaultCoachId: defaultCoachId,
            blockExternalCoachingCodes: nextBlockExternal,
        },
        createdAt: now,
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
    });
    await batch.commit();
    return {
        orgId,
        externalCoachingCode: nextCode,
        allowExternalCoachingSales,
        externalCoachingDefaultCoachId: defaultCoachId,
        blockExternalCoachingCodes: nextBlockExternal,
    };
});
//# sourceMappingURL=institution-ops.functions.js.map