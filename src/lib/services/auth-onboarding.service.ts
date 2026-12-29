// FILE: src/lib/services/auth-onboarding.service.ts
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  type UserCredential,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  doc,
  getDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '@/lib/infra/firebase';
import {
  callCompleteUserOnboarding,
  type CompleteUserOnboardingInput,
  type CompleteUserOnboardingResult,
  type SelfOnboardingRoleId,
} from '@/lib/services/functions-client.service';
import { firestoreService } from '@/lib/services/firestore.service';
import { AppError, errorService } from '@/lib/services/error.service';
import { authStore } from '@/lib/stores/auth.store';
import type { CurriculumLevelDoc } from '@/lib/types/schema';

const REFERRAL_SESSION_KEY = 'focuson_captured_referral_code';

const PUBLIC_ALLOWED_ROLES: ReadonlySet<SelfOnboardingRoleId> = new Set([
  'student',
  'coach',
  'private_tutor',
  'parent',
  'institution_admin',
  'library_admin',
  'store_admin',
  'publisher',
  'demo_user',
]);

const APPROVAL_GATED_ROLES: ReadonlySet<SelfOnboardingRoleId> = new Set([
  'coach',
  'private_tutor',
  'institution_admin',
  'library_admin',
  'store_admin',
  'publisher',
]);

const ROLE_DEFAULT_ROUTES: Record<string, string> = {
  student: '/ogrenci/ozet',
  coach: '/koc/ozet',
  private_tutor: '/ogretmen/ozet',
  parent: '/veli/genel-bakis',
  institution_admin: '/kurum/ozet',
  library_admin: '/kutuphane/katalog-envanter',
  store_admin: '/magaza/urunler-envanter',
  publisher: '/yayinci/ozet',
  turnstile_desk: '/danisma/canli-gecis',
  hq_admin: '/genel-merkez/ozet',
  demo_user: '/demo/baslat',
  super_admin: '/yonetici/ozet',
};

const REFERRAL_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateClientReferralCode(): string {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 6; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += REFERRAL_ALPHABET[bytes[i] % REFERRAL_ALPHABET.length];
  }
  return `FOC-${suffix}`;
}

export type PasswordStrengthLevel = 'weak' | 'medium' | 'strong';

export interface PasswordStrengthResult {
  level: PasswordStrengthLevel;
  score: number;
  hasMinLength: boolean;
  hasLetter: boolean;
  hasDigit: boolean;
  isValid: boolean;
}

export function evaluatePasswordStrength(
  password: string
): PasswordStrengthResult {
  const hasMinLength = password.length >= 6;
  const hasLetter = /[A-Za-zÇĞİÖŞÜçğıöşü]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  const hasMixedCase =
    /[A-ZÇĞİÖŞÜ]/.test(password) && /[a-zçğıöşü]/.test(password);
  const hasSymbol = /[^A-Za-z0-9ÇĞİÖŞÜçğıöşü\s]/.test(password);
  const isLong = password.length >= 10;

  let score = 0;
  if (hasMinLength) score += 1;
  if (hasLetter && hasDigit) score += 1;
  if (hasMixedCase || hasSymbol || isLong) score += 1;

  const isValid = hasMinLength;
  const level: PasswordStrengthLevel =
    !isValid || score <= 1 ? 'weak' : score === 2 ? 'medium' : 'strong';

  return {
    level,
    score,
    hasMinLength,
    hasLetter,
    hasDigit,
    isValid,
  };
}

export function mapFirebaseAuthErrorToKey(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code ?? '').toLowerCase()
      : '';

  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found' ||
    code === 'auth/invalid-login-credentials'
  ) {
    return 'authErrors.invalid_credential';
  }
  if (code === 'auth/invalid-email') {
    return 'authErrors.invalid_email';
  }
  if (code === 'auth/email-already-in-use') {
    return 'authErrors.email_already_in_use';
  }
  if (code === 'auth/weak-password') {
    return 'authErrors.weak_password';
  }
  if (code === 'auth/too-many-requests') {
    return 'authErrors.too_many_requests';
  }
  if (code === 'auth/user-disabled') {
    return 'authErrors.user_disabled';
  }
  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request'
  ) {
    return 'authErrors.popup_closed';
  }
  if (code === 'auth/popup-blocked') {
    return 'authErrors.popup_blocked';
  }
  if (code === 'auth/network-request-failed') {
    return 'authErrors.network_error';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'authErrors.operation_not_allowed';
  }
  if (code === 'role_not_allowed') {
    return 'authErrors.role_not_allowed';
  }
  if (code === 'functions_unavailable') {
    return 'authErrors.functions_unavailable';
  }
  return 'authErrors.unknown';
}

export function captureReferralFromUrl(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const rawRef = params.get('ref')?.trim();
    if (!rawRef) {
      return getCapturedReferral();
    }
    const normalized = rawRef.toUpperCase().slice(0, 32);
    if (/^[A-Z0-9_-]{3,32}$/.test(normalized)) {
      window.sessionStorage.setItem(REFERRAL_SESSION_KEY, normalized);
      return normalized;
    }
  } catch {
    return null;
  }
  return getCapturedReferral();
}

export function getCapturedReferral(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return window.sessionStorage.getItem(REFERRAL_SESSION_KEY);
  } catch {
    return null;
  }
}

export function consumeCapturedReferral(): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.sessionStorage.removeItem(REFERRAL_SESSION_KEY);
  } catch {
    // sessionStorage erişimi engelliyse sessizce geç
  }
}

export function splitDisplayName(displayName: string | null | undefined): {
  firstName: string;
  lastName: string;
} {
  const cleaned = (displayName ?? '').trim().replace(/\s+/g, ' ');
  if (!cleaned) {
    return { firstName: '', lastName: '' };
  }
  const parts = cleaned.split(' ');
  if (parts.length === 1) {
    return { firstName: parts[0], lastName: '' };
  }
  return {
    firstName: parts.slice(0, -1).join(' '),
    lastName: parts[parts.length - 1],
  };
}

export async function signInWithEmailPassword(
  email: string,
  password: string
): Promise<UserCredential> {
  const normalizedEmail = email.trim().toLowerCase();
  return signInWithEmailAndPassword(auth, normalizedEmail, password);
}

export async function registerWithEmailPassword(
  email: string,
  password: string
): Promise<UserCredential> {
  const normalizedEmail = email.trim().toLowerCase();
  const strength = evaluatePasswordStrength(password);
  if (!strength.isValid) {
    const err = new Error('Weak password') as Error & { code?: string };
    err.code = 'auth/weak-password';
    throw err;
  }
  return createUserWithEmailAndPassword(auth, normalizedEmail, password);
}

/**
 * Minimal kimlik doğrulama: yalnızca çıplak GoogleAuthProvider kullanır.
 * 16 izole Google Workspace/Drive/Calendar/Tasks scope'undan hiçbirini istemez.
 */
export async function signInWithGoogleMinimal(): Promise<UserCredential> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return signInWithPopup(auth, provider);
}

/**
 * Ortak Giriş (/giris) kapısı için: Google kullanıcısının Firestore users/{uid} kaydı yoksa
 * oturumu anında kapatır ve otomatik hesap oluşturulmasını engeller.
 */
export async function checkGoogleUserRegisteredOrSignOut(
  uid: string
): Promise<boolean> {
  const userDoc = await firestoreService.getById('users', uid).catch(() => null);
  if (!userDoc || userDoc.isDeleted === true) {
    await signOutAndClearStores();
    return false;
  }
  return true;
}

export async function sendPasswordReset(email: string): Promise<void> {
  const normalizedEmail = email.trim().toLowerCase();
  await sendPasswordResetEmail(auth, normalizedEmail);
}

export async function signOutAndClearStores(): Promise<void> {
  try {
    await authStore.signOut();
  } catch (err) {
    await errorService.capture(err, {
      source: 'client',
      severity: 'warning',
      routePath: '/',
      operation: 'signOutAndClearStores',
    });
  }
}

export async function completeOnboardingViaRulesEnforcedBatch(
  input: CompleteUserOnboardingInput
): Promise<CompleteUserOnboardingResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new AppError(
      'UNAUTHENTICATED',
      'Oturum doğrulaması gereklidir.',
      'warning'
    );
  }

  const uid = currentUser.uid;
  const authState = authStore.getState();
  const isSuperAdmin = authState.claims.isSuperAdmin;

  if (
    !PUBLIC_ALLOWED_ROLES.has(input.selectedRole) &&
    !(input.selectedRole === 'super_admin' && isSuperAdmin)
  ) {
    throw new AppError(
      'ROLE_NOT_ALLOWED',
      'Seçilen rol bireysel kurulum ile atanamaz.',
      'warning'
    );
  }

  // İdempotans: users/{uid} zaten varsa üzerine yazma
  const existingProfile = await firestoreService
    .getById('users', uid)
    .catch(() => null);
  if (existingProfile && existingProfile.isDeleted !== true) {
    const existingRole =
      existingProfile.activeRoleContext?.roleId ?? 'student';
    return {
      alreadyOnboarded: true,
      defaultRoute: ROLE_DEFAULT_ROUTES[existingRole] ?? '/ogrenci/ozet',
      roleId: existingRole,
      referralCode: existingProfile.referralCode ?? null,
    };
  }

  const [systemSetting, rulesSetting, existingWalletSnap, existingProviderSnap, existingSubSnap] =
    await Promise.all([
      firestoreService.getById('system_settings', 'system').catch(() => null),
      firestoreService
        .getById('system_settings', 'curriculum_rules')
        .catch(() => null),
      getDoc(doc(db, 'wallets', uid)).catch(() => null),
      getDoc(doc(db, 'provider_profiles', uid)).catch(() => null),
      getDoc(doc(db, 'subscriptions', `sub_student_${uid}`)).catch(() => null),
    ]);

  const sysCfg = (systemSetting?.config ?? {}) as Record<string, unknown>;
  const rulesCfg = (rulesSetting?.config ?? {}) as Record<string, unknown>;
  const demoHours =
    typeof sysCfg.demoDurationHours === 'number' &&
    sysCfg.demoDurationHours >= 1 &&
    sysCfg.demoDurationHours <= 720
      ? Math.round(sysCfg.demoDurationHours)
      : 48;
  const freeAiQuota =
    typeof rulesCfg.freeStudentDefaultAiQuota === 'number' &&
    rulesCfg.freeStudentDefaultAiQuota >= 0 &&
    rulesCfg.freeStudentDefaultAiQuota <= 50
      ? Math.round(rulesCfg.freeStudentDefaultAiQuota)
      : 20;

  const now = Timestamp.now();
  const isDemo = input.selectedRole === 'demo_user';
  const isProvider =
    input.selectedRole === 'coach' || input.selectedRole === 'private_tutor';
  const requiresApproval = APPROVAL_GATED_ROLES.has(input.selectedRole);
  const referralCode = generateClientReferralCode();
  const cleanFirst = input.firstName.trim().slice(0, 60);
  const cleanLast = input.lastName.trim().slice(0, 60);
  const cleanCity = (input.city.trim() || 'Aksaray').slice(0, 60);
  const cleanDistrict = input.district?.trim()
    ? input.district.trim().slice(0, 60)
    : null;
  const cleanPhone = input.phone?.trim()
    ? input.phone.trim().replace(/[\s\-()]/g, '').slice(0, 20)
    : null;
  const referredByCode = input.referredByCode?.trim()
    ? input.referredByCode.trim().toUpperCase().slice(0, 32)
    : null;

  const deliveryModes =
    input.deliveryModes && input.deliveryModes.length > 0
      ? input.deliveryModes
      : (['online'] as Array<'online' | 'in_person'>);

  const batch = writeBatch(db);
  const userRef = doc(db, 'users', uid);

  batch.set(userRef, {
    uid,
    email: (currentUser.email || `${uid}@focuson.local`).toLowerCase().slice(0, 254),
    emailVerified: Boolean(currentUser.emailVerified),
    phone: cleanPhone,
    phoneVerified: Boolean(input.otpProofToken && cleanPhone),
    phoneVerificationDeferred: Boolean(input.phoneVerificationDeferred),
    onboardingCompleted: true,
    onboardingStep: 3,
    username: null,
    firstName: cleanFirst,
    lastName: cleanLast,
    avatarUrl: currentUser.photoURL ? currentUser.photoURL.slice(0, 512) : null,
    city: cleanCity,
    district: cleanDistrict,
    locale: 'tr',
    status: requiresApproval ? 'pending_approval' : 'active',
    approvalStatus: requiresApproval ? 'pending' : 'approved',
    isDemo,
    demoExpiresAt: isDemo
      ? Timestamp.fromMillis(now.toMillis() + demoHours * 3_600_000)
      : null,
    defaultOrgId: null,
    activeRoleContext: {
      roleId: input.selectedRole,
      orgId: null,
      contextType: 'independent',
    },
    activeCourseOrgId: null,
    activeCoachId: null,
    activeCoachOrgId: null,
    activeCoachLinkId: null,
    studentProfile:
      input.selectedRole === 'student'
        ? {
            gradeId: input.gradeId ?? null,
            trackId: input.trackId ?? null,
            branchCode: input.branchCode ?? null,
            curriculumVersion: input.curriculumVersion ?? null,
            targetExamLevelIds: Array.isArray(input.targetExamLevelIds)
              ? input.targetExamLevelIds.slice(0, 10)
              : [],
            targetUniversity: input.targetUniversity?.trim() || null,
            targetDepartment: null,
            targetScore: null,
            schoolName: null,
            examType: null,
            birthYear: null,
          }
        : null,
    xp: 0,
    streakInfo: {
      currentStreak: 0,
      longestStreak: 0,
      lastActiveDate: null,
    },
    completedTours: {},
    referralCode,
    referredByCode,
    isOnline: true,
    lastSeenAt: now,
    createdAt: now,
    updatedAt: now,
    isDeleted: false,
    deletedAt: null,
    deletedBy: null,
  });

  if (input.selectedRole === 'student') {
    const subId = `sub_student_${uid}`;
    if (!existingSubSnap?.exists()) {
      batch.set(doc(db, 'subscriptions', subId), {
        id: subId,
        subscriberType: 'student_entitlement',
        billingType: 'sponsored_free',
        userId: uid,
        orgId: null,
        planCode: 'student_free',
        status: 'active',
        activeStudentQuota: 0,
        productQuota: 0,
        seatQuota: 0,
        aiQuestionQuota: freeAiQuota,
        aiQuestionUsed: 0,
        autoRenew: true,
        startsAt: now,
        endsAt: Timestamp.fromMillis(now.toMillis() + 3650 * 86_400_000),
        createdAt: now,
        updatedAt: now,
      });
    }

    if (!existingWalletSnap?.exists()) {
      batch.set(doc(db, 'wallets', uid), {
        id: uid,
        ownerType: 'user',
        ownerUserId: uid,
        ownerOrgId: null,
        cashBalance: 0,
        bonusBalance: 0,
        currency: 'TRY',
        updatedAt: now,
      });
    }
  } else if (isProvider) {
    if (!existingWalletSnap?.exists()) {
      batch.set(doc(db, 'wallets', uid), {
        id: uid,
        ownerType: 'user',
        ownerUserId: uid,
        ownerOrgId: null,
        cashBalance: 0,
        bonusBalance: 0,
        currency: 'TRY',
        updatedAt: now,
      });
    }

    if (!existingProviderSnap?.exists()) {
      const providerDisplayName = `${cleanFirst} ${cleanLast}`.trim().slice(0, 120);
      batch.set(doc(db, 'provider_profiles', uid), {
        id: uid,
        userId: uid,
        displayName: providerDisplayName || null,
        avatarUrl: currentUser.photoURL ? currentUser.photoURL.slice(0, 512) : null,
        providerRoles: [input.selectedRole],
        city: cleanCity,
        district: cleanDistrict,
        deliveryModes,
        subjectIds: [],
        levelIds: [],
        headline: input.headline?.trim() || null,
        bio: null,
        experienceYears: 0,
        displayHourlyRate: null,
        displayMonthlyCoachingFee: null,
        affiliatedOrgIds: [],
        isVerified: false,
        isDiscoverable: input.isDiscoverable !== false,
        acceptingNewStudents: true,
        maxStudentCapacity: 20,
        activeStudentCount: 0,
        avgRating: 0,
        reviewCount: 0,
        createdAt: now,
        updatedAt: now,
        isDeleted: false,
      });
    }
  }

  const auditRef = doc(collection(db, 'audit_logs'));
  batch.set(auditRef, {
    id: auditRef.id,
    orgId: null,
    performedBy: uid,
    actionType: 'create',
    targetCollection: 'users',
    targetDocId: uid,
    changesDiff: {
      after: {
        roleId: input.selectedRole,
        city: cleanCity,
        isDemo,
        isVerified: false,
      },
    },
    createdAt: now,
    expiresAt: Timestamp.fromMillis(now.toMillis() + 365 * 86_400_000),
  });

  await batch.commit();

  return {
    alreadyOnboarded: false,
    defaultRoute: ROLE_DEFAULT_ROUTES[input.selectedRole] ?? '/ogrenci/ozet',
    roleId: input.selectedRole,
    referralCode,
  };
}

export async function completeOnboardingAndHydrate(
  input: CompleteUserOnboardingInput
): Promise<CompleteUserOnboardingResult> {
  let result: CompleteUserOnboardingResult;
  try {
    result = await callCompleteUserOnboarding(input);
  } catch (err) {
    const isFunctionsUnavailable =
      err instanceof AppError && err.code === 'FUNCTIONS_UNAVAILABLE';
    if (!isFunctionsUnavailable) {
      throw err;
    }
    // Cloud Functions henüz canlı GCP ortamına dağıtılmadıysa Firestore Güvenlik Kuralları ile kilitli atomik kurulum çalışır
    result = await completeOnboardingViaRulesEnforcedBatch(input);
  }

  consumeCapturedReferral();
  await authStore.reloadProfile();
  return result;
}

export async function loadActiveCurriculumLevelsForOnboarding(): Promise<
  CurriculumLevelDoc[]
> {
  try {
    const res = await firestoreService.getPaginated('curriculum_levels', {
      limit: 40,
      where: [{ field: 'isActive', op: '==', value: true }],
      orderBy: [{ field: 'sortOrder', direction: 'asc' }],
    });
    return res.items;
  } catch {
    return [];
  }
}
