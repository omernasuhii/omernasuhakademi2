// FILE: functions/src/auth/onboarding.functions.ts
import { randomBytes } from 'node:crypto';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { isSuperAdminActor } from '../auth/staff-permissions.js';
import { db, Timestamp } from '../infra/firebase-admin.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';

import { verifyOtpProofToken } from './whatsapp-otp.functions.js';

export type SelfOnboardingRole =
  | 'student'
  | 'coach'
  | 'private_tutor'
  | 'parent'
  | 'institution_admin'
  | 'library_admin'
  | 'store_admin'
  | 'publisher'
  | 'demo_user'
  | 'super_admin';

export type DeliveryMode = 'online' | 'in_person';

export interface CompleteUserOnboardingPayload {
  selectedRole?: unknown;
  firstName?: unknown;
  lastName?: unknown;
  city?: unknown;
  district?: unknown;
  phone?: unknown;
  otpProofToken?: unknown;
  phoneVerificationDeferred?: unknown;
  referredByCode?: unknown;
  gradeId?: unknown;
  trackId?: unknown;
  branchCode?: unknown;
  curriculumVersion?: unknown;
  targetExamLevelIds?: unknown;
  targetUniversity?: unknown;
  headline?: unknown;
  deliveryModes?: unknown;
  isDiscoverable?: unknown;
}

export interface CompleteUserOnboardingResponse {
  alreadyOnboarded: boolean;
  defaultRoute: string;
  roleId: string;
  referralCode: string | null;
}

const PUBLIC_ALLOWED_ROLES: ReadonlySet<string> = new Set([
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

const APPROVAL_GATED_ROLES: ReadonlySet<string> = new Set([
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
  demo_user: '/demo/baslat',
  super_admin: '/yonetici/ozet',
  hq_admin: '/genel-merkez/ozet',
  institution_admin: '/kurum/ozet',
  library_admin: '/kutuphane/katalog-envanter',
  store_admin: '/magaza/urunler-envanter',
  publisher: '/yayinci/ozet',
  turnstile_desk: '/danisma/canli-gecis',
};

const REFERRAL_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEFAULT_CITY = 'Aksaray';
const DEFAULT_DEMO_HOURS = 48;
const DEFAULT_FREE_STUDENT_AI_QUOTA = 20;

export function resolveDefaultRouteForRole(roleId: string): string {
  return ROLE_DEFAULT_ROUTES[roleId] ?? '/ogrenci/ozet';
}

export function assertOnboardingRoleAllowed(
  rawRole: unknown,
  isSuperAdminClaim: boolean
): SelfOnboardingRole {
  if (typeof rawRole !== 'string') {
    throw new HttpsError(
      'invalid-argument',
      'INVALID_ONBOARDING_INPUT: Geçerli bir rol seçilmelidir.'
    );
  }
  const normalized = rawRole.trim();
  if (PUBLIC_ALLOWED_ROLES.has(normalized)) {
    return normalized as SelfOnboardingRole;
  }
  if (normalized === 'super_admin' && isSuperAdminClaim) {
    return 'super_admin';
  }
  throw new HttpsError(
    'permission-denied',
    'ROLE_NOT_ALLOWED: Seçilen rol bireysel kurulum ile atanamaz.'
  );
}

function assertNameField(value: unknown, label: string): string {
  if (typeof value !== 'string') {
    throw new HttpsError(
      'invalid-argument',
      `INVALID_ONBOARDING_INPUT: ${label} zorunludur.`
    );
  }
  const trimmed = value.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 2 || trimmed.length > 60) {
    throw new HttpsError(
      'invalid-argument',
      `INVALID_ONBOARDING_INPUT: ${label} 2 ile 60 karakter arasında olmalıdır.`
    );
  }
  return trimmed;
}

function sanitizeOptionalString(
  value: unknown,
  maxLength: number
): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  return trimmed.slice(0, maxLength);
}

function normalizeOptionalPhone(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const stripped = value.trim().replace(/[\s\-()]/g, '');
  if (!stripped) {
    return null;
  }
  if (!/^\+?[0-9]{7,18}$/.test(stripped)) {
    throw new HttpsError(
      'invalid-argument',
      'INVALID_ONBOARDING_INPUT: Telefon numarası geçerli formatta değil.'
    );
  }
  return stripped;
}

function sanitizeDeliveryModes(value: unknown): DeliveryMode[] {
  if (!Array.isArray(value)) {
    return ['online'];
  }
  const valid = value.filter(
    (item): item is DeliveryMode => item === 'online' || item === 'in_person'
  );
  const unique = Array.from(new Set(valid));
  return unique.length > 0 ? unique : ['online'];
}

function generateReferralCandidate(): string {
  const bytes = randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += REFERRAL_ALPHABET[bytes[i] % REFERRAL_ALPHABET.length];
  }
  return `FOC-${suffix}`;
}

async function generateUniqueReferralCode(): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = generateReferralCandidate();
    const existing = await db
      .collection('users')
      .where('referralCode', '==', candidate)
      .where('isDeleted', '==', false)
      .limit(1)
      .get();
    if (existing.empty) {
      return candidate;
    }
  }
  return `FOC-${randomBytes(4).toString('hex').toUpperCase().slice(0, 6)}`;
}

async function loadDynamicOnboardingDefaults(): Promise<{
  demoDurationHours: number;
  freeStudentDefaultAiQuota: number;
}> {
  const [systemSnap, rulesSnap] = await Promise.all([
    db.collection('system_settings').doc('system').get(),
    db.collection('system_settings').doc('curriculum_rules').get(),
  ]);

  const systemConfig = (systemSnap.data()?.config ?? {}) as Record<string, unknown>;
  const rulesConfig = (rulesSnap.data()?.config ?? {}) as Record<string, unknown>;

  const demoHoursRaw = systemConfig.demoDurationHours;
  const demoDurationHours =
    typeof demoHoursRaw === 'number' &&
    Number.isFinite(demoHoursRaw) &&
    demoHoursRaw >= 1 &&
    demoHoursRaw <= 720
      ? Math.round(demoHoursRaw)
      : DEFAULT_DEMO_HOURS;

  const aiQuotaRaw = rulesConfig.freeStudentDefaultAiQuota;
  const freeStudentDefaultAiQuota =
    typeof aiQuotaRaw === 'number' &&
    Number.isFinite(aiQuotaRaw) &&
    aiQuotaRaw >= 0 &&
    aiQuotaRaw <= 10_000
      ? Math.round(aiQuotaRaw)
      : DEFAULT_FREE_STUDENT_AI_QUOTA;

  return { demoDurationHours, freeStudentDefaultAiQuota };
}

export const completeUserOnboarding = onCall(
  {
    region: 'europe-west1',
    cors: true,
  },
  async (request): Promise<CompleteUserOnboardingResponse> => {
    if (!request.auth) {
      throw new HttpsError(
        'unauthenticated',
        'UNAUTHENTICATED: Oturum doğrulaması gereklidir.'
      );
    }

    const uid = request.auth.uid;
    const token = (request.auth.token ?? {}) as Record<string, unknown>;
    const isSuperAdminClaim = await isSuperAdminActor(db, uid, token);

    const userRef = db.collection('users').doc(uid);
    const preCheckSnap = await userRef.get();
    if (preCheckSnap.exists) {
      const existingData = preCheckSnap.data() ?? {};
      if (existingData.isDeleted !== true) {
        const activeCtx = (existingData.activeRoleContext ?? {}) as Record<
          string,
          unknown
        >;
        const existingRole =
          typeof activeCtx.roleId === 'string' && activeCtx.roleId.trim()
            ? activeCtx.roleId.trim()
            : 'student';
        return {
          alreadyOnboarded: true,
          defaultRoute: resolveDefaultRouteForRole(existingRole),
          roleId: existingRole,
          referralCode:
            typeof existingData.referralCode === 'string'
              ? existingData.referralCode
              : null,
        };
      }
    }

    const payload = (request.data ?? {}) as CompleteUserOnboardingPayload;
    const selectedRole = assertOnboardingRoleAllowed(
      payload.selectedRole,
      isSuperAdminClaim
    );
    const firstName = assertNameField(payload.firstName, 'Ad');
    const lastName = assertNameField(payload.lastName, 'Soyad');
    const city = sanitizeOptionalString(payload.city, 60) ?? DEFAULT_CITY;
    const district = sanitizeOptionalString(payload.district, 60);
    const phone = normalizeOptionalPhone(payload.phone);
    const otpProofToken = sanitizeOptionalString(payload.otpProofToken, 512);
    const phoneVerified = Boolean(
      phone && verifyOtpProofToken(otpProofToken, phone)
    );
    const phoneVerificationDeferred =
      !phoneVerified && payload.phoneVerificationDeferred === true;

    const rawReferral = sanitizeOptionalString(payload.referredByCode, 32);
    const normalizedReferralInput = rawReferral
      ? rawReferral.toUpperCase()
      : null;

    const gradeId = sanitizeOptionalString(payload.gradeId, 64);
    const trackId = sanitizeOptionalString(payload.trackId, 64);
    const branchCode = sanitizeOptionalString(payload.branchCode, 32);
    const curriculumVersion = sanitizeOptionalString(
      payload.curriculumVersion,
      64
    );
    const targetExamLevelIds = Array.isArray(payload.targetExamLevelIds)
      ? Array.from(
          new Set(
            payload.targetExamLevelIds
              .filter((v): v is string => typeof v === 'string')
              .map((v) => v.trim().slice(0, 64))
              .filter(Boolean)
          )
        ).slice(0, 10)
      : [];
    const targetUniversity = sanitizeOptionalString(payload.targetUniversity, 120);
    const headline = sanitizeOptionalString(payload.headline, 160);
    const deliveryModes = sanitizeDeliveryModes(payload.deliveryModes);
    const isDiscoverable =
      typeof payload.isDiscoverable === 'boolean' ? payload.isDiscoverable : true;

    const [defaults, generatedReferralCode, referrerSnap] = await Promise.all([
      loadDynamicOnboardingDefaults(),
      generateUniqueReferralCode(),
      normalizedReferralInput
        ? db
            .collection('users')
            .where('referralCode', '==', normalizedReferralInput)
            .where('isDeleted', '==', false)
            .limit(1)
            .get()
        : Promise.resolve(null),
    ]);

    const matchedReferrerDoc =
      referrerSnap && !referrerSnap.empty ? referrerSnap.docs[0] : null;
    const referrerUserId =
      matchedReferrerDoc && matchedReferrerDoc.id !== uid
        ? matchedReferrerDoc.id
        : null;
    const validReferredByCode = referrerUserId ? normalizedReferralInput : null;

    const email =
      typeof token.email === 'string' && token.email.trim()
        ? token.email.trim().toLowerCase()
        : `${uid}@focuson.local`;
    const emailVerified = token.email_verified === true;
    const avatarUrl =
      typeof token.picture === 'string' && token.picture.trim()
        ? token.picture.trim()
        : null;

    const isDemo = selectedRole === 'demo_user';
    const isProvider =
      selectedRole === 'coach' || selectedRole === 'private_tutor';
    const requiresApproval = APPROVAL_GATED_ROLES.has(selectedRole);

    const result = await db.runTransaction(async (tx) => {
      const latestSnap = await tx.get(userRef);
      if (latestSnap.exists && latestSnap.data()?.isDeleted !== true) {
        const existingData = latestSnap.data() ?? {};
        const activeCtx = (existingData.activeRoleContext ?? {}) as Record<
          string,
          unknown
        >;
        const existingRole =
          typeof activeCtx.roleId === 'string' && activeCtx.roleId.trim()
            ? activeCtx.roleId.trim()
            : 'student';
        return {
          alreadyOnboarded: true,
          defaultRoute: resolveDefaultRouteForRole(existingRole),
          roleId: existingRole,
          referralCode:
            typeof existingData.referralCode === 'string'
              ? existingData.referralCode
              : null,
        };
      }

      const now = Timestamp.now();
      const demoExpiresAt = isDemo
        ? Timestamp.fromMillis(
            now.toMillis() + defaults.demoDurationHours * 3_600_000
          )
        : null;

      const studentProfile =
        selectedRole === 'student'
          ? {
              gradeId,
              trackId,
              branchCode,
              curriculumVersion,
              targetExamLevelIds,
              targetUniversity,
              targetDepartment: null,
              targetScore: null,
              schoolName: null,
              examType: null,
              birthYear: null,
            }
          : null;

      tx.set(userRef, {
        uid,
        email,
        emailVerified,
        phone,
        phoneVerified,
        phoneVerificationDeferred,
        onboardingCompleted: true,
        onboardingStep: 3,
        approvalStatus: requiresApproval ? 'pending' : 'approved',
        username: null,
        firstName,
        lastName,
        avatarUrl,
        city,
        district,
        locale: 'tr',
        status: requiresApproval ? 'pending_approval' : 'active',
        isDemo,
        demoExpiresAt,
        defaultOrgId: null,
        activeRoleContext: {
          roleId: selectedRole,
          orgId: null,
          contextType: 'independent',
        },
        activeCourseOrgId: null,
        activeCoachId: null,
        activeCoachOrgId: null,
        activeCoachLinkId: null,
        studentProfile,
        xp: 0,
        streakInfo: {
          currentStreak: 0,
          longestStreak: 0,
          lastActiveDate: null,
        },
        completedTours: {},
        referralCode: generatedReferralCode,
        referredByCode: validReferredByCode,
        isOnline: true,
        lastSeenAt: now,
        createdAt: now,
        updatedAt: now,
        isDeleted: false,
        deletedAt: null,
        deletedBy: null,
      });

      if (selectedRole === 'student') {
        const subId = `sub_student_${uid}`;
        const subRef = db.collection('subscriptions').doc(subId);
        const walletRef = db.collection('wallets').doc(uid);

        tx.set(subRef, {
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
          aiQuestionQuota: defaults.freeStudentDefaultAiQuota,
          aiQuestionUsed: 0,
          autoRenew: true,
          startsAt: now,
          endsAt: Timestamp.fromMillis(now.toMillis() + 3650 * 86_400_000),
          createdAt: now,
          updatedAt: now,
        });

        tx.set(walletRef, {
          id: uid,
          ownerType: 'user',
          ownerUserId: uid,
          ownerOrgId: null,
          cashBalance: 0,
          bonusBalance: 0,
          currency: 'TRY',
          updatedAt: now,
        });
      } else if (isProvider) {
        const walletRef = db.collection('wallets').doc(uid);
        const providerRef = db.collection('provider_profiles').doc(uid);

        tx.set(walletRef, {
          id: uid,
          ownerType: 'user',
          ownerUserId: uid,
          ownerOrgId: null,
          cashBalance: 0,
          bonusBalance: 0,
          currency: 'TRY',
          updatedAt: now,
        });

        tx.set(providerRef, {
          id: uid,
          userId: uid,
          providerRoles: [selectedRole],
          city,
          district,
          deliveryModes,
          subjectIds: [],
          levelIds: [],
          headline,
          bio: null,
          experienceYears: 0,
          displayHourlyRate: null,
          displayMonthlyCoachingFee: null,
          affiliatedOrgIds: [],
          isVerified: false,
          isDiscoverable,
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

      if (referrerUserId && validReferredByCode) {
        const referralId = `${referrerUserId}_${uid}`;
        const referralRef = db.collection('referrals').doc(referralId);
        tx.set(referralRef, {
          id: referralId,
          referrerUserId,
          refereeUserId: uid,
          referralCode: validReferredByCode,
          rewardType: 'bonus_credit',
          rewardAmount: 0,
          status: 'registered',
          createdAt: now,
        });
      }

      const auditRef = db.collection('audit_logs').doc();
      tx.set(auditRef, {
        id: auditRef.id,
        orgId: null,
        performedBy: uid,
        actionType: 'create',
        targetCollection: 'users',
        targetDocId: uid,
        changesDiff: {
          after: {
            roleId: selectedRole,
            city,
            isDemo,
            hasReferrer: Boolean(referrerUserId),
            isVerified: false,
          },
        },
        createdAt: now,
        expiresAt: buildTtlTimestamp(365),
      });

      return {
        alreadyOnboarded: false,
        defaultRoute: resolveDefaultRouteForRole(selectedRole),
        roleId: selectedRole,
        referralCode: generatedReferralCode,
      };
    });

    return result;
  }
);
