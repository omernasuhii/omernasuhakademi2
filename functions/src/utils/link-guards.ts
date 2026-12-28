// FILE: functions/src/utils/link-guards.ts
import { HttpsError } from 'firebase-functions/v2/https';
import {
  Timestamp,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';

export type PrepaidTierCode = 'bronze' | 'silver' | 'gold';
export type ProviderRole = 'coach' | 'private_tutor' | 'counselor';
export type ContextType = 'independent' | 'organization';

export interface CoachCyclePricing {
  currency: string;
  coachPrepaid28dPerStudent: number;
  gracePeriodDays: number;
  prepaidTiers: Record<PrepaidTierCode, number>;
}

const DEFAULT_PRICING: CoachCyclePricing = {
  currency: 'TRY',
  coachPrepaid28dPerStudent: 250,
  gracePeriodDays: 7,
  prepaidTiers: {
    bronze: 250,
    silver: 450,
    gold: 750,
  },
};

export function assertValidSegment(
  value: unknown,
  label: string,
  allowUnderscore = false
): string {
  if (typeof value !== 'string') {
    throw new HttpsError('invalid-argument', `${label} metin olmalıdır.`);
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 128) {
    throw new HttpsError('invalid-argument', `${label} geçerli uzunlukta olmalıdır.`);
  }
  if (trimmed.includes('/')) {
    throw new HttpsError('invalid-argument', `${label} "/" karakteri içeremez.`);
  }
  if (!allowUnderscore && trimmed.includes('_')) {
    throw new HttpsError('invalid-argument', `${label} "_" karakteri içeremez.`);
  }
  return trimmed;
}

export function buildDeterministicLinkId(
  studentId: string,
  providerId: string,
  providerRole: ProviderRole,
  contextKey: string
): string {
  const s = assertValidSegment(studentId, 'studentId');
  const p = assertValidSegment(providerId, 'providerId');
  const r = assertValidSegment(providerRole, 'providerRole', true);
  const c = assertValidSegment(contextKey, 'contextKey');
  return `${s}_${p}_${r}_${c}`;
}

export function addDaysToTimestamp(baseTs: Timestamp, days: number): Timestamp {
  const ms = baseTs.toMillis() + Math.max(0, days) * 86_400_000;
  return Timestamp.fromMillis(ms);
}

export function buildTtlTimestamp(days: number): Timestamp {
  return Timestamp.fromMillis(Date.now() + Math.max(1, days) * 86_400_000);
}

export async function getCoachCyclePricing(
  db: Firestore,
  tx?: Transaction
): Promise<CoachCyclePricing> {
  const ref = db.collection('system_settings').doc('financial');
  const snap = tx ? await tx.get(ref) : await ref.get();
  if (!snap.exists) {
    return DEFAULT_PRICING;
  }

  const rawData = snap.data() ?? {};
  const config = (rawData.config ?? {}) as Record<string, unknown>;
  const rawTiers = (config.prepaidTiers ?? {}) as Record<string, unknown>;

  const baseFeeCandidate =
    typeof config.coachPrepaid28dPerStudent === 'number'
      ? config.coachPrepaid28dPerStudent
      : typeof config.perStudentCycleFee === 'number'
        ? config.perStudentCycleFee
        : DEFAULT_PRICING.coachPrepaid28dPerStudent;

  const graceCandidate =
    typeof config.gracePeriodDays === 'number' && config.gracePeriodDays >= 1
      ? Math.round(config.gracePeriodDays)
      : DEFAULT_PRICING.gracePeriodDays;

  const bronze =
    typeof rawTiers.bronze === 'number' && rawTiers.bronze >= 0
      ? rawTiers.bronze
      : baseFeeCandidate;
  const silver =
    typeof rawTiers.silver === 'number' && rawTiers.silver >= 0
      ? rawTiers.silver
      : DEFAULT_PRICING.prepaidTiers.silver;
  const gold =
    typeof rawTiers.gold === 'number' && rawTiers.gold >= 0
      ? rawTiers.gold
      : DEFAULT_PRICING.prepaidTiers.gold;

  return {
    currency:
      typeof config.currency === 'string' && config.currency.trim()
        ? config.currency.trim()
        : DEFAULT_PRICING.currency,
    coachPrepaid28dPerStudent: Math.max(0, baseFeeCandidate),
    gracePeriodDays: graceCandidate,
    prepaidTiers: { bronze, silver, gold },
  };
}

export async function getDiscoveryMaskingEnabled(
  db: Firestore,
  tx?: Transaction
): Promise<boolean> {
  const ref = db.collection('system_settings').doc('security');
  const snap = tx ? await tx.get(ref) : await ref.get();
  if (!snap.exists) {
    return true;
  }
  const config = (snap.data()?.config ?? {}) as Record<string, unknown>;
  return config.discoveryContactMaskingEnabled !== false;
}

/**
 * Kurum İçi Engelleme (Anti-Poaching — Faz 6.13 Çift Yönlü):
 * Öğrencinin dershane/okul kurumu (`activeCourseOrgId`) VEYA dış kurumsal koçluk kurumu
 * (`activeCoachOrgId`) `antiPoachingEnabled === true` ise ve hedef eğitimci o kurumla
 * ilişkiliyse (`affiliatedOrgIds` veya aktif üyelik) bağımsız (`independent`) kanaldan
 * bağ talebi, kod bağlantısı ve onay kesin olarak reddedilir.
 */
export async function assertNoAntiPoachingViolation(
  db: Firestore,
  studentDoc: Record<string, unknown>,
  providerId: string,
  contextType: ContextType,
  tx?: Transaction
): Promise<void> {
  if (contextType !== 'independent') {
    return;
  }

  const orgIdsSet = new Set<string>();
  for (const rawId of [studentDoc.activeCourseOrgId, studentDoc.activeCoachOrgId]) {
    if (typeof rawId === 'string' && rawId.trim()) {
      orgIdsSet.add(rawId.trim());
    }
  }

  const orgIdsToCheck = Array.from(orgIdsSet);
  if (orgIdsToCheck.length === 0) {
    return;
  }

  const providerRef = db.collection('provider_profiles').doc(providerId);
  const providerSnap = tx ? await tx.get(providerRef) : await providerRef.get();
  const providerData = providerSnap.exists ? providerSnap.data() ?? {} : {};
  const affiliatedOrgIds = Array.isArray(providerData.affiliatedOrgIds)
    ? providerData.affiliatedOrgIds.filter((item): item is string => typeof item === 'string')
    : [];

  for (const orgId of orgIdsToCheck) {
    const orgRef = db.collection('organizations').doc(orgId);
    const membershipRef = db.collection('memberships').doc(`${orgId}_${providerId}`);

    const [orgSnap, membershipSnap] = tx
      ? await Promise.all([tx.get(orgRef), tx.get(membershipRef)])
      : await Promise.all([orgRef.get(), membershipRef.get()]);

    if (!orgSnap.exists) {
      continue;
    }

    const orgData = orgSnap.data() ?? {};
    if (orgData.isDeleted === true || orgData.antiPoachingEnabled !== true) {
      continue;
    }

    const isAffiliated = affiliatedOrgIds.includes(orgId);
    const memData = membershipSnap.exists ? membershipSnap.data() ?? {} : {};
    const isActiveOrgMember =
      membershipSnap.exists &&
      memData.isDeleted !== true &&
      memData.status === 'active';

    if (isAffiliated || isActiveOrgMember) {
      throw new HttpsError(
        'permission-denied',
        'ANTI_POACHING_BLOCKED: Aktif olarak kayıtlı olduğunuz kurumun eğitimcisine bağımsız kanaldan bağlanamazsınız.'
      );
    }
  }
}
