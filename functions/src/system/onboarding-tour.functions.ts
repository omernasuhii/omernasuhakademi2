// FILE: functions/src/system/onboarding-tour.functions.ts
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { db, FieldValue } from '../infra/firebase-admin.js';

const REGION = 'europe-west1' as const;
const USERS_COLLECTION = 'users' as const;

export type OnboardingTourOutcome = 'completed' | 'skipped';

export interface MarkOnboardingTourCompletedResult {
  saved: true;
  tourKey: string;
  version: number;
  outcome: OnboardingTourOutcome;
}

export const ALLOWED_ONBOARDING_TOUR_KEYS = new Set<string>([
  'admin',
  'hq',
  'student',
  'parent',
  'coach_general',
  'coach_student_context',
  'private_tutor',
  'institution',
  'library',
  'store',
  'publisher',
  'turnstile',
  'demo',
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Oturumlu kullanıcının belirli bir panel rehber turu için tamamlama/geçme
 * sürümünü kullanıcı profiline güvenli biçimde (dot-path enjeksiyonuna karşı allowlist ile) yazar.
 */
export const markOnboardingTourCompleted = onCall(
  {
    region: REGION,
    cors: true,
    maxInstances: 20,
  },
  async (
    request: CallableRequest<unknown>
  ): Promise<MarkOnboardingTourCompletedResult> => {
    const actorUid = request.auth?.uid;
    if (!actorUid) {
      throw new HttpsError('unauthenticated', 'AUTH_REQUIRED');
    }

    if (!isPlainRecord(request.data)) {
      throw new HttpsError('invalid-argument', 'INVALID_TOUR_PAYLOAD');
    }

    const rawTourKey = request.data['tourKey'];
    const tourKey = typeof rawTourKey === 'string' ? rawTourKey.trim() : '';
    if (!tourKey || !ALLOWED_ONBOARDING_TOUR_KEYS.has(tourKey)) {
      throw new HttpsError('invalid-argument', 'INVALID_TOUR_KEY');
    }

    const rawVersion = request.data['version'];
    if (
      typeof rawVersion !== 'number' ||
      !Number.isInteger(rawVersion) ||
      rawVersion < 1 ||
      rawVersion > 100
    ) {
      throw new HttpsError('invalid-argument', 'INVALID_TOUR_VERSION');
    }
    const version = rawVersion;

    const rawOutcome = request.data['outcome'];
    let outcome: OnboardingTourOutcome = 'completed';
    if (rawOutcome !== undefined) {
      if (rawOutcome !== 'completed' && rawOutcome !== 'skipped') {
        throw new HttpsError('invalid-argument', 'INVALID_TOUR_OUTCOME');
      }
      outcome = rawOutcome;
    }

    const userRef = db.collection(USERS_COLLECTION).doc(actorUid);

    await db.runTransaction(async (tx) => {
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists) {
        throw new HttpsError('not-found', 'USER_PROFILE_NOT_FOUND');
      }

      const userData = (userSnap.data() ?? {}) as Record<string, unknown>;
      if (userData['isDeleted'] === true) {
        throw new HttpsError('failed-precondition', 'USER_INACTIVE');
      }

      const nowTs = FieldValue.serverTimestamp();
      tx.set(
        userRef,
        {
          completedTours: {
            [tourKey]: version,
          },
          completedToursMeta: {
            [tourKey]: {
              version,
              outcome,
              updatedAt: nowTs,
            },
          },
          updatedAt: nowTs,
        },
        { merge: true }
      );
    });

    return {
      saved: true,
      tourKey,
      version,
      outcome,
    };
  }
);
