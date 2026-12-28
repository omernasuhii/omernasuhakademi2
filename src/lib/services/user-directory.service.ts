// FILE: src/lib/services/user-directory.service.ts
import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import type { MembershipDoc, UserDoc } from '@/lib/types/domains/identity';

export interface UserDirectoryEntry {
  uid: string;
  fullName: string;
  email: string;
  roleHint?: string | null;
}

const SYNTHETIC_IDS = new Set(['', 'system', 'anonymous', '—', '-']);

const userCache = new Map<string, UserDirectoryEntry>();
const orgMembersLoaded = new Set<string>();

export function formatUserDisplayName(
  data: {
    firstName?: string | null;
    lastName?: string | null;
    displayName?: string | null;
    fullName?: string | null;
    email?: string | null;
  } | null | undefined,
  fallback = 'Kayıtlı Kullanıcı'
): string {
  if (!data) return fallback;
  const joined = `${data.firstName ?? ''} ${data.lastName ?? ''}`.trim();
  if (joined) return joined;
  const disp = (data.displayName ?? '').trim();
  if (disp) return disp;
  const full = (data.fullName ?? '').trim();
  if (full) return full;
  const mail = (data.email ?? '').trim();
  if (mail) return mail;
  return fallback;
}

export function resolveUserLabel(
  uid: string | null | undefined,
  namesMap: Record<string, string>,
  fallback = 'Kayıtlı Kullanıcı'
): string {
  const clean = (uid ?? '').trim();
  if (!clean) return '—';
  if (clean === 'system') return 'Sistem';
  if (clean === 'anonymous') return 'Anonim';
  const resolved = namesMap[clean];
  if (resolved && resolved.trim()) return resolved.trim();
  const cached = userCache.get(clean);
  if (cached?.fullName) return cached.fullName;
  return fallback;
}

export function seedUserDirectoryCache(
  entries: readonly Partial<UserDirectoryEntry>[]
): void {
  for (const item of entries) {
    const uid = (item.uid ?? '').trim();
    const fullName = (item.fullName ?? '').trim();
    if (!uid || !fullName || SYNTHETIC_IDS.has(uid)) continue;
    const prev = userCache.get(uid);
    userCache.set(uid, {
      uid,
      fullName,
      email: (item.email ?? prev?.email ?? '').trim(),
      roleHint: item.roleHint ?? prev?.roleHint ?? null,
    });
  }
}

async function warmCacheFromOrgMemberships(orgId: string): Promise<void> {
  const cleanOrg = orgId.trim();
  if (!cleanOrg || orgMembersLoaded.has(cleanOrg)) return;
  orgMembersLoaded.add(cleanOrg);
  try {
    const snap = await getDocs(
      query(
        collection(db, 'memberships'),
        where('orgId', '==', cleanOrg),
        where('isDeleted', '==', false),
        limit(120)
      )
    );
    const entries: UserDirectoryEntry[] = [];
    for (const d of snap.docs) {
      const m = d.data() as MembershipDoc;
      if (!m.userId) continue;
      entries.push({
        uid: m.userId,
        fullName: formatUserDisplayName(
          {
            fullName: m.userSnapshot?.fullName,
            email: m.userSnapshot?.email,
          },
          'Kurum Üyesi'
        ),
        email: m.userSnapshot?.email ?? '',
        roleHint: m.roleId,
      });
    }
    seedUserDirectoryCache(entries);
  } catch {
    // Non-fatal: role might not list org memberships
  }
}

export async function resolveUserDirectoryBatch(
  uids: readonly (string | null | undefined)[],
  options: { orgId?: string | null } = {}
): Promise<Record<string, UserDirectoryEntry>> {
  const unique = Array.from(
    new Set(
      uids
        .map((u) => (u ?? '').trim())
        .filter((u) => u.length > 0 && !SYNTHETIC_IDS.has(u))
    )
  );

  if (options.orgId) {
    await warmCacheFromOrgMemberships(options.orgId);
  }

  const missing = unique.filter((u) => !userCache.has(u));

  for (let i = 0; i < missing.length; i += 30) {
    const chunk = missing.slice(i, i + 30);
    if (chunk.length === 0) continue;

    let batchSucceeded = false;
    try {
      const snap = await getDocs(
        query(
          collection(db, 'users'),
          where(documentId(), 'in', chunk),
          limit(30)
        )
      );
      for (const d of snap.docs) {
        const u = d.data() as UserDoc;
        userCache.set(d.id, {
          uid: d.id,
          fullName: formatUserDisplayName(u),
          email: u.email ?? '',
          roleHint: null,
        });
      }
      batchSucceeded = true;
    } catch {
      batchSucceeded = false;
    }

    if (!batchSucceeded) {
      await Promise.all(
        chunk.map(async (uid) => {
          try {
            const snap = await getDoc(doc(db, 'users', uid));
            if (snap.exists()) {
              const u = snap.data() as UserDoc;
              userCache.set(uid, {
                uid,
                fullName: formatUserDisplayName(u),
                email: u.email ?? '',
                roleHint: null,
              });
            }
          } catch {
            // Permission-scoped role cannot read this user doc directly
          }
        })
      );
    }
  }

  const result: Record<string, UserDirectoryEntry> = {};
  for (const uid of unique) {
    const cached = userCache.get(uid);
    if (cached) {
      result[uid] = cached;
    }
  }
  return result;
}

export async function resolveUserNamesMap(
  uids: readonly (string | null | undefined)[],
  options: { orgId?: string | null } = {}
): Promise<Record<string, string>> {
  const dir = await resolveUserDirectoryBatch(uids, options);
  const out: Record<string, string> = {};
  for (const [uid, entry] of Object.entries(dir)) {
    out[uid] = entry.fullName;
  }
  return out;
}

export async function listSelectableUsers(options: {
  orgId?: string | null;
  roleFilter?: 'all' | 'student' | 'provider';
  search?: string;
  limit?: number;
} = {}): Promise<UserDirectoryEntry[]> {
  const maxItems = Math.min(options.limit ?? 100, 150);
  const entries: UserDirectoryEntry[] = [];

  if (options.orgId) {
    try {
      const snap = await getDocs(
        query(
          collection(db, 'memberships'),
          where('orgId', '==', options.orgId),
          where('isDeleted', '==', false),
          limit(maxItems)
        )
      );
      const seen = new Set<string>();
      for (const d of snap.docs) {
        const m = d.data() as MembershipDoc;
        if (!m.userId || seen.has(m.userId)) continue;
        if (options.roleFilter === 'student' && m.roleId !== 'student') {
          continue;
        }
        if (
          options.roleFilter === 'provider' &&
          !['coach', 'private_tutor', 'teacher', 'org_admin'].includes(m.roleId)
        ) {
          continue;
        }
        seen.add(m.userId);
        entries.push({
          uid: m.userId,
          fullName: formatUserDisplayName(
            {
              fullName: m.userSnapshot?.fullName,
              email: m.userSnapshot?.email,
            },
            'Kurum Üyesi'
          ),
          email: m.userSnapshot?.email ?? '',
          roleHint: m.roleId,
        });
      }
      seedUserDirectoryCache(entries);
    } catch {
      return [];
    }
  } else {
    try {
      const snap = await getDocs(
        query(
          collection(db, 'users'),
          where('isDeleted', '==', false),
          orderBy('createdAt', 'desc'),
          limit(maxItems)
        )
      );
      for (const d of snap.docs) {
        const u = d.data() as UserDoc;
        entries.push({
          uid: d.id,
          fullName: formatUserDisplayName(u),
          email: u.email ?? '',
          roleHint: null,
        });
      }
      seedUserDirectoryCache(entries);
    } catch {
      return [];
    }
  }

  entries.sort((a, b) => a.fullName.localeCompare(b.fullName, 'tr'));

  const q = (options.search ?? '').trim().toLocaleLowerCase('tr-TR');
  if (!q) return entries;

  return entries.filter((item) => {
    const hay = `${item.fullName} ${item.email}`.toLocaleLowerCase('tr-TR');
    return hay.includes(q);
  });
}
