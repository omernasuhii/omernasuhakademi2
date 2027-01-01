// FILE: functions/src/student/student-overview-sync.functions.ts
import type { DocumentReference, Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { isSuperAdminActor } from '../auth/staff-permissions.js';
import { db, FieldValue, Timestamp } from '../infra/firebase-admin.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';

const REGION = 'europe-west1';
const ISTANBUL_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const STREAK_MIN_PERCENT = 85;
const FREEZE_INTERVAL_DAYS = 7;
const MAX_FREEZE_COUNT = 3;
const EXAM_PENALTY_DAYS = 5;

interface RawDailyTask {
  id?: string;
  type?: string;
  taskTypeCode?: string;
  metricType?: string;
  title?: string | null;
  subjectId?: string | null;
  resourceId?: string | null;
  examResultId?: string | null;
  isDone?: boolean;
  status?: string;
}

interface SecretStreakPayload {
  isActive: boolean;
  weeklyExamCount: number;
  weeklyAiQuestionCount: number;
  weekStartIso: string;
}

export interface SyncStudentOverviewStateResponse {
  streakInfo: {
    count: number;
    currentStreak: number;
    longestStreak: number;
    freezeRights: number;
    freezeCount: number;
    lastActivityDate: string | null;
    lastStreakCalculatedDate: string;
    frozenDates: string[];
    secretStreak: SecretStreakPayload;
  };
  secretStreak: SecretStreakPayload;
  pendingExamWarningsCount: number;
  overdueExamPenaltyCount: number;
  xpTotal: number;
  generatedRemindersCount: number;
}

function parseIsoUtcMs(iso: string): number {
  const parts = iso.slice(0, 10).split('-').map(Number);
  return Date.UTC(parts[0] || 1970, (parts[1] || 1) - 1, parts[2] || 1);
}

function formatIsoUtcMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function addDaysIso(iso: string, delta: number): string {
  return formatIsoUtcMs(parseIsoUtcMs(iso) + delta * DAY_MS);
}

function diffDaysIso(earlier: string, later: string): number {
  return Math.round((parseIsoUtcMs(later) - parseIsoUtcMs(earlier)) / DAY_MS);
}

function getIstanbulTimeParts(nowMs = Date.now()): {
  todayIso: string;
  yesterdayIso: string;
  tomorrowIso: string;
  weekStartIso: string;
  weekEndIso: string;
  weekStartUtcMs: number;
  istanbulHour: number;
} {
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

function isExamTask(task: RawDailyTask): boolean {
  const tokens = [task.type, task.taskTypeCode, task.metricType]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim().toLowerCase());
  return tokens.some(
    (t) =>
      t === 'exam' ||
      t === 'mock_exam' ||
      t === 'branch_exam' ||
      t === 'general_exam' ||
      t.includes('deneme') ||
      t.includes('exam')
  );
}

function toMillisSafe(val: unknown): number | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toMillis();
  if (
    typeof val === 'object' &&
    val !== null &&
    'toMillis' in val &&
    typeof (val as { toMillis: unknown }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

async function sendDeduplicatedStudentReminder(
  database: Firestore,
  logKey: string,
  payload: {
    userId: string;
    orgId: string | null;
    notifType: string;
    title: string;
    message: string;
    actionLink: string;
    dateKey: string;
  }
): Promise<boolean> {
  const logRef = database.collection('daily_notification_logs').doc(logKey);
  const notifRef = database.collection('notifications').doc();

  return database.runTransaction(async (tx) => {
    const existingLog = await tx.get(logRef);
    if (existingLog.exists) {
      return false;
    }

    const ttl30 = buildTtlTimestamp(30);
    tx.set(logRef, {
      id: logKey,
      userId: payload.userId,
      notifType: payload.notifType,
      dateKey: payload.dateKey,
      notificationId: notifRef.id,
      createdAt: FieldValue.serverTimestamp(),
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
      createdAt: FieldValue.serverTimestamp(),
      expiresAt: ttl30,
    });

    return true;
  });
}

function computeProgramStats(data: Record<string, unknown> | undefined): {
  isPublished: boolean;
  totalTasks: number;
  completedTasks: number;
  completionPercent: number;
  tasks: RawDailyTask[];
} {
  if (!data || data.isPublished !== true) {
    return {
      isPublished: false,
      totalTasks: 0,
      completedTasks: 0,
      completionPercent: 0,
      tasks: [],
    };
  }
  const tasks = Array.isArray(data.tasks) ? (data.tasks as RawDailyTask[]) : [];
  const totalTasks = tasks.length;
  const completedTasks = tasks.filter(
    (t) => t.isDone === true && t.status !== 'missed_no_result'
  ).length;
  const completionPercent =
    totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  return {
    isPublished: true,
    totalTasks,
    completedTasks,
    completionPercent,
    tasks,
  };
}

export const syncStudentOverviewState = onCall(
  { region: REGION, cors: true },
  async (request): Promise<SyncStudentOverviewStateResponse> => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError('unauthenticated', 'Oturum açmanız gerekiyor.');
    }

    const userRef = db.collection('users').doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
      throw new HttpsError('not-found', 'Öğrenci profili bulunamadı.');
    }

    const userData = (userSnap.data() ?? {}) as Record<string, unknown>;
    const activeRoleCtx = (userData.activeRoleContext ?? {}) as Record<string, unknown>;
    const roleId =
      typeof activeRoleCtx.roleId === 'string'
        ? activeRoleCtx.roleId
        : typeof userData.roleId === 'string'
          ? userData.roleId
          : typeof request.auth?.token?.role === 'string'
            ? String(request.auth.token.role)
            : '';

    const isSuperAdmin = await isSuperAdminActor(
      db,
      uid,
      request.auth?.token as Record<string, unknown> | undefined
    );

    if (roleId !== 'student' && !isSuperAdmin) {
      throw new HttpsError(
        'permission-denied',
        'Bu senkronizasyon yalnızca öğrenci hesapları için çalışır.'
      );
    }

    const nowMs = Date.now();
    const {
      todayIso,
      yesterdayIso,
      tomorrowIso,
      weekStartIso,
      weekEndIso,
      weekStartUtcMs,
      istanbulHour,
    } = getIstanbulTimeParts(nowMs);

    const activeCourseOrgId =
      typeof userData.activeCourseOrgId === 'string' && userData.activeCourseOrgId.trim()
        ? userData.activeCourseOrgId.trim()
        : null;
    const activeCoachOrgId =
      typeof userData.activeCoachOrgId === 'string' && userData.activeCoachOrgId.trim()
        ? userData.activeCoachOrgId.trim()
        : null;
    const activeCoachId =
      typeof userData.activeCoachId === 'string' && userData.activeCoachId.trim()
        ? userData.activeCoachId.trim()
        : null;

    const rawStreak = (userData.streakInfo ?? {}) as Record<string, unknown>;
    let currentStreak = Math.max(
      0,
      Math.floor(
        Number(rawStreak.currentStreak ?? rawStreak.count ?? 0) || 0
      )
    );
    let longestStreak = Math.max(
      currentStreak,
      Math.floor(Number(rawStreak.longestStreak ?? currentStreak) || 0)
    );
    let freezeCount = Math.max(
      0,
      Math.min(
        MAX_FREEZE_COUNT,
        Math.floor(
          Number(rawStreak.freezeCount ?? rawStreak.freezeRights ?? 0) || 0
        )
      )
    );
    const lastCalculated =
      typeof rawStreak.lastStreakCalculatedDate === 'string' &&
      rawStreak.lastStreakCalculatedDate.length >= 10
        ? rawStreak.lastStreakCalculatedDate.slice(0, 10)
        : typeof rawStreak.lastActivityDate === 'string' &&
            rawStreak.lastActivityDate.length >= 10
          ? rawStreak.lastActivityDate.slice(0, 10)
          : null;
    const frozenDatesSet = new Set<string>(
      Array.isArray(rawStreak.frozenDates)
        ? rawStreak.frozenDates.filter((d): d is string => typeof d === 'string')
        : []
    );

    // =========================================================================
    // BÖLÜM A: İdempotent Seri & Dondurma Hesabı (Son 30 güne kadar batch getAll)
    // =========================================================================
    const streakDatesToEvaluate: string[] = [];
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
    const last14Dates: string[] = [];
    for (let i = 1; i <= 14; i += 1) {
      last14Dates.push(addDaysIso(todayIso, -i));
    }
    const allDatesToFetch = Array.from(
      new Set([...streakDatesToEvaluate, ...last14Dates, todayIso, tomorrowIso])
    );

    const programRefs: DocumentReference[] = allDatesToFetch.map((dateIso) =>
      db.collection('daily_programs').doc(`${uid}_${dateIso}`)
    );

    const programSnaps =
      programRefs.length > 0 ? await db.getAll(...programRefs) : [];
    const programMap = new Map<string, Record<string, unknown>>();
    for (let i = 0; i < allDatesToFetch.length; i += 1) {
      const snap = programSnaps[i];
      const dateIso = allDatesToFetch[i];
      if (snap?.exists && dateIso) {
        programMap.set(dateIso, (snap.data() ?? {}) as Record<string, unknown>);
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
      } else if (freezeCount > 0) {
        freezeCount -= 1;
        frozenDatesSet.add(dateIso);
      } else {
        currentStreak = 0;
      }
    }

    // =========================================================================
    // BÖLÜM B: Sonuç Bekleyen Deneme Kontrolü (5 Gün Kuralı)
    // =========================================================================
    const recentExamsSnap = await db
      .collection('exam_results')
      .where('studentId', '==', uid)
      .limit(40)
      .get();

    const examResultIds = new Set<string>();
    const examDates = new Set<string>();
    const resourceDateKeys = new Set<string>();
    let weeklyExamCount = 0;

    for (const docSnap of recentExamsSnap.docs) {
      const eData = (docSnap.data() ?? {}) as Record<string, unknown>;
      examResultIds.add(docSnap.id);
      const eDate =
        typeof eData.examDate === 'string' ? eData.examDate.slice(0, 10) : '';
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
      if (!stats.isPublished || stats.tasks.length === 0) continue;

      const daysElapsed = diffDaysIso(dateIso, todayIso);
      if (daysElapsed < 1) continue;

      let programMutated = false;
      const updatedTasks = stats.tasks.map((task) => {
        if (!isExamTask(task)) return task;

        let matched = Boolean(task.examResultId && examResultIds.has(task.examResultId));
        if (!matched) {
          for (let offset = 0; offset <= EXAM_PENALTY_DAYS; offset += 1) {
            const checkDate = addDaysIso(dateIso, offset);
            if (
              (task.resourceId && resourceDateKeys.has(`${task.resourceId}_${checkDate}`)) ||
              examDates.has(checkDate)
            ) {
              matched = true;
              break;
            }
          }
        }

        if (matched) return task;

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
        await db.collection('daily_programs').doc(`${uid}_${dateIso}`).update({
          tasks: updatedTasks,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }

    let generatedRemindersCount = 0;

    if (overdueExamPenaltyCount > 0) {
      currentStreak = 0;
      if (newlyPenalizedExamFound || overdueExamPenaltyCount > 0) {
        const sentPenalty = await sendDeduplicatedStudentReminder(
          db,
          `exam_penalty_${uid}_${todayIso}`,
          {
            userId: uid,
            orgId: activeCourseOrgId,
            notifType: 'exam_penalty',
            title: 'Sonuçsuz Deneme Nedeniyle Seri Sıfırlandı',
            message:
              '5 günü geçen sonucu girilmemiş deneme görevin yapılmadı sayıldı ve çalışma serin sıfırlandı. Eksiklerini tamamlamak için Denemelerim ekranına geçebilirsin.',
            actionLink: '/ogrenci/denemeler',
            dateKey: todayIso,
          }
        );
        if (sentPenalty) generatedRemindersCount += 1;
      }
    }

    // =========================================================================
    // BÖLÜM C: Gizli Seri Hesabı (Haftalık >= 1 Deneme VE >= 1 AI Soru)
    // =========================================================================
    let weeklyAiQuestionCount = 0;
    try {
      const chatsSnap = await db
        .collection('ai_chats')
        .where('userId', '==', uid)
        .limit(10)
        .get();
      const weekStartTs = Timestamp.fromMillis(weekStartUtcMs);

      for (const chatDoc of chatsSnap.docs) {
        const cData = (chatDoc.data() ?? {}) as Record<string, unknown>;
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
    } catch {
      // İndeks/sorgu sınırlaması halinde güvenli sıfır ile devam et
      weeklyAiQuestionCount = 0;
    }

    const secretStreak: SecretStreakPayload = {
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
        const snapObj = (userData.entitlementSnapshot ?? {}) as Record<string, unknown>;
        const renewalCost = Number(
          snapObj.listPrice ?? snapObj.finalPrice ?? snapObj.minSystemDeduction ?? 0
        );
        if (remainingDays > 0 && remainingDays <= 3 && renewalCost > 0 && walletBalance < renewalCost) {
          const sent = await sendDeduplicatedStudentReminder(
            db,
            `sub_low_balance_${uid}_${todayIso}`,
            {
              userId: uid,
              orgId: null,
              notifType: 'subscription_low_balance',
              title: 'Otomatik Yenileme İçin Bakiye Yetersiz',
              message: `Aboneliğinin yenilenmesine ${remainingDays} gün kaldı. Kesintisiz devam etmek için cüzdan bakiyeni koçunla güncelleyebilirsin.`,
              actionLink: '/ogrenci/abonelikler',
              dateKey: todayIso,
            }
          );
          if (sent) generatedRemindersCount += 1;
        }
      }
    }

    // 2. Yaklaşan Etkinlik (<= 24 saat)
    try {
      const regsSnap = await db
        .collection('event_registrations')
        .where('userId', '==', uid)
        .limit(15)
        .get();
      const activeEventIds = regsSnap.docs
        .map((d) => (d.data() ?? {}) as Record<string, unknown>)
        .filter((d) => d.status === 'registered' && typeof d.eventId === 'string')
        .map((d) => String(d.eventId));

      if (activeEventIds.length > 0) {
        const eventSnaps = await db.getAll(
          ...activeEventIds.map((eid) => db.collection('academy_events').doc(eid))
        );
        const upcomingEvent = eventSnaps
          .filter((s) => s.exists)
          .map((s) => ({ id: s.id, data: (s.data() ?? {}) as Record<string, unknown> }))
          .find((ev) => {
            const startMs = toMillisSafe(ev.data.startAt ?? ev.data.eventDate);
            return startMs !== null && startMs > nowMs && startMs - nowMs <= DAY_MS;
          });

        if (upcomingEvent) {
          const evTitle = String(upcomingEvent.data.title ?? 'Akademi Etkinliği');
          const sent = await sendDeduplicatedStudentReminder(
            db,
            `upcoming_event_${uid}_${upcomingEvent.id}_${todayIso}`,
            {
              userId: uid,
              orgId: activeCourseOrgId,
              notifType: 'upcoming_event',
              title: 'Yaklaşan Etkinliğin 24 Saat İçinde Başlıyor',
              message: `"${evTitle}" etkinliği için son 24 saate girdin. Hazırlıklarını kontrol etmeyi unutma.`,
              actionLink: '/ogrenci/etkinlikler',
              dateKey: todayIso,
            }
          );
          if (sent) generatedRemindersCount += 1;
        }
      }
    } catch {
      // Etkinlik okuma hatası ana senkronizasyonu bloklamaz
    }

    // 3. Online Eğitim Uyarısı (>= 3 gün ilerleme yok veya erişim bitmek üzere)
    try {
      const enrollSnap = await db
        .collection('course_enrollments')
        .where('studentId', '==', uid)
        .limit(15)
        .get();
      const staleEnrollment = enrollSnap.docs.find((d) => {
        const e = (d.data() ?? {}) as Record<string, unknown>;
        const progress = Number(e.progressPercent ?? 0) || 0;
        if (progress >= 100 || (e.status && e.status !== 'active')) return false;
        const updatedMs = toMillisSafe(e.updatedAt ?? e.enrolledAt);
        const expiresMs = toMillisSafe(e.expiresAt);
        const stale3Days = updatedMs !== null && nowMs - updatedMs >= 3 * DAY_MS;
        const expiringSoon =
          expiresMs !== null && expiresMs > nowMs && expiresMs - nowMs <= 3 * DAY_MS;
        return stale3Days || expiringSoon;
      });

      if (staleEnrollment) {
        const sent = await sendDeduplicatedStudentReminder(
          db,
          `course_nudge_${uid}_${todayIso}`,
          {
            userId: uid,
            orgId: activeCourseOrgId,
            notifType: 'course_progress_reminder',
            title: 'Online Eğitiminde İlerlemeye Devam Et',
            message:
              'Kayıtlı olduğun online eğitimde 3 gündür yeni ders tamamlanmadı. Kaldığın yerden devam ederek hedefini koru.',
            actionLink: '/ogrenci/online-egitimler',
            dateKey: todayIso,
          }
        );
        if (sent) generatedRemindersCount += 1;
      }
    } catch {
      // Online eğitim okuma hatası ana senkronizasyonu bloklamaz
    }

    // 4. Saat 20:00 Sonrası Bitmemiş Görev Hatırlatması
    const todayStats = computeProgramStats(programMap.get(todayIso));
    if (
      istanbulHour >= 20 &&
      todayStats.isPublished &&
      todayStats.totalTasks > 0 &&
      todayStats.completedTasks < todayStats.totalTasks
    ) {
      const remainingCount = todayStats.totalTasks - todayStats.completedTasks;
      const sent = await sendDeduplicatedStudentReminder(
        db,
        `evening_tasks_${uid}_${todayIso}`,
        {
          userId: uid,
          orgId: activeCourseOrgId,
          notifType: 'evening_unfinished_tasks',
          title: 'Bugün Tamamlanmayan Görevlerin Var',
          message: `Serini korumak için bugünkü programında kalan ${remainingCount} görevi tamamlamayı unutma.`,
          actionLink: '/ogrenci/kocluk',
          dateKey: todayIso,
        }
      );
      if (sent) generatedRemindersCount += 1;
    }

    // 5. Yarının Programı Boş Hatırlatması (yalnızca koç/kurum ataması varsa)
    const tomorrowStats = computeProgramStats(programMap.get(tomorrowIso));
    if (
      (activeCoachId || activeCoachOrgId || activeCourseOrgId) &&
      (!tomorrowStats.isPublished || tomorrowStats.totalTasks === 0)
    ) {
      const sent = await sendDeduplicatedStudentReminder(
        db,
        `tomorrow_empty_${uid}_${todayIso}`,
        {
          userId: uid,
          orgId: activeCourseOrgId,
          notifType: 'tomorrow_program_empty',
          title: 'Yarının Çalışma Programı Henüz Boş',
          message:
            'Yarının programı henüz boş; koçundan program isteyebilir veya planını güncelleyebilirsin.',
          actionLink: '/ogrenci/kocluk',
          dateKey: todayIso,
        }
      );
      if (sent) generatedRemindersCount += 1;
    }

    const updatedStreakInfo = {
      count: currentStreak,
      currentStreak,
      longestStreak,
      freezeRights: freezeCount,
      freezeCount,
      lastActivityDate:
        typeof rawStreak.lastActivityDate === 'string'
          ? rawStreak.lastActivityDate
          : yesterdayIso,
      lastStreakCalculatedDate: yesterdayIso,
      frozenDates: Array.from(frozenDatesSet).sort().slice(-90),
      secretStreak,
    };

    await userRef.update({
      streakInfo: updatedStreakInfo,
      updatedAt: FieldValue.serverTimestamp(),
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
  }
);
