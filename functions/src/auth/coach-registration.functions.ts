// FILE: functions/src/auth/coach-registration.functions.ts
import { randomBytes } from 'node:crypto';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { db, Timestamp } from '../infra/firebase-admin.js';
import { normalizeTurkishPhoneE164 } from '../comms/comms-utils.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';
import { verifyOtpProofToken } from './whatsapp-otp.functions.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const WELCOME_BONUS_AMOUNT = 1500;

function generateCodeCandidate(prefix: string, len = 6): string {
  const bytes = randomBytes(len);
  let suffix = '';
  for (let i = 0; i < len; i += 1) {
    suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `${prefix}-${suffix}`;
}

async function generateUniqueCoachCode(prefix: string): Promise<string> {
  for (let i = 0; i < 6; i += 1) {
    const candidate = generateCodeCandidate(prefix, 6);
    const snap = await db
      .collection('provider_profiles')
      .where('coachCode', '==', candidate)
      .where('isDeleted', '==', false)
      .limit(1)
      .get();
    if (snap.empty) return candidate;
  }
  return generateCodeCandidate(prefix, 8);
}

async function generateUniqueReferralCode(): Promise<string> {
  for (let i = 0; i < 5; i += 1) {
    const candidate = generateCodeCandidate('FOC', 6);
    const snap = await db
      .collection('users')
      .where('referralCode', '==', candidate)
      .where('isDeleted', '==', false)
      .limit(1)
      .get();
    if (snap.empty) return candidate;
  }
  return generateCodeCandidate('FOC', 8);
}

function cleanString(value: unknown, maxLen: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : null;
}

export const registerEducatorApplication = onCall(
  { region: 'europe-west1', cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }

    const uid = request.auth.uid;
    const token = request.auth.token;
    const data = (request.data ?? {}) as Record<string, unknown>;

    const userRef = db.collection('users').doc(uid);
    const existingSnap = await userRef.get();
    if (existingSnap.exists && existingSnap.data()?.isDeleted !== true) {
      const existing = existingSnap.data() ?? {};
      const existingProvider = await db.collection('provider_profiles').doc(uid).get();
      return {
        uid,
        approvalStatus: String(existing.approvalStatus ?? 'pending'),
        coachCode: String(existingProvider.data()?.coachCode ?? ''),
        referralCode: String(existing.referralCode ?? ''),
        welcomeBonusGranted: true,
      };
    }

    const selectedRole =
      data.selectedRole === 'private_tutor' ? 'private_tutor' : 'coach';
    const firstName = cleanString(data.firstName, 60);
    const lastName = cleanString(data.lastName, 60);
    if (!firstName || firstName.length < 2 || !lastName || lastName.length < 2) {
      throw new HttpsError('invalid-argument', 'Ad ve soyad en az 2 karakter olmalıdır.');
    }

    const city = cleanString(data.city, 60) ?? 'Aksaray';
    const district = cleanString(data.district, 60);
    const headline = cleanString(data.headline, 160);
    const rawPhone = cleanString(data.phone, 24);
    let normalizedPhone: string | null = null;
    if (rawPhone) {
      const norm = normalizeTurkishPhoneE164(rawPhone);
      if (norm.valid && norm.e164) normalizedPhone = norm.e164;
    }

    const otpProofToken = cleanString(data.otpProofToken, 512);
    const phoneVerified = Boolean(
      normalizedPhone && verifyOtpProofToken(otpProofToken, normalizedPhone)
    );
    const phoneVerificationDeferred =
      !phoneVerified && data.phoneVerificationDeferred === true;

    const deliveryModes = Array.isArray(data.deliveryModes)
      ? data.deliveryModes.filter((m): m is 'online' | 'in_person' => m === 'online' || m === 'in_person')
      : ['online'];

    const referredByCoachCode = cleanString(data.referredByCoachCode, 32)?.toUpperCase() ?? null;
    const codePrefix = selectedRole === 'private_tutor' ? 'DERS' : 'KOC';
    const [referralCode, coachCode] = await Promise.all([
      generateUniqueReferralCode(),
      generateUniqueCoachCode(codePrefix),
    ]);

    let referrerUid: string | null = null;
    if (referredByCoachCode) {
      const byRefSnap = await db
        .collection('users')
        .where('referralCode', '==', referredByCoachCode)
        .where('isDeleted', '==', false)
        .limit(1)
        .get();
      if (!byRefSnap.empty && byRefSnap.docs[0].id !== uid) {
        referrerUid = byRefSnap.docs[0].id;
      } else {
        const byCoachSnap = await db
          .collection('provider_profiles')
          .where('coachCode', '==', referredByCoachCode)
          .where('isDeleted', '==', false)
          .limit(1)
          .get();
        if (!byCoachSnap.empty && byCoachSnap.docs[0].id !== uid) {
          referrerUid = byCoachSnap.docs[0].id;
        }
      }
    }

    const email =
      typeof token.email === 'string' && token.email.trim()
        ? token.email.trim().toLowerCase()
        : `${uid}@focuson.local`;

    await db.runTransaction(async (tx) => {
      const latestUser = await tx.get(userRef);
      if (latestUser.exists && latestUser.data()?.isDeleted !== true) {
        return;
      }
      const now = Timestamp.now();

      tx.set(userRef, {
        uid,
        email,
        emailVerified: token.email_verified === true,
        phone: normalizedPhone,
        phoneVerified,
        phoneVerificationDeferred,
        onboardingCompleted: true,
        onboardingStep: 3,
        approvalStatus: 'pending',
        username: null,
        firstName,
        lastName,
        avatarUrl: typeof token.picture === 'string' ? token.picture : null,
        city,
        district,
        locale: 'tr',
        status: 'pending_approval',
        isDemo: false,
        demoExpiresAt: null,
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
        studentProfile: null,
        xp: 0,
        streakInfo: { currentStreak: 0, longestStreak: 0, lastActiveDate: null },
        completedTours: {},
        referralCode,
        referredByCode: referrerUid ? referredByCoachCode : null,
        isOnline: true,
        lastSeenAt: now,
        createdAt: now,
        updatedAt: now,
        isDeleted: false,
        deletedAt: null,
        deletedBy: null,
      });

      tx.set(db.collection('provider_profiles').doc(uid), {
        id: uid,
        userId: uid,
        coachCode,
        schedulingMode: 'flexible',
        welcomeGiftGranted: true,
        providerRoles: [selectedRole],
        city,
        district,
        deliveryModes: deliveryModes.length > 0 ? deliveryModes : ['online'],
        subjectIds: [],
        levelIds: [],
        headline,
        bio: null,
        experienceYears: 0,
        displayHourlyRate: null,
        displayMonthlyCoachingFee: null,
        affiliatedOrgIds: [],
        isVerified: false,
        isDiscoverable: false,
        acceptingNewStudents: true,
        maxStudentCapacity: 20,
        activeStudentCount: 0,
        avgRating: 0,
        reviewCount: 0,
        createdAt: now,
        updatedAt: now,
        isDeleted: false,
      });

      const walletRef = db.collection('wallets').doc(uid);
      const walletSnap = await tx.get(walletRef);
      const txId = `welcome_bonus_1500_${uid}`;
      const txRef = db.collection('wallet_transactions').doc(txId);
      const existingTx = await tx.get(txRef);

      if (!existingTx.exists) {
        const currentBonus = Number(walletSnap.data()?.bonusBalance ?? 0);
        const currentCash = Number(walletSnap.data()?.cashBalance ?? 0);
        const nextBonus = currentBonus + WELCOME_BONUS_AMOUNT;

        tx.set(
          walletRef,
          {
            id: uid,
            ownerType: 'user',
            ownerUserId: uid,
            ownerOrgId: null,
            cashBalance: currentCash,
            bonusBalance: nextBonus,
            currency: 'TRY',
            updatedAt: now,
          },
          { merge: true }
        );

        tx.set(txRef, {
          id: txId,
          walletId: uid,
          transactionType: 'welcome_bonus_1500',
          balanceBucket: 'bonus',
          amount: WELCOME_BONUS_AMOUNT,
          balanceAfter: nextBonus,
          referenceType: 'referral',
          referenceId: uid,
          description: 'Eğitimci / Koç Hoş Geldin Hediyesi (+1.500 TL Bonus)',
          createdAt: now,
        });
      }

      if (referrerUid && referredByCoachCode) {
        const refId = `${referrerUid}_${uid}`;
        tx.set(db.collection('referrals').doc(refId), {
          id: refId,
          referrerUserId: referrerUid,
          refereeUserId: uid,
          referralCode: referredByCoachCode,
          rewardType: 'first_topup_bonus_match',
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
        targetCollection: 'provider_profiles',
        targetDocId: uid,
        changesDiff: {
          after: {
            selectedRole,
            approvalStatus: 'pending',
            coachCode,
            welcomeBonusGranted: WELCOME_BONUS_AMOUNT,
          },
        },
        createdAt: now,
        expiresAt: buildTtlTimestamp(365),
      });
    });

    return {
      uid,
      approvalStatus: 'pending',
      coachCode,
      referralCode,
      welcomeBonusGranted: true,
    };
  }
);

export const reviewCoachApprovalAdmin = onCall(
  { region: 'europe-west1', cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    const token = request.auth.token;
    const isAdmin =
      token.isSuperAdmin === true ||
      token.isHqAdmin === true ||
      token.role === 'super_admin' ||
      token.role === 'hq_admin' ||
      (token.email === 'omernasuhagir2@gmail.com' && token.email_verified === true);
    if (!isAdmin) {
      throw new HttpsError(
        'permission-denied',
        'Bu işlem yalnızca HQ / Süper Admin yetkisine açıktır.'
      );
    }

    const data = (request.data ?? {}) as Record<string, unknown>;
    const targetUid = cleanString(data.targetUid, 128);
    const decision =
      data.decision === 'approved' || data.decision === 'rejected'
        ? data.decision
        : null;
    if (!targetUid || !decision) {
      throw new HttpsError('invalid-argument', 'Hedef kullanıcı ve onay kararı zorunludur.');
    }

    const now = Timestamp.now();
    const isApproved = decision === 'approved';
    const batch = db.batch();

    batch.update(db.collection('users').doc(targetUid), {
      approvalStatus: decision,
      status: isApproved ? 'active' : 'suspended',
      updatedAt: now,
    });

    batch.set(
      db.collection('provider_profiles').doc(targetUid),
      {
        isVerified: isApproved,
        isDiscoverable: isApproved,
        updatedAt: now,
      },
      { merge: true }
    );

    const notifRef = db.collection('notifications').doc();
    batch.set(notifRef, {
      id: notifRef.id,
      userId: targetUid,
      orgId: null,
      notifType: 'educator_approval_review',
      title: isApproved
        ? 'Eğitimci Başvurunuz Onaylandı'
        : 'Eğitimci Başvurunuz Güncellendi',
      body: isApproved
        ? 'Hesabınız onaylandı. Koç / Eğitimci panelinize geçiş yapabilirsiniz.'
        : cleanString(data.reason, 240) ?? 'Başvurunuz yönetici tarafından reddedildi.',
      actionUrl: isApproved ? '/koc/ozet' : '/onay-bekleniyor',
      isRead: false,
      createdAt: now,
      expiresAt: buildTtlTimestamp(90),
    });

    const auditRef = db.collection('audit_logs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      orgId: null,
      performedBy: request.auth.uid,
      actionType: 'update',
      targetCollection: 'users',
      targetDocId: targetUid,
      changesDiff: { after: { approvalStatus: decision, isVerified: isApproved } },
      createdAt: now,
      expiresAt: buildTtlTimestamp(365),
    });

    await batch.commit();
    return { targetUid, decision };
  }
);

export const updateCoachCustomCode = onCall(
  { region: 'europe-west1', cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Oturum doğrulaması gereklidir.');
    }
    const uid = request.auth.uid;
    const data = (request.data ?? {}) as Record<string, unknown>;
    const rawCode = cleanString(data.coachCode, 32);
    const schedulingMode =
      data.schedulingMode === 'slots' || data.schedulingMode === 'flexible'
        ? data.schedulingMode
        : undefined;

    const patch: Record<string, unknown> = { updatedAt: Timestamp.now() };
    let finalCode: string | undefined;

    if (rawCode) {
      const normalized = rawCode.toUpperCase().replace(/\s+/g, '');
      if (!/^[A-Z0-9_-]{4,24}$/.test(normalized)) {
        throw new HttpsError(
          'invalid-argument',
          'Kod 4-24 karakter uzunluğunda yalnızca büyük harf, rakam, "-" veya "_" içerebilir.'
        );
      }
      const existing = await db
        .collection('provider_profiles')
        .where('coachCode', '==', normalized)
        .where('isDeleted', '==', false)
        .limit(1)
        .get();
      if (!existing.empty && existing.docs[0].id !== uid) {
        throw new HttpsError(
          'already-exists',
          'COACH_CODE_TAKEN: Bu davet/koç kodu başka bir eğitimci tarafından kullanılıyor.'
        );
      }
      patch.coachCode = normalized;
      finalCode = normalized;
    }

    if (schedulingMode) {
      patch.schedulingMode = schedulingMode;
    }

    await db.collection('provider_profiles').doc(uid).set(patch, { merge: true });
    return { coachCode: finalCode ?? null, schedulingMode: schedulingMode ?? null };
  }
);
