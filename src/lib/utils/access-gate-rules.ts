// FILE: src/lib/utils/access-gate-rules.ts
import type {
  MembershipDoc,
  StudentUiPolicy,
  UserDoc,
} from '@/lib/types/domains/identity';
import {
  MEMBERSHIP_STATUSES,
  ORG_TYPES,
  ROLE_IDS,
  USER_APPROVAL_STATUSES,
  USER_STATUSES,
} from '@/lib/types/constants';

export type PostLoginGateStatus =
  | 'allow'
  | 'redirect_demo_expired'
  | 'redirect_pending_approval'
  | 'redirect_onboarding'
  | 'redirect_verification';

export interface PostLoginGateEvaluationInput {
  profile: UserDoc | null;
  needsOnboarding: boolean;
  isDemoExpired: boolean;
  bypassPhoneVerification: boolean;
  isSuperAdmin?: boolean;
  isHqAdmin?: boolean;
}

export interface PostLoginGateEvaluationResult {
  status: PostLoginGateStatus;
  redirectTo: string | null;
  onboardingStepHint: 1 | 2 | 3;
}

export interface ResolvedStudentUiPolicy {
  hideBillingAndPricing: boolean;
  sourceOrgId: string | null;
  hiddenRoutes: string[];
}

export type ConnectionCodeKind =
  | 'focus'
  | 'coach'
  | 'tutor'
  | 'organization'
  | 'class'
  | 'referral'
  | 'unknown';

export interface ParsedConnectionCode {
  normalized: string;
  kind: ConnectionCodeKind;
  isValidFormat: boolean;
}

const ROLE_DEFAULT_ROUTES: Record<string, string> = {
  student: '/ogrenci/ozet',
  coach: '/koc/ozet',
  private_tutor: '/ogretmen/ozet',
  parent: '/veli/genel-bakis',
  demo_user: '/demo/baslat',
  super_admin: '/yonetici/ozet',
  hq_admin: '/genel-merkez/ozet',
  institution_admin: '/kurum/ozet',
  library_admin: '/kutuphane/katalog-envanter',
  store_admin: '/magaza/urunler-envanter',
  publisher: '/yayinci/ozet',
  turnstile_desk: '/danisma/canli-gecis',
};

export function getDefaultRouteForProfile(profile: UserDoc | null): string {
  const roleId = profile?.activeRoleContext?.roleId ?? 'student';
  return ROLE_DEFAULT_ROUTES[roleId] ?? '/ogrenci/ozet';
}

/**
 * Saf Fonksiyon: Giriş sonrası kullanıcının sıradaki zorunlu kapısını değerlendirir.
 * Sıra: Demo süresi -> Koç/Eğitimci Onayı -> Öğrenci Adımlı Kurulum -> Telefon Doğrulama -> İzin
 */
export function evaluatePostLoginRoute(
  input: PostLoginGateEvaluationInput
): PostLoginGateEvaluationResult {
  const {
    profile,
    needsOnboarding,
    isDemoExpired,
    bypassPhoneVerification,
    isSuperAdmin,
    isHqAdmin,
  } = input;

  if (isDemoExpired) {
    return {
      status: 'redirect_demo_expired',
      redirectTo: '/demo/paket-gecis',
      onboardingStepHint: 1,
    };
  }

  const roleId = profile?.activeRoleContext?.roleId ?? '';
  const isEducator =
    roleId === ROLE_IDS.COACH || roleId === ROLE_IDS.PRIVATE_TUTOR;

  if (
    profile &&
    isEducator &&
    (profile.approvalStatus === USER_APPROVAL_STATUSES.PENDING ||
      profile.approvalStatus === USER_APPROVAL_STATUSES.REJECTED ||
      profile.status === USER_STATUSES.PENDING_APPROVAL)
  ) {
    return {
      status: 'redirect_pending_approval',
      redirectTo: '/onay-bekleniyor',
      onboardingStepHint: 1,
    };
  }

  const onboardingIncomplete =
    needsOnboarding || !profile || profile.onboardingCompleted === false;

  if (onboardingIncomplete) {
    const rawStep = profile?.onboardingStep;
    const stepHint: 1 | 2 | 3 =
      rawStep === 3 ? 3 : rawStep === 2 ? 2 : 1;
    return {
      status: 'redirect_onboarding',
      redirectTo: '/kayit-tamamla',
      onboardingStepHint: stepHint,
    };
  }

  const isPrivileged = Boolean(
    isSuperAdmin ||
      isHqAdmin ||
      roleId === ROLE_IDS.SUPER_ADMIN ||
      roleId === ROLE_IDS.HQ_ADMIN
  );

  // Eski/seed edilmiş kullanıcılarda (onboardingCompleted === undefined) geriye dönük kilit oluşturma.
  const trackedInNewFlow = profile.onboardingCompleted === true;
  if (
    trackedInNewFlow &&
    !isPrivileged &&
    !bypassPhoneVerification &&
    profile.phoneVerified !== true &&
    profile.phoneVerificationDeferred !== true
  ) {
    return {
      status: 'redirect_verification',
      redirectTo: '/dogrulama',
      onboardingStepHint: 3,
    };
  }

  return {
    status: 'allow',
    redirectTo: null,
    onboardingStepHint: 3,
  };
}

/**
 * Saf Fonksiyon: Kurum (dershane/kolej) öğrencileri için faturalandırma ve fiyatlandırma
 * UI politikasını çözer. Kurum öğrencisine bireysel abonelik/ödeme kartları gösterilmez.
 */
export function resolveStudentUiPolicy(
  profile: UserDoc | null | undefined,
  memberships: readonly MembershipDoc[] = []
): ResolvedStudentUiPolicy {
  const activeInstitutionMembership = memberships.find(
    (m) =>
      m.status === MEMBERSHIP_STATUSES.ACTIVE &&
      !m.isDeleted &&
      m.orgType === ORG_TYPES.INSTITUTION
  );

  const explicitPolicy: StudentUiPolicy | null | undefined = profile?.uiPolicy;
  const sourceOrgId =
    explicitPolicy?.sourceOrgId ??
    profile?.activeCourseOrgId ??
    activeInstitutionMembership?.orgId ??
    null;

  const hideBillingAndPricing = Boolean(
    explicitPolicy?.hideBillingAndPricing ||
      profile?.activeCourseOrgId ||
      activeInstitutionMembership
  );

  const defaultHiddenRoutes = hideBillingAndPricing
    ? ['/ogrenci/abonelikler']
    : [];

  const hiddenRoutes = Array.from(
    new Set([
      ...defaultHiddenRoutes,
      ...(Array.isArray(explicitPolicy?.hiddenRoutes)
        ? explicitPolicy.hiddenRoutes
        : []),
    ])
  );

  return {
    hideBillingAndPricing,
    sourceOrgId,
    hiddenRoutes,
  };
}

export function normalizeConnectionCode(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') {
    return '';
  }
  return raw
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
}

export function classifyConnectionCode(
  raw: string | null | undefined
): ParsedConnectionCode {
  const normalized = normalizeConnectionCode(raw);
  if (!normalized || normalized.length < 3) {
    return { normalized, kind: 'unknown', isValidFormat: false };
  }
  if (normalized === 'FOCUS' || normalized === 'FOCUSON') {
    return { normalized: 'FOCUS', kind: 'focus', isValidFormat: true };
  }
  if (normalized.startsWith('KOC-') || normalized.startsWith('COACH-')) {
    return { normalized, kind: 'coach', isValidFormat: normalized.length >= 6 };
  }
  if (normalized.startsWith('DERS-') || normalized.startsWith('TUTOR-')) {
    return { normalized, kind: 'tutor', isValidFormat: normalized.length >= 7 };
  }
  if (
    normalized.startsWith('KRM-') ||
    normalized.startsWith('KURUM-') ||
    normalized.startsWith('ORG-')
  ) {
    return {
      normalized,
      kind: 'organization',
      isValidFormat: normalized.length >= 6,
    };
  }
  if (normalized.startsWith('SNF-') || normalized.startsWith('CLS-')) {
    return { normalized, kind: 'class', isValidFormat: normalized.length >= 6 };
  }
  if (normalized.startsWith('FOC-')) {
    return { normalized, kind: 'referral', isValidFormat: normalized.length >= 7 };
  }
  // Özel koç kodu (ör. "AHMETKOC", "MATEMATIK2026")
  return {
    normalized,
    kind: 'coach',
    isValidFormat: /^[A-Z0-9_-]{4,24}$/.test(normalized),
  };
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateCodeCandidate(prefix: string, length = 6): string {
  const bytes = new Uint8Array(length);
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.getRandomValues === 'function'
  ) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let suffix = '';
  for (let i = 0; i < length; i += 1) {
    suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  const cleanPrefix = prefix.replace(/-+$/, '').toUpperCase();
  return `${cleanPrefix}-${suffix}`;
}
