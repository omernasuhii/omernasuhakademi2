// FILE: functions/src/guidance/tercih.functions.ts
import { logger } from 'firebase-functions/v2';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import {
  recordAiUsageLog,
  refundAiQuotaOnFailure,
  reserveAndConsumeAiQuota,
} from '../ai/ai-quota.service.js';
import { callGeminiStructured } from '../ai/gemini-client.js';
import { isSuperAdminActor } from '../auth/staff-permissions.js';
import { GEMINI_SECRETS } from '../config/server-secrets.js';
import { db } from '../infra/firebase-admin.js';

const GUIDANCE_DEPARTMENTS_COLLECTION = 'guidance_departments' as const;
const MAX_FETCH_DOCS = 600;
const MAX_RESULT_LIMIT = 100;

export type ServerGuidanceScoreType = 'SAY' | 'EA' | 'SOZ' | 'DIL' | 'TYT' | 'OTHER';
export type ServerGuidanceUniversityType = 'devlet' | 'vakif' | 'kktc' | 'yurtdisi' | 'other';

export interface ServerGuidanceDepartmentItem {
  id: string;
  programCode: string | null;
  universityName: string;
  universityType: ServerGuidanceUniversityType;
  city: string;
  citySlug: string;
  facultyName: string | null;
  departmentName: string;
  departmentSlug: string;
  scoreType: ServerGuidanceScoreType;
  scholarshipType: string | null;
  educationType: string | null;
  durationYears: number | null;
  year: number | null;
  quota: number | null;
  minScore: number | null;
  minRank: number | null;
}

const VALID_SCORE_TYPES = new Set<string>(['SAY', 'EA', 'SOZ', 'DIL', 'TYT', 'OTHER']);
const VALID_UNI_TYPES = new Set<string>(['devlet', 'vakif', 'kktc', 'yurtdisi', 'other']);

function slugifyTr(raw: string): string {
  return raw
    .trim()
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .replace(/Ğ/g, 'g')
    .replace(/ğ/g, 'g')
    .replace(/Ü/g, 'u')
    .replace(/ü/g, 'u')
    .replace(/Ş/g, 's')
    .replace(/ş/g, 's')
    .replace(/Ö/g, 'o')
    .replace(/ö/g, 'o')
    .replace(/Ç/g, 'c')
    .replace(/ç/g, 'c')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function cleanOptString(v: unknown, maxLen = 120): string | null {
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  return trimmed.length > 0 ? trimmed.slice(0, maxLen) : null;
}

function cleanOptNum(v: unknown, min = 0, max = 5_000_000): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

function mapDocToDepartment(id: string, data: Record<string, unknown>): ServerGuidanceDepartmentItem | null {
  if (data.isDeleted === true || data.isActive === false) return null;
  const universityName = cleanOptString(data.universityName, 180);
  const departmentName = cleanOptString(data.departmentName, 180);
  const city = cleanOptString(data.city, 80);
  if (!universityName || !departmentName || !city) return null;

  const rawScore = cleanOptString(data.scoreType, 16)?.toUpperCase() ?? 'OTHER';
  const scoreType = (VALID_SCORE_TYPES.has(rawScore) ? rawScore : 'OTHER') as ServerGuidanceScoreType;
  const rawUni = cleanOptString(data.universityType, 24)?.toLowerCase() ?? 'other';
  const universityType = (VALID_UNI_TYPES.has(rawUni) ? rawUni : 'other') as ServerGuidanceUniversityType;

  return {
    id,
    programCode: cleanOptString(data.programCode, 32),
    universityName,
    universityType,
    city,
    citySlug: cleanOptString(data.citySlug, 80) ?? slugifyTr(city),
    facultyName: cleanOptString(data.facultyName, 180),
    departmentName,
    departmentSlug: cleanOptString(data.departmentSlug, 180) ?? slugifyTr(departmentName),
    scoreType,
    scholarshipType: cleanOptString(data.scholarshipType, 60),
    educationType: cleanOptString(data.educationType, 60),
    durationYears: cleanOptNum(data.durationYears, 1, 8),
    year: cleanOptNum(data.year, 2015, 2035),
    quota: cleanOptNum(data.quota, 0, 50_000),
    minScore: cleanOptNum(data.minScore, 0, 600),
    minRank: cleanOptNum(data.minRank, 1, 5_000_000),
  };
}

async function fetchCandidateDepartments(params: {
  scoreType: ServerGuidanceScoreType | null;
  citySlug: string | null;
  universityType: ServerGuidanceUniversityType | null;
}): Promise<ServerGuidanceDepartmentItem[]> {
  const col = db.collection(GUIDANCE_DEPARTMENTS_COLLECTION);
  let q = col.where('isActive', '==', true);
  if (params.scoreType) {
    q = col.where('scoreType', '==', params.scoreType);
  } else if (params.citySlug) {
    q = col.where('citySlug', '==', params.citySlug);
  } else if (params.universityType) {
    q = col.where('universityType', '==', params.universityType);
  }

  const snap = await q.limit(MAX_FETCH_DOCS).get();
  const out: ServerGuidanceDepartmentItem[] = [];
  for (const docSnap of snap.docs) {
    const mapped = mapDocToDepartment(docSnap.id, docSnap.data() as Record<string, unknown>);
    if (mapped) out.push(mapped);
  }
  return out;
}

/**
 * Tercih Robotu sunucu tarafı arama, filtreleme, faset ve istatistik motoru.
 * Kilitli `guidance_departments` koleksiyonundan çalışır.
 */
export const searchDepartments = onCall(
  { region: 'europe-west1', timeoutSeconds: 30 },
  async (request) => {
    if (!request.auth?.uid) {
      throw new HttpsError('unauthenticated', 'Tercih Robotu araması için oturum açmanız gerekiyor.');
    }

    const body = (request.data ?? {}) as Record<string, unknown>;
    const rawScore = cleanOptString(body.scoreType, 16)?.toUpperCase() ?? null;
    const scoreType =
      rawScore && rawScore !== 'ALL' && VALID_SCORE_TYPES.has(rawScore)
        ? (rawScore as ServerGuidanceScoreType)
        : null;
    const rawCity = cleanOptString(body.city, 80);
    const citySlug = rawCity && rawCity.toUpperCase() !== 'ALL' ? slugifyTr(rawCity) : null;
    const rawUni = cleanOptString(body.universityType, 24)?.toLowerCase() ?? null;
    const universityType =
      rawUni && rawUni !== 'all' && VALID_UNI_TYPES.has(rawUni)
        ? (rawUni as ServerGuidanceUniversityType)
        : null;
    const scholarshipType = cleanOptString(body.scholarshipType, 60);
    const queryText = cleanOptString(body.queryText, 120);
    const queryTokens = queryText ? slugifyTr(queryText).split('-').filter((tok) => tok.length >= 2) : [];

    const minRank = cleanOptNum(body.minRank, 1, 5_000_000);
    const maxRank = cleanOptNum(body.maxRank, 1, 5_000_000);
    const minScore = cleanOptNum(body.minScore, 0, 600);
    const maxScore = cleanOptNum(body.maxScore, 0, 600);
    const sortBy = cleanOptString(body.sortBy, 32) ?? 'minRank_asc';
    const rawLimit = cleanOptNum(body.limit, 1, MAX_RESULT_LIMIT);
    const limit = rawLimit ? Math.trunc(rawLimit) : 60;

    const candidates = await fetchCandidateDepartments({ scoreType, citySlug, universityType });

    const citySet = new Set<string>();
    const uniTypeSet = new Set<ServerGuidanceUniversityType>();
    const scholarshipSet = new Set<string>();
    for (const item of candidates) {
      citySet.add(item.city);
      uniTypeSet.add(item.universityType);
      if (item.scholarshipType) scholarshipSet.add(item.scholarshipType);
    }

    const filtered = candidates.filter((item) => {
      if (scoreType && item.scoreType !== scoreType) return false;
      if (citySlug && item.citySlug !== citySlug) return false;
      if (universityType && item.universityType !== universityType) return false;
      if (scholarshipType && scholarshipType !== 'ALL' && item.scholarshipType !== scholarshipType) return false;
      if (minRank !== null && (item.minRank === null || item.minRank < minRank)) return false;
      if (maxRank !== null && (item.minRank === null || item.minRank > maxRank)) return false;
      if (minScore !== null && (item.minScore === null || item.minScore < minScore)) return false;
      if (maxScore !== null && (item.minScore === null || item.minScore > maxScore)) return false;

      if (queryTokens.length > 0) {
        const haystack = slugifyTr(
          `${item.universityName} ${item.departmentName} ${item.city} ${item.facultyName ?? ''} ${item.programCode ?? ''}`
        );
        for (const tok of queryTokens) {
          if (!haystack.includes(tok)) return false;
        }
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (sortBy === 'minScore_desc') {
        return (b.minScore ?? -1) - (a.minScore ?? -1) || a.universityName.localeCompare(b.universityName, 'tr');
      }
      if (sortBy === 'university_asc') {
        return a.universityName.localeCompare(b.universityName, 'tr') || a.departmentName.localeCompare(b.departmentName, 'tr');
      }
      return (a.minRank ?? 9_999_999) - (b.minRank ?? 9_999_999) || (b.minScore ?? -1) - (a.minScore ?? -1);
    });

    let lowestRank: number | null = null;
    let highestRank: number | null = null;
    let scoreSum = 0;
    let scoreCount = 0;
    let totalQuota = 0;
    for (const item of filtered) {
      if (item.minRank !== null) {
        lowestRank = lowestRank === null ? item.minRank : Math.min(lowestRank, item.minRank);
        highestRank = highestRank === null ? item.minRank : Math.max(highestRank, item.minRank);
      }
      if (item.minScore !== null) {
        scoreSum += item.minScore;
        scoreCount += 1;
      }
      if (item.quota !== null) totalQuota += item.quota;
    }

    return {
      items: filtered.slice(0, limit),
      totalMatched: filtered.length,
      facets: {
        cities: Array.from(citySet).sort((a, b) => a.localeCompare(b, 'tr')),
        universityTypes: Array.from(uniTypeSet),
        scholarshipTypes: Array.from(scholarshipSet).sort((a, b) => a.localeCompare(b, 'tr')),
      },
      stats: {
        minRank: lowestRank,
        maxRank: highestRank,
        avgMinScore: scoreCount > 0 ? Math.round((scoreSum / scoreCount) * 100) / 100 : null,
        totalQuota,
      },
    };
  }
);

function buildDeterministicBuckets(
  candidates: readonly ServerGuidanceDepartmentItem[],
  studentRank: number
): {
  reach: ServerGuidanceDepartmentItem[];
  target: ServerGuidanceDepartmentItem[];
  safe: ServerGuidanceDepartmentItem[];
} {
  const reach: ServerGuidanceDepartmentItem[] = [];
  const target: ServerGuidanceDepartmentItem[] = [];
  const safe: ServerGuidanceDepartmentItem[] = [];

  for (const dept of candidates) {
    if (dept.minRank === null) continue;
    const ratio = dept.minRank / Math.max(1, studentRank);
    if (ratio >= 0.45 && ratio < 0.85 && reach.length < 4) {
      reach.push(dept);
    } else if (ratio >= 0.85 && ratio <= 1.25 && target.length < 5) {
      target.push(dept);
    } else if (ratio > 1.25 && ratio <= 2.2 && safe.length < 4) {
      safe.push(dept);
    }
  }
  return { reach, target, safe };
}

/**
 * Öğrencinin sıralamasına ve tercihlerine göre `guidance_departments` içinden
 * ön-filtreli (Pre-Filtered RBAC RAG) Hayal / Hedef / Güvenli tercih stratejisi üretir.
 */
export const getTercihAiRecommendation = onCall(
  { region: 'europe-west1', timeoutSeconds: 45, secrets: GEMINI_SECRETS },
  async (request) => {
    if (!request.auth?.uid) {
      throw new HttpsError('unauthenticated', 'AI Tercih önerisi için oturum açmanız gerekiyor.');
    }

    const uid = request.auth.uid;
    const isSuperAdmin = await isSuperAdminActor(
      db,
      uid,
      (request.auth.token ?? {}) as Record<string, unknown>
    );
    const body = (request.data ?? {}) as Record<string, unknown>;
    const rawScore = cleanOptString(body.scoreType, 16)?.toUpperCase() ?? 'SAY';
    const scoreType = (VALID_SCORE_TYPES.has(rawScore) ? rawScore : 'SAY') as ServerGuidanceScoreType;
    const studentRank = cleanOptNum(body.studentRank, 1, 3_500_000);
    if (studentRank === null) {
      throw new HttpsError('invalid-argument', 'Geçerli bir tahmini sıralama (1 - 3.500.000) giriniz.');
    }
    const studentScore = cleanOptNum(body.studentScore, 100, 600);
    const orgId = cleanOptString(body.orgId, 80);
    const preferredCities = Array.isArray(body.preferredCities)
      ? body.preferredCities.map((c) => slugifyTr(String(c ?? ''))).filter(Boolean).slice(0, 8)
      : [];
    const preferredKeywords = cleanOptString(body.preferredKeywords, 120);
    const keywordTokens = preferredKeywords
      ? slugifyTr(preferredKeywords).split('-').filter((tok) => tok.length >= 2)
      : [];
    const basketSummary = Array.isArray(body.basket)
      ? body.basket
          .filter((b): b is Record<string, unknown> => b !== null && typeof b === 'object')
          .slice(0, 24)
          .map(
            (b, i) =>
              `${i + 1}. ${cleanOptString(b.universityName, 120) ?? ''} - ${cleanOptString(b.departmentName, 120) ?? ''} (${cleanOptString(b.city, 60) ?? ''}, #${cleanOptNum(b.minRank, 1, 5_000_000) ?? '-'})`
          )
          .join('\n')
      : '';

    const reservation = await reserveAndConsumeAiQuota(db, {
      userId: uid,
      orgId,
      featureKey: 'tercih_ai_recommendation',
      units: 1,
      allowSuperAdminBypass: isSuperAdmin,
    });

    try {
      const allScoreDepts = await fetchCandidateDepartments({
        scoreType,
        citySlug: preferredCities.length === 1 ? preferredCities[0] : null,
        universityType: null,
      });

      const bandMin = Math.max(1, Math.floor(studentRank * 0.45));
      const bandMax = Math.ceil(studentRank * 2.2);

      let narrowed = allScoreDepts.filter((d) => {
        if (d.minRank === null) return false;
        if (d.minRank < bandMin || d.minRank > bandMax) return false;
        if (preferredCities.length > 0 && !preferredCities.includes(d.citySlug)) return false;
        if (keywordTokens.length > 0) {
          const hay = slugifyTr(`${d.universityName} ${d.departmentName}`);
          if (!keywordTokens.some((tok) => hay.includes(tok))) return false;
        }
        return true;
      });

      // Filtre çok daraldıysa şehir/anahtar kelime kısıtını gevşet
      if (narrowed.length < 6) {
        narrowed = allScoreDepts.filter(
          (d) => d.minRank !== null && d.minRank >= bandMin && d.minRank <= bandMax
        );
      }

      narrowed.sort((a, b) => Math.abs((a.minRank ?? 0) - studentRank) - Math.abs((b.minRank ?? 0) - studentRank));
      const topCandidates = narrowed.slice(0, 36);
      const deterministic = buildDeterministicBuckets(topCandidates, studentRank);

      const candidateSummaryLines = topCandidates
        .map(
          (d) =>
            `${d.id} | ${d.universityName} - ${d.departmentName} (${d.city}, ${d.universityType}, Taban Sıra: ${d.minRank ?? '-'}, Puan: ${d.minScore ?? '-'})`
        )
        .join('\n');

      const systemInstruction =
        'Sen Türkiye YKS/ÖSYM tercih danışmanısın. Yalnızca sana verilen aday bölüm listesini kullanarak JSON yanıt ver. ' +
        'JSON şeması: {"coachSummary": string, "strategicTips": string[], "reachIds": string[], "targetIds": string[], "safeIds": string[]}. ' +
        'reachIds: öğrencinin sıralamasından %15-%50 daha iyi iddialı bölümler (en fazla 4), ' +
        'targetIds: sıralamaya yakın gerçekçi bölümler (en fazla 5), ' +
        'safeIds: güvenlik amaçlı daha gerideki bölümler (en fazla 4). Halüsinasyon ID üretme.';

      const userPrompt = [
        `Puan Türü: ${scoreType}`,
        `Öğrenci Sıralaması: ${studentRank}`,
        studentScore !== null ? `Yerleştirme Puanı: ${studentScore}` : null,
        preferredCities.length > 0 ? `Tercih Edilen Şehirler: ${preferredCities.join(', ')}` : null,
        preferredKeywords ? `İlgi Alanı / Bölüm Anahtar Kelimeleri: ${preferredKeywords}` : null,
        basketSummary ? `\nMevcut Tercih Sepeti:\n${basketSummary}` : null,
        '',
        'Aday Bölümler:',
        candidateSummaryLines || '(Katalogda bu aralıkta kayıt bulunamadı)',
      ]
        .filter((line): line is string => line !== null)
        .join('\n');

      const aiResult = await callGeminiStructured({
        taskKind: 'rag_summary',
        systemInstruction,
        userPrompt,
        responseMimeType: 'application/json',
        temperature: 0.3,
        maxOutputTokens: 900,
        actorUserId: uid,
        routeContext: '/ogrenci/rehberlik',
      });

      const byId = new Map(topCandidates.map((c) => [c.id, c]));
      let reach = deterministic.reach;
      let target = deterministic.target;
      let safe = deterministic.safe;
      let coachSummary =
        `${scoreType} puan türünde ${studentRank.toLocaleString('tr-TR')} sıralama için dengeli bir 24'lü tercih sepeti ` +
        `(%25 İddialı/Hayal, %50 Hedef, %25 Güvenli) oluşturmanız önerilir.`;
      let strategicTips: string[] = [
        'İlk 4-5 sırada sıralamanızdan %20-%40 daha yukarıdaki iddialı bölümlere yer verin.',
        'Orta bantta (6-18. sıralar) kendi sıralamanızın ±%20 çevresindeki gerçekçi hedefleri yoğunlaştırın.',
        'Son 4-6 sırada açıkta kalma riskini sıfırlamak için sıralamanızın %30-%80 gerisindeki güvenli bölümleri ekleyin.',
      ];

      try {
        const parsed = JSON.parse(aiResult.text) as Record<string, unknown>;
        if (typeof parsed.coachSummary === 'string' && parsed.coachSummary.trim()) {
          coachSummary = parsed.coachSummary.trim();
        }
        if (Array.isArray(parsed.strategicTips)) {
          const validTips = parsed.strategicTips
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .slice(0, 5);
          if (validTips.length > 0) strategicTips = validTips;
        }
        const pickIds = (arr: unknown): ServerGuidanceDepartmentItem[] =>
          Array.isArray(arr)
            ? arr
                .map((id) => (typeof id === 'string' ? byId.get(id) : undefined))
                .filter((d): d is ServerGuidanceDepartmentItem => d !== undefined)
            : [];
        const aiReach = pickIds(parsed.reachIds);
        const aiTarget = pickIds(parsed.targetIds);
        const aiSafe = pickIds(parsed.safeIds);
        if (aiReach.length > 0) reach = aiReach;
        if (aiTarget.length > 0) target = aiTarget;
        if (aiSafe.length > 0) safe = aiSafe;
      } catch {
        // Emulator stub veya JSON parse hatasında deterministik sıralama bantlarına güvenli geri dönüş
      }

      await recordAiUsageLog(db, {
        userId: uid,
        orgId: reservation.orgId,
        poolType: reservation.poolType,
        subscriptionDocId: reservation.subscriptionDocId,
        featureKey: 'tercih_ai_recommendation',
        modelUsed: aiResult.modelUsed,
        promptTokens: aiResult.tokenUsage.promptTokens,
        completionTokens: aiResult.tokenUsage.completionTokens,
        totalTokens: aiResult.tokenUsage.totalTokens,
        latencyMs: aiResult.latencyMs,
        status: 'success',
        providerMode: aiResult.providerMode,
        summaryText: `${scoreType} #${studentRank} tercih stratejisi`,
      });

      return {
        reach,
        target,
        safe,
        coachSummary,
        strategicTips,
        modelUsed: aiResult.modelUsed,
        providerMode: aiResult.providerMode,
        remainingQuota: reservation.remainingAfter,
      };
    } catch (err) {
      await refundAiQuotaOnFailure(db, reservation);
      logger.error('getTercihAiRecommendation failed', {
        uid,
        scoreType,
        studentRank,
        error: err instanceof Error ? err.message : String(err),
      });
      throw err instanceof HttpsError
        ? err
        : new HttpsError('internal', 'AI Tercih önerisi oluşturulurken bir hata oluştu.');
    }
  }
);
