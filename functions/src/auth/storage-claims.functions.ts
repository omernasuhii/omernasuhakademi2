// FILE: functions/src/auth/storage-claims.functions.ts
import { getAuth } from 'firebase-admin/auth';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { adminApp, db } from '../infra/firebase-admin.js';

const STORAGE_ADMIN_ORG_ROLES: ReadonlySet<string> = new Set([
  'institution_admin',
  'library_admin',
  'store_admin',
  'publisher',
]);

const MAX_ORG_CLAIMS = 12;

export interface SyncStorageAuthClaimsResponse {
  synced: boolean;
  orgRoles: Record<string, string>;
}

/**
 * Named Firestore veritabanındaki (omernasuhakademi2) aktif kurumsal yönetici
 * üyeliklerini Firebase Auth Custom Claims (`orgRoles`) üzerine senkronize eder.
 * Firebase Storage kuralları cross-service firestore.exists() ile yalnızca (default)
 * veritabanını okuyabildiğinden, B2B medya yüklemeleri için güvenli yetki köprüsüdür.
 */
export const syncStorageAuthClaims = onCall(
  {
    region: 'europe-west1',
    enforceAppCheck: false,
  },
  async (request): Promise<SyncStorageAuthClaimsResponse> => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError(
        'unauthenticated',
        'UNAUTHENTICATED: Oturum açmış olmanız gerekmektedir.'
      );
    }

    const membershipsSnap = await db
      .collection('memberships')
      .where('userId', '==', uid)
      .where('status', '==', 'active')
      .where('isDeleted', '==', false)
      .limit(30)
      .get();

    const nowMs = Date.now();
    const orgRoles: Record<string, string> = {};
    let count = 0;

    for (const snap of membershipsSnap.docs) {
      if (count >= MAX_ORG_CLAIMS) break;
      const data = snap.data();
      const orgId = typeof data.orgId === 'string' ? data.orgId.trim() : '';
      const roleId = typeof data.roleId === 'string' ? data.roleId.trim() : '';
      const expiresAt = data.expiresAt;
      if (
        expiresAt &&
        typeof expiresAt.toMillis === 'function' &&
        expiresAt.toMillis() <= nowMs
      ) {
        continue;
      }

      if (orgId && STORAGE_ADMIN_ORG_ROLES.has(roleId)) {
        orgRoles[orgId] = roleId;
        count += 1;
        continue;
      }

      if (orgId && Array.isArray(data.secondaryRoleIds)) {
        const matchedSecondary = data.secondaryRoleIds.find(
          (r: unknown): r is string =>
            typeof r === 'string' && STORAGE_ADMIN_ORG_ROLES.has(r)
        );
        if (matchedSecondary) {
          orgRoles[orgId] = matchedSecondary;
          count += 1;
        }
      }
    }

    const authAdmin = getAuth(adminApp);
    const userRecord = await authAdmin.getUser(uid);
    const existingClaims = (userRecord.customClaims ?? {}) as Record<
      string,
      unknown
    >;

    await authAdmin.setCustomUserClaims(uid, {
      ...existingClaims,
      orgRoles,
    });

    return {
      synced: true,
      orgRoles,
    };
  }
);
