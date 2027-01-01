"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.cancelStudentAppointment = exports.rescheduleStudentAppointment = exports.bookStudentAppointment = exports.getDynamicProviderSlotsForStudent = exports.syncStudentPastAppointments = void 0;
const https_1 = require("firebase-functions/v2/https");
const staff_permissions_js_1 = require("../auth/staff-permissions.js");
const pricing_engine_js_1 = require("../billing/pricing-engine.js");
const dispatch_service_js_1 = require("../comms/dispatch.service.js");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const REGION = 'europe-west1';
const ISTANBUL_OFFSET_MS = 3 * 60 * 60 * 1000;
const DEFAULT_CHANGE_WINDOW_HOURS = 24;
const DEFAULT_DURATION_MINUTES = 45;
const DEFAULT_BUFFER_MINUTES = 15;
const MIN_LEAD_MINUTES = 15;
const ISO_DATE_RE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME_HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const BLOCKED_WINDOW_RE = /^(\d{4}-\d{2}-\d{2})\s+([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/;
const WEEKDAY_KEYS = [
    'sunday',
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
    'saturday',
];
function parseMinutes(hhmm) {
    const m = TIME_HHMM_RE.exec(hhmm.trim());
    if (!m)
        return -1;
    return Number(m[1]) * 60 + Number(m[2]);
}
function formatMinutes(totalMin) {
    const safe = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMin)));
    const hh = String(Math.floor(safe / 60)).padStart(2, '0');
    const mm = String(safe % 60).padStart(2, '0');
    return `${hh}:${mm}`;
}
function buildIstanbulMs(isoDate, timeHHMM) {
    const dm = ISO_DATE_RE.exec(isoDate.trim());
    const mins = parseMinutes(timeHHMM);
    if (!dm || mins < 0)
        return Number.NaN;
    const year = Number(dm[1]);
    const month = Number(dm[2]);
    const day = Number(dm[3]);
    return (Date.UTC(year, month - 1, day, Math.floor(mins / 60), mins % 60, 0, 0) -
        ISTANBUL_OFFSET_MS);
}
function formatIstanbulParts(epochMs) {
    const shifted = new Date(epochMs + ISTANBUL_OFFSET_MS);
    const y = shifted.getUTCFullYear();
    const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
    const d = String(shifted.getUTCDate()).padStart(2, '0');
    const hh = String(shifted.getUTCHours()).padStart(2, '0');
    const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
    return { isoDate: `${y}-${m}-${d}`, timeHHMM: `${hh}:${mm}` };
}
function getWeekdayKey(isoDate) {
    const dm = ISO_DATE_RE.exec(isoDate.trim());
    if (!dm)
        return null;
    const utc = new Date(Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3])));
    return WEEKDAY_KEYS[utc.getUTCDay()] ?? null;
}
function toSafeMillis(value) {
    if (typeof value === 'number' && Number.isFinite(value))
        return value;
    if (value &&
        typeof value === 'object' &&
        'toMillis' in value &&
        typeof value.toMillis === 'function') {
        const ms = value.toMillis();
        return Number.isFinite(ms) ? ms : null;
    }
    if (typeof value === 'string' && value.trim()) {
        const parsed = Date.parse(value);
        return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
}
function resolveDocStartsAtMs(data) {
    const ts = toSafeMillis(data.startsAt);
    if (ts !== null)
        return ts;
    const dateStr = typeof data.appointmentDate === 'string' ? data.appointmentDate : '';
    const startStr = typeof data.startTime === 'string' ? data.startTime : '';
    const built = buildIstanbulMs(dateStr, startStr);
    return Number.isFinite(built) ? built : 0;
}
function resolveDocEndsAtMs(data) {
    const ts = toSafeMillis(data.endsAt);
    if (ts !== null)
        return ts;
    const dateStr = typeof data.appointmentDate === 'string' ? data.appointmentDate : '';
    const endStr = typeof data.endTime === 'string' ? data.endTime : '';
    const built = buildIstanbulMs(dateStr, endStr);
    if (Number.isFinite(built))
        return built;
    const startMs = resolveDocStartsAtMs(data);
    const duration = typeof data.durationMinutes === 'number' && data.durationMinutes > 0
        ? data.durationMinutes
        : DEFAULT_DURATION_MINUTES;
    return startMs + duration * 60_000;
}
function intervalsOverlap(startA, endA, startB, endB, bufferMinutes = 0) {
    if (endA <= startA || endB <= startB)
        return false;
    const bufMs = Math.max(0, Math.round(bufferMinutes)) * 60_000;
    return startA < endB + bufMs && endA + bufMs > startB;
}
function isParentAppointmentData(data) {
    if (data.isParentMeeting === true)
        return true;
    if (data.bookedByRole === 'parent')
        return true;
    if (!data.bookedByRole &&
        typeof data.requesterId === 'string' &&
        typeof data.studentId === 'string' &&
        typeof data.providerId === 'string' &&
        data.requesterId !== data.studentId &&
        data.requesterId !== data.providerId) {
        return true;
    }
    return false;
}
function resolveDisplayName(data, fallback) {
    if (!data)
        return fallback;
    const full = [data.firstName, data.lastName]
        .filter((v) => typeof v === 'string' && v.trim().length > 0)
        .join(' ')
        .trim();
    if (full)
        return full;
    if (typeof data.displayName === 'string' && data.displayName.trim()) {
        return data.displayName.trim();
    }
    return fallback;
}
function normalizeProviderRole(raw) {
    if (raw === 'coach' || raw === 'private_tutor') {
        return raw;
    }
    throw new https_1.HttpsError('invalid-argument', 'Geçersiz eğitmen rolü. Yalnızca coach veya private_tutor seçilebilir.');
}
function normalizeDeliveryMode(raw) {
    if (raw === 'online' || raw === 'in_person') {
        return raw;
    }
    throw new https_1.HttpsError('invalid-argument', 'Görüşme şekli online veya in_person olmalıdır.');
}
function extractBlockedInfo(isoDate, schedules) {
    const windows = [];
    for (const sched of schedules) {
        const rawBlocked = Array.isArray(sched.blockedDates) ? sched.blockedDates : [];
        for (const entry of rawBlocked) {
            if (typeof entry === 'string') {
                const clean = entry.trim();
                if (clean === isoDate) {
                    return { fullDayBlocked: true, windows: [] };
                }
                const m = BLOCKED_WINDOW_RE.exec(clean);
                if (m && m[1] === isoDate) {
                    const sMin = Number(m[2]) * 60 + Number(m[3]);
                    const eMin = Number(m[4]) * 60 + Number(m[5]);
                    if (eMin > sMin)
                        windows.push({ startMin: sMin, endMin: eMin });
                }
            }
            else if (entry && typeof entry === 'object') {
                const obj = entry;
                if (typeof obj.date === 'string' && obj.date.trim() === isoDate) {
                    if (typeof obj.start !== 'string' || typeof obj.end !== 'string') {
                        return { fullDayBlocked: true, windows: [] };
                    }
                    const sMin = parseMinutes(obj.start);
                    const eMin = parseMinutes(obj.end);
                    if (sMin >= 0 && eMin > sMin) {
                        windows.push({ startMin: sMin, endMin: eMin });
                    }
                }
            }
        }
    }
    return { fullDayBlocked: false, windows };
}
function extractChangeWindowHours(schedules, orgId) {
    const preferred = schedules.find((s) => (orgId ? s.orgId === orgId : !s.orgId)) ?? schedules[0];
    if (preferred &&
        typeof preferred.changeWindowHours === 'number' &&
        Number.isFinite(preferred.changeWindowHours) &&
        preferred.changeWindowHours >= 0) {
        return Math.min(168, Math.round(preferred.changeWindowHours));
    }
    return DEFAULT_CHANGE_WINDOW_HOURS;
}
function extractWeeklyHoursForContext(schedules, orgId) {
    const target = schedules.find((s) => orgId ? s.contextType === 'organization' && s.orgId === orgId : !s.orgId) ?? schedules[0];
    if (!target || !target.weeklyHours || typeof target.weeklyHours !== 'object') {
        return {};
    }
    return target.weeklyHours;
}
/**
 * Ortak Zero-Trust Uygunluk Doğrulayıcı:
 * - Öğrencinin seçilen eğitmen + rol ile aktif/grace_period bağlantısı olduğunu doğrular.
 * - Koçluk randevusunda bireysel öğrenci için aktif abonelik şartını doğrular (kurum öğrencisi muaf).
 * - Özel ders hocası randevusu koçluk aboneliğinden bağımsız her zaman çalışır.
 * - Eğitmenin users ve provider_profiles kayıtlarının silinmemiş olduğunu doğrular.
 */
async function assertStudentProviderBookingEligible(params) {
    const cleanProviderId = params.providerId.trim();
    if (!cleanProviderId) {
        throw new https_1.HttpsError('invalid-argument', 'Eğitmen kimliği zorunludur.');
    }
    const [linksSnap, studentSnap, providerUserSnap, providerProfileSnap] = await Promise.all([
        firebase_admin_js_1.db
            .collection('student_provider_links')
            .where('studentId', '==', params.studentUid)
            .where('providerId', '==', cleanProviderId)
            .limit(10)
            .get(),
        firebase_admin_js_1.db.collection('users').doc(params.studentUid).get(),
        firebase_admin_js_1.db.collection('users').doc(cleanProviderId).get(),
        firebase_admin_js_1.db.collection('provider_profiles').doc(cleanProviderId).get(),
    ]);
    const studentData = studentSnap.data();
    if (!studentSnap.exists || !studentData || studentData.isDeleted === true) {
        throw new https_1.HttpsError('permission-denied', 'Öğrenci hesabı aktif değil.');
    }
    const providerUserData = providerUserSnap.data();
    if (!providerUserSnap.exists ||
        !providerUserData ||
        providerUserData.isDeleted === true) {
        throw new https_1.HttpsError('failed-precondition', 'Seçilen eğitmen hesabı şu anda aktif değil.');
    }
    const providerProfileData = providerProfileSnap.data();
    if (providerProfileSnap.exists && providerProfileData?.isDeleted === true) {
        throw new https_1.HttpsError('failed-precondition', 'Seçilen eğitmen profili arşivlendiği için randevu alınamıyor.');
    }
    const matchingLink = linksSnap.docs.find((d) => {
        const ld = d.data();
        return (ld.isDeleted !== true &&
            ld.providerRole === params.providerRole &&
            (ld.accessStatus === 'active' || ld.accessStatus === 'grace_period'));
    });
    if (!matchingLink) {
        throw new https_1.HttpsError('permission-denied', 'Bu eğitmen ile aktif bağlantınız bulunmadığı için randevu oluşturulamıyor.');
    }
    const linkData = matchingLink.data();
    const linkOrgId = typeof linkData.orgId === 'string' && linkData.orgId.trim()
        ? linkData.orgId.trim()
        : null;
    const studentCoachOrgId = typeof studentData.activeCoachOrgId === 'string' &&
        studentData.activeCoachOrgId.trim()
        ? studentData.activeCoachOrgId.trim()
        : null;
    // Koçluk randevusu: Bireysel koçluk öğrencisinde aktif abonelik/deneme şartı (kurumsal koçluk öğrencisi hariç)
    if (params.providerRole === 'coach' && !studentCoachOrgId && !linkOrgId) {
        const subActive = (0, pricing_engine_js_1.isSubscriptionActiveMillis)(studentData.subscriptionStatus, studentData.subscriptionEndDate);
        const linkGraceOrPaid = linkData.billingModel === 'org_quota' ||
            linkData.billingModel === 'org_seat_license' ||
            linkData.accessStatus === 'grace_period';
        if (!subActive && !linkGraceOrPaid) {
            throw new https_1.HttpsError('failed-precondition', 'SUBSCRIPTION_REQUIRED_FOR_COACHING: Koçluk görüşmesi planlayabilmek için aktif 28 günlük aboneliğiniz veya 7 günlük deneme süreniz bulunmalıdır.');
        }
    }
    const rawSchedulingMode = providerProfileData?.schedulingMode;
    const schedulingMode = rawSchedulingMode === 'slots' || rawSchedulingMode === 'slotted'
        ? 'slotted'
        : 'flexible';
    const snapshot = linkData.providerSnapshot;
    const providerName = snapshot?.fullName?.trim() ||
        resolveDisplayName(providerUserData, 'Eğitimci');
    const subjectName = typeof snapshot?.branchName === 'string' && snapshot.branchName.trim()
        ? snapshot.branchName.trim()
        : null;
    return {
        studentUid: params.studentUid,
        studentName: resolveDisplayName(studentData, 'Öğrenci'),
        providerId: cleanProviderId,
        providerRole: params.providerRole,
        providerName,
        linkId: matchingLink.id,
        orgId: linkOrgId,
        contextType: linkOrgId ? 'organization' : 'independent',
        schedulingMode,
        subjectName,
    };
}
async function resolveServiceForBooking(params) {
    const cleanId = params.serviceId?.trim() ?? '';
    if (cleanId && cleanId !== 'default_one_on_one' && cleanId !== 'default_coaching_session') {
        const svcSnap = await firebase_admin_js_1.db.collection('services').doc(cleanId).get();
        if (svcSnap.exists) {
            const s = svcSnap.data() ?? {};
            const assigned = Array.isArray(s.assignedProviderIds)
                ? s.assignedProviderIds
                : [];
            const belongsToProvider = s.ownerProviderId === params.providerId ||
                assigned.includes(params.providerId);
            if (s.isActive === true && belongsToProvider) {
                const duration = Math.max(15, Math.min(240, Math.round(Number(s.durationMinutes) || DEFAULT_DURATION_MINUTES)));
                const buffer = Math.max(0, Math.min(60, Math.round(Number(s.bufferMinutes) || 0)));
                const rawMode = s.deliveryMode;
                const deliveryMode = rawMode === 'online' || rawMode === 'in_person' || rawMode === 'hybrid'
                    ? rawMode
                    : s.isOnlineAvailable === false
                        ? 'in_person'
                        : 'hybrid';
                return {
                    serviceId: svcSnap.id,
                    title: typeof s.title === 'string' && s.title.trim()
                        ? s.title.trim()
                        : 'Birebir Görüşme',
                    durationMinutes: duration,
                    bufferMinutes: buffer,
                    deliveryMode,
                    isOnlineAvailable: deliveryMode !== 'in_person',
                    maxParticipants: Math.max(1, Math.round(Number(s.maxParticipants) || 1)),
                    requiresApproval: s.requiresApproval !== false,
                    roomId: typeof s.roomId === 'string' && s.roomId.trim() ? s.roomId.trim() : null,
                    roomName: typeof s.roomName === 'string' && s.roomName.trim()
                        ? s.roomName.trim()
                        : null,
                    subjectName: null,
                };
            }
        }
    }
    // Fallback: system_settings/appointments şablonu veya güvenli 45+15 varsayılanı
    const settingsSnap = await firebase_admin_js_1.db
        .collection('system_settings')
        .doc('appointments')
        .get()
        .catch(() => null);
    const cfg = settingsSnap?.exists ? settingsSnap.data() : null;
    const defaultDuration = Math.max(15, Math.min(240, Math.round(Number(cfg?.defaultDurationMinutes) || DEFAULT_DURATION_MINUTES)));
    const defaultBuffer = Math.max(0, Math.min(60, Math.round(Number(cfg?.defaultBufferMinutes) || DEFAULT_BUFFER_MINUTES)));
    return {
        serviceId: 'default_one_on_one',
        title: typeof cfg?.defaultServiceTitle === 'string' && cfg.defaultServiceTitle.trim()
            ? cfg.defaultServiceTitle.trim()
            : params.providerRole === 'private_tutor'
                ? 'Birebir Özel Ders'
                : 'Birebir Görüşme',
        durationMinutes: defaultDuration,
        bufferMinutes: defaultBuffer,
        deliveryMode: 'hybrid',
        isOnlineAvailable: true,
        maxParticipants: 1,
        requiresApproval: cfg?.defaultRequiresApproval !== false,
        roomId: null,
        roomName: null,
        subjectName: null,
    };
}
function mapDocsToBusyIntervals(docs, excludeAppointmentId) {
    const result = [];
    for (const d of docs) {
        if (excludeAppointmentId && d.id === excludeAppointmentId) {
            continue;
        }
        const data = d.data();
        if (data.status !== 'pending' && data.status !== 'confirmed') {
            continue;
        }
        const startMs = resolveDocStartsAtMs(data);
        const endMs = resolveDocEndsAtMs(data);
        if (endMs <= startMs)
            continue;
        const startParts = formatIstanbulParts(startMs);
        const endParts = formatIstanbulParts(endMs);
        result.push({
            startMs,
            endMs,
            startTime: typeof data.startTime === 'string' && TIME_HHMM_RE.test(data.startTime)
                ? data.startTime
                : startParts.timeHHMM,
            endTime: typeof data.endTime === 'string' && TIME_HHMM_RE.test(data.endTime)
                ? data.endTime
                : endParts.timeHHMM,
            bufferMinutes: Math.max(0, Math.round(Number(data.bufferMinutes) || 0)),
        });
    }
    return result;
}
async function safeNotifyProvider(params) {
    try {
        const providerSnap = await firebase_admin_js_1.db.collection('users').doc(params.providerId).get();
        if (!providerSnap.exists || providerSnap.data()?.isDeleted === true) {
            return;
        }
        await (0, dispatch_service_js_1.dispatchMultiChannelNotification)(firebase_admin_js_1.db, {
            eventType: 'system_announcement',
            recipientUid: params.providerId,
            orgId: params.orgId,
            referenceId: params.referenceId,
            channels: ['in_app', 'push'],
            variables: { message: params.body },
            customTitle: params.title,
            customBody: params.body,
            actionLink: params.providerRole === 'private_tutor'
                ? '/ogretmen/takvim'
                : '/koc/randevular',
            bypassQuietHours: true,
        });
    }
    catch (err) {
        console.warn('[student-appointments] provider notification skipped:', err);
    }
}
// ============================================================================
// 1. syncStudentPastAppointments (İdempotent — Sayfa Açılışında Çalışır)
// ============================================================================
exports.syncStudentPastAppointments = (0, https_1.onCall)({ region: REGION }, async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum açmanız gerekiyor.');
    }
    const nowMs = Date.now();
    const snap = await firebase_admin_js_1.db
        .collection('appointments')
        .where('studentId', '==', uid)
        .orderBy('appointmentDate', 'desc')
        .limit(50)
        .get();
    const expiredDocs = snap.docs.filter((d) => {
        const data = d.data();
        if (data.status !== 'confirmed')
            return false;
        if (isParentAppointmentData(data))
            return false;
        const endsAtMs = resolveDocEndsAtMs(data);
        return endsAtMs > 0 && endsAtMs <= nowMs;
    });
    if (expiredDocs.length === 0) {
        return { updatedCount: 0 };
    }
    const batch = firebase_admin_js_1.db.batch();
    const completedIds = [];
    for (const apptDoc of expiredDocs) {
        completedIds.push(apptDoc.id);
        batch.update(apptDoc.ref, {
            status: 'completed',
            completedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
            updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        });
    }
    const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
    batch.set(auditRef, {
        id: auditRef.id,
        orgId: null,
        performedBy: uid,
        actionType: 'auto_complete_past_appointments',
        targetCollection: 'appointments',
        targetDocId: completedIds[0] ?? uid,
        changesDiff: {
            updatedCount: completedIds.length,
            appointmentIds: completedIds.slice(0, 20),
        },
        createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(180),
    });
    await batch.commit();
    return { updatedCount: completedIds.length };
});
// ============================================================================
// 2. getDynamicProviderSlotsForStudent (Zero-PII Güvenli Slot Okuyucu)
// ============================================================================
exports.getDynamicProviderSlotsForStudent = (0, https_1.onCall)({ region: REGION }, async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum açmanız gerekiyor.');
    }
    const raw = (request.data ?? {});
    const providerId = String(raw.providerId ?? '').trim();
    const providerRole = normalizeProviderRole(raw.providerRole);
    const serviceId = typeof raw.serviceId === 'string' && raw.serviceId.trim()
        ? raw.serviceId.trim()
        : null;
    const isoDate = String(raw.isoDate ?? '').trim();
    const excludeAppointmentId = typeof raw.excludeAppointmentId === 'string' &&
        raw.excludeAppointmentId.trim()
        ? raw.excludeAppointmentId.trim()
        : null;
    if (!ISO_DATE_RE.test(isoDate)) {
        throw new https_1.HttpsError('invalid-argument', 'Tarih YYYY-MM-DD biçiminde olmalıdır.');
    }
    const eligibility = await assertStudentProviderBookingEligible({
        studentUid: uid,
        providerId,
        providerRole,
    });
    const [serviceConfig, schedulesSnap, providerDaySnap, studentDaySnap] = await Promise.all([
        resolveServiceForBooking({ providerId, providerRole, serviceId }),
        firebase_admin_js_1.db
            .collection('provider_schedules')
            .where('providerId', '==', providerId)
            .limit(10)
            .get(),
        firebase_admin_js_1.db
            .collection('appointments')
            .where('providerId', '==', providerId)
            .where('appointmentDate', '==', isoDate)
            .limit(60)
            .get(),
        firebase_admin_js_1.db
            .collection('appointments')
            .where('studentId', '==', uid)
            .where('appointmentDate', '==', isoDate)
            .limit(60)
            .get(),
    ]);
    const schedules = schedulesSnap.docs.map((d) => d.data());
    const changeWindowHours = extractChangeWindowHours(schedules, eligibility.orgId);
    const blocked = extractBlockedInfo(isoDate, schedules);
    const weeklyHours = extractWeeklyHoursForContext(schedules, eligibility.orgId);
    const providerBusy = mapDocsToBusyIntervals(providerDaySnap.docs, excludeAppointmentId);
    const studentBusy = mapDocsToBusyIntervals(studentDaySnap.docs, excludeAppointmentId);
    const weekdayKey = getWeekdayKey(isoDate);
    const dayRanges = weekdayKey && Array.isArray(weeklyHours[weekdayKey])
        ? weeklyHours[weekdayKey]
        : [];
    const nowMs = Date.now();
    const cutoffMs = nowMs + MIN_LEAD_MINUTES * 60_000;
    const duration = serviceConfig.durationMinutes;
    const buffer = serviceConfig.bufferMinutes;
    const step = duration + buffer;
    const slots = [];
    if (eligibility.schedulingMode === 'slotted' && dayRanges.length > 0 && step > 0) {
        const sortedRanges = dayRanges
            .map((r) => ({
            startMin: parseMinutes(String(r.start ?? '')),
            endMin: parseMinutes(String(r.end ?? '')),
        }))
            .filter((r) => r.startMin >= 0 && r.endMin > r.startMin)
            .sort((a, b) => a.startMin - b.startMin);
        const seenStarts = new Set();
        for (const range of sortedRanges) {
            for (let cursorMin = range.startMin; cursorMin + duration <= range.endMin; cursorMin += step) {
                const startTime = formatMinutes(cursorMin);
                if (seenStarts.has(startTime))
                    continue;
                seenStarts.add(startTime);
                const endMin = cursorMin + duration;
                const endTime = formatMinutes(endMin);
                const startsAtMs = buildIstanbulMs(isoDate, startTime);
                const endsAtMs = startsAtMs + duration * 60_000;
                if (!Number.isFinite(startsAtMs) || startsAtMs <= cutoffMs) {
                    slots.push({
                        startTime,
                        endTime,
                        startsAtMs: Number.isFinite(startsAtMs) ? startsAtMs : 0,
                        endsAtMs: Number.isFinite(endsAtMs) ? endsAtMs : 0,
                        available: false,
                        unavailableReason: 'past',
                    });
                    continue;
                }
                const isBlockedWindow = blocked.fullDayBlocked ||
                    blocked.windows.some((w) => cursorMin < w.endMin && endMin > w.startMin);
                if (isBlockedWindow) {
                    slots.push({
                        startTime,
                        endTime,
                        startsAtMs,
                        endsAtMs,
                        available: false,
                        unavailableReason: 'blocked_date',
                    });
                    continue;
                }
                const isProviderBusy = providerBusy.some((b) => intervalsOverlap(startsAtMs, endsAtMs, b.startMs, b.endMs, Math.max(buffer, b.bufferMinutes)));
                if (isProviderBusy) {
                    slots.push({
                        startTime,
                        endTime,
                        startsAtMs,
                        endsAtMs,
                        available: false,
                        unavailableReason: 'provider_busy',
                    });
                    continue;
                }
                const isStudentBusy = studentBusy.some((b) => intervalsOverlap(startsAtMs, endsAtMs, b.startMs, b.endMs, 0));
                if (isStudentBusy) {
                    slots.push({
                        startTime,
                        endTime,
                        startsAtMs,
                        endsAtMs,
                        available: false,
                        unavailableReason: 'student_busy',
                    });
                    continue;
                }
                slots.push({
                    startTime,
                    endTime,
                    startsAtMs,
                    endsAtMs,
                    available: true,
                });
            }
        }
    }
    return {
        isoDate,
        schedulingMode: eligibility.schedulingMode,
        changeWindowHours,
        isBlockedDate: blocked.fullDayBlocked,
        slots,
        providerBusyRanges: providerBusy.map((b) => ({
            startTime: b.startTime,
            endTime: b.endTime,
        })),
        studentBusyRanges: studentBusy.map((b) => ({
            startTime: b.startTime,
            endTime: b.endTime,
        })),
        serviceSummary: serviceConfig,
    };
});
// ============================================================================
// 3. bookStudentAppointment (Atomik db.runTransaction — Çift Yönlü Çakışma)
// ============================================================================
exports.bookStudentAppointment = (0, https_1.onCall)({ region: REGION }, async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum açmanız gerekiyor.');
    }
    const raw = (request.data ?? {});
    const providerId = String(raw.providerId ?? '').trim();
    const providerRole = normalizeProviderRole(raw.providerRole);
    const serviceId = typeof raw.serviceId === 'string' && raw.serviceId.trim()
        ? raw.serviceId.trim()
        : null;
    const startsAtMs = Number(raw.startsAtMs);
    const deliveryMode = normalizeDeliveryMode(raw.deliveryMode);
    const studentNote = typeof raw.studentNote === 'string' && raw.studentNote.trim()
        ? raw.studentNote.trim().slice(0, 600)
        : null;
    if (!Number.isFinite(startsAtMs) || startsAtMs <= Date.now() + 5 * 60_000) {
        throw new https_1.HttpsError('invalid-argument', 'Randevu başlangıç zamanı gelecekte olmalıdır.');
    }
    const eligibility = await assertStudentProviderBookingEligible({
        studentUid: uid,
        providerId,
        providerRole,
    });
    const serviceConfig = await resolveServiceForBooking({
        providerId,
        providerRole,
        serviceId,
    });
    if (serviceConfig.deliveryMode === 'online' && deliveryMode !== 'online') {
        throw new https_1.HttpsError('invalid-argument', 'Bu hizmet yalnızca online görüşme olarak sunulmaktadır.');
    }
    if (serviceConfig.deliveryMode === 'in_person' &&
        deliveryMode !== 'in_person') {
        throw new https_1.HttpsError('invalid-argument', 'Bu hizmet yalnızca yüz yüze görüşme olarak sunulmaktadır.');
    }
    const endsAtMs = startsAtMs + serviceConfig.durationMinutes * 60_000;
    const startParts = formatIstanbulParts(startsAtMs);
    const endParts = formatIstanbulParts(endsAtMs);
    const isoDate = startParts.isoDate;
    const schedulesSnap = await firebase_admin_js_1.db
        .collection('provider_schedules')
        .where('providerId', '==', providerId)
        .limit(10)
        .get();
    const schedules = schedulesSnap.docs.map((d) => d.data());
    const blocked = extractBlockedInfo(isoDate, schedules);
    const startMin = parseMinutes(startParts.timeHHMM);
    const endMin = parseMinutes(endParts.timeHHMM);
    if (blocked.fullDayBlocked ||
        blocked.windows.some((w) => startMin < w.endMin && endMin > w.startMin)) {
        throw new https_1.HttpsError('failed-precondition', 'PROVIDER_SLOT_CONFLICT: Eğitmen seçilen tarih veya saat aralığında izinli/kapalıdır.');
    }
    const appointmentRef = firebase_admin_js_1.db.collection('appointments').doc();
    const initialStatus = serviceConfig.requiresApproval === false ? 'confirmed' : 'pending';
    await firebase_admin_js_1.db.runTransaction(async (tx) => {
        const providerDayQuery = firebase_admin_js_1.db
            .collection('appointments')
            .where('providerId', '==', providerId)
            .where('appointmentDate', '==', isoDate)
            .limit(60);
        const studentDayQuery = firebase_admin_js_1.db
            .collection('appointments')
            .where('studentId', '==', uid)
            .where('appointmentDate', '==', isoDate)
            .limit(60);
        const [providerSnap, studentSnap] = await Promise.all([
            tx.get(providerDayQuery),
            tx.get(studentDayQuery),
        ]);
        const providerBusy = mapDocsToBusyIntervals(providerSnap.docs);
        const hasProviderConflict = providerBusy.some((b) => intervalsOverlap(startsAtMs, endsAtMs, b.startMs, b.endMs, Math.max(serviceConfig.bufferMinutes, b.bufferMinutes)));
        if (hasProviderConflict) {
            throw new https_1.HttpsError('already-exists', 'PROVIDER_SLOT_CONFLICT: Seçilen saat diliminde eğitmenin başka bir görüşmesi bulunuyor.');
        }
        const studentBusy = mapDocsToBusyIntervals(studentSnap.docs);
        const hasStudentConflict = studentBusy.some((b) => intervalsOverlap(startsAtMs, endsAtMs, b.startMs, b.endMs, 0));
        if (hasStudentConflict) {
            throw new https_1.HttpsError('already-exists', 'STUDENT_SLOT_CONFLICT: Bu saat aralığında zaten başka bir randevunuz bulunuyor.');
        }
        tx.set(appointmentRef, {
            id: appointmentRef.id,
            orgId: eligibility.orgId,
            contextType: eligibility.contextType,
            linkId: eligibility.linkId,
            serviceId: serviceConfig.serviceId,
            serviceTitle: serviceConfig.title,
            studentId: uid,
            providerId,
            providerName: eligibility.providerName,
            providerRole,
            subjectName: eligibility.subjectName,
            requesterId: uid,
            bookedByRole: 'student',
            isParentMeeting: false,
            appointmentDate: isoDate,
            startTime: startParts.timeHHMM,
            endTime: endParts.timeHHMM,
            startsAt: firebase_admin_js_1.Timestamp.fromMillis(startsAtMs),
            endsAt: firebase_admin_js_1.Timestamp.fromMillis(endsAtMs),
            durationMinutes: serviceConfig.durationMinutes,
            bufferMinutes: serviceConfig.bufferMinutes,
            isOnline: deliveryMode === 'online',
            deliveryMode,
            meetingUrl: null,
            roomId: deliveryMode === 'in_person' ? serviceConfig.roomId : null,
            roomName: deliveryMode === 'in_person' ? serviceConfig.roomName : null,
            participantCount: 1,
            sessionNotes: null,
            studentNote,
            status: initialStatus,
            paymentStatus: 'included_in_28d',
            createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
            updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        });
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        tx.set(auditRef, {
            id: auditRef.id,
            orgId: eligibility.orgId,
            performedBy: uid,
            actionType: 'student_book_appointment',
            targetCollection: 'appointments',
            targetDocId: appointmentRef.id,
            changesDiff: {
                providerId,
                providerRole,
                serviceId: serviceConfig.serviceId,
                appointmentDate: isoDate,
                startTime: startParts.timeHHMM,
                endTime: endParts.timeHHMM,
                status: initialStatus,
            },
            createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(180),
        });
    });
    await safeNotifyProvider({
        providerId,
        providerRole,
        orgId: eligibility.orgId,
        referenceId: `appt_book_${appointmentRef.id}`,
        title: initialStatus === 'confirmed'
            ? 'Yeni Randevu Onaylandı'
            : 'Yeni Öğrenci Randevu Talebi',
        body: `${eligibility.studentName}, ${isoDate} saat ${startParts.timeHHMM}–${endParts.timeHHMM} için ${serviceConfig.title} randevusu oluşturdu.`,
    });
    return {
        appointmentId: appointmentRef.id,
        status: initialStatus,
        appointmentDate: isoDate,
        startTime: startParts.timeHHMM,
        endTime: endParts.timeHHMM,
        startsAtMs,
        endsAtMs,
    };
});
// ============================================================================
// 4. rescheduleStudentAppointment (Atomik db.runTransaction + changeWindowHours)
// ============================================================================
exports.rescheduleStudentAppointment = (0, https_1.onCall)({ region: REGION }, async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum açmanız gerekiyor.');
    }
    const raw = (request.data ?? {});
    const appointmentId = String(raw.appointmentId ?? '').trim();
    const newStartsAtMs = Number(raw.newStartsAtMs);
    const optionalDelivery = raw.deliveryMode === 'online' || raw.deliveryMode === 'in_person'
        ? raw.deliveryMode
        : undefined;
    const studentNote = typeof raw.studentNote === 'string'
        ? raw.studentNote.trim().slice(0, 600) || null
        : undefined;
    if (!appointmentId) {
        throw new https_1.HttpsError('invalid-argument', 'Randevu kimliği zorunludur.');
    }
    if (!Number.isFinite(newStartsAtMs) || newStartsAtMs <= Date.now() + 5 * 60_000) {
        throw new https_1.HttpsError('invalid-argument', 'Yeni randevu zamanı gelecekte olmalıdır.');
    }
    const apptRef = firebase_admin_js_1.db.collection('appointments').doc(appointmentId);
    const preSnap = await apptRef.get();
    if (!preSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Randevu kaydı bulunamadı.');
    }
    const preData = preSnap.data() ?? {};
    const providerId = String(preData.providerId ?? '');
    const providerRole = preData.providerRole === 'private_tutor' ? 'private_tutor' : 'coach';
    const [schedulesSnap, serviceConfig, studentSnap] = await Promise.all([
        firebase_admin_js_1.db
            .collection('provider_schedules')
            .where('providerId', '==', providerId)
            .limit(10)
            .get(),
        resolveServiceForBooking({
            providerId,
            providerRole,
            serviceId: typeof preData.serviceId === 'string' ? preData.serviceId : null,
        }),
        firebase_admin_js_1.db.collection('users').doc(uid).get(),
    ]);
    const schedules = schedulesSnap.docs.map((d) => d.data());
    const changeWindowHours = extractChangeWindowHours(schedules, typeof preData.orgId === 'string' ? preData.orgId : null);
    const durationMinutes = typeof preData.durationMinutes === 'number' && preData.durationMinutes >= 15
        ? preData.durationMinutes
        : serviceConfig.durationMinutes;
    const bufferMinutes = typeof preData.bufferMinutes === 'number' && preData.bufferMinutes >= 0
        ? preData.bufferMinutes
        : serviceConfig.bufferMinutes;
    const newEndsAtMs = newStartsAtMs + durationMinutes * 60_000;
    const newStartParts = formatIstanbulParts(newStartsAtMs);
    const newEndParts = formatIstanbulParts(newEndsAtMs);
    const newIsoDate = newStartParts.isoDate;
    const blocked = extractBlockedInfo(newIsoDate, schedules);
    const startMin = parseMinutes(newStartParts.timeHHMM);
    const endMin = parseMinutes(newEndParts.timeHHMM);
    if (blocked.fullDayBlocked ||
        blocked.windows.some((w) => startMin < w.endMin && endMin > w.startMin)) {
        throw new https_1.HttpsError('failed-precondition', 'PROVIDER_SLOT_CONFLICT: Eğitmen seçilen tarih veya saat aralığında kapalıdır.');
    }
    const nextStatus = serviceConfig.requiresApproval === false ? 'confirmed' : 'pending';
    const isSuperAdmin = await (0, staff_permissions_js_1.isSuperAdminActor)(firebase_admin_js_1.db, uid, (request.auth?.token ?? {}));
    await firebase_admin_js_1.db.runTransaction(async (tx) => {
        const snap = await tx.get(apptRef);
        if (!snap.exists) {
            throw new https_1.HttpsError('not-found', 'Randevu kaydı bulunamadı.');
        }
        const data = snap.data() ?? {};
        if (!isSuperAdmin && (data.studentId !== uid || isParentAppointmentData(data))) {
            throw new https_1.HttpsError('permission-denied', 'Bu randevuyu değiştirme yetkiniz yok.');
        }
        if (data.status !== 'pending' && data.status !== 'confirmed') {
            throw new https_1.HttpsError('failed-precondition', 'Yalnızca bekleyen veya onaylı randevuların tarihi değiştirilebilir.');
        }
        const currentStartsAtMs = resolveDocStartsAtMs(data);
        const nowMs = Date.now();
        if (changeWindowHours > 0 &&
            currentStartsAtMs - nowMs < changeWindowHours * 3_600_000) {
            throw new https_1.HttpsError('failed-precondition', `CHANGE_WINDOW_EXPIRED: Randevuya ${changeWindowHours} saatten az kaldığı için tarih değişikliği yapılamaz.`);
        }
        const [providerDaySnap, studentDaySnap] = await Promise.all([
            tx.get(firebase_admin_js_1.db
                .collection('appointments')
                .where('providerId', '==', providerId)
                .where('appointmentDate', '==', newIsoDate)
                .limit(60)),
            tx.get(firebase_admin_js_1.db
                .collection('appointments')
                .where('studentId', '==', uid)
                .where('appointmentDate', '==', newIsoDate)
                .limit(60)),
        ]);
        const providerBusy = mapDocsToBusyIntervals(providerDaySnap.docs, appointmentId);
        if (providerBusy.some((b) => intervalsOverlap(newStartsAtMs, newEndsAtMs, b.startMs, b.endMs, Math.max(bufferMinutes, b.bufferMinutes)))) {
            throw new https_1.HttpsError('already-exists', 'PROVIDER_SLOT_CONFLICT: Seçilen yeni saat diliminde eğitmenin başka bir görüşmesi bulunuyor.');
        }
        const studentBusy = mapDocsToBusyIntervals(studentDaySnap.docs, appointmentId);
        if (studentBusy.some((b) => intervalsOverlap(newStartsAtMs, newEndsAtMs, b.startMs, b.endMs, 0))) {
            throw new https_1.HttpsError('already-exists', 'STUDENT_SLOT_CONFLICT: Yeni saat aralığında başka bir randevunuz bulunuyor.');
        }
        const finalDeliveryMode = optionalDelivery ??
            (data.deliveryMode === 'in_person' || data.isOnline === false
                ? 'in_person'
                : 'online');
        const updatePatch = {
            appointmentDate: newIsoDate,
            startTime: newStartParts.timeHHMM,
            endTime: newEndParts.timeHHMM,
            startsAt: firebase_admin_js_1.Timestamp.fromMillis(newStartsAtMs),
            endsAt: firebase_admin_js_1.Timestamp.fromMillis(newEndsAtMs),
            isOnline: finalDeliveryMode === 'online',
            deliveryMode: finalDeliveryMode,
            status: nextStatus,
            updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        };
        if (studentNote !== undefined) {
            updatePatch.studentNote = studentNote;
        }
        tx.update(apptRef, updatePatch);
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        tx.set(auditRef, {
            id: auditRef.id,
            orgId: typeof data.orgId === 'string' ? data.orgId : null,
            performedBy: uid,
            actionType: 'student_reschedule_appointment',
            targetCollection: 'appointments',
            targetDocId: appointmentId,
            changesDiff: {
                previousDate: data.appointmentDate ?? null,
                previousStartTime: data.startTime ?? null,
                newDate: newIsoDate,
                newStartTime: newStartParts.timeHHMM,
                status: nextStatus,
            },
            createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(180),
        });
    });
    const studentName = resolveDisplayName(studentSnap.data(), 'Öğrenci');
    await safeNotifyProvider({
        providerId,
        providerRole,
        orgId: typeof preData.orgId === 'string' ? preData.orgId : null,
        referenceId: `appt_reschedule_${appointmentId}_${newStartsAtMs}`,
        title: 'Randevu Tarihi Güncellendi',
        body: `${studentName}, randevusunu ${newIsoDate} saat ${newStartParts.timeHHMM}–${newEndParts.timeHHMM} olarak güncelledi.`,
    });
    return {
        appointmentId,
        status: nextStatus,
        appointmentDate: newIsoDate,
        startTime: newStartParts.timeHHMM,
        endTime: newEndParts.timeHHMM,
        startsAtMs: newStartsAtMs,
        endsAtMs: newEndsAtMs,
    };
});
// ============================================================================
// 5. cancelStudentAppointment (Atomik db.runTransaction + changeWindowHours)
// ============================================================================
exports.cancelStudentAppointment = (0, https_1.onCall)({ region: REGION }, async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum açmanız gerekiyor.');
    }
    const raw = (request.data ?? {});
    const appointmentId = String(raw.appointmentId ?? '').trim();
    const reason = typeof raw.reason === 'string' && raw.reason.trim()
        ? raw.reason.trim().slice(0, 400)
        : null;
    if (!appointmentId) {
        throw new https_1.HttpsError('invalid-argument', 'Randevu kimliği zorunludur.');
    }
    const apptRef = firebase_admin_js_1.db.collection('appointments').doc(appointmentId);
    const preSnap = await apptRef.get();
    if (!preSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Randevu kaydı bulunamadı.');
    }
    const preData = preSnap.data() ?? {};
    const providerId = String(preData.providerId ?? '');
    const providerRole = preData.providerRole === 'private_tutor' ? 'private_tutor' : 'coach';
    const [schedulesSnap, studentSnap] = await Promise.all([
        firebase_admin_js_1.db
            .collection('provider_schedules')
            .where('providerId', '==', providerId)
            .limit(10)
            .get(),
        firebase_admin_js_1.db.collection('users').doc(uid).get(),
    ]);
    const schedules = schedulesSnap.docs.map((d) => d.data());
    const changeWindowHours = extractChangeWindowHours(schedules, typeof preData.orgId === 'string' ? preData.orgId : null);
    const isSuperAdmin = await (0, staff_permissions_js_1.isSuperAdminActor)(firebase_admin_js_1.db, uid, (request.auth?.token ?? {}));
    await firebase_admin_js_1.db.runTransaction(async (tx) => {
        const snap = await tx.get(apptRef);
        if (!snap.exists) {
            throw new https_1.HttpsError('not-found', 'Randevu kaydı bulunamadı.');
        }
        const data = snap.data() ?? {};
        if (!isSuperAdmin && (data.studentId !== uid || isParentAppointmentData(data))) {
            throw new https_1.HttpsError('permission-denied', 'Bu randevuyu iptal etme yetkiniz yok.');
        }
        if (data.status !== 'pending' && data.status !== 'confirmed') {
            throw new https_1.HttpsError('failed-precondition', 'Yalnızca bekleyen veya onaylı randevular iptal edilebilir.');
        }
        const currentStartsAtMs = resolveDocStartsAtMs(data);
        const nowMs = Date.now();
        if (changeWindowHours > 0 &&
            currentStartsAtMs - nowMs < changeWindowHours * 3_600_000) {
            throw new https_1.HttpsError('failed-precondition', `CHANGE_WINDOW_EXPIRED: Randevuya ${changeWindowHours} saatten az kaldığı için iptal işlemi yapılamaz.`);
        }
        tx.update(apptRef, {
            status: 'cancelled',
            cancelledBy: uid,
            cancellationReason: reason,
            updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        });
        const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
        tx.set(auditRef, {
            id: auditRef.id,
            orgId: typeof data.orgId === 'string' ? data.orgId : null,
            performedBy: uid,
            actionType: 'student_cancel_appointment',
            targetCollection: 'appointments',
            targetDocId: appointmentId,
            changesDiff: {
                previousStatus: data.status,
                status: 'cancelled',
                cancellationReason: reason,
            },
            createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(180),
        });
    });
    const studentName = resolveDisplayName(studentSnap.data(), 'Öğrenci');
    await safeNotifyProvider({
        providerId,
        providerRole,
        orgId: typeof preData.orgId === 'string' ? preData.orgId : null,
        referenceId: `appt_cancel_${appointmentId}`,
        title: 'Öğrenci Randevusunu İptal Etti',
        body: `${studentName}, ${String(preData.appointmentDate ?? '')} saat ${String(preData.startTime ?? '')} tarihli görüşmeyi iptal etti.${reason ? ` Sebep: ${reason}` : ''}`,
    });
    return {
        appointmentId,
        status: 'cancelled',
    };
});
//# sourceMappingURL=student-appointments.functions.js.map