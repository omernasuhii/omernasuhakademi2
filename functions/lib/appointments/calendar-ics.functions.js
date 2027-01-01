"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.calendarFeedIcs = exports.issueCalendarFeedToken = void 0;
exports.createCalendarFeedToken = createCalendarFeedToken;
exports.verifyCalendarFeedToken = verifyCalendarFeedToken;
exports.buildIcsCalendarContent = buildIcsCalendarContent;
// FILE: functions/src/appointments/calendar-ics.functions.ts
const node_crypto_1 = require("node:crypto");
const v2_1 = require("firebase-functions/v2");
const https_1 = require("firebase-functions/v2/https");
const server_secrets_js_1 = require("../config/server-secrets.js");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const weekly_program_server_helpers_js_1 = require("../program/weekly-program-server-helpers.js");
const formatIstanbulDateIsoServer = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date(ms));
const REGION = 'europe-west1';
const CALENDAR_TOKEN_TTL_MS = 180 * 86_400_000; // 180 gün
const DAILY_PROGRAM_LOOKAHEAD_DAYS = 14;
function readCalendarFeedHmacKey() {
    const custom = process.env.CALENDAR_ICS_HMAC_SECRET?.trim();
    if (custom && custom.length >= 16)
        return custom;
    return ((0, server_secrets_js_1.getServerSecret)('TWILIO_AUTH_TOKEN') ??
        'focuson-calendar-ics-hmac-key-2026');
}
/** Kullanıcıya özel HMAC-SHA256 imzalı, süreli `.ics` abonelik token'ı üretir. */
function createCalendarFeedToken(userId, expiresAtMs = Date.now() + CALENDAR_TOKEN_TTL_MS) {
    const payload = Buffer.from(JSON.stringify({ u: userId.trim(), exp: expiresAtMs }), 'utf8').toString('base64url');
    const sig = (0, node_crypto_1.createHmac)('sha256', readCalendarFeedHmacKey())
        .update(payload)
        .digest('base64url');
    return `${payload}.${sig}`;
}
/** `.ics` akış token'ını sabit zamanlı (`timingSafeEqual`) karşılaştırma ile doğrular. */
function verifyCalendarFeedToken(token, expectedUserId) {
    if (!token || !expectedUserId)
        return { valid: false, userId: null };
    const parts = token.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
        return { valid: false, userId: null };
    }
    const expectedSig = (0, node_crypto_1.createHmac)('sha256', readCalendarFeedHmacKey())
        .update(parts[0])
        .digest('base64url');
    const sigBuf = Buffer.from(parts[1], 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !(0, node_crypto_1.timingSafeEqual)(sigBuf, expBuf)) {
        return { valid: false, userId: null };
    }
    try {
        const decoded = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
        const uid = typeof decoded.u === 'string' ? decoded.u.trim() : '';
        const exp = typeof decoded.exp === 'number' ? decoded.exp : 0;
        if (!uid || uid !== expectedUserId.trim() || exp <= Date.now()) {
            return { valid: false, userId: null };
        }
        return { valid: true, userId: uid };
    }
    catch {
        return { valid: false, userId: null };
    }
}
function escapeIcsText(raw) {
    return raw
        .replace(/\\/g, '\\\\')
        .replace(/\r?\n/g, '\\n')
        .replace(/;/g, '\\;')
        .replace(/,/g, '\\,')
        .trim();
}
function formatIcsUtcStamp(date) {
    const pad = (n) => String(n).padStart(2, '0');
    return (`${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
        `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`);
}
/** RFC 5545 uyumlu `.ics` (VCALENDAR) metni üretir. */
function buildIcsCalendarContent(calendarName, events, now = new Date()) {
    const dtStamp = formatIcsUtcStamp(now);
    const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//FocusON Akademi//Takvim Akisi//TR',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
        'X-WR-TIMEZONE:Europe/Istanbul',
    ];
    for (const ev of events) {
        lines.push('BEGIN:VEVENT');
        lines.push(`UID:${escapeIcsText(ev.uid)}@focusonakademi.com`);
        lines.push(`DTSTAMP:${dtStamp}`);
        lines.push(`DTSTART:${formatIcsUtcStamp(ev.startUtc)}`);
        lines.push(`DTEND:${formatIcsUtcStamp(ev.endUtc)}`);
        lines.push(`SUMMARY:${escapeIcsText(ev.summary)}`);
        if (ev.description) {
            lines.push(`DESCRIPTION:${escapeIcsText(ev.description)}`);
        }
        if (ev.location) {
            lines.push(`LOCATION:${escapeIcsText(ev.location)}`);
        }
        if (ev.categories) {
            lines.push(`CATEGORIES:${escapeIcsText(ev.categories)}`);
        }
        lines.push('END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    return `${lines.join('\r\n')}\r\n`;
}
function parseIstanbulLocalClockToUtc(dateIso, hhmm) {
    const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
    if (!m)
        return null;
    const [y, mo, d] = dateIso.split('-').map((p) => Number.parseInt(p, 10));
    if (!y || !mo || !d)
        return null;
    const hour = Number.parseInt(m[1], 10);
    const minute = Number.parseInt(m[2], 10);
    // Türkiye kalıcı olarak UTC+3 (Europe/Istanbul) saat dilimindedir.
    return new Date(Date.UTC(y, mo - 1, d, hour - 3, minute, 0));
}
function toSafeDate(raw) {
    if (!raw)
        return null;
    if (raw instanceof Date && !Number.isNaN(raw.getTime()))
        return raw;
    if (typeof raw === 'object' && raw !== null && 'toDate' in raw && typeof raw.toDate === 'function') {
        const dt = raw.toDate();
        return Number.isNaN(dt.getTime()) ? null : dt;
    }
    if (typeof raw === 'string' || typeof raw === 'number') {
        const dt = new Date(raw);
        return Number.isNaN(dt.getTime()) ? null : dt;
    }
    return null;
}
/** Oturum açmış kullanıcı için token korumalı `.ics` abonelik bağlantısı üretir. */
exports.issueCalendarFeedToken = (0, https_1.onCall)({ region: REGION, secrets: server_secrets_js_1.TWILIO_HMAC_SECRETS }, async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Takvim bağlantısı almak için oturum açmanız gerekiyor.');
    }
    const expiresAtMs = Date.now() + CALENDAR_TOKEN_TTL_MS;
    const token = createCalendarFeedToken(uid, expiresAtMs);
    const projectId = process.env.GCLOUD_PROJECT?.trim() ||
        process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
        firebase_admin_js_1.adminApp.options.projectId?.trim() ||
        'focuson-akademi';
    const baseUrl = process.env.CALENDAR_FEED_BASE_URL?.trim() ||
        `https://${REGION}-${projectId}.cloudfunctions.net/calendarFeedIcs`;
    const feedUrl = `${baseUrl}?uid=${encodeURIComponent(uid)}&token=${encodeURIComponent(token)}`;
    return {
        token,
        expiresAtIso: new Date(expiresAtMs).toISOString(),
        feedUrl,
    };
});
/**
 * Token korumalı `.ics` HTTP akış uç noktası.
 * Kullanıcının randevularını (`appointments`) ve önümüzdeki 14 günün saatli
 * çalışma bloklarını (`daily_programs`) RFC 5545 takvimi olarak sunar.
 */
exports.calendarFeedIcs = (0, https_1.onRequest)({ region: REGION, cors: true, secrets: server_secrets_js_1.TWILIO_HMAC_SECRETS }, async (req, res) => {
    const uid = typeof req.query.uid === 'string' ? req.query.uid.trim() : '';
    const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const check = verifyCalendarFeedToken(token, uid);
    if (!check.valid || !check.userId) {
        res.status(401).type('text/plain; charset=utf-8').send('Gecersiz veya suresi dolmus takvim tokeni.');
        return;
    }
    try {
        const events = [];
        const [studentApptsSnap, providerApptsSnap] = await Promise.all([
            firebase_admin_js_1.db.collection('appointments').where('studentId', '==', uid).limit(60).get(),
            firebase_admin_js_1.db.collection('appointments').where('providerId', '==', uid).limit(60).get(),
        ]);
        const seenApptIds = new Set();
        for (const snap of [studentApptsSnap, providerApptsSnap]) {
            for (const docSnap of snap.docs) {
                if (seenApptIds.has(docSnap.id))
                    continue;
                seenApptIds.add(docSnap.id);
                const d = docSnap.data();
                if (d.isDeleted === true || d.status === 'cancelled')
                    continue;
                const startUtc = toSafeDate(d.startTime);
                const endUtc = toSafeDate(d.endTime);
                if (!startUtc || !endUtc || endUtc <= startUtc)
                    continue;
                const title = typeof d.title === 'string' && d.title.trim() ? d.title.trim() : 'FocusON Görüşmesi';
                const meetLink = typeof d.meetingUrl === 'string' && d.meetingUrl.trim() ? d.meetingUrl.trim() : null;
                events.push({
                    uid: `appt_${docSnap.id}`,
                    summary: title,
                    description: typeof d.notes === 'string' ? d.notes.trim() : null,
                    location: meetLink,
                    startUtc,
                    endUtc,
                    categories: 'Randevu',
                });
            }
        }
        // Önümüzdeki 14 günün saatli `daily_programs` görevlerini ekle
        const todayIso = formatIstanbulDateIsoServer(Date.now());
        const dayRefs = Array.from({ length: DAILY_PROGRAM_LOOKAHEAD_DAYS }, (_, idx) => {
            const dateIso = (0, weekly_program_server_helpers_js_1.addDaysIsoServer)(todayIso, idx);
            return { dateIso, ref: firebase_admin_js_1.db.collection('daily_programs').doc(`${uid}_${dateIso}`) };
        });
        const daySnaps = await firebase_admin_js_1.db.getAll(...dayRefs.map((r) => r.ref));
        daySnaps.forEach((snap, idx) => {
            if (!snap.exists)
                return;
            const d = snap.data();
            if (d.isPublished === false)
                return;
            const tasks = Array.isArray(d.tasks) ? d.tasks : [];
            const dateIso = dayRefs[idx].dateIso;
            for (const rawTask of tasks) {
                if (!rawTask || typeof rawTask !== 'object')
                    continue;
                const task = rawTask;
                if (typeof task.startTime !== 'string' || !task.startTime.trim())
                    continue;
                const startUtc = parseIstanbulLocalClockToUtc(dateIso, task.startTime);
                if (!startUtc)
                    continue;
                let endUtc = typeof task.endTime === 'string' && task.endTime.trim()
                    ? parseIstanbulLocalClockToUtc(dateIso, task.endTime)
                    : null;
                const plannedMins = typeof task.plannedMinutes === 'number' && Number.isFinite(task.plannedMinutes) && task.plannedMinutes > 0
                    ? Math.min(480, Math.trunc(task.plannedMinutes))
                    : 45;
                if (!endUtc || endUtc <= startUtc) {
                    endUtc = new Date(startUtc.getTime() + plannedMins * 60_000);
                }
                const title = typeof task.title === 'string' && task.title.trim() ? task.title.trim() : 'Çalışma Bloğu';
                const blockId = typeof task.id === 'string' && task.id.trim() ? task.id.trim() : `${dateIso}_${task.startTime}`;
                events.push({
                    uid: `prog_${dateIso}_${blockId}`,
                    summary: `[Program] ${title}`,
                    description: typeof task.coachNote === 'string' ? task.coachNote.trim() : null,
                    startUtc,
                    endUtc,
                    categories: 'Çalışma Programı',
                });
            }
        });
        const icsBody = buildIcsCalendarContent('FocusON Akademi Takvimim', events);
        res
            .status(200)
            .set('Content-Type', 'text/calendar; charset=utf-8')
            .set('Content-Disposition', 'inline; filename="focuson-takvim.ics"')
            .set('Cache-Control', 'private, max-age=300')
            .send(icsBody);
    }
    catch (err) {
        v2_1.logger.error('calendarFeedIcs failed', {
            uid,
            error: err instanceof Error ? err.message : String(err),
        });
        res.status(500).type('text/plain; charset=utf-8').send('Takvim akisi olusturulurken hata olustu.');
    }
});
//# sourceMappingURL=calendar-ics.functions.js.map