"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getLibrarySeatAvailability = exports.updateLibraryReservationStatus = exports.cancelLibraryDeskReservation = exports.createLibraryDeskReservation = void 0;
exports.assertLibraryStaff = assertLibraryStaff;
// FILE: functions/src/library/library-reservations.functions.ts
const node_crypto_1 = require("node:crypto");
const https_1 = require("firebase-functions/v2/https");
const staff_permissions_js_1 = require("../auth/staff-permissions.js");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const FUNCTION_OPTIONS = {
    region: 'europe-west1',
    cors: true,
};
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ACTIVE_RESERVATION_STATUSES = ['confirmed', 'checked_in'];
function requireAuthUid(auth) {
    const uid = auth?.uid?.trim();
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Bu işlem için oturum açmanız gerekir.');
    }
    return uid;
}
function isHqOrSuperAdmin(claims) {
    return (0, staff_permissions_js_1.isHqAdminClaims)(claims);
}
function getTodayIsoInIstanbul() {
    const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Istanbul',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    });
    return formatter.format(new Date());
}
function getCurrentTimeHHMMInIstanbul() {
    const formatter = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/Istanbul',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    });
    return formatter.format(new Date());
}
function timeToMinutes(hhmm) {
    const match = TIME_HHMM_RE.exec(hhmm.trim());
    if (!match)
        return -1;
    return Number(match[1]) * 60 + Number(match[2]);
}
function rangesOverlap(aStart, aEnd, bStart, bEnd) {
    const s1 = timeToMinutes(aStart);
    const e1 = timeToMinutes(aEnd);
    const s2 = timeToMinutes(bStart);
    const e2 = timeToMinutes(bEnd);
    if (s1 < 0 || e1 <= s1 || s2 < 0 || e2 <= s2)
        return false;
    return s1 < e2 && s2 < e1;
}
function generateCheckInCode() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = (0, node_crypto_1.randomBytes)(8);
    let partA = '';
    let partB = '';
    for (let i = 0; i < 4; i += 1) {
        partA += alphabet[bytes[i] % alphabet.length];
        partB += alphabet[bytes[i + 4] % alphabet.length];
    }
    return `RES-${partA}-${partB}`;
}
function parseShiftRangeFromService(serviceData) {
    const variations = Array.isArray(serviceData.pricingVariations)
        ? serviceData.pricingVariations
        : [];
    for (const variation of variations) {
        const label = typeof variation?.label === 'string' ? variation.label : '';
        const match = label.match(/(\d{2}:\d{2})\s*[-–]\s*(\d{2}:\d{2})/);
        if (match) {
            const startTime = match[1];
            const endTime = match[2];
            if (timeToMinutes(startTime) >= 0 && timeToMinutes(endTime) > timeToMinutes(startTime)) {
                const price = typeof variation.price === 'number' && Number.isFinite(variation.price)
                    ? Math.max(0, variation.price)
                    : typeof serviceData.basePrice === 'number' &&
                        Number.isFinite(serviceData.basePrice)
                        ? Math.max(0, serviceData.basePrice)
                        : 0;
                return { startTime, endTime, price };
            }
        }
    }
    return null;
}
/**
 * Ortak Yetki & Kiracı Yardımcısı:
 * `isSuperAdmin || isHqAdmin` ise geçer; değilse `memberships/{orgId}_{actorUid}`
 * kaydının aktif + silinmemiş + allowedRoles içinde olduğunu ve kurumun aktif kütüphane olduğunu doğrular.
 */
async function assertLibraryStaff(firestoreDb, actorUid, actorClaims, orgId, allowedRoles = ['library_admin']) {
    const cleanOrgId = (0, link_guards_js_1.assertValidSegment)(orgId, 'orgId');
    const claims = actorClaims ?? {};
    const orgRef = firestoreDb.collection('organizations').doc(cleanOrgId);
    const membershipRef = firestoreDb
        .collection('memberships')
        .doc(`${cleanOrgId}_${actorUid}`);
    const [orgSnap, membershipSnap] = await Promise.all([
        orgRef.get(),
        membershipRef.get(),
    ]);
    if (!orgSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Kütüphane kaydı bulunamadı.');
    }
    const orgData = orgSnap.data() ?? {};
    if (orgData.isDeleted === true) {
        throw new https_1.HttpsError('not-found', 'Kütüphane kaydı silinmiş.');
    }
    if (orgData.orgType !== 'library') {
        throw new https_1.HttpsError('failed-precondition', 'Seçili kurum bir kütüphane / çalışma salonu değil.');
    }
    if (orgData.status !== 'active' && orgData.status !== 'trial') {
        throw new https_1.HttpsError('failed-precondition', 'ORG_SUSPENDED: Kütüphane hesabı şu anda aktif değil.');
    }
    if (isHqOrSuperAdmin(claims)) {
        return { orgId: cleanOrgId, orgData, isAdminBypass: true };
    }
    const actorAdmin = await (0, staff_permissions_js_1.isHqOrSuperAdminActor)(firestoreDb, actorUid, claims);
    if (actorAdmin.isSuperAdmin || actorAdmin.isHqAdmin) {
        return { orgId: cleanOrgId, orgData, isAdminBypass: true };
    }
    if (!membershipSnap.exists) {
        throw new https_1.HttpsError('permission-denied', 'Bu kütüphane üzerinde yetkili üyeliğiniz bulunmuyor.');
    }
    const mem = membershipSnap.data() ?? {};
    const primaryRole = typeof mem.roleId === 'string' ? mem.roleId : '';
    const secondaryRoles = Array.isArray(mem.secondaryRoleIds)
        ? mem.secondaryRoleIds.filter((r) => typeof r === 'string')
        : [];
    const hasAllowedRole = allowedRoles.includes(primaryRole) ||
        secondaryRoles.some((r) => allowedRoles.includes(r));
    if (mem.isDeleted === true || mem.status !== 'active' || !hasAllowedRole) {
        throw new https_1.HttpsError('permission-denied', 'Bu işlem için aktif Kütüphane Yöneticisi veya Danışma yetkisi gereklidir.');
    }
    return { orgId: cleanOrgId, orgData, isAdminBypass: false };
}
/**
 * Atomik Masa Rezervasyonu (Zero-Double-Booking Transaction Lock):
 * - Masa kilidi (`DESK_ALREADY_RESERVED`)
 * - Öğrenci eşzamanlı seans çakışma kilidi (`STUDENT_RESERVATION_CONFLICT`)
 * - Kapalı gün (`LIBRARY_DATE_BLOCKED`) & bakımdaki masa kontrolü
 * - Ücret/üyelik kontrolü (ücretsiz, üyeliğe dahil veya `pay_at_venue` — sıfır çevrimiçi tahsilat)
 * - Turnike uyumlu `RES-XXXX-XXXX` qrToken üretimi + audit_logs + TTL notification
 */
exports.createLibraryDeskReservation = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    const actorUid = requireAuthUid(request.auth);
    const claims = (request.auth?.token ?? {});
    const raw = (request.data ?? {});
    const orgId = (0, link_guards_js_1.assertValidSegment)(raw.orgId, 'orgId');
    const deskId = (0, link_guards_js_1.assertValidSegment)(raw.deskId, 'deskId');
    const reservationDate = typeof raw.reservationDate === 'string' ? raw.reservationDate.trim() : '';
    if (!ISO_DATE_RE.test(reservationDate)) {
        throw new https_1.HttpsError('invalid-argument', 'Geçerli bir rezervasyon tarihi (YYYY-AA-GG) seçiniz.');
    }
    const todayIso = getTodayIsoInIstanbul();
    if (reservationDate < todayIso) {
        throw new https_1.HttpsError('failed-precondition', 'Geçmiş bir tarih için masa rezervasyonu oluşturulamaz.');
    }
    const requestedStudentId = typeof raw.studentId === 'string' && raw.studentId.trim()
        ? (0, link_guards_js_1.assertValidSegment)(raw.studentId, 'studentId')
        : actorUid;
    const isManualStaffBooking = requestedStudentId !== actorUid;
    if (isManualStaffBooking) {
        await assertLibraryStaff(firebase_admin_js_1.db, actorUid, claims, orgId, ['library_admin']);
    }
    const shiftId = typeof raw.shiftId === 'string' && raw.shiftId.trim()
        ? (0, link_guards_js_1.assertValidSegment)(raw.shiftId, 'shiftId')
        : null;
    const orgRef = firebase_admin_js_1.db.collection('organizations').doc(orgId);
    const seatRef = firebase_admin_js_1.db.collection('library_seats').doc(deskId);
    const scheduleRef = firebase_admin_js_1.db
        .collection('provider_schedules')
        .doc(`${orgId}_library`);
    const membershipRef = firebase_admin_js_1.db
        .collection('memberships')
        .doc(`${orgId}_${requestedStudentId}`);
    const studentRef = firebase_admin_js_1.db.collection('users').doc(requestedStudentId);
    return firebase_admin_js_1.db.runTransaction(async (tx) => {
        const [orgSnap, seatSnap, scheduleSnap, membershipSnap, studentSnap] = await Promise.all([
            tx.get(orgRef),
            tx.get(seatRef),
            tx.get(scheduleRef),
            tx.get(membershipRef),
            tx.get(studentRef),
        ]);
        if (!orgSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Kütüphane kaydı bulunamadı.');
        }
        const orgData = orgSnap.data() ?? {};
        if (orgData.isDeleted === true ||
            orgData.orgType !== 'library' ||
            (orgData.status !== 'active' && orgData.status !== 'trial')) {
            throw new https_1.HttpsError('failed-precondition', 'Bu kütüphane şu anda rezervasyon kabul etmiyor.');
        }
        if (studentSnap.exists) {
            const sData = studentSnap.data() ?? {};
            if (sData.isDeleted === true || sData.status === 'suspended') {
                throw new https_1.HttpsError('failed-precondition', 'Rezervasyon için öğrenci hesabının aktif olması gerekir.');
            }
        }
        if (scheduleSnap.exists) {
            const schedData = scheduleSnap.data() ?? {};
            const blockedDates = Array.isArray(schedData.blockedDates)
                ? schedData.blockedDates
                : [];
            if (blockedDates.includes(reservationDate)) {
                throw new https_1.HttpsError('failed-precondition', 'LIBRARY_DATE_BLOCKED: Seçilen tarih kütüphanenin kapalı günleri arasındadır.');
            }
        }
        if (!seatSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Seçilen masa kaydı bulunamadı.');
        }
        const seatData = seatSnap.data() ?? {};
        if (seatData.orgId !== orgId) {
            throw new https_1.HttpsError('permission-denied', 'Seçilen masa bu kütüphaneye ait değil.');
        }
        if (seatData.isActive !== true ||
            seatData.currentStatus === 'maintenance') {
            throw new https_1.HttpsError('failed-precondition', 'Seçilen masa şu anda bakımda veya kullanım dışıdır.');
        }
        let startTime = typeof raw.startTime === 'string' ? raw.startTime.trim() : '';
        let endTime = typeof raw.endTime === 'string' ? raw.endTime.trim() : '';
        let shiftPrice = 0;
        let shiftLabel = '';
        if (shiftId) {
            const shiftRef = firebase_admin_js_1.db.collection('services').doc(shiftId);
            const shiftSnap = await tx.get(shiftRef);
            if (!shiftSnap.exists) {
                throw new https_1.HttpsError('not-found', 'Seçilen seans şablonu bulunamadı.');
            }
            const shiftData = shiftSnap.data() ?? {};
            if (shiftData.orgId !== orgId ||
                shiftData.serviceType !== 'library_shift' ||
                shiftData.isActive !== true) {
                throw new https_1.HttpsError('failed-precondition', 'Seçilen seans şu anda aktif değil.');
            }
            const parsed = parseShiftRangeFromService(shiftData);
            if (!parsed) {
                throw new https_1.HttpsError('failed-precondition', 'Seans saat aralığı geçersiz biçimde tanımlanmış.');
            }
            startTime = parsed.startTime;
            endTime = parsed.endTime;
            shiftPrice = parsed.price;
            shiftLabel =
                typeof shiftData.title === 'string' ? shiftData.title.trim() : '';
        }
        else {
            if (!TIME_HHMM_RE.test(startTime) ||
                !TIME_HHMM_RE.test(endTime) ||
                timeToMinutes(endTime) <= timeToMinutes(startTime)) {
                throw new https_1.HttpsError('invalid-argument', 'Geçerli bir seans seçin veya başlangıç/bitiş saatini (SS:dd) girin.');
            }
            const hours = (timeToMinutes(endTime) - timeToMinutes(startTime)) / 60;
            const hourlyPrice = typeof seatData.hourlyPrice === 'number' ? Math.max(0, seatData.hourlyPrice) : 0;
            const dailyPrice = typeof seatData.dailyPrice === 'number' ? Math.max(0, seatData.dailyPrice) : 0;
            shiftPrice =
                hours >= 8 && dailyPrice > 0
                    ? dailyPrice
                    : Math.round(hourlyPrice * hours * 100) / 100;
        }
        // Aynı gün için seans bitiş saati geçmişse engelle
        if (reservationDate === todayIso) {
            const nowHHMM = getCurrentTimeHHMMInIstanbul();
            if (timeToMinutes(endTime) <= timeToMinutes(nowHHMM)) {
                throw new https_1.HttpsError('failed-precondition', 'Seçilen seansın süresi bugün için dolmuştur.');
            }
        }
        // 1) Transactional Masa Çakışma Sorgusu (DESK_ALREADY_RESERVED)
        const deskReservationsQuery = firebase_admin_js_1.db
            .collection('library_reservations')
            .where('orgId', '==', orgId)
            .where('seatId', '==', deskId)
            .where('reservationDate', '==', reservationDate)
            .where('status', 'in', [...ACTIVE_RESERVATION_STATUSES]);
        // 2) Transactional Öğrenci Çakışma Sorgusu (STUDENT_RESERVATION_CONFLICT)
        const studentReservationsQuery = firebase_admin_js_1.db
            .collection('library_reservations')
            .where('studentId', '==', requestedStudentId)
            .where('reservationDate', '==', reservationDate)
            .where('status', 'in', [...ACTIVE_RESERVATION_STATUSES]);
        const [deskResSnap, studentResSnap] = await Promise.all([
            tx.get(deskReservationsQuery),
            tx.get(studentReservationsQuery),
        ]);
        for (const docSnap of deskResSnap.docs) {
            const d = docSnap.data();
            const exStart = typeof d.startTime === 'string' ? d.startTime : '';
            const exEnd = typeof d.endTime === 'string' ? d.endTime : '';
            if (rangesOverlap(startTime, endTime, exStart, exEnd)) {
                throw new https_1.HttpsError('already-exists', 'DESK_ALREADY_RESERVED: Bu masa seçilen tarih ve seans aralığında az önce başka bir öğrenci tarafından rezerve edildi.');
            }
        }
        for (const docSnap of studentResSnap.docs) {
            const d = docSnap.data();
            const exStart = typeof d.startTime === 'string' ? d.startTime : '';
            const exEnd = typeof d.endTime === 'string' ? d.endTime : '';
            if (rangesOverlap(startTime, endTime, exStart, exEnd)) {
                throw new https_1.HttpsError('failed-precondition', 'STUDENT_RESERVATION_CONFLICT: Seçilen tarih ve saat aralığında zaten aktif bir masa rezervasyonunuz bulunuyor.');
            }
        }
        // Üyelik & Ödeme Kancası
        const hasActiveLibraryMembership = membershipSnap.exists &&
            membershipSnap.data()?.isDeleted !== true &&
            membershipSnap.data()?.status === 'active';
        const seatBasePrice = shiftPrice > 0
            ? shiftPrice
            : typeof seatData.hourlyPrice === 'number' && seatData.hourlyPrice > 0
                ? Math.round(seatData.hourlyPrice *
                    ((timeToMinutes(endTime) - timeToMinutes(startTime)) / 60) *
                    100) / 100
                : 0;
        let totalAmount = seatBasePrice;
        let paymentStatus = 'free';
        if (hasActiveLibraryMembership && !isManualStaffBooking) {
            totalAmount = 0;
            paymentStatus = 'included_in_membership';
        }
        else if (totalAmount > 0) {
            // FocusON Akademi Dijital Vitrin modeli: kütüphane masa ücretleri doğrudan kütüphane girişinde ödenir.
            paymentStatus = 'pay_at_venue';
        }
        const now = firebase_admin_js_1.Timestamp.now();
        const checkInCode = generateCheckInCode();
        const reservationRef = firebase_admin_js_1.db.collection('library_reservations').doc();
        const seatCode = typeof seatData.seatCode === 'string' ? seatData.seatCode : deskId;
        const orgName = typeof orgData.name === 'string' ? orgData.name : 'Kütüphane';
        tx.set(reservationRef, {
            id: reservationRef.id,
            orgId,
            seatId: deskId,
            studentId: requestedStudentId,
            reservationDate,
            startTime,
            endTime,
            qrToken: checkInCode,
            status: 'confirmed',
            paymentStatus,
            totalAmount,
            createdAt: now,
            updatedAt: now,
        });
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        tx.set(auditRef, {
            id: auditRef.id,
            orgId,
            performedBy: actorUid,
            actionType: 'create',
            targetCollection: 'library_reservations',
            targetDocId: reservationRef.id,
            changesDiff: {
                seatId: { from: null, to: deskId },
                seatCode: { from: null, to: seatCode },
                reservationDate: { from: null, to: reservationDate },
                timeRange: { from: null, to: `${startTime}-${endTime}` },
                paymentStatus: { from: null, to: paymentStatus },
            },
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
            createdAt: now,
        });
        const notifRef = firebase_admin_js_1.db.collection('notifications').doc();
        tx.set(notifRef, {
            id: notifRef.id,
            userId: requestedStudentId,
            orgId,
            notifType: 'library_reservation_confirmed',
            title: `${orgName} — Masa Rezervasyonunuz Onaylandı`,
            message: `${reservationDate} (${startTime}–${endTime}${shiftLabel ? ` · ${shiftLabel}` : ''}) için ${seatCode} masası ayrıldı. Giriş Kodunuz: ${checkInCode}`,
            actionLink: '/ogrenci/masa-rezervasyonu',
            isRead: false,
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(30),
            createdAt: now,
        });
        return {
            reservationId: reservationRef.id,
            checkInCode,
            status: 'confirmed',
            paymentStatus,
            totalAmount,
            startTime,
            endTime,
        };
    });
});
/**
 * Rezervasyon İptali:
 * - Yalnızca rezervasyon sahibi öğrenci veya ilgili kütüphanenin `library_admin` yetkilisi iptal edebilir.
 * - Yalnızca `status === 'confirmed'` iken iptal edilebilir.
 * - Öğrenci iptalinde seans başlangıç saati geçmişse iptale izin verilmez.
 */
exports.cancelLibraryDeskReservation = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    const actorUid = requireAuthUid(request.auth);
    const claims = (request.auth?.token ?? {});
    const raw = (request.data ?? {});
    const reservationId = (0, link_guards_js_1.assertValidSegment)(raw.reservationId, 'reservationId');
    const reason = typeof raw.reason === 'string' ? raw.reason.trim().slice(0, 240) : '';
    const resRef = firebase_admin_js_1.db.collection('library_reservations').doc(reservationId);
    const preSnap = await resRef.get();
    if (!preSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Rezervasyon kaydı bulunamadı.');
    }
    const preData = preSnap.data() ?? {};
    const orgId = typeof preData.orgId === 'string' ? preData.orgId : '';
    const studentId = typeof preData.studentId === 'string' ? preData.studentId : '';
    const isStudentOwner = studentId === actorUid;
    let isStaff = false;
    if (!isStudentOwner) {
        await assertLibraryStaff(firebase_admin_js_1.db, actorUid, claims, orgId, ['library_admin']);
        isStaff = true;
    }
    return firebase_admin_js_1.db.runTransaction(async (tx) => {
        const snap = await tx.get(resRef);
        if (!snap.exists) {
            throw new https_1.HttpsError('not-found', 'Rezervasyon kaydı bulunamadı.');
        }
        const data = snap.data() ?? {};
        const currentStatus = typeof data.status === 'string' ? data.status : '';
        if (currentStatus !== 'confirmed') {
            throw new https_1.HttpsError('failed-precondition', 'Yalnızca onaylı (giriş yapılmamış) rezervasyonlar iptal edilebilir.');
        }
        if (isStudentOwner && !isStaff) {
            const resDate = typeof data.reservationDate === 'string' ? data.reservationDate : '';
            const resStart = typeof data.startTime === 'string' ? data.startTime : '';
            const todayIso = getTodayIsoInIstanbul();
            const nowHHMM = getCurrentTimeHHMMInIstanbul();
            if (resDate < todayIso ||
                (resDate === todayIso &&
                    timeToMinutes(resStart) <= timeToMinutes(nowHHMM))) {
                throw new https_1.HttpsError('failed-precondition', 'RESERVATION_CANCEL_WINDOW_PASSED: Seans başlangıç saati geçtiği için rezervasyonu öğrenci olarak iptal edemezsiniz.');
            }
        }
        const now = firebase_admin_js_1.Timestamp.now();
        tx.update(resRef, {
            status: 'cancelled',
            updatedAt: now,
        });
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        tx.set(auditRef, {
            id: auditRef.id,
            orgId,
            performedBy: actorUid,
            actionType: 'update',
            targetCollection: 'library_reservations',
            targetDocId: reservationId,
            changesDiff: {
                status: { from: currentStatus, to: 'cancelled' },
                cancelledBy: { from: null, to: actorUid },
                reason: { from: null, to: reason || null },
            },
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
            createdAt: now,
        });
        if (isStaff && studentId && studentId !== actorUid) {
            const notifRef = firebase_admin_js_1.db.collection('notifications').doc();
            tx.set(notifRef, {
                id: notifRef.id,
                userId: studentId,
                orgId,
                notifType: 'library_reservation_cancelled',
                title: 'Masa Rezervasyonunuz İptal Edildi',
                message: `${String(data.reservationDate ?? '')} (${String(data.startTime ?? '')}–${String(data.endTime ?? '')}) tarihli masa rezervasyonunuz kütüphane yönetimi tarafından iptal edildi.${reason ? ` Neden: ${reason}` : ''}`,
                actionLink: '/ogrenci/masa-rezervasyonu',
                isRead: false,
                expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(30),
                createdAt: now,
            });
        }
        return {
            reservationId,
            status: 'cancelled',
        };
    });
});
/**
 * Rezervasyon Operasyonel Durum Geçişi:
 * - Yetki: `library_admin` veya Faz 5.4 uyumlu `turnstile_desk` (+ HQ/SuperAdmin)
 * - Durum makinesi: `confirmed -> checked_in | no_show`, `checked_in -> completed`
 * - Masa dokümanındaki canlı `currentStatus` (`occupied` / `available`) atomik olarak güncellenir.
 */
exports.updateLibraryReservationStatus = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    const actorUid = requireAuthUid(request.auth);
    const claims = (request.auth?.token ?? {});
    const raw = (request.data ?? {});
    const reservationId = (0, link_guards_js_1.assertValidSegment)(raw.reservationId, 'reservationId');
    const nextStatus = typeof raw.nextStatus === 'string' ? raw.nextStatus.trim() : '';
    const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 240) : '';
    if (nextStatus !== 'checked_in' &&
        nextStatus !== 'completed' &&
        nextStatus !== 'no_show') {
        throw new https_1.HttpsError('invalid-argument', 'Geçersiz rezervasyon hedef durumu.');
    }
    const resRef = firebase_admin_js_1.db.collection('library_reservations').doc(reservationId);
    const preSnap = await resRef.get();
    if (!preSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Rezervasyon kaydı bulunamadı.');
    }
    const preData = preSnap.data() ?? {};
    const orgId = typeof preData.orgId === 'string' ? preData.orgId : '';
    await assertLibraryStaff(firebase_admin_js_1.db, actorUid, claims, orgId, [
        'library_admin',
        'turnstile_desk',
    ]);
    return firebase_admin_js_1.db.runTransaction(async (tx) => {
        const snap = await tx.get(resRef);
        if (!snap.exists) {
            throw new https_1.HttpsError('not-found', 'Rezervasyon kaydı bulunamadı.');
        }
        const data = snap.data() ?? {};
        const currentStatus = typeof data.status === 'string' ? data.status : '';
        const seatId = typeof data.seatId === 'string' ? data.seatId : '';
        const studentId = typeof data.studentId === 'string' ? data.studentId : '';
        const validTransition = (currentStatus === 'confirmed' &&
            (nextStatus === 'checked_in' || nextStatus === 'no_show')) ||
            (currentStatus === 'checked_in' && nextStatus === 'completed');
        if (!validTransition) {
            throw new https_1.HttpsError('failed-precondition', `Geçersiz durum geçişi: "${currentStatus}" durumundan "${nextStatus}" durumuna geçilemez.`);
        }
        const seatRef = seatId ? firebase_admin_js_1.db.collection('library_seats').doc(seatId) : null;
        const seatSnap = seatRef ? await tx.get(seatRef) : null;
        const now = firebase_admin_js_1.Timestamp.now();
        tx.update(resRef, {
            status: nextStatus,
            updatedAt: now,
        });
        if (seatRef && seatSnap?.exists) {
            const seatData = seatSnap.data() ?? {};
            if (seatData.currentStatus !== 'maintenance') {
                const nextSeatStatus = nextStatus === 'checked_in' ? 'occupied' : 'available';
                tx.update(seatRef, {
                    currentStatus: nextSeatStatus,
                    updatedAt: now,
                });
            }
        }
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        tx.set(auditRef, {
            id: auditRef.id,
            orgId,
            performedBy: actorUid,
            actionType: 'update',
            targetCollection: 'library_reservations',
            targetDocId: reservationId,
            changesDiff: {
                status: { from: currentStatus, to: nextStatus },
                note: { from: null, to: note || null },
            },
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
            createdAt: now,
        });
        if (studentId) {
            const titleMap = {
                checked_in: 'Kütüphane Girişiniz Onaylandı',
                completed: 'Kütüphane Seansınız Tamamlandı',
                no_show: 'Masa Rezervasyonu Kullanılmadı (No-Show)',
            };
            const msgMap = {
                checked_in: `${String(data.reservationDate ?? '')} (${String(data.startTime ?? '')}–${String(data.endTime ?? '')}) seansı için girişiniz kaydedildi. İyi çalışmalar!`,
                completed: `${String(data.reservationDate ?? '')} tarihli çalışma seansınız başarıyla sonlandırıldı.`,
                no_show: `${String(data.reservationDate ?? '')} (${String(data.startTime ?? '')}–${String(data.endTime ?? '')}) tarihli rezervasyonunuza katılım olmadığı için kayıt no-show olarak işaretlendi.`,
            };
            const notifRef = firebase_admin_js_1.db.collection('notifications').doc();
            tx.set(notifRef, {
                id: notifRef.id,
                userId: studentId,
                orgId,
                notifType: `library_reservation_${nextStatus}`,
                title: titleMap[nextStatus],
                message: msgMap[nextStatus],
                actionLink: '/ogrenci/masa-rezervasyonu',
                isRead: false,
                expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(30),
                createdAt: now,
            });
        }
        return {
            reservationId,
            previousStatus: currentStatus,
            status: nextStatus,
        };
    });
});
/**
 * PII & QR Token İzole Doluluk Okuyucusu:
 * Öğrenci haritası yalnızca `{ seatId, startTime, endTime, status, isMine }` görür;
 * başka öğrencilerin `studentId` veya `qrToken` verileri ASLA istemciye gönderilmez.
 */
exports.getLibrarySeatAvailability = (0, https_1.onCall)(FUNCTION_OPTIONS, async (request) => {
    const actorUid = requireAuthUid(request.auth);
    const raw = (request.data ?? {});
    const orgId = (0, link_guards_js_1.assertValidSegment)(raw.orgId, 'orgId');
    const reservationDate = typeof raw.reservationDate === 'string' ? raw.reservationDate.trim() : '';
    if (!ISO_DATE_RE.test(reservationDate)) {
        throw new https_1.HttpsError('invalid-argument', 'Geçerli bir tarih (YYYY-AA-GG) giriniz.');
    }
    const [scheduleSnap, resSnap] = await Promise.all([
        firebase_admin_js_1.db.collection('provider_schedules').doc(`${orgId}_library`).get(),
        firebase_admin_js_1.db
            .collection('library_reservations')
            .where('orgId', '==', orgId)
            .where('reservationDate', '==', reservationDate)
            .where('status', 'in', [...ACTIVE_RESERVATION_STATUSES])
            .limit(300)
            .get(),
    ]);
    const blockedDates = scheduleSnap.exists
        ? Array.isArray(scheduleSnap.data()?.blockedDates)
            ? scheduleSnap.data()?.blockedDates
            : []
        : [];
    const slots = resSnap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
            seatId: typeof d.seatId === 'string' ? d.seatId : '',
            startTime: typeof d.startTime === 'string' ? d.startTime : '',
            endTime: typeof d.endTime === 'string' ? d.endTime : '',
            status: typeof d.status === 'string' ? d.status : 'confirmed',
            isMine: d.studentId === actorUid,
        };
    });
    return {
        orgId,
        reservationDate,
        isDateBlocked: blockedDates.includes(reservationDate),
        slots,
    };
});
//# sourceMappingURL=library-reservations.functions.js.map