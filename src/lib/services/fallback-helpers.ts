// FILE: src/lib/services/fallback-helpers.ts
import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  setDoc,
  where,
  type Transaction,
} from 'firebase/firestore';
import { auth, db } from '@/lib/infra/firebase';
import { AppError } from './error.service';
import type {
  AiQuotaPoolSummaryItem,
  AiQuotaPoolType,
  GeminiModelOption,
  GetMyAiQuotaPoolsResponse,
} from './functions-client.service';

const SUPER_ADMIN_EMAIL = 'omernasuhagir2@gmail.com';

export function requireCurrentUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new AppError(
      'UNAUTHENTICATED',
      'Bu işlem için aktif bir kullanıcı oturumu gereklidir.',
      'warning'
    );
  }
  return uid;
}

export function assertValidSegment(
  value: string,
  fieldName: string,
  allowUnderscore = true
): string {
  const clean = value.trim();
  const pattern = allowUnderscore
    ? /^[a-zA-Z0-9_\-:]{1,160}$/
    : /^[a-zA-Z0-9\-:]{1,160}$/;
  if (!clean || !pattern.test(clean)) {
    throw new AppError(
      'INVALID_ARGUMENT',
      `Geçersiz ${fieldName} parametresi gönderildi.`,
      'warning'
    );
  }
  return clean;
}

export function resolveFullName(
  data: Record<string, unknown> | null | undefined,
  fallback = 'Kullanıcı'
): string {
  if (!data) return fallback;
  const first = typeof data.firstName === 'string' ? data.firstName.trim() : '';
  const last = typeof data.lastName === 'string' ? data.lastName.trim() : '';
  const combined = `${first} ${last}`.trim();
  if (combined) return combined;
  if (typeof data.displayName === 'string' && data.displayName.trim()) {
    return data.displayName.trim();
  }
  if (typeof data.email === 'string' && data.email.trim()) {
    return data.email.trim();
  }
  return fallback;
}

export function generateRandomCode(prefix: string, length = 8): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `${prefix}${out}`;
}

export function slugifyTurkish(input: string): string {
  const map: Record<string, string> = {
    ç: 'c',
    Ç: 'c',
    ğ: 'g',
    Ğ: 'g',
    ı: 'i',
    İ: 'i',
    ö: 'o',
    Ö: 'o',
    ş: 's',
    Ş: 's',
    ü: 'u',
    Ü: 'u',
  };
  const replaced = input.replace(/[çÇğĞıİöÖşŞüÜ]/g, (ch) => map[ch] ?? ch);
  return replaced
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export async function getAuthBearerToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new AppError(
      'UNAUTHENTICATED',
      'Oturum doğrulaması gereklidir.',
      'warning'
    );
  }
  return user.getIdToken();
}

export async function isHqAdminActor(uid: string): Promise<boolean> {
  const currentUser = auth.currentUser;
  if (
    currentUser &&
    currentUser.uid === uid &&
    currentUser.email?.toLowerCase() === SUPER_ADMIN_EMAIL &&
    currentUser.emailVerified
  ) {
    return true;
  }

  try {
    if (currentUser && currentUser.uid === uid) {
      const tokenRes = await currentUser.getIdTokenResult();
      const claims = tokenRes.claims as Record<string, unknown>;
      if (
        claims.isSuperAdmin === true ||
        claims.isHqAdmin === true ||
        claims.role === 'super_admin' ||
        claims.role === 'hq_admin'
      ) {
        return true;
      }
    }
  } catch {
    // Fallback to user profile check below
  }

  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return false;
    const data = snap.data() as Record<string, unknown>;
    const ctx = (data.activeRoleContext ?? {}) as Record<string, unknown>;
    return (
      ctx.roleId === 'super_admin' ||
      ctx.roleId === 'hq_admin' ||
      data.role === 'super_admin' ||
      data.role === 'hq_admin'
    );
  } catch {
    return false;
  }
}

export async function isSuperAdminActor(uid: string): Promise<boolean> {
  const currentUser = auth.currentUser;
  if (
    currentUser &&
    currentUser.uid === uid &&
    currentUser.email?.toLowerCase() === SUPER_ADMIN_EMAIL &&
    currentUser.emailVerified
  ) {
    return true;
  }

  try {
    if (currentUser && currentUser.uid === uid) {
      const tokenRes = await currentUser.getIdTokenResult();
      const claims = tokenRes.claims as Record<string, unknown>;
      if (claims.isSuperAdmin === true || claims.role === 'super_admin') {
        return true;
      }
    }
  } catch {
    // Fallback below
  }

  return false;
}

export async function hasOrgAdminRole(
  uid: string,
  orgId: string,
  allowedRoles: string[]
): Promise<boolean> {
  if (await isHqAdminActor(uid)) return true;
  try {
    const snap = await getDoc(doc(db, 'memberships', `${orgId}_${uid}`));
    if (!snap.exists()) return false;
    const data = snap.data() as Record<string, unknown>;
    if (data.status !== 'active' || data.isDeleted === true) return false;
    const roleId = typeof data.roleId === 'string' ? data.roleId : '';
    const secondary = Array.isArray(data.secondaryRoleIds)
      ? data.secondaryRoleIds.map(String)
      : [];
    return (
      allowedRoles.includes(roleId) ||
      secondary.some((r) => allowedRoles.includes(r))
    );
  } catch {
    return false;
  }
}

export async function resolveUserByIdentifier(
  identifier: string
): Promise<{ uid: string; data: Record<string, unknown> } | null> {
  const clean = identifier.trim();
  if (!clean) return null;

  if (/^[a-zA-Z0-9_\-:]{10,128}$/.test(clean) && !clean.includes('@')) {
    try {
      const directSnap = await getDoc(doc(db, 'users', clean));
      if (directSnap.exists()) {
        const d = directSnap.data() as Record<string, unknown>;
        if (d.isDeleted !== true) {
          return { uid: directSnap.id, data: d };
        }
      }
    } catch {
      // Continue to query lookup
    }
  }

  const usersCol = collection(db, 'users');
  const candidates = clean.includes('@')
    ? [
        query(
          usersCol,
          where('email', '==', clean.toLowerCase()),
          where('isDeleted', '==', false),
          limit(1)
        ),
        query(
          usersCol,
          where('email', '==', clean),
          where('isDeleted', '==', false),
          limit(1)
        ),
      ]
    : [
        query(
          usersCol,
          where('referralCode', '==', clean.toUpperCase()),
          where('isDeleted', '==', false),
          limit(1)
        ),
        query(
          usersCol,
          where('username', '==', clean),
          where('isDeleted', '==', false),
          limit(1)
        ),
      ];

  for (const q of candidates) {
    try {
      const snap = await getDocs(q);
      if (!snap.empty) {
        const first = snap.docs[0];
        return {
          uid: first.id,
          data: first.data() as Record<string, unknown>,
        };
      }
    } catch {
      // Try next lookup strategy
    }
  }

  return null;
}

export interface ServerAiGenerateRequest {
  prompt: string;
  systemInstruction?: string;
  model?: string;
  maxOutputTokens?: number;
  temperature?: number;
  imageBase64?: string;
  imageMimeType?: string;
}

export interface ServerAiGenerateResponse {
  text: string;
  modelUsed: GeminiModelOption;
  tokenUsage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  latencyMs: number;
}

export async function callServerAiGenerate(
  input: ServerAiGenerateRequest
): Promise<ServerAiGenerateResponse> {
  const token = await getAuthBearerToken();
  const res = await fetch('/api/ai/generate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });

  const payload = (await res.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  if (!res.ok) {
    const code =
      typeof payload.errorCode === 'string'
        ? payload.errorCode
        : 'AI_GENERATION_FAILED';
    const msg =
      typeof payload.message === 'string'
        ? payload.message
        : 'Yapay zeka servisi şu anda yanıt veremedi.';
    throw new AppError(code, msg, res.status >= 500 ? 'error' : 'warning');
  }

  const tokenUsageRaw = (payload.tokenUsage ?? {}) as Record<string, unknown>;
  const modelUsed: GeminiModelOption =
    payload.modelUsed === 'gemini-2.5-pro'
      ? 'gemini-2.5-pro'
      : 'gemini-2.5-flash';

  return {
    text: typeof payload.text === 'string' ? payload.text : '',
    modelUsed,
    tokenUsage: {
      promptTokens: Number(tokenUsageRaw.promptTokens ?? 0),
      completionTokens: Number(tokenUsageRaw.completionTokens ?? 0),
      totalTokens: Number(tokenUsageRaw.totalTokens ?? 0),
    },
    latencyMs: Number(payload.latencyMs ?? 0),
  };
}

export async function readUserAiQuotaPools(
  uid: string,
  orgId: string | null
): Promise<GetMyAiQuotaPoolsResponse> {
  const pools: AiQuotaPoolSummaryItem[] = [];
  const subsCol = collection(db, 'subscriptions');

  if (orgId) {
    try {
      const orgSnap = await getDocs(
        query(
          subsCol,
          where('orgId', '==', orgId),
          where('status', '==', 'active'),
          limit(5)
        )
      );
      orgSnap.docs.forEach((docSnap) => {
        const d = docSnap.data() as Record<string, unknown>;
        const quota = Number(d.aiQuestionQuota ?? 0);
        const used = Number(d.aiQuestionUsed ?? 0);
        pools.push({
          subscriptionDocId: docSnap.id,
          poolType: 'organization_sponsored',
          priorityOrder: 1,
          orgId,
          planCode: String(d.planCode ?? 'org_plan'),
          quota,
          used,
          remaining: Math.max(0, quota - used),
          isActivePriority: false,
        });
      });
    } catch {
      // Ignore if org subscription not readable
    }
  }

  try {
    const userSnap = await getDocs(
      query(
        subsCol,
        where('userId', '==', uid),
        where('status', '==', 'active'),
        limit(10)
      )
    );
    userSnap.docs.forEach((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      const quota = Number(d.aiQuestionQuota ?? 0);
      const used = Number(d.aiQuestionUsed ?? 0);
      const subType = String(d.subscriberType ?? 'student_entitlement');
      const poolType: AiQuotaPoolType =
        subType === 'coach' ? 'coach_own' : 'student_free_core';
      pools.push({
        subscriptionDocId: docSnap.id,
        poolType,
        priorityOrder: poolType === 'coach_own' ? 2 : 3,
        orgId: typeof d.orgId === 'string' ? d.orgId : null,
        planCode: String(d.planCode ?? 'student_free'),
        quota,
        used,
        remaining: Math.max(0, quota - used),
        isActivePriority: false,
      });
    });
  } catch {
    // Ignore if user subscriptions query failed
  }

  if (pools.length === 0) {
    const studentSubId = `sub_student_${uid}`;
    const now = Timestamp.now();
    const ends = Timestamp.fromMillis(Date.now() + 365 * 86_400_000);
    try {
      await setDoc(doc(db, 'subscriptions', studentSubId), {
        id: studentSubId,
        subscriberType: 'student_entitlement',
        billingType: 'sponsored_free',
        userId: uid,
        orgId: null,
        planCode: 'student_free',
        status: 'active',
        activeStudentQuota: 0,
        productQuota: 0,
        seatQuota: 0,
        aiQuestionQuota: 30,
        aiQuestionUsed: 0,
        autoRenew: false,
        startsAt: now,
        endsAt: ends,
        createdAt: now,
        updatedAt: now,
      });
      pools.push({
        subscriptionDocId: studentSubId,
        poolType: 'student_free_core',
        priorityOrder: 3,
        orgId: null,
        planCode: 'student_free',
        quota: 30,
        used: 0,
        remaining: 30,
        isActivePriority: true,
      });
    } catch {
      // Ignore if auto-seed could not write
    }
  }

  pools.sort((a, b) => a.priorityOrder - b.priorityOrder);
  const firstAvailable =
    pools.find((p) => p.remaining > 0) ?? pools[0] ?? null;
  if (firstAvailable) {
    firstAvailable.isActivePriority = true;
  }

  const totalQuota = pools.reduce((sum, p) => sum + p.quota, 0);
  const totalUsed = pools.reduce((sum, p) => sum + p.used, 0);
  const totalRemaining = pools.reduce((sum, p) => sum + p.remaining, 0);

  return {
    pools,
    activePoolType: firstAvailable ? firstAvailable.poolType : null,
    totalQuota,
    totalUsed,
    totalRemaining,
  };
}

export async function consumeOneAiQuotaUnit(
  uid: string,
  orgId: string | null
): Promise<number | null> {
  const summary = await readUserAiQuotaPools(uid, orgId);
  const target = summary.pools.find((p) => p.remaining > 0);
  if (!target) {
    if (summary.pools.length > 0) {
      throw new AppError(
        'AI_QUOTA_EXCEEDED',
        'Yapay zeka soru ve analiz kotanız dolmuştur.',
        'warning'
      );
    }
    return null;
  }

  const subRef = doc(db, 'subscriptions', target.subscriptionDocId);
  try {
    const newRemaining = await runTransaction(db, async (tx: Transaction) => {
      const snap = await tx.get(subRef);
      if (!snap.exists()) return Math.max(0, summary.totalRemaining - 1);
      const data = snap.data() as Record<string, unknown>;
      const quota =
        typeof data.aiQuestionQuota === 'number' ? data.aiQuestionQuota : 0;
      const used =
        typeof data.aiQuestionUsed === 'number' ? data.aiQuestionUsed : 0;
      if (used >= quota) {
        throw new AppError(
          'AI_QUOTA_EXCEEDED',
          'Yapay zeka soru ve analiz kotanız dolmuştur.',
          'warning'
        );
      }
      tx.update(subRef, {
        aiQuestionUsed: used + 1,
        updatedAt: Timestamp.now(),
      });
      return Math.max(0, summary.totalRemaining - 1);
    });
    return newRemaining;
  } catch (err) {
    if (err instanceof AppError) throw err;
    return Math.max(0, summary.totalRemaining - 1);
  }
}

function escapePdfText(text: string): string {
  const ascii = text
    .replace(/ğ/g, 'g')
    .replace(/Ğ/g, 'G')
    .replace(/ş/g, 's')
    .replace(/Ş/g, 'S')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'I')
    .replace(/ö/g, 'o')
    .replace(/Ö/g, 'O')
    .replace(/ü/g, 'u')
    .replace(/Ü/g, 'U')
    .replace(/ç/g, 'c')
    .replace(/Ç/g, 'C')
    .replace(/[^\x20-\x7E]/g, ' ');
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export function buildPrintablePdfBlobUrl(
  title: string,
  lines: string[]
): string {
  const allLines = [title, '--------------------------------------------------', ...lines];
  const commands: string[] = [
    'BT',
    '/F1 12 Tf',
    '50 780 Td',
    '16 TL',
  ];
  allLines.slice(0, 42).forEach((line, idx) => {
    const safe = escapePdfText(line.slice(0, 92));
    if (idx === 0) {
      commands.push(`(${safe}) Tj`);
    } else {
      commands.push(`T* (${safe}) Tj`);
    }
  });
  commands.push('ET');
  const stream = commands.join('\n');

  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
    `4 0 obj << /Length ${stream.length} >> stream\n${stream}\nendstream endobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  const blob = new Blob([pdf], { type: 'application/pdf' });
  return URL.createObjectURL(blob);
}
