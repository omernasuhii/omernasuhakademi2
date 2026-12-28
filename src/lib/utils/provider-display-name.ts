// FILE: src/lib/utils/provider-display-name.ts
import type {
  ProviderProfileDoc,
  StudentProviderLinkDoc,
  UserDoc,
} from '@/lib/types/domains/identity';
import type { ProviderRole } from '@/lib/types/constants';
import { firestoreService } from '@/lib/services/firestore.service';

const GENERIC_PROVIDER_LABELS = new Set<string>([
  'egitimci',
  'eğitimci',
  'onayli egitimci',
  'onaylı eğitimci',
  'egitim kocu',
  'eğitim koçu',
  'egitim kocum',
  'eğitim koçum',
  'koc',
  'koç',
  'ozel ders ogretmenim',
  'özel ders öğretmenim',
  'ozel ders hocasi',
  'özel ders hocası',
  'egitimci uye',
  'eğitimci üye',
]);

export function isGenericProviderLabel(
  value: string | null | undefined
): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  return GENERIC_PROVIDER_LABELS.has(trimmed.toLocaleLowerCase('tr-TR'));
}

export function extractRealUserFullName(
  user:
    | Pick<UserDoc, 'firstName' | 'lastName'>
    | Record<string, unknown>
    | null
    | undefined
): string | null {
  if (!user || typeof user !== 'object') return null;
  const rec = user as Record<string, unknown>;
  const first = typeof rec.firstName === 'string' ? rec.firstName.trim() : '';
  const last = typeof rec.lastName === 'string' ? rec.lastName.trim() : '';
  const combined = [first, last].filter(Boolean).join(' ').trim();
  if (combined && !isGenericProviderLabel(combined)) {
    return combined;
  }
  const display =
    typeof rec.displayName === 'string' ? rec.displayName.trim() : '';
  if (display && !isGenericProviderLabel(display)) {
    return display;
  }
  return null;
}

export function resolveBestProviderDisplayName(params: {
  user?: Pick<UserDoc, 'firstName' | 'lastName'> | Record<string, unknown> | null;
  profile?: Pick<ProviderProfileDoc, 'displayName' | 'headline'> | null;
  snapshot?: StudentProviderLinkDoc['providerSnapshot'] | null;
  publicFullName?: string | null;
  role?: ProviderRole | string | null;
}): string {
  const fromUser = extractRealUserFullName(params.user);
  if (fromUser) return fromUser;

  const fromPublic = params.publicFullName?.trim() ?? '';
  if (fromPublic && !isGenericProviderLabel(fromPublic)) {
    return fromPublic;
  }

  const fromProfileDisplay = params.profile?.displayName?.trim() ?? '';
  if (fromProfileDisplay && !isGenericProviderLabel(fromProfileDisplay)) {
    return fromProfileDisplay;
  }

  const snapFull = params.snapshot?.fullName?.trim() ?? '';
  if (snapFull && !isGenericProviderLabel(snapFull)) {
    return snapFull;
  }

  const snapCombined = [
    params.snapshot?.firstName?.trim() ?? '',
    params.snapshot?.lastName?.trim() ?? '',
  ]
    .filter(Boolean)
    .join(' ')
    .trim();
  if (snapCombined && !isGenericProviderLabel(snapCombined)) {
    return snapCombined;
  }

  const fromHeadline = params.profile?.headline?.trim() ?? '';
  if (fromHeadline && !isGenericProviderLabel(fromHeadline)) {
    return fromHeadline;
  }

  return params.role === 'private_tutor' ? 'Özel Ders Hocası' : 'Eğitim Koçu';
}

/**
 * Mevcut veya yeni student_provider_links kayıtlarında providerSnapshot.fullName
 * boş ya da jenerik ("Eğitimci") kalmışsa, bağlı eğitmenin gerçek adını
 * users/{providerId} ve provider_profiles/{providerId} üzerinden paralel olarak zenginleştirir.
 */
const HYDRATABLE_LINK_STATUSES = new Set<string>([
  'pending_approval',
  'active',
  'grace_period',
  'frozen_locked',
]);

export async function enrichLinksWithRealProviderNames(
  links: readonly StudentProviderLinkDoc[]
): Promise<StudentProviderLinkDoc[]> {
  if (links.length === 0) return [];

  const needsHydrationMap = new Map<string, boolean>();
  for (const link of links) {
    if (link.isDeleted === true) continue;
    const providerId = link.providerId?.trim();
    if (!providerId) continue;

    const snapFull = link.providerSnapshot?.fullName?.trim() ?? '';
    const snapCombined = [
      link.providerSnapshot?.firstName?.trim() ?? '',
      link.providerSnapshot?.lastName?.trim() ?? '',
    ]
      .filter(Boolean)
      .join(' ')
      .trim();

    if (
      !isGenericProviderLabel(snapFull) ||
      !isGenericProviderLabel(snapCombined)
    ) {
      continue;
    }

    const canReadProviderUser = HYDRATABLE_LINK_STATUSES.has(link.accessStatus);
    const prev = needsHydrationMap.get(providerId) ?? false;
    needsHydrationMap.set(providerId, prev || canReadProviderUser);
  }

  if (needsHydrationMap.size === 0) {
    return [...links];
  }

  const resolvedMap = new Map<
    string,
    {
      fullName: string;
      firstName?: string;
      lastName?: string;
      avatarUrl?: string | null;
    }
  >();

  await Promise.all(
    Array.from(needsHydrationMap.entries()).map(
      async ([providerId, canReadProviderUser]) => {
        const profileDoc = await firestoreService
          .getById('provider_profiles', providerId, {
            silentOnPermissionDenied: true,
          })
          .catch(() => null);

        const profileDisplayName =
          profileDoc?.displayName &&
          !isGenericProviderLabel(profileDoc.displayName)
            ? profileDoc.displayName.trim()
            : null;

        if (profileDisplayName) {
          resolvedMap.set(providerId, {
            fullName: profileDisplayName,
            avatarUrl: profileDoc?.avatarUrl ?? null,
          });
          return;
        }

        const userDoc = canReadProviderUser
          ? await firestoreService
              .getById('users', providerId, { silentOnPermissionDenied: true })
              .catch(() => null)
          : null;

        const realName =
          extractRealUserFullName(userDoc) ||
          (profileDoc?.headline && !isGenericProviderLabel(profileDoc.headline)
            ? profileDoc.headline.trim()
            : null);

        if (realName) {
          resolvedMap.set(providerId, {
            fullName: realName,
            firstName: userDoc?.firstName?.trim() || undefined,
            lastName: userDoc?.lastName?.trim() || undefined,
            avatarUrl: userDoc?.avatarUrl ?? profileDoc?.avatarUrl ?? null,
          });
        }
      }
    )
  );

  if (resolvedMap.size === 0) {
    return [...links];
  }

  return links.map((link) => {
    const resolved = resolvedMap.get(link.providerId);
    if (!resolved) return link;
    return {
      ...link,
      providerSnapshot: {
        ...(link.providerSnapshot ?? {}),
        fullName: resolved.fullName,
        ...(resolved.firstName ? { firstName: resolved.firstName } : {}),
        ...(resolved.lastName ? { lastName: resolved.lastName } : {}),
        ...(resolved.avatarUrl && !link.providerSnapshot?.avatarUrl
          ? { avatarUrl: resolved.avatarUrl }
          : {}),
      },
    };
  });
}

const syncedProviderProfileUids = new Set<string>();

/**
 * Oturum açan eğitimcinin provider_profiles/{uid} kaydında displayName eksik veya jenerikse
 * kendi users/{uid} ad-soyad bilgisini bir kez arka planda senkronize eder.
 */
export async function syncOwnProviderProfileDisplayName(
  user: UserDoc | null | undefined,
  providerProfile: ProviderProfileDoc | null | undefined
): Promise<void> {
  if (!user || !providerProfile || providerProfile.isDeleted === true) return;
  if (user.uid !== providerProfile.userId && user.uid !== providerProfile.id) {
    return;
  }
  if (syncedProviderProfileUids.has(user.uid)) return;

  const realName = extractRealUserFullName(user);
  if (!realName) return;

  const needsName = isGenericProviderLabel(providerProfile.displayName);
  const needsAvatar = Boolean(user.avatarUrl && !providerProfile.avatarUrl);
  if (!needsName && !needsAvatar) {
    syncedProviderProfileUids.add(user.uid);
    return;
  }

  syncedProviderProfileUids.add(user.uid);
  const patch: Partial<ProviderProfileDoc> = {};
  if (needsName) {
    patch.displayName = realName.slice(0, 120);
  }
  if (needsAvatar && user.avatarUrl) {
    patch.avatarUrl = user.avatarUrl;
  }

  await firestoreService
    .update('provider_profiles', user.uid, patch, { audit: false })
    .catch(() => {
      syncedProviderProfileUids.delete(user.uid);
    });
}
