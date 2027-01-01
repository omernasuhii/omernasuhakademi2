"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.syncStudentOverviewState = void 0;
const https_1 = require("firebase-functions/v2/https");
const staff_permissions_js_1 = require("../auth/staff-permissions.js");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const REGION = 'europe-west1';
const ISTANBUL_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const STREAK_MIN_PERCENT = 85;
const FREEZE_INTERVAL_DAYS = 7;
const MAX_FREEZE_COUNT = 3;
const EXAM_PENALTY_DAYS = 5;
function parseIsoUtcMs(iso) {
    const parts = iso.slice(0, 10).split('-').map(Number);
    return Date.UTC(parts[0] || 1970, (parts[1] || 1) - 1, parts[2] || 1);
}
function formatIsoUtcMs(ms) {
    return new Date(ms).toISOString().slice(0, 10);
}
function addDaysIso(iso, delta) {
    return formatIsoUtcMs(parseIsoUtcMs(iso) + delta * DAY_MS);
}
function diffDaysIso(earlier, later) {
    return Math.round((parseIsoUtcMs(later) - parseIsoUtcMs(earlier)) / DAY_MS);
}
function getIstanbulTimeParts(nowMs = Date.now()) {
    const ist = new Date(nowMs + ISTANBUL_OFFSET_MS);
    const todayIso = ist.toISOString().slice(0, 10);
    const istanbulHour = ist.getUTCHours();
    const jsDay = ist.getUTCDay();
    const mondayOffset = jsDay === 0 ? 6 : jsDay - 1;
    const weekStartIso = addDaysIso(todayIso, -mondayOffset);
    const weekEndIso = addDaysIso(weekStartIso, 6);
    const weekStartUtcMs = parseIsoUtcMs(weekStartIso) - ISTANBUL_OFFSET_MS;
    return {
        todayIso,
        yesterdayIso: addDaysIso(todayIso, -1),
        tomorrowIso: addDaysIso(todayIso, 1),
        weekStartIso,
        weekEndIso,
        weekStartUtcMs,
        istanbulHour,
    };
}
function isExamTask(task) {
    const tokens = [task.type, task.taskTypeCode, task.metricType]
        .filter((v) => typeof v === 'string' && v.trim().length > 0)
        .map((v) => v.trim().toLowerCase());
    return tokens.some((t) => t === 'exam' ||
        t === 'mock_exam' ||
        t === 'branch_exam' ||
        t === 'general_exam' ||
        t.includes('deneme') ||
        t.includes('exam'));
}
function toMillisSafe(val) {
    if (!val)
        return null;
    if (val instanceof firebase_admin_js_1.Timestamp)
        return val.toMillis();
    if (typeof val === 'object' &&
        val !== null &&
        'toMillis' in val &&
        typeof val.toMillis === 'function') {
        return val.toMillis();
    }
    if (typeof val === 'string') {
        const parsed = Date.parse(val);
        return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
}
async function sendDeduplicatedStudentReminder(database, logKey, payload) {
    const logRef = database.collection('daily_notification_logs').doc(logKey);
    const notifRef = database.collection('notifications').doc();
    return database.runTransaction(async (tx) => {
        const existingLog = await tx.get(logRef);
        if (existingLog.exists) {
            return false;
        }
        const ttl30 = (0, link_guards_js_1.buildTtlTimestamp)(30);
        tx.set(logRef, {
            id: logKey,
            userId: payload.userId,
            notifType: payload.notifType,
            dateKey: payload.dateKey,
            notificationId: notifRef.id,
            createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
            expiresAt: ttl30,
        });
        tx.set(notifRef, {
            id: notifRef.id,
            userId: payload.userId,
            orgId: payload.orgId,
            notifType: payload.notifType,
            title: payload.title,
            message: payload.message,
            actionLink: payload.actionLink,
            isRead: false,
            createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
            expiresAt: ttl30,
        });
        return true;
    });
}
function computeProgramStats(data) {
    if (!data || data.isPublished !== true) {
        return {
            isPublished: false,
            totalTasks: 0,
            completedTasks: 0,
            completionPercent: 0,
            tasks: [],
        };
    }
    const tasks = Array.isArray(data.tasks) ? data.tasks : [];
    const totalTasks = tasks.length;
    const completedTasks = tasks.filter((t) => t.isDone === true && t.status !== 'missed_no_result').length;
    const completionPercent = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
    return {
        isPublished: true,
        totalTasks,
        completedTasks,
        completionPercent,
        tasks,
    };
}
exports.syncStudentOverviewState = (0, https_1.onCall)({ region: REGION, cors: true }, async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
        throw new https_1.HttpsError('unauthenticated', 'Oturum açmanız gerekiyor.');
    }
    const userRef = firebase_admin_js_1.db.collection('users').doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Öğrenci profili bulunamadı.');
    }
    const userData = (userSnap.data() ?? {});
    const activeRoleCtx = (userData.activeRoleContext ?? {});
    const roleId = typeof activeRoleCtx.roleId === 'string'
        ? activeRoleCtx.roleId
        : typeof userData.roleId === 'string'
            ? userData.roleId
            : typeof request.auth?.token?.role === 'string'
                ? String(request.auth.token.role)
                : '';
    const isSuperAdmin = await (0, staff_permissions_js_1.isSuperAdminActor)(firebase_admin_js_1.db, uid, request.auth?.token);
    if (roleId !== 'student' && !isSuperAdmin) {
        throw new https_1.HttpsError('permission-denied', 'Bu senkronizasyon yalnızca öğrenci hesapları için çalışır.');
    }
    const nowMs = Date.now();
    const { todayIso, yesterdayIso, tomorrowIso, weekStartIso, weekEndIso, weekStartUtcMs, istanbulHour, } = getIstanbulTimeParts(nowMs);
    const activeCourseOrgId = typeof userData.activeCourseOrgId === 'string' && userData.activeCourseOrgId.trim()
        ? userData.activeCourseOrgId.trim()
        : null;
    const activeCoachOrgId = typeof userData.activeCoachOrgId === 'string' && userData.activeCoachOrgId.trim()
        ? userData.activeCoachOrgId.trim()
        : null;
    const activeCoachId = typeof userData.activeCoachId === 'string' && userData.activeCoachId.trim()
        ? userData.activeCoachId.trim()
        : null;
    const rawStreak = (userData.streakInfo ?? {});
    let currentStreak = Math.max(0, Math.floor(Number(rawStreak.currentStreak ?? rawStreak.count ?? 0) || 0));
    let longestStreak = Math.max(currentStreak, Math.floor(Number(rawStreak.longestStreak ?? currentStreak) || 0));
    let freezeCount = Math.max(0, Math.min(MAX_FREEZE_COUNT, Math.floor(Number(rawStreak.freezeCount ?? rawStreak.freezeRights ?? 0) || 0)));
    const lastCalculated = typeof rawStreak.lastStreakCalculatedDate === 'string' &&
        rawStreak.lastStreakCalculatedDate.length >= 10
        ? rawStreak.lastStreakCalculatedDate.slice(0, 10)
        : typeof rawStreak.lastActivityDate === 'string' &&
            rawStreak.lastActivityDate.length >= 10
            ? rawStreak.lastActivityDate.slice(0, 10)
            : null;
    const frozenDatesSet = new Set(Array.isArray(rawStreak.frozenDates)
        ? rawStreak.frozenDates.filter((d) => typeof d === 'string')
        : []);
    // =========================================================================
    // BÖLÜM A: İdempotent Seri & Dondurma Hesabı (Son 30 güne kadar batch getAll)
    // =========================================================================
    const streakDatesToEvaluate = [];
    if (!lastCalculated || lastCalculated < yesterdayIso) {
        const oldestAllowed = addDaysIso(yesterdayIso, -29);
        const startDate = lastCalculated
            ? addDaysIso(lastCalculated, 1) < oldestAllowed
                ? oldestAllowed
                : addDaysIso(lastCalculated, 1)
            : yesterdayIso;
        let cursor = startDate;
        while (cursor <= yesterdayIso && streakDatesToEvaluate.length < 30) {
            streakDatesToEvaluate.push(cursor);
            cursor = addDaysIso(cursor, 1);
        }
    }
    // Son 14 gün + bugün + yarın programlarını tek seferde çek (sıfır N+1)
    const last14Dates = [];
    for (let i = 1; i <= 14; i += 1) {
        last14Dates.push(addDaysIso(todayIso, -i));
    }
    const allDatesToFetch = Array.from(new Set([...streakDatesToEvaluate, ...last14Dates, todayIso, tomorrowIso]));
    const programRefs = allDatesToFetch.map((dateIso) => firebase_admin_js_1.db.collection('daily_programs').doc(`${uid}_${dateIso}`));
    const programSnaps = programRefs.length > 0 ? await firebase_admin_js_1.db.getAll(...programRefs) : [];
    const programMap = new Map();
    for (let i = 0; i < allDatesToFetch.length; i += 1) {
        const snap = programSnaps[i];
        const dateIso = allDatesToFetch[i];
        if (snap?.exists && dateIso) {
            programMap.set(dateIso, (snap.data() ?? {}));
        }
    }
    for (const dateIso of streakDatesToEvaluate) {
        const stats = computeProgramStats(programMap.get(dateIso));
        if (!stats.isPublished || stats.totalTasks === 0) {
            // Görev atanmamış dinlenme günü: seri korunur
            continue;
        }
        if (stats.completionPercent >= STREAK_MIN_PERCENT) {
            currentStreak += 1;
            if (currentStreak > longestStreak) {
                longestStreak = currentStreak;
            }
            if (currentStreak % FREEZE_INTERVAL_DAYS === 0) {
                freezeCount = Math.min(MAX_FREEZE_COUNT, freezeCount + 1);
            }
        }
        else if (freezeCount > 0) {
            freezeCount -= 1;
            frozenDatesSet.add(dateIso);
        }
        else {
            currentStreak = 0;
        }
    }
    // =========================================================================
    // BÖLÜM B: Sonuç Bekleyen Deneme Kontrolü (5 Gün Kuralı)
    // =========================================================================
    const recentExamsSnap = await firebase_admin_js_1.db
        .collection('exam_results')
        .where('studentId', '==', uid)
        .limit(40)
        .get();
    const examResultIds = new Set();
    const examDates = new Set();
    const resourceDateKeys = new Set();
    let weeklyExamCount = 0;
    for (const docSnap of recentExamsSnap.docs) {
        const eData = (docSnap.data() ?? {});
        examResultIds.add(docSnap.id);
        const eDate = typeof eData.examDate === 'string' ? eData.examDate.slice(0, 10) : '';
        if (eDate) {
            examDates.add(eDate);
            if (typeof eData.resourceId === 'string' && eData.resourceId) {
                resourceDateKeys.add(`${eData.resourceId}_${eDate}`);
            }
            if (eDate >= weekStartIso && eDate <= weekEndIso) {
                weeklyExamCount += 1;
            }
        }
    }
    let pendingExamWarningsCount = 0;
    let overdueExamPenaltyCount = 0;
    let newlyPenalizedExamFound = false;
    for (const dateIso of last14Dates) {
        const progData = programMap.get(dateIso);
        const stats = computeProgramStats(progData);
        if (!stats.isPublished || stats.tasks.length === 0)
            continue;
        const daysElapsed = diffDaysIso(dateIso, todayIso);
        if (daysElapsed < 1)
            continue;
        let programMutated = false;
        const updatedTasks = stats.tasks.map((task) => {
            if (!isExamTask(task))
                return task;
            let matched = Boolean(task.examResultId && examResultIds.has(task.examResultId));
            if (!matched) {
                for (let offset = 0; offset <= EXAM_PENALTY_DAYS; offset += 1) {
                    const checkDate = addDaysIso(dateIso, offset);
                    if ((task.resourceId && resourceDateKeys.has(`${task.resourceId}_${checkDate}`)) ||
                        examDates.has(checkDate)) {
                        matched = true;
                        break;
                    }
                }
            }
            if (matched)
                return task;
            if (daysElapsed > EXAM_PENALTY_DAYS) {
                overdueExamPenaltyCount += 1;
                if (task.status !== 'missed_no_result') {
                    newlyPenalizedExamFound = true;
                    programMutated = true;
                    return {
                        ...task,
                        isDone: false,
                        status: 'missed_no_result',
                    };
                }
                return task;
            }
            pendingExamWarningsCount += 1;
            return task;
        });
        if (programMutated) {
            await firebase_admin_js_1.db.collection('daily_programs').doc(`${uid}_${dateIso}`).update({
                tasks: updatedTasks,
                updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
            });
        }
    }
    let generatedRemindersCount = 0;
    if (overdueExamPenaltyCount > 0) {
        currentStreak = 0;
        if (newlyPenalizedExamFound || overdueExamPenaltyCount > 0) {
            const sentPenalty = await sendDeduplicatedStudentReminder(firebase_admin_js_1.db, `exam_penalty_${uid}_${todayIso}`, {
                userId: uid,
                orgId: activeCourseOrgId,
                notifType: 'exam_penalty',
                title: 'Sonuçsuz Deneme Nedeniyle Seri Sıfırlandı',
                message: '5 günü geçen sonucu girilmemiş deneme görevin yapılmadı sayıldı ve çalışma serin sıfırlandı. Eksiklerini tamamlamak için Denemelerim ekranına geçebilirsin.',
                actionLink: '/ogrenci/denemeler',
                dateKey: todayIso,
            });
            if (sentPenalty)
                generatedRemindersCount += 1;
        }
    }
    // =========================================================================
    // BÖLÜM C: Gizli Seri Hesabı (Haftalık >= 1 Deneme VE >= 1 AI Soru)
    // =========================================================================
    let weeklyAiQuestionCount = 0;
    try {
        const chatsSnap = await firebase_admin_js_1.db
            .collection('ai_chats')
            .where('userId', '==', uid)
            .limit(10)
            .get();
        const weekStartTs = firebase_admin_js_1.Timestamp.fromMillis(weekStartUtcMs);
        for (const chatDoc of chatsSnap.docs) {
            const cData = (chatDoc.data() ?? {});
            const updatedMs = toMillisSafe(cData.updatedAt);
            if (updatedMs !== null && updatedMs < weekStartUtcMs) {
                continue;
            }
            const msgSnap = await chatDoc.ref
                .collection('messages')
                .where('createdAt', '>=', weekStartTs)
                .limit(20)
                .get();
            for (const mDoc of msgSnap.docs) {
                const mRole = String((mDoc.data() ?? {}).role ?? '');
                if (mRole === 'user') {
                    weeklyAiQuestionCount += 1;
                }
            }
        }
    }
    catch {
        // İndeks/sorgu sınırlaması halinde güvenli sıfır ile devam et
        weeklyAiQuestionCount = 0;
    }
    const secretStreak = {
        isActive: weeklyExamCount >= 1 && weeklyAiQuestionCount >= 1,
        weeklyExamCount,
        weeklyAiQuestionCount,
        weekStartIso,
    };
    // =========================================================================
    // BÖLÜM D: 5 Akıllı Hatırlatma Bildirimi (daily_notification_logs ile spam korumalı)
    // =========================================================================
    // 1. Abonelik & Yetersiz Bakiye (Bireysel Koçluk Öğrencisi, <= 3 gün)
    if (!activeCoachOrgId && userData.autoRenew === true) {
        const subStatus = String(userData.subscriptionStatus ?? 'none');
        const endMs = toMillisSafe(userData.subscriptionEndDate);
        if ((subStatus === 'active' || subStatus === 'trial') && endMs !== null) {
            const remainingDays = Math.ceil((endMs - nowMs) / DAY_MS);
            const walletBalance = Number(userData.walletBalance ?? 0) || 0;
            const snapObj = (userData.entitlementSnapshot ?? {});
            const renewalCost = Number(snapObj.listPrice ?? snapObj.finalPrice ?? snapObj.minSystemDeduction ?? 0);
            if (remainingDays > 0 && remainingDays <= 3 && renewalCost > 0 && walletBalance < renewalCost) {
                const sent = await sendDeduplicatedStudentReminder(firebase_admin_js_1.db, `sub_low_balance_${uid}_${todayIso}`, {
                    userId: uid,
                    orgId: null,
                    notifType: 'subscription_low_balance',
                    title: 'Otomatik Yenileme İçin Bakiye Yetersiz',
                    message: `Aboneliğinin yenilenmesine ${remainingDays} gün kaldı. Kesintisiz devam etmek için cüzdan bakiyeni koçunla güncelleyebilirsin.`,
                    actionLink: '/ogrenci/abonelikler',
                    dateKey: todayIso,
                });
                if (sent)
                    generatedRemindersCount += 1;
            }
        }
    }
    // 2. Yaklaşan Etkinlik (<= 24 saat)
    try {
        const regsSnap = await firebase_admin_js_1.db
            .collection('event_registrations')
            .where('userId', '==', uid)
            .limit(15)
            .get();
        const activeEventIds = regsSnap.docs
            .map((d) => (d.data() ?? {}))
            .filter((d) => d.status === 'registered' && typeof d.eventId === 'string')
            .map((d) => String(d.eventId));
        if (activeEventIds.length > 0) {
            const eventSnaps = await firebase_admin_js_1.db.getAll(...activeEventIds.map((eid) => firebase_admin_js_1.db.collection('academy_events').doc(eid)));
            const upcomingEvent = eventSnaps
                .filter((s) => s.exists)
                .map((s) => ({ id: s.id, data: (s.data() ?? {}) }))
                .find((ev) => {
                const startMs = toMillisSafe(ev.data.startAt ?? ev.data.eventDate);
                return startMs !== null && startMs > nowMs && startMs - nowMs <= DAY_MS;
            });
            if (upcomingEvent) {
                const evTitle = String(upcomingEvent.data.title ?? 'Akademi Etkinliği');
                const sent = await sendDeduplicatedStudentReminder(firebase_admin_js_1.db, `upcoming_event_${uid}_${upcomingEvent.id}_${todayIso}`, {
                    userId: uid,
                    orgId: activeCourseOrgId,
                    notifType: 'upcoming_event',
                    title: 'Yaklaşan Etkinliğin 24 Saat İçinde Başlıyor',
                    message: `"${evTitle}" etkinliği için son 24 saate girdin. Hazırlıklarını kontrol etmeyi unutma.`,
                    actionLink: '/ogrenci/etkinlikler',
                    dateKey: todayIso,
                });
                if (sent)
                    generatedRemindersCount += 1;
            }
        }
    }
    catch {
        // Etkinlik okuma hatası ana senkronizasyonu bloklamaz
    }
    // 3. Online Eğitim Uyarısı (>= 3 gün ilerleme yok veya erişim bitmek üzere)
    try {
        const enrollSnap = await firebase_admin_js_1.db
            .collection('course_enrollments')
            .where('studentId', '==', uid)
            .limit(15)
            .get();
        const staleEnrollment = enrollSnap.docs.find((d) => {
            const e = (d.data() ?? {});
            const progress = Number(e.progressPercent ?? 0) || 0;
            if (progress >= 100 || (e.status && e.status !== 'active'))
                return false;
            const updatedMs = toMillisSafe(e.updatedAt ?? e.enrolledAt);
            const expiresMs = toMillisSafe(e.expiresAt);
            const stale3Days = updatedMs !== null && nowMs - updatedMs >= 3 * DAY_MS;
            const expiringSoon = expiresMs !== null && expiresMs > nowMs && expiresMs - nowMs <= 3 * DAY_MS;
            return stale3Days || expiringSoon;
        });
        if (staleEnrollment) {
            const sent = await sendDeduplicatedStudentReminder(firebase_admin_js_1.db, `course_nudge_${uid}_${todayIso}`, {
                userId: uid,
                orgId: activeCourseOrgId,
                notifType: 'course_progress_reminder',
                title: 'Online Eğitiminde İlerlemeye Devam Et',
                message: 'Kayıtlı olduğun online eğitimde 3 gündür yeni ders tamamlanmadı. Kaldığın yerden devam ederek hedefini koru.',
                actionLink: '/ogrenci/online-egitimler',
                dateKey: todayIso,
            });
            if (sent)
                generatedRemindersCount += 1;
        }
    }
    catch {
        // Online eğitim okuma hatası ana senkronizasyonu bloklamaz
    }
    // 4. Saat 20:00 Sonrası Bitmemiş Görev Hatırlatması
    const todayStats = computeProgramStats(programMap.get(todayIso));
    if (istanbulHour >= 20 &&
        todayStats.isPublished &&
        todayStats.totalTasks > 0 &&
        todayStats.completedTasks < todayStats.totalTasks) {
        const remainingCount = todayStats.totalTasks - todayStats.completedTasks;
        const sent = await sendDeduplicatedStudentReminder(firebase_admin_js_1.db, `evening_tasks_${uid}_${todayIso}`, {
            userId: uid,
            orgId: activeCourseOrgId,
            notifType: 'evening_unfinished_tasks',
            title: 'Bugün Tamamlanmayan Görevlerin Var',
            message: `Serini korumak için bugünkü programında kalan ${remainingCount} görevi tamamlamayı unutma.`,
            actionLink: '/ogrenci/kocluk',
            dateKey: todayIso,
        });
        if (sent)
            generatedRemindersCount += 1;
    }
    // 5. Yarının Programı Boş Hatırlatması (yalnızca koç/kurum ataması varsa)
    const tomorrowStats = computeProgramStats(programMap.get(tomorrowIso));
    if ((activeCoachId || activeCoachOrgId || activeCourseOrgId) &&
        (!tomorrowStats.isPublished || tomorrowStats.totalTasks === 0)) {
        const sent = await sendDeduplicatedStudentReminder(firebase_admin_js_1.db, `tomorrow_empty_${uid}_${todayIso}`, {
            userId: uid,
            orgId: activeCourseOrgId,
            notifType: 'tomorrow_program_empty',
            title: 'Yarının Çalışma Programı Henüz Boş',
            message: 'Yarının programı henüz boş; koçundan program isteyebilir veya planını güncelleyebilirsin.',
            actionLink: '/ogrenci/kocluk',
            dateKey: todayIso,
        });
        if (sent)
            generatedRemindersCount += 1;
    }
    const updatedStreakInfo = {
        count: currentStreak,
        currentStreak,
        longestStreak,
        freezeRights: freezeCount,
        freezeCount,
        lastActivityDate: typeof rawStreak.lastActivityDate === 'string'
            ? rawStreak.lastActivityDate
            : yesterdayIso,
        lastStreakCalculatedDate: yesterdayIso,
        frozenDates: Array.from(frozenDatesSet).sort().slice(-90),
        secretStreak,
    };
    await userRef.update({
        streakInfo: updatedStreakInfo,
        updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
    });
    const xpTotal = Math.max(0, Math.floor(Number(userData.xp ?? 0) || 0));
    return {
        streakInfo: updatedStreakInfo,
        secretStreak,
        pendingExamWarningsCount,
        overdueExamPenaltyCount,
        xpTotal,
        generatedRemindersCount,
    };
});
//# sourceMappingURL=student-overview-sync.functions.js.map