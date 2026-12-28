// FILE: src/lib/utils/access-gate-rules.ts
import type {
  MembershipDoc,
  OrganizationDoc,
  StudentUiPolicy,
  UserDoc,
} from '@/lib/types/domains/identity';
import {
  MEMBERSHIP_STATUSES,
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

export type StudentCoachingRelationMode =
  | 'no_coach'
  | 'independent_no_org'
  | 'same_org_coaching'
  | 'org_with_independent_coach'
  | 'external_org_coaching_only'
  | 'dual_org_split';

export interface ResolvedStudentUiPolicy {
  hideBillingAndPricing: boolean;
  hideBillingAndSubscriptions: boolean;
  hidePricingBadges: boolean;
  sourceOrgId: string | null;
  coachingSponsorOrgName: string | null;
  courseOrgName: string | null;
  coachingRelationMode: StudentCoachingRelationMode;
  blockExternalCoachingCodes: boolean;
  isolateExternalDiscovery: boolean;
  hiddenRoutes: string[];
}

export type ConnectionCodeKind =
  | 'focus'
  | 'coach'
  | 'external_org_coaching'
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

  if (isSuperAdmin || profile?.activeRoleContext?.roleId === ROLE_IDS.SUPER_ADMIN) {
    return {
      status: 'allow',
      redirectTo: null,
      onboardingStepHint: 3,
    };
  }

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
    isHqAdmin || roleId === ROLE_IDS.HQ_ADMIN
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

function cleanId(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Saf Fonksiyon: Öğrencinin 5-senaryolu kurum & koçluk ilişki modunu deterministik çözer.
 */
export function resolveStudentCoachingScenario(
  studentUser: Pick<
    UserDoc,
    'activeCourseOrgId' | 'activeCoachId' | 'activeCoachOrgId'
  > | null | undefined
): StudentCoachingRelationMode {
  const courseOrgId = cleanId(studentUser?.activeCourseOrgId);
  const coachOrgId = cleanId(studentUser?.activeCoachOrgId);
  const coachId = cleanId(studentUser?.activeCoachId);

  if (coachOrgId) {
    if (!courseOrgId) {
      return 'external_org_coaching_only'; // Senaryo 4
    }
    if (courseOrgId === coachOrgId) {
      return 'same_org_coaching'; // Senaryo 2
    }
    return 'dual_org_split'; // Senaryo 5
  }

  if (coachId) {
    return courseOrgId ? 'org_with_independent_coach' : 'independent_no_org'; // Senaryo 3 / Senaryo 1
  }

  return 'no_coach';
}

/**
 * Saf Fonksiyon: 5 senaryolu kurum-koç ilişki mimarisine göre öğrencinin
 * bireysel cüzdan/abonelik görünürlüğünü ve kiracı UI politikasını çözer.
 * Tek Ödeme/Cüzdan Gizleme Bayrağı: `activeCoachOrgId != null` (Senaryo 2, 4, 5 gizli; Senaryo 1, 3 AÇIK!).
 */
export function resolveStudentUiPolicy(
  profile: UserDoc | null | undefined,
  courseOrgOrMemberships?:
    | OrganizationDoc
    | readonly MembershipDoc[]
    | null,
  coachOrgDoc?: OrganizationDoc | null
): ResolvedStudentUiPolicy {
  const memberships: readonly MembershipDoc[] = Array.isArray(
    courseOrgOrMemberships
  )
    ? courseOrgOrMemberships
    : [];
  const courseOrg: OrganizationDoc | null =
    courseOrgOrMemberships && !Array.isArray(courseOrgOrMemberships)
      ? (courseOrgOrMemberships as OrganizationDoc)
      : null;

  const courseOrgId = cleanId(profile?.activeCourseOrgId);
  const coachOrgId = cleanId(profile?.activeCoachOrgId);
  const explicitPolicy: StudentUiPolicy | null | undefined = profile?.uiPolicy;

  const hasInstitutionalCoaching = Boolean(coachOrgId);
  const hideBillingAndSubscriptions = hasInstitutionalCoaching;
  const hideBillingAndPricing = hideBillingAndSubscriptions;
  const hidePricingBadges = hideBillingAndSubscriptions;

  const findOrgNameFromMemberships = (orgId: string | null): string | null => {
    if (!orgId || memberships.length === 0) return null;
    const found = memberships.find(
      (m) =>
        m.orgId === orgId &&
        !m.isDeleted &&
        m.status === MEMBERSHIP_STATUSES.ACTIVE
    );
    return found?.orgSnapshot?.name ?? null;
  };

  const courseOrgName = courseOrgId
    ? (courseOrg?.name ?? findOrgNameFromMemberships(courseOrgId))
    : null;

  const coachingSponsorOrgName = hasInstitutionalCoaching
    ? (coachOrgDoc?.name ??
        (courseOrg && courseOrg.id === coachOrgId ? courseOrg.name : null) ??
        findOrgNameFromMemberships(coachOrgId))
    : null;

  const sourceOrgId = hasInstitutionalCoaching
    ? coachOrgId
    : courseOrgId;

  const defaultHiddenRoutes = hideBillingAndSubscriptions
    ? ['/ogrenci/abonelikler']
    : [];

  const hiddenRoutes = Array.from(
    new Set([
      ...defaultHiddenRoutes,
      ...(hideBillingAndSubscriptions &&
      Array.isArray(explicitPolicy?.hiddenRoutes)
        ? explicitPolicy.hiddenRoutes
        : []),
    ])
  );

  const blockExternalCoachingCodes = Boolean(
    courseOrg?.uiPolicy?.blockExternalCoachingCodes
  );
  const isolateExternalDiscovery = Boolean(
    courseOrg?.uiPolicy?.isolateDiscovery ||
      coachOrgDoc?.uiPolicy?.isolateDiscovery
  );

  return {
    hideBillingAndPricing,
    hideBillingAndSubscriptions,
    hidePricingBadges,
    sourceOrgId,
    coachingSponsorOrgName,
    courseOrgName,
    coachingRelationMode: resolveStudentCoachingScenario(profile),
    blockExternalCoachingCodes,
    isolateExternalDiscovery,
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
  if (normalized.startsWith('KKOC-') || normalized.startsWith('EXTCOACH-')) {
    return {
      normalized,
      kind: 'external_org_coaching',
      isValidFormat: normalized.length >= 7,
    };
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
