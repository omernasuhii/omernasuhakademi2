// FILE: src/lib/services/fallback-program-engagement.service.ts
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import { loadFocusonMasterCatalogPreset } from '@/lib/data/master-catalog/load-focuson-master-bundle';
import { AppError } from './error.service';
import {
  getAuthBearerToken,
  isHqAdminActor,
  requireCurrentUid,
} from './fallback-helpers';
import type {
  AiDistributeWeeklyTasksInput,
  AiDistributeWeeklyTasksResult,
  AuthorizedChatContactDto,
  DistributedYoutubeBlockPlanDto,
  GetPushChannelStatusResult,
  GetTercihAiRecommendationInput,
  GetTercihAiRecommendationResult,
  GuidanceDepartmentDto,
  ListAuthorizedChatContactsResult,
  ListSystemErrorLogsInput,
  ListSystemErrorLogsResult,
  MarkNotificationsReadInput,
  MarkNotificationsReadResult,
  MarkOnboardingTourCompletedInput,
  MarkOnboardingTourCompletedResult,
  SearchDepartmentsInput,
  SearchDepartmentsResult,
  SystemErrorLogDto,
  SystemErrorSeverity,
  SystemErrorSource,
  SystemErrorStatus,
  UpdateSystemErrorLogStatusInput,
  UpdateSystemErrorLogStatusResult,
  UserDeviceSummaryDto,
} from './functions-client.service';

function toIsoOrNull(val: unknown): string | null {
  if (
    val &&
    typeof val === 'object' &&
    'toDate' in val &&
    typeof (val as { toDate: () => Date }).toDate === 'function'
  ) {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string' && val.trim()) return val;
  return null;
}

function normalizeText(value: string): string {
  return value
    .toLocaleLowerCase('tr-TR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export async function fallbackMarkOnboardingTourCompleted(
  input: MarkOnboardingTourCompletedInput
): Promise<MarkOnboardingTourCompletedResult> {
  const uid = requireCurrentUid();
  const tourKey = input.tourKey.trim();
  const version = Math.max(1, Math.trunc(Number(input.version) || 1));
  const outcome = input.outcome === 'skipped' ? 'skipped' : 'completed';
  if (!tourKey) {
    throw new AppError('VALIDATION_FAILED', 'Geçersiz tur anahtarı.');
  }

  const userRef = doc(db, 'users', uid);
  const snap = await getDoc(userRef);
  const existing = (snap.data()?.completedTours ?? {}) as Record<string, unknown>;
  await updateDoc(userRef, {
    completedTours: {
      ...existing,
      [tourKey]: version,
    },
    updatedAt: serverTimestamp(),
  });

  return { saved: true, tourKey, version, outcome };
}

export async function fallbackMarkNotificationsRead(
  input: MarkNotificationsReadInput
): Promise<MarkNotificationsReadResult> {
  const uid = requireCurrentUid();
  let ids = Array.isArray(input.notificationIds)
    ? input.notificationIds.filter((id) => typeof id === 'string' && id.trim())
    : [];

  let hasMore = false;
  if (input.markAll || ids.length === 0) {
    const snap = await getDocs(
      query(
        collection(db, 'notifications'),
        where('userId', '==', uid),
        where('isRead', '==', false),
        limit(40)
      )
    );
    ids = snap.docs.map((d) => d.id);
    hasMore = snap.docs.length >= 40;
  }

  if (ids.length === 0) {
    return { updatedCount: 0, hasMore: false };
  }

  const batch = writeBatch(db);
  for (const notifId of ids.slice(0, 40)) {
    batch.update(doc(db, 'notifications', notifId), { isRead: true });
  }
  await batch.commit();

  return { updatedCount: Math.min(ids.length, 40), hasMore };
}

export async function fallbackGetPushChannelStatus(): Promise<GetPushChannelStatusResult> {
  const uid = requireCurrentUid();
  try {
    const snap = await getDocs(
      query(
        collection(db, 'user_devices'),
        where('userId', '==', uid),
        limit(15)
      )
    );
    const devices: UserDeviceSummaryDto[] = snap.docs
      .filter((d) => d.data().isActive !== false)
      .map((d) => {
        const data = d.data();
        const rawPlatform = String(data.platform ?? 'web');
        const platform =
          rawPlatform === 'android' || rawPlatform === 'ios'
            ? rawPlatform
            : 'web';
        return {
          deviceId: d.id,
          platform,
          deviceLabel:
            typeof data.deviceLabel === 'string' ? data.deviceLabel : null,
          lastSeenAtIso: toIsoOrNull(data.lastSeenAt ?? data.updatedAt),
        };
      });
    return {
      ready: devices.length > 0,
      activeDeviceCount: devices.length,
      devices,
    };
  } catch {
    return { ready: false, activeDeviceCount: 0, devices: [] };
  }
}

export async function fallbackListSystemErrorLogs(
  input: ListSystemErrorLogsInput
): Promise<ListSystemErrorLogsResult> {
  const uid = requireCurrentUid();
  if (!(await isHqAdminActor(uid))) {
    throw new AppError(
      'PERMISSION_DENIED',
      'Hata günlükleri yalnızca HQ yöneticileri tarafından görüntülenebilir.',
      'warning'
    );
  }

  const snap = await getDocs(
    query(
      collection(db, 'error_logs'),
      orderBy('createdAt', 'desc'),
      limit(Math.min(120, Math.max(20, input.limit ?? 60)))
    )
  );

  const counts = {
    open: 0,
    investigating: 0,
    resolved: 0,
    archived: 0,
    criticalOpen: 0,
  };

  const all: SystemErrorLogDto[] = snap.docs.map((d) => {
    const data = d.data();
    const rawStatus = String(data.status ?? 'open');
    const status: SystemErrorStatus =
      rawStatus === 'investigating' ||
      rawStatus === 'resolved' ||
      rawStatus === 'archived'
        ? rawStatus
        : 'open';
    const rawSeverity = String(data.severity ?? 'error');
    const severity: SystemErrorSeverity =
      rawSeverity === 'info' ||
      rawSeverity === 'warning' ||
      rawSeverity === 'critical'
        ? rawSeverity
        : 'error';
    const rawSource = String(data.source ?? 'client_boundary');
    const source: SystemErrorSource =
      rawSource === 'client_boundary' ||
      rawSource === 'client_async' ||
      rawSource === 'client_window' ||
      rawSource === 'server'
        ? rawSource
        : 'client_boundary';

    counts[status] += 1;
    if (status === 'open' && severity === 'critical') {
      counts.criticalOpen += 1;
    }

    const createdAtIso = toIsoOrNull(data.createdAt);
    return {
      id: d.id,
      fingerprint: String(data.fingerprint ?? d.id),
      source,
      severity,
      status,
      route: String(data.routePath ?? data.route ?? '/'),
      message: String(data.errorMessage ?? data.message ?? ''),
      stack: typeof data.stackTrace === 'string' ? data.stackTrace : null,
      componentStack:
        typeof data.componentStack === 'string' ? data.componentStack : null,
      metadata:
        data.metadata && typeof data.metadata === 'object'
          ? (data.metadata as Record<string, unknown>)
          : null,
      userUid: typeof data.userId === 'string' ? data.userId : null,
      userRoleId: typeof data.userRoleId === 'string' ? data.userRoleId : null,
      userAgent: typeof data.userAgent === 'string' ? data.userAgent : null,
      appVersion: typeof data.appVersion === 'string' ? data.appVersion : null,
      occurrenceCount: Number(data.occurrenceCount ?? 1) || 1,
      firstOccurredAtIso: createdAtIso,
      lastOccurredAtIso: toIsoOrNull(data.updatedAt) ?? createdAtIso,
      resolutionNote:
        typeof data.resolutionNote === 'string' ? data.resolutionNote : null,
      resolvedByUid:
        typeof data.resolvedByUid === 'string' ? data.resolvedByUid : null,
      resolvedAtIso: toIsoOrNull(data.resolvedAt),
      isDeleted: Boolean(data.isDeleted),
      createdAtIso,
      updatedAtIso: toIsoOrNull(data.updatedAt),
    };
  });

  const qNorm = input.searchQuery ? normalizeText(input.searchQuery) : '';
  const filtered = all.filter((item) => {
    if (!input.includeArchived && item.status === 'archived') return false;
    if (input.status && input.status !== 'all' && item.status !== input.status) {
      return false;
    }
    if (
      input.severity &&
      input.severity !== 'all' &&
      item.severity !== input.severity
    ) {
      return false;
    }
    if (input.source && input.source !== 'all' && item.source !== input.source) {
      return false;
    }
    if (
      qNorm &&
      !normalizeText(`${item.message} ${item.route} ${item.source}`).includes(
        qNorm
      )
    ) {
      return false;
    }
    return true;
  });

  return {
    items: filtered.slice(0, input.limit ?? 50),
    totalMatched: filtered.length,
    counts,
  };
}

export async function fallbackUpdateSystemErrorLogStatus(
  input: UpdateSystemErrorLogStatusInput
): Promise<UpdateSystemErrorLogStatusResult> {
  const uid = requireCurrentUid();
  if (!(await isHqAdminActor(uid))) {
    throw new AppError(
      'PERMISSION_DENIED',
      'Hata kaydı durumu yalnızca HQ yöneticileri tarafından güncellenebilir.',
      'warning'
    );
  }
  const firestoreStatus = input.status === 'archived' ? 'ignored' : input.status;
  await updateDoc(doc(db, 'error_logs', input.logId), {
    status: firestoreStatus,
  });
  return {
    updated: true,
    logId: input.logId,
    status: input.status,
    isDeleted: input.status === 'archived',
  };
}

export async function fallbackListAuthorizedChatContacts(): Promise<ListAuthorizedChatContactsResult> {
  const uid = requireCurrentUid();
  const contactsMap = new Map<string, AuthorizedChatContactDto>();

  try {
    const [asStudent, asProvider] = await Promise.all([
      getDocs(
        query(
          collection(db, 'student_provider_links'),
          where('studentId', '==', uid),
          limit(20)
        )
      ),
      getDocs(
        query(
          collection(db, 'student_provider_links'),
          where('providerId', '==', uid),
          limit(40)
        )
      ),
    ]);

    for (const d of asStudent.docs) {
      const data = d.data();
      if (data.accessStatus !== 'active' && data.accessStatus !== 'grace_period') {
        continue;
      }
      const peerUid = String(data.providerId ?? '');
      if (!peerUid || peerUid === uid || contactsMap.has(peerUid)) continue;
      const role = data.providerRole === 'private_tutor' ? 'private_tutor' : 'coach';
      contactsMap.set(peerUid, {
        uid: peerUid,
        displayName:
          String(data.providerName ?? '').trim() ||
          (role === 'coach' ? 'Akademik Koçum' : 'Özel Ders Öğretmenim'),
        roleId: role,
        avatarUrl: null,
        contextRole: role,
        relationLabel: role === 'coach' ? 'Aktif Eğitim Koçu' : 'Özel Ders Eğitmeni',
        orgId: typeof data.orgId === 'string' ? data.orgId : null,
        orgName: null,
      });
    }

    for (const d of asProvider.docs) {
      const data = d.data();
      if (data.accessStatus !== 'active' && data.accessStatus !== 'grace_period') {
        continue;
      }
      const peerUid = String(data.studentId ?? '');
      if (!peerUid || peerUid === uid || contactsMap.has(peerUid)) continue;
      contactsMap.set(peerUid, {
        uid: peerUid,
        displayName:
          String(data.studentName ?? '').trim() || `Öğrenci · #${peerUid.slice(0, 6)}`,
        roleId: 'student',
        avatarUrl: null,
        contextRole: 'student',
        relationLabel: 'Aktif Öğrenci',
        orgId: typeof data.orgId === 'string' ? data.orgId : null,
        orgName: null,
      });
    }
  } catch {
    // Non-fatal: return whatever contacts were resolved
  }

  return { contacts: Array.from(contactsMap.values()) };
}

function mapRawDepartment(id: string, raw: Record<string, unknown>): GuidanceDepartmentDto {
  const rawUniType = normalizeText(String(raw.universityType ?? 'devlet'));
  const universityType: GuidanceDepartmentDto['universityType'] =
    rawUniType.includes('vakif')
      ? 'vakif'
      : rawUniType.includes('kktc')
        ? 'kktc'
        : rawUniType.includes('yurt')
          ? 'yurtdisi'
          : rawUniType.includes('devlet')
            ? 'devlet'
            : 'other';

  const rawScoreType = String(raw.scoreType ?? 'SAY').toUpperCase();
  const scoreType: GuidanceDepartmentDto['scoreType'] =
    rawScoreType === 'SAY' ||
    rawScoreType === 'EA' ||
    rawScoreType === 'SOZ' ||
    rawScoreType === 'DIL' ||
    rawScoreType === 'TYT'
      ? rawScoreType
      : 'OTHER';

  const city = String(raw.city ?? '').trim() || 'Belirsiz';
  const departmentName = String(raw.departmentName ?? raw.name ?? '').trim();

  return {
    id,
    programCode:
      typeof raw.programCode === 'string' && raw.programCode.trim()
        ? raw.programCode.trim()
        : null,
    universityName: String(raw.universityName ?? raw.university ?? '').trim(),
    universityType,
    city,
    citySlug: normalizeText(city),
    facultyName: typeof raw.facultyName === 'string' ? raw.facultyName : null,
    departmentName,
    departmentSlug: normalizeText(departmentName),
    scoreType,
    scholarshipType:
      typeof raw.scholarshipType === 'string' ? raw.scholarshipType : null,
    educationType:
      typeof raw.educationType === 'string' ? raw.educationType : null,
    durationYears: Number.isFinite(Number(raw.durationYears))
      ? Number(raw.durationYears)
      : 4,
    year: Number.isFinite(Number(raw.year)) ? Number(raw.year) : 2025,
    quota: Number.isFinite(Number(raw.quota)) ? Number(raw.quota) : null,
    minScore: Number.isFinite(Number(raw.minScore)) ? Number(raw.minScore) : null,
    minRank: Number.isFinite(Number(raw.minRank)) ? Number(raw.minRank) : null,
  };
}

export async function fallbackSearchDepartments(
  input: SearchDepartmentsInput
): Promise<SearchDepartmentsResult> {
  let pool: GuidanceDepartmentDto[] = [];

  try {
    const constraints = [];
    if (input.scoreType && input.scoreType !== 'ALL') {
      constraints.push(where('scoreType', '==', input.scoreType.toUpperCase()));
    }
    constraints.push(limit(300));
    const snap = await getDocs(
      query(collection(db, 'guidance_departments'), ...constraints)
    );
    pool = snap.docs.map((d) =>
      mapRawDepartment(d.id, d.data() as Record<string, unknown>)
    );
  } catch {
    pool = [];
  }

  if (pool.length === 0) {
    try {
      const preset = await loadFocusonMasterCatalogPreset('tercih');
      const parsed: unknown = JSON.parse(preset.payloadText);
      const rawItems: unknown[] = Array.isArray(parsed)
        ? parsed
        : parsed &&
            typeof parsed === 'object' &&
            Array.isArray((parsed as { items?: unknown[] }).items)
          ? ((parsed as { items: unknown[] }).items)
          : [];
      pool = rawItems
        .filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object'))
        .map((row, idx) =>
          mapRawDepartment(String(row.id ?? `bundle_${idx}`), row)
        );
    } catch {
      pool = [];
    }
  }

  const cityNorm = input.city ? normalizeText(input.city) : '';
  const queryNorm = input.queryText ? normalizeText(input.queryText) : '';
  const uniTypeNorm = input.universityType
    ? normalizeText(input.universityType)
    : '';
  const scholarshipNorm = input.scholarshipType
    ? normalizeText(input.scholarshipType)
    : '';

  const filtered = pool.filter((item) => {
    if (
      input.scoreType &&
      input.scoreType !== 'ALL' &&
      item.scoreType !== input.scoreType.toUpperCase()
    ) {
      return false;
    }
    if (cityNorm && item.citySlug !== cityNorm && !item.citySlug.includes(cityNorm)) {
      return false;
    }
    if (uniTypeNorm && uniTypeNorm !== 'all' && item.universityType !== uniTypeNorm) {
      return false;
    }
    if (
      scholarshipNorm &&
      scholarshipNorm !== 'all' &&
      !normalizeText(item.scholarshipType ?? '').includes(scholarshipNorm)
    ) {
      return false;
    }
    if (
      typeof input.minRank === 'number' &&
      item.minRank !== null &&
      item.minRank < input.minRank
    ) {
      return false;
    }
    if (
      typeof input.maxRank === 'number' &&
      item.minRank !== null &&
      item.minRank > input.maxRank
    ) {
      return false;
    }
    if (
      typeof input.minScore === 'number' &&
      item.minScore !== null &&
      item.minScore < input.minScore
    ) {
      return false;
    }
    if (
      typeof input.maxScore === 'number' &&
      item.minScore !== null &&
      item.minScore > input.maxScore
    ) {
      return false;
    }
    if (queryNorm) {
      const hay = normalizeText(
        `${item.universityName} ${item.departmentName} ${item.city} ${item.facultyName ?? ''}`
      );
      if (!hay.includes(queryNorm)) return false;
    }
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    if (input.sortBy === 'minScore_desc') {
      return (b.minScore ?? 0) - (a.minScore ?? 0);
    }
    if (input.sortBy === 'university_asc') {
      return a.universityName.localeCompare(b.universityName, 'tr');
    }
    return (a.minRank ?? 9_999_999) - (b.minRank ?? 9_999_999);
  });

  const cities = Array.from(new Set(pool.map((d) => d.city))).sort((a, b) =>
    a.localeCompare(b, 'tr')
  );
  const universityTypes = Array.from(new Set(pool.map((d) => d.universityType)));
  const scholarshipTypes = Array.from(
    new Set(
      pool
        .map((d) => d.scholarshipType)
        .filter((s): s is string => Boolean(s && s.trim()))
    )
  );

  const ranks = sorted
    .map((d) => d.minRank)
    .filter((r): r is number => typeof r === 'number' && r > 0);
  const scores = sorted
    .map((d) => d.minScore)
    .filter((s): s is number => typeof s === 'number' && s > 0);

  return {
    items: sorted.slice(0, Math.min(200, Math.max(10, input.limit ?? 80))),
    totalMatched: sorted.length,
    facets: { cities, universityTypes, scholarshipTypes },
    stats: {
      minRank: ranks.length > 0 ? Math.min(...ranks) : null,
      maxRank: ranks.length > 0 ? Math.max(...ranks) : null,
      avgMinScore:
        scores.length > 0
          ? Number(
              (scores.reduce((acc, s) => acc + s, 0) / scores.length).toFixed(2)
            )
          : null,
      totalQuota: sorted.reduce((acc, d) => acc + (d.quota ?? 0), 0),
    },
  };
}

export async function fallbackGetTercihAiRecommendation(
  input: GetTercihAiRecommendationInput
): Promise<GetTercihAiRecommendationResult> {
  const token = await getAuthBearerToken();
  const candidatesRes = await fallbackSearchDepartments({
    scoreType: input.scoreType,
    queryText: input.preferredKeywords ?? undefined,
    limit: 60,
  });

  const rank = Math.max(1, Number(input.studentRank) || 50_000);
  const reach: GuidanceDepartmentDto[] = [];
  const target: GuidanceDepartmentDto[] = [];
  const safe: GuidanceDepartmentDto[] = [];

  for (const dept of candidatesRes.items) {
    const r = dept.minRank ?? rank;
    if (r < rank * 0.85) {
      if (reach.length < 5) reach.push(dept);
    } else if (r <= rank * 1.15) {
      if (target.length < 8) target.push(dept);
    } else {
      if (safe.length < 5) safe.push(dept);
    }
  }

  let coachSummary =
    'Sıralamanıza göre erişilebilir hedefler, gerçekçi çekirdek tercihler ve güvenli emniyet bandı dengelendi.';
  let strategicTips: string[] = [
    'İlk 4-5 sırayı hayal/yüksek hedef programlara ayırın.',
    'Orta blokta sıralamanızın ±%15 çevresindeki programları yoğunlaştırın.',
    'Son sıralarda mutlaka kendi sıralamanızın %20+ altında güvenli seçenekler bulundurun.',
  ];
  let modelUsed = 'deterministic-band-engine';
  let providerMode = 'server_express_gemini';

  if (token) {
    try {
      const resp = await fetch('/api/tercih/ai-recommend', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          scoreType: input.scoreType,
          studentRank: rank,
          studentScore: input.studentScore ?? null,
          preferredCities: input.preferredCities ?? [],
          preferredKeywords: input.preferredKeywords ?? '',
          candidates: [...reach, ...target, ...safe].slice(0, 18),
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          coachSummary?: string;
          strategicTips?: string[];
          modelUsed?: string;
        };
        if (data.coachSummary) coachSummary = data.coachSummary;
        if (Array.isArray(data.strategicTips) && data.strategicTips.length > 0) {
          strategicTips = data.strategicTips;
        }
        if (data.modelUsed) modelUsed = data.modelUsed;
      }
    } catch {
      providerMode = 'local_band_fallback';
    }
  }

  return {
    reach,
    target,
    safe,
    coachSummary,
    strategicTips,
    modelUsed,
    providerMode,
    remainingQuota: null,
  };
}

export async function fallbackAiDistributeWeeklyTasks(
  input: AiDistributeWeeklyTasksInput
): Promise<AiDistributeWeeklyTasksResult> {
  const days = (input.selectedDays.length > 0 ? input.selectedDays : [1, 2, 3, 4, 5])
    .filter((d): d is 1 | 2 | 3 | 4 | 5 | 6 | 7 => d >= 1 && d <= 7)
    .sort((a, b) => a - b);

  const orderedVideos = [...input.videos].sort((a, b) => a.position - b.position);
  const maxMin = Math.max(15, input.maxMinutesPerDay || 90);
  const maxVids = Math.max(1, input.maxVideosPerDay || 4);

  const blocks: DistributedYoutubeBlockPlanDto[] = [];
  let cursor = 0;

  for (const dayOfWeek of days) {
    if (cursor >= orderedVideos.length) break;
    const existingLoad = input.existingDayLoadMinutes?.[dayOfWeek] ?? 0;
    const availableMin = Math.max(20, maxMin - Math.min(existingLoad, maxMin * 0.5));
    const bucket: typeof orderedVideos = [];
    let bucketMin = 0;

    while (cursor < orderedVideos.length) {
      const next = orderedVideos[cursor];
      const nextMin = Math.max(5, Math.round(next.durationMinutes || 15));
      if (
        bucket.length > 0 &&
        (bucket.length >= maxVids ||
          (input.mode !== 'by_video_count' && bucketMin + nextMin > availableMin))
      ) {
        break;
      }
      bucket.push(next);
      bucketMin += nextMin;
      cursor += 1;
    }

    if (bucket.length > 0) {
      const first = bucket[0];
      const last = bucket[bucket.length - 1];
      blocks.push({
        dayOfWeek,
        title: `${input.subjectTitle ? `${input.subjectTitle} · ` : ''}${input.playlistTitle} (Video ${first.position}–${last.position})`,
        plannedMinutes: Math.min(360, Math.max(15, bucketMin)),
        videoCount: bucket.length,
        videoStartPosition: first.position,
        videoEndPosition: last.position,
        videoIds: bucket.map((v) => v.videoId),
        videoTitles: bucket.map((v) => v.title),
        firstVideoUrl:
          first.url || `https://www.youtube.com/watch?v=${first.videoId}`,
        coachNote: `Sıralı izlenecek videolar: ${bucket.map((v) => `#${v.position} ${v.title}`).join(' • ')}`,
      });
    }
  }

  const overflow = orderedVideos.slice(cursor);
  const assignedMinutesTotal = blocks.reduce((acc, b) => acc + b.plannedMinutes, 0);
  const overflowMinutesTotal = overflow.reduce(
    (acc, v) => acc + Math.max(5, Math.round(v.durationMinutes || 15)),
    0
  );

  return {
    weekStartIso: input.weekStartIso,
    mode: input.mode,
    aiEnhanced: false,
    blocks,
    assignedVideoCount: cursor,
    assignedMinutesTotal,
    overflowVideoCount: overflow.length,
    overflowMinutesTotal,
    overflowStartPosition: overflow[0]?.position ?? null,
    estimatedWeeksNeeded:
      assignedMinutesTotal > 0
        ? Math.max(
            1,
            Math.ceil((assignedMinutesTotal + overflowMinutesTotal) / assignedMinutesTotal)
          )
        : 1,
  };
}
