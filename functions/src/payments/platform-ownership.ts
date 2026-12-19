// FILE: functions/src/payments/platform-ownership.ts
import { getAuth } from 'firebase-admin/auth';
import { HttpsError } from 'firebase-functions/v2/https';
import { db } from '../infra/firebase-admin.js';

export type FirstPartyPaymentType =
  | 'wallet_topup'
  | 'b2b_subscription_invoice'
  | 'platform_online_course'
  | 'platform_event';

export const ALLOWED_FIRST_PARTY_PAYMENT_TYPES: ReadonlySet<string> = new Set<FirstPartyPaymentType>([
  'wallet_topup',
  'b2b_subscription_invoice',
  'platform_online_course',
  'platform_event',
]);

const PLATFORM_ADMIN_ROLES = new Set<string>(['super_admin', 'hq_admin']);

export function isAllowedFirstPartyPaymentType(
  value: string
): value is FirstPartyPaymentType {
  return ALLOWED_FIRST_PARTY_PAYMENT_TYPES.has(value);
}

/**
 * Bir kullanıcının FocusON Akademi Merkez / HQ (1. taraf) yöneticisi olup olmadığını
 * sunucu tarafında (Firestore users/{uid} + Firebase Auth custom claims) doğrular.
 */
export async function isFirstPartyPlatformOwner(
  ownerUid: string | null | undefined
): Promise<boolean> {
  const cleanUid = typeof ownerUid === 'string' ? ownerUid.trim() : '';
  if (!cleanUid) {
    return false;
  }

  // 1) Firestore users/{uid} belgesinden rol kontrolü (Emulator ve üretimde tutarlı)
  try {
    const userSnap = await db.collection('users').doc(cleanUid).get();
    if (userSnap.exists) {
      const userData = userSnap.data() ?? {};
      const activeRole =
        typeof (userData.activeRoleContext as Record<string, unknown> | undefined)?.roleId === 'string'
          ? String((userData.activeRoleContext as Record<string, unknown>).roleId)
          : '';
      const primaryRole =
        typeof userData.primaryRole === 'string' ? userData.primaryRole : '';
      const roleId = typeof userData.roleId === 'string' ? userData.roleId : '';

      if (
        userData.isSuperAdmin === true ||
        userData.isHqAdmin === true ||
        PLATFORM_ADMIN_ROLES.has(activeRole) ||
        PLATFORM_ADMIN_ROLES.has(primaryRole) ||
        PLATFORM_ADMIN_ROLES.has(roleId)
      ) {
        return true;
      }
    }
  } catch {
    // Firestore okuma hatasında Auth custom claims kontrolüne düşülür
  }

  // 2) Firebase Auth custom claims kontrolü
  try {
    const authRecord = await getAuth().getUser(cleanUid);
    const claims = (authRecord.customClaims ?? {}) as Record<string, unknown>;
    if (
      claims.isSuperAdmin === true ||
      claims.isHqAdmin === true ||
      (typeof claims.role === 'string' && PLATFORM_ADMIN_ROLES.has(claims.role))
    ) {
      return true;
    }
  } catch {
    // Kullanıcı Auth kaydı bulunamadığında false dönülür
  }

  return false;
}

/**
 * Bir online kurs veya etkinliğin kesin olarak FocusON Akademi (1. taraf / HQ)
 * mülkiyetinde olup olmadığını doğrular:
 * - Üçüncü taraf bir kuruma (`orgId != null`) bağlı olmamalıdır.
 * - Oluşturan eğitmen (`instructorId`) veya organizatör (`organizerId`) HQ / SuperAdmin olmalıdır.
 */
export async function isDocumentOwnedByPlatform(
  docData: Record<string, unknown>,
  ownerUidField: 'instructorId' | 'organizerId'
): Promise<boolean> {
  const rawOrgId = docData.orgId;
  if (typeof rawOrgId === 'string' && rawOrgId.trim().length > 0) {
    return false;
  }

  const ownerUid =
    typeof docData[ownerUidField] === 'string'
      ? String(docData[ownerUidField]).trim()
      : '';
  if (!ownerUid) {
    return false;
  }

  return isFirstPartyPlatformOwner(ownerUid);
}

/**
 * Zero-Trust 1. taraf sahiplik kilidi:
 * Üçüncü taraf kurum/eğitmen/mağaza/kütüphane öğeleri için çevrimiçi ödeme başlatılmasını engeller.
 */
export async function assertItemOwnedByPlatform(
  docData: Record<string, unknown>,
  ownerUidField: 'instructorId' | 'organizerId'
): Promise<void> {
  const owned = await isDocumentOwnedByPlatform(docData, ownerUidField);
  if (!owned) {
    throw new HttpsError(
      'failed-precondition',
      'DIRECT_PAYMENT_ONLY_FOR_PLATFORM_ITEMS: Çevrimiçi ödeme yalnızca FocusON Akademi tarafından sunulan 1. taraf eğitim ve etkinliklerde kullanılabilir.'
    );
  }
}
