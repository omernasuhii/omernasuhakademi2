// FILE: functions/src/comms/chat-widget.functions.ts
import { createHash } from 'node:crypto';
import {
  FieldValue,
  Timestamp,
  type DocumentData,
  type DocumentReference,
  type Firestore,
  type QueryDocumentSnapshot,
} from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { isSuperAdminClaims } from '../auth/staff-permissions.js';
import { adminApp, db } from '../infra/firebase-admin.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';
import { isWithinQuietHoursIstanbul } from './comms-utils.js';

const REGION = 'europe-west1' as const;

export const CONVERSATIONS_COLLECTION = 'conversations' as const;
export const MESSAGES_SUBCOLLECTION = 'messages' as const;
export const USERS_COLLECTION = 'users' as const;
export const NOTIFICATIONS_COLLECTION = 'notifications' as const;
export const USER_DEVICES_COLLECTION = 'user_devices' as const;
export const TURNSTILE_CARD_PREFIX = 'turnstile_card:' as const;

export const MAX_MESSAGE_LENGTH = 2000;
export const LAST_MESSAGE_PREVIEW_LENGTH = 160;
export const CHAT_NOTIFICATION_COOLDOWN_MS = 2 * 60 * 1000;
export const MESSAGE_RATE_LIMIT_WINDOW_MS = 60 * 1000;
export const MESSAGE_RATE_LIMIT_MAX = 30;
export const MAX_CONTACTS_LIMIT = 50;

export const SUPPORT_ROLE_IDS = new Set<string>([
  'super_admin',
  'hq_admin',
  'support_moderator',
]);

export const ORG_ADMIN_ROLE_IDS = new Set<string>([
  'institution_admin',
  'exam_coordinator',
]);

export const STALE_FCM_ERROR_CODES = new Set<string>([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/mismatched-credential',
]);

export type ChatContactContextRole =
  | 'coach'
  | 'private_tutor'
  | 'student'
  | 'parent'
  | 'org_admin'
  | 'support';

export type DirectConversationContextType =
  | 'student_coach'
  | 'student_tutor'
  | 'parent_coach'
  | 'parent_tutor'
  | 'org_coordination'
  | 'support';

export interface ChatParticipantMetaDto {
  uid: string;
  displayName: string;
  roleId: string;
  avatarUrl: string | null;
  contextRole: ChatContactContextRole;
}

export interface AuthorizedChatContactDto {
  uid: string;
  displayName: string;
  roleId: string;
  avatarUrl: string | null;
  contextRole: ChatContactContextRole;
  relationLabel: string;
  orgId: string | null;
  orgName: string | null;
}

export interface DirectConversationDto {
  id: string;
  participantIds: string[];
  participantMeta: Record<string, ChatParticipantMetaDto>;
  contextType: DirectConversationContextType;
  orgId: string | null;
  lastMessageText: string | null;
  lastMessageAtIso: string | null;
  lastSenderUid: string | null;
  unreadCounts: Record<string, number>;
  createdAtIso: string | null;
  updatedAtIso: string | null;
}

export interface ListAuthorizedChatContactsResult {
  contacts: AuthorizedChatContactDto[];
}

export interface GetOrCreateDirectConversationInput {
  peerUid: string;
  preferredContextRole?: ChatContactContextRole;
}

export interface GetOrCreateDirectConversationResult {
  created: boolean;
  conversation: DirectConversationDto;
}

export interface SendDirectChatMessageInput {
  conversationId: string;
  text: string;
}

export interface SendDirectChatMessageResult {
  sent: true;
  conversationId: string;
  messageId: string;
  createdAtMs: number;
  notifiedPeer: boolean;
}

export interface MarkConversationReadInput {
  conversationId: string;
}

export interface MarkConversationReadResult {
  updated: true;
  conversationId: string;
}

interface ActiveUserSummary {
  uid: string;
  displayName: string;
  roleId: string;
  isSuperAdmin: boolean;
  isHqAdmin: boolean;
  avatarUrl: string | null;
  orgId: string | null;
  pushEnabled: boolean;
}

type AuthorizedRelationshipResult =
  | {
      authorized: true;
      contextType: DirectConversationContextType;
      actorContextRole: ChatContactContextRole;
      peerContextRole: ChatContactContextRole;
      orgId: string | null;
    }
  | {
      authorized: false;
    };

interface MembershipSummary {
  orgId: string;
  roleId: string;
  secondaryRoleIds: string[];
  orgName: string | null;
}

interface RateLimitBucket {
  timestamps: number[];
}

const messageRateLimitMap = new Map<string, RateLimitBucket>();

export function buildDirectConversationId(uidA: string, uidB: string): string {
  const [first, second] = uidA < uidB ? [uidA, uidB] : [uidB, uidA];
  const digest = createHash('sha256').update(`${first}:${second}`).digest('hex').slice(0, 28);
  return `dm_${digest}`;
}

function cleanId(raw: unknown, errorCode: string): string {
  if (typeof raw !== 'string') {
    throw new HttpsError('invalid-argument', errorCode);
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 128 || trimmed.includes('/') || /\s/.test(trimmed)) {
    throw new HttpsError('invalid-argument', errorCode);
  }
  return trimmed;
}

function cleanOptionalString(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toMsSafe(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as Timestamp).toMillis === 'function'
  ) {
    return (value as Timestamp).toMillis();
  }
  if (value instanceof Date) return value.getTime();
  return 0;
}

function toIsoSafe(value: unknown): string | null {
  const ms = toMsSafe(value);
  return ms > 0 ? new Date(ms).toISOString() : null;
}

function isUserDocActive(data: DocumentData | undefined): boolean {
  if (!data) return false;
  if (data.isDeleted === true) return false;
  const status = typeof data.status === 'string' ? data.status.trim() : '';
  return status !== 'archived' && status !== 'suspended';
}

function resolveUserDisplayName(data: DocumentData): string {
  const first = cleanOptionalString(data.firstName);
  const last = cleanOptionalString(data.lastName);
  const full = [first, last].filter((part): part is string => Boolean(part)).join(' ').trim();
  if (full) return full;

  const fallbacks = [data.displayName, data.fullName, data.username];
  for (const candidate of fallbacks) {
    const cleaned = cleanOptionalString(candidate);
    if (cleaned) return cleaned;
  }
  return 'Kullanıcı';
}

function resolveUserRoleFromDoc(
  data: DocumentData,
  tokenClaims?: Record<string, unknown>
): { roleId: string; isSuperAdmin: boolean; isHqAdmin: boolean } {
  const activeRoleCtx =
    data.activeRoleContext && typeof data.activeRoleContext === 'object'
      ? (data.activeRoleContext as Record<string, unknown>)
      : null;

  const isSuperAdmin = tokenClaims ? isSuperAdminClaims(tokenClaims) : false;
  const isHqAdmin =
    isSuperAdmin ||
    tokenClaims?.isHqAdmin === true ||
    tokenClaims?.hq_admin === true ||
    tokenClaims?.role === 'hq_admin' ||
    tokenClaims?.roleId === 'hq_admin' ||
    data.isHqAdmin === true;

  if (isSuperAdmin) {
    return { roleId: 'super_admin', isSuperAdmin: true, isHqAdmin: true };
  }

  const candidates = [
    data.hqStaffRoleId,
    activeRoleCtx?.roleId,
    data.primaryRoleId,
    data.roleId,
    data.role,
    tokenClaims?.roleId,
    tokenClaims?.role,
  ];

  for (const candidate of candidates) {
    const cleaned = cleanOptionalString(candidate);
    if (cleaned) {
      return {
        roleId: cleaned,
        isSuperAdmin: false,
        isHqAdmin: isHqAdmin || cleaned === 'hq_admin',
      };
    }
  }

  return {
    roleId: isHqAdmin ? 'hq_admin' : 'student',
    isSuperAdmin: false,
    isHqAdmin,
  };
}

function buildActiveUserSummaryFromData(
  uid: string,
  data: DocumentData,
  tokenClaims?: Record<string, unknown>
): ActiveUserSummary {
  const activeRoleCtx =
    data.activeRoleContext && typeof data.activeRoleContext === 'object'
      ? (data.activeRoleContext as Record<string, unknown>)
      : null;

  const { roleId, isSuperAdmin, isHqAdmin } = resolveUserRoleFromDoc(data, tokenClaims);
  const orgId =
    cleanOptionalString(activeRoleCtx?.orgId) ??
    cleanOptionalString(data.activeOrgId) ??
    cleanOptionalString(data.defaultOrgId) ??
    cleanOptionalString(data.activeCoachOrgId) ??
    cleanOptionalString(data.activeCourseOrgId) ??
    cleanOptionalString(data.orgId) ??
    null;

  const notifPrefs =
    data.notificationPreferences && typeof data.notificationPreferences === 'object'
      ? (data.notificationPreferences as Record<string, unknown>)
      : null;

  return {
    uid,
    displayName: resolveUserDisplayName(data),
    roleId,
    isSuperAdmin,
    isHqAdmin,
    avatarUrl: cleanOptionalString(data.avatarUrl),
    orgId,
    pushEnabled: notifPrefs?.pushEnabled !== false,
  };
}

export async function loadActiveUserSummary(
  database: Firestore,
  uid: string,
  tokenClaims?: Record<string, unknown>
): Promise<ActiveUserSummary | null> {
  const userSnap = await database.collection(USERS_COLLECTION).doc(uid).get();
  if (!userSnap.exists) return null;
  const data = userSnap.data();
  if (!data || !isUserDocActive(data)) return null;
  return buildActiveUserSummaryFromData(uid, data, tokenClaims);
}

export function sanitizeChatMessageText(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new HttpsError('invalid-argument', 'INVALID_MESSAGE_TEXT');
  }
  const normalizedNewlines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  let cleaned = '';
  for (let i = 0; i < normalizedNewlines.length; i += 1) {
    const code = normalizedNewlines.charCodeAt(i);
    if ((code >= 0x20 && code !== 0x7f) || code === 0x0a || code === 0x09) {
      cleaned += normalizedNewlines[i];
    }
  }
  const trimmed = cleaned.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_MESSAGE_LENGTH) {
    throw new HttpsError('invalid-argument', 'INVALID_MESSAGE_TEXT');
  }
  return trimmed;
}

export function assertChatMessageRateLimit(actorUid: string): void {
  const nowMs = Date.now();
  const cutoffMs = nowMs - MESSAGE_RATE_LIMIT_WINDOW_MS;

  if (messageRateLimitMap.size > 5000) {
    for (const [uid, bucket] of messageRateLimitMap.entries()) {
      const recent = bucket.timestamps.filter((ts) => ts > cutoffMs);
      if (recent.length === 0) {
        messageRateLimitMap.delete(uid);
      } else {
        bucket.timestamps = recent;
      }
    }
  }

  const existingBucket = messageRateLimitMap.get(actorUid);
  const recentTimestamps = existingBucket
    ? existingBucket.timestamps.filter((ts) => ts > cutoffMs)
    : [];

  if (recentTimestamps.length >= MESSAGE_RATE_LIMIT_MAX) {
    throw new HttpsError('resource-exhausted', 'CHAT_RATE_LIMITED');
  }

  recentTimestamps.push(nowMs);
  messageRateLimitMap.set(actorUid, { timestamps: recentTimestamps });
}

function isProviderLinkDocActive(data: DocumentData): boolean {
  if (data.isDeleted === true) return false;
  return (
    data.accessStatus === 'active' ||
    data.accessStatus === 'grace_period' ||
    data.status === 'active'
  );
}

function isFamilyLinkKvkkApproved(data: DocumentData): boolean {
  if (data.kvkkConsent && typeof data.kvkkConsent === 'object') {
    return (data.kvkkConsent as { accepted?: unknown }).accepted === true;
  }
  return data.kvkkApproved !== false;
}

function isFamilyLinkDocActive(data: DocumentData): boolean {
  return data.isDeleted !== true && data.status === 'active' && isFamilyLinkKvkkApproved(data);
}

function isMembershipDocActive(data: DocumentData, nowMs: number): boolean {
  if (data.isDeleted === true || data.status !== 'active') return false;
  const expiresMs = toMsSafe(data.expiresAt);
  if (expiresMs > 0 && expiresMs <= nowMs) return false;
  return true;
}

function extractLinkStudentUid(data: DocumentData): string {
  return cleanOptionalString(data.studentId) ?? cleanOptionalString(data.studentUid) ?? '';
}

function extractLinkProviderUid(data: DocumentData): string {
  return cleanOptionalString(data.providerId) ?? cleanOptionalString(data.providerUid) ?? '';
}

function extractLinkProviderKind(data: DocumentData, fallbackRoleId?: string): 'coach' | 'private_tutor' {
  const raw = cleanOptionalString(data.providerRole) ?? cleanOptionalString(data.providerType) ?? fallbackRoleId;
  return raw === 'private_tutor' ? 'private_tutor' : 'coach';
}

function extractFamilyParentUid(data: DocumentData): string {
  return cleanOptionalString(data.parentUserId) ?? cleanOptionalString(data.parentUid) ?? '';
}

function extractFamilyStudentUid(data: DocumentData): string {
  return cleanOptionalString(data.studentUserId) ?? cleanOptionalString(data.studentUid) ?? '';
}

function mapRoleToContextRole(roleId: string, isSupportFlag = false): ChatContactContextRole {
  if (isSupportFlag || SUPPORT_ROLE_IDS.has(roleId)) return 'support';
  if (ORG_ADMIN_ROLE_IDS.has(roleId)) return 'org_admin';
  if (roleId === 'coach') return 'coach';
  if (roleId === 'private_tutor') return 'private_tutor';
  if (roleId === 'parent') return 'parent';
  return 'student';
}

async function loadActiveMembershipsForUser(
  database: Firestore,
  uid: string
): Promise<Map<string, MembershipSummary>> {
  const nowMs = Date.now();
  const snap = await database
    .collection('memberships')
    .where('userId', '==', uid)
    .limit(30)
    .get();

  const result = new Map<string, MembershipSummary>();
  for (const docSnap of snap.docs) {
    const data = docSnap.data();
    if (!isMembershipDocActive(data, nowMs)) continue;
    const orgId = cleanOptionalString(data.orgId);
    const roleId = cleanOptionalString(data.roleId) ?? 'student';
    if (!orgId) continue;

    const secondaryRoleIds = Array.isArray(data.secondaryRoleIds)
      ? data.secondaryRoleIds.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : [];

    const orgSnapshot =
      data.orgSnapshot && typeof data.orgSnapshot === 'object'
        ? (data.orgSnapshot as Record<string, unknown>)
        : null;

    result.set(orgId, {
      orgId,
      roleId,
      secondaryRoleIds,
      orgName: cleanOptionalString(orgSnapshot?.name),
    });
  }
  return result;
}

function membershipHasAnyRole(mem: MembershipSummary, targetRoles: ReadonlySet<string>): boolean {
  if (targetRoles.has(mem.roleId)) return true;
  return mem.secondaryRoleIds.some((r) => targetRoles.has(r));
}

const ORG_COORDINATION_COUNTERPART_ROLES = new Set<string>([
  'coach',
  'private_tutor',
  'student',
  'institution_admin',
  'exam_coordinator',
]);

export async function resolveAuthorizedChatRelationship(
  database: Firestore,
  actor: ActiveUserSummary,
  peer: ActiveUserSummary
): Promise<AuthorizedRelationshipResult> {
  if (actor.uid === peer.uid) {
    throw new HttpsError('invalid-argument', 'CANNOT_CHAT_WITH_SELF');
  }

  const actorIsSupport = actor.isSuperAdmin || actor.isHqAdmin || SUPPORT_ROLE_IDS.has(actor.roleId);
  const peerIsSupport = peer.isSuperAdmin || peer.isHqAdmin || SUPPORT_ROLE_IDS.has(peer.roleId);

  // 1. Destek / HQ Kanalı
  if (actorIsSupport || peerIsSupport) {
    return {
      authorized: true,
      contextType: 'support',
      actorContextRole: mapRoleToContextRole(actor.roleId, actorIsSupport),
      peerContextRole: mapRoleToContextRole(peer.roleId, peerIsSupport),
      orgId: null,
    };
  }

  // 2. Öğrenci <-> Aktif Koç / Özel Ders Hocası
  const isActorStudent = actor.roleId === 'student';
  const isPeerStudent = peer.roleId === 'student';
  const isActorProvider = actor.roleId === 'coach' || actor.roleId === 'private_tutor';
  const isPeerProvider = peer.roleId === 'coach' || peer.roleId === 'private_tutor';

  if ((isActorStudent && isPeerProvider) || (isPeerStudent && isActorProvider)) {
    const student = isActorStudent ? actor : peer;
    const provider = isActorProvider ? actor : peer;

    const [byStudentId, byLegacyStudentUid] = await Promise.all([
      database.collection('student_provider_links').where('studentId', '==', student.uid).limit(50).get(),
      database.collection('student_provider_links').where('studentUid', '==', student.uid).limit(50).get(),
    ]);

    const allDocs: QueryDocumentSnapshot<DocumentData>[] = [...byStudentId.docs, ...byLegacyStudentUid.docs];
    const matched = allDocs.find((docSnap) => {
      const d = docSnap.data();
      return isProviderLinkDocActive(d) && extractLinkProviderUid(d) === provider.uid;
    });

    if (matched) {
      const d = matched.data();
      const providerKind = extractLinkProviderKind(d, provider.roleId);
      const contextType: DirectConversationContextType =
        providerKind === 'private_tutor' ? 'student_tutor' : 'student_coach';

      return {
        authorized: true,
        contextType,
        actorContextRole: isActorStudent ? 'student' : providerKind,
        peerContextRole: isPeerStudent ? 'student' : providerKind,
        orgId: cleanOptionalString(d.orgId),
      };
    }
  }

  // 3. KVKK Onaylı Veli <-> Çocuğunun Aktif Koçu / Özel Ders Hocası
  const isActorParent = actor.roleId === 'parent';
  const isPeerParent = peer.roleId === 'parent';

  if ((isActorParent && isPeerProvider) || (isPeerParent && isActorProvider)) {
    const parent = isActorParent ? actor : peer;
    const provider = isActorProvider ? actor : peer;

    const [famByParentUserId, famByLegacyParentUid] = await Promise.all([
      database.collection('family_links').where('parentUserId', '==', parent.uid).limit(20).get(),
      database.collection('family_links').where('parentUid', '==', parent.uid).limit(20).get(),
    ]);

    const childUids = new Set<string>();
    for (const famDoc of [...famByParentUserId.docs, ...famByLegacyParentUid.docs]) {
      const d = famDoc.data();
      if (!isFamilyLinkDocActive(d)) continue;
      const stuUid = extractFamilyStudentUid(d);
      if (stuUid) childUids.add(stuUid);
    }

    if (childUids.size > 0) {
      const [provById, provByLegacyUid] = await Promise.all([
        database.collection('student_provider_links').where('providerId', '==', provider.uid).limit(100).get(),
        database.collection('student_provider_links').where('providerUid', '==', provider.uid).limit(100).get(),
      ]);

      const matched = [...provById.docs, ...provByLegacyUid.docs].find((docSnap) => {
        const d = docSnap.data();
        return isProviderLinkDocActive(d) && childUids.has(extractLinkStudentUid(d));
      });

      if (matched) {
        const d = matched.data();
        const providerKind = extractLinkProviderKind(d, provider.roleId);
        const contextType: DirectConversationContextType =
          providerKind === 'private_tutor' ? 'parent_tutor' : 'parent_coach';

        return {
          authorized: true,
          contextType,
          actorContextRole: isActorParent ? 'parent' : providerKind,
          peerContextRole: isPeerParent ? 'parent' : providerKind,
          orgId: cleanOptionalString(d.orgId),
        };
      }
    }
  }

  // 4. Aynı Kurum İçi Koordinasyon (OrgA <-> OrgB KESİN İZOLASYON)
  const [actorMemberships, peerMemberships] = await Promise.all([
    loadActiveMembershipsForUser(database, actor.uid),
    loadActiveMembershipsForUser(database, peer.uid),
  ]);

  for (const [sharedOrgId, actorMem] of actorMemberships.entries()) {
    const peerMem = peerMemberships.get(sharedOrgId);
    if (!peerMem) continue;

    const actorIsOrgAdmin =
      ORG_ADMIN_ROLE_IDS.has(actor.roleId) || membershipHasAnyRole(actorMem, ORG_ADMIN_ROLE_IDS);
    const peerIsOrgAdmin =
      ORG_ADMIN_ROLE_IDS.has(peer.roleId) || membershipHasAnyRole(peerMem, ORG_ADMIN_ROLE_IDS);

    const actorCanCoord =
      ORG_COORDINATION_COUNTERPART_ROLES.has(actor.roleId) ||
      membershipHasAnyRole(actorMem, ORG_COORDINATION_COUNTERPART_ROLES);
    const peerCanCoord =
      ORG_COORDINATION_COUNTERPART_ROLES.has(peer.roleId) ||
      membershipHasAnyRole(peerMem, ORG_COORDINATION_COUNTERPART_ROLES);

    if ((actorIsOrgAdmin && peerCanCoord) || (peerIsOrgAdmin && actorCanCoord)) {
      const actorCtx: ChatContactContextRole = actorIsOrgAdmin
        ? 'org_admin'
        : mapRoleToContextRole(actorMem.roleId || actor.roleId);
      const peerCtx: ChatContactContextRole = peerIsOrgAdmin
        ? 'org_admin'
        : mapRoleToContextRole(peerMem.roleId || peer.roleId);

      return {
        authorized: true,
        contextType: 'org_coordination',
        actorContextRole: actorCtx,
        peerContextRole: peerCtx,
        orgId: sharedOrgId,
      };
    }
  }

  // 5. Diğer Tüm Çiftler Kesin Red
  return { authorized: false };
}

function buildParticipantMeta(
  user: ActiveUserSummary,
  contextRole: ChatContactContextRole
): ChatParticipantMetaDto {
  return {
    uid: user.uid,
    displayName: user.displayName,
    roleId: user.roleId,
    avatarUrl: user.avatarUrl,
    contextRole,
  };
}

function parseParticipantMeta(raw: unknown): Record<string, ChatParticipantMetaDto> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, ChatParticipantMetaDto> = {};
  for (const [uid, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const roleId = cleanOptionalString(item.roleId) ?? 'student';
    const ctxRole = cleanOptionalString(item.contextRole) as ChatContactContextRole | null;
    result[uid] = {
      uid: cleanOptionalString(item.uid) ?? uid,
      displayName: cleanOptionalString(item.displayName) ?? 'Kullanıcı',
      roleId,
      avatarUrl: cleanOptionalString(item.avatarUrl),
      contextRole: ctxRole ?? mapRoleToContextRole(roleId),
    };
  }
  return result;
}

function parseUnreadCounts(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, number> = {};
  for (const [uid, count] of Object.entries(raw as Record<string, unknown>)) {
    out[uid] = typeof count === 'number' && Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  }
  return out;
}

async function fetchUsersByUids(
  database: Firestore,
  uids: string[]
): Promise<Map<string, ActiveUserSummary>> {
  const uniqueUids = Array.from(new Set(uids.filter((id) => id.length > 0 && !id.includes('/'))));
  const result = new Map<string, ActiveUserSummary>();
  if (uniqueUids.length === 0) return result;

  for (let i = 0; i < uniqueUids.length; i += 100) {
    const chunk = uniqueUids.slice(i, i + 100);
    const refs = chunk.map((uid) => database.collection(USERS_COLLECTION).doc(uid));
    const snaps = await database.getAll(...refs);
    for (const snap of snaps) {
      if (!snap.exists) continue;
      const data = snap.data();
      if (!data || !isUserDocActive(data)) continue;
      result.set(snap.id, buildActiveUserSummaryFromData(snap.id, data));
    }
  }
  return result;
}

async function fetchOrgNamesByIds(
  database: Firestore,
  orgIds: string[]
): Promise<Map<string, string>> {
  const uniqueOrgIds = Array.from(new Set(orgIds.filter((id) => id.length > 0 && !id.includes('/'))));
  const result = new Map<string, string>();
  if (uniqueOrgIds.length === 0) return result;

  const refs = uniqueOrgIds.slice(0, 30).map((orgId) => database.collection('organizations').doc(orgId));
  const snaps = await database.getAll(...refs);
  for (const snap of snaps) {
    if (!snap.exists) continue;
    const data = snap.data();
    if (!data || data.isDeleted === true) continue;
    const name = cleanOptionalString(data.name);
    if (name) result.set(snap.id, name);
  }
  return result;
}

interface CandidateContactSeed {
  uid: string;
  contextRole: ChatContactContextRole;
  relationLabel: string;
  orgId: string | null;
  orgName: string | null;
}

function addCandidateSeed(
  map: Map<string, CandidateContactSeed>,
  actorUid: string,
  seed: CandidateContactSeed
): void {
  if (!seed.uid || seed.uid === actorUid) return;
  const existing = map.get(seed.uid);
  if (!existing) {
    map.set(seed.uid, seed);
    return;
  }
  // Destek dışındaki spesifik ilişki etiketini veya eksik orgId/orgName bilgisini koru
  if (existing.contextRole === 'org_admin' && seed.contextRole !== 'org_admin') {
    map.set(seed.uid, {
      ...seed,
      orgId: seed.orgId ?? existing.orgId,
      orgName: seed.orgName ?? existing.orgName,
    });
  } else if (!existing.orgId && seed.orgId) {
    map.set(seed.uid, {
      ...existing,
      orgId: seed.orgId,
      orgName: seed.orgName ?? existing.orgName,
    });
  }
}

export const listAuthorizedChatContacts = onCall(
  { region: REGION },
  async (request: CallableRequest<unknown>): Promise<ListAuthorizedChatContactsResult> => {
    const actorUid = request.auth?.uid?.trim();
    if (!actorUid) {
      throw new HttpsError('unauthenticated', 'AUTH_REQUIRED');
    }

    const token = (request.auth?.token ?? {}) as Record<string, unknown>;
    const actor = await loadActiveUserSummary(db, actorUid, token);
    if (!actor) {
      throw new HttpsError('failed-precondition', 'ACTOR_INACTIVE');
    }

    const candidates = new Map<string, CandidateContactSeed>();
    const actorMemberships = await loadActiveMembershipsForUser(db, actorUid);

    if (actor.roleId === 'student') {
      const [linksA, linksB] = await Promise.all([
        db.collection('student_provider_links').where('studentId', '==', actorUid).limit(25).get(),
        db.collection('student_provider_links').where('studentUid', '==', actorUid).limit(25).get(),
      ]);

      for (const linkDoc of [...linksA.docs, ...linksB.docs]) {
        const d = linkDoc.data();
        if (!isProviderLinkDocActive(d)) continue;
        const providerUid = extractLinkProviderUid(d);
        if (!providerUid) continue;
        const kind = extractLinkProviderKind(d);
        addCandidateSeed(candidates, actorUid, {
          uid: providerUid,
          contextRole: kind,
          relationLabel: kind === 'private_tutor' ? 'Özel Ders Hocam' : 'Koçum',
          orgId: cleanOptionalString(d.orgId),
          orgName: null,
        });
      }

      const orgList = Array.from(actorMemberships.values()).slice(0, 3);
      for (const mem of orgList) {
        const orgMemSnap = await db.collection('memberships').where('orgId', '==', mem.orgId).limit(30).get();
        const nowMs = Date.now();
        for (const mDoc of orgMemSnap.docs) {
          const m = mDoc.data();
          if (!isMembershipDocActive(m, nowMs)) continue;
          const mRole = cleanOptionalString(m.roleId) ?? '';
          if (!ORG_ADMIN_ROLE_IDS.has(mRole)) continue;
          const targetUid = cleanOptionalString(m.userId);
          if (!targetUid) continue;
          addCandidateSeed(candidates, actorUid, {
            uid: targetUid,
            contextRole: 'org_admin',
            relationLabel: 'Kurum Yöneticisi',
            orgId: mem.orgId,
            orgName: mem.orgName,
          });
        }
      }
    } else if (actor.roleId === 'parent') {
      const [famA, famB] = await Promise.all([
        db.collection('family_links').where('parentUserId', '==', actorUid).limit(10).get(),
        db.collection('family_links').where('parentUid', '==', actorUid).limit(10).get(),
      ]);

      const childUids = new Set<string>();
      for (const famDoc of [...famA.docs, ...famB.docs]) {
        const d = famDoc.data();
        if (!isFamilyLinkDocActive(d)) continue;
        const stuUid = extractFamilyStudentUid(d);
        if (stuUid) childUids.add(stuUid);
      }

      const limitedChildren = Array.from(childUids).slice(0, 6);
      const childLinkSnaps = await Promise.all(
        limitedChildren.flatMap((stuUid) => [
          db.collection('student_provider_links').where('studentId', '==', stuUid).limit(20).get(),
          db.collection('student_provider_links').where('studentUid', '==', stuUid).limit(20).get(),
        ])
      );

      for (const snap of childLinkSnaps) {
        for (const linkDoc of snap.docs) {
          const d = linkDoc.data();
          if (!isProviderLinkDocActive(d)) continue;
          const providerUid = extractLinkProviderUid(d);
          if (!providerUid) continue;
          const kind = extractLinkProviderKind(d);
          addCandidateSeed(candidates, actorUid, {
            uid: providerUid,
            contextRole: kind,
            relationLabel:
              kind === 'private_tutor' ? 'Çocuğunuzun Özel Ders Hocası' : 'Çocuğunuzun Koçu',
            orgId: cleanOptionalString(d.orgId),
            orgName: null,
          });
        }
      }
    } else if (actor.roleId === 'coach' || actor.roleId === 'private_tutor') {
      const [provA, provB] = await Promise.all([
        db.collection('student_provider_links').where('providerId', '==', actorUid).limit(60).get(),
        db.collection('student_provider_links').where('providerUid', '==', actorUid).limit(60).get(),
      ]);

      const studentIds = new Set<string>();
      for (const linkDoc of [...provA.docs, ...provB.docs]) {
        const d = linkDoc.data();
        if (!isProviderLinkDocActive(d)) continue;
        const stuUid = extractLinkStudentUid(d);
        if (!stuUid) continue;
        studentIds.add(stuUid);
        addCandidateSeed(candidates, actorUid, {
          uid: stuUid,
          contextRole: 'student',
          relationLabel: 'Öğrencim',
          orgId: cleanOptionalString(d.orgId),
          orgName: null,
        });
      }

      const limitedStudents = Array.from(studentIds).slice(0, 20);
      const familySnaps = await Promise.all(
        limitedStudents.flatMap((stuUid) => [
          db.collection('family_links').where('studentUserId', '==', stuUid).limit(5).get(),
          db.collection('family_links').where('studentUid', '==', stuUid).limit(5).get(),
        ])
      );

      for (const famSnap of familySnaps) {
        for (const famDoc of famSnap.docs) {
          const d = famDoc.data();
          if (!isFamilyLinkDocActive(d)) continue;
          const parentUid = extractFamilyParentUid(d);
          if (!parentUid) continue;
          addCandidateSeed(candidates, actorUid, {
            uid: parentUid,
            contextRole: 'parent',
            relationLabel: 'Öğrenci Velisi',
            orgId: cleanOptionalString(d.orgId),
            orgName: null,
          });
        }
      }

      const orgList = Array.from(actorMemberships.values()).slice(0, 3);
      const nowMs = Date.now();
      for (const mem of orgList) {
        const orgMemSnap = await db.collection('memberships').where('orgId', '==', mem.orgId).limit(30).get();
        for (const mDoc of orgMemSnap.docs) {
          const m = mDoc.data();
          if (!isMembershipDocActive(m, nowMs)) continue;
          const mRole = cleanOptionalString(m.roleId) ?? '';
          if (!ORG_ADMIN_ROLE_IDS.has(mRole)) continue;
          const targetUid = cleanOptionalString(m.userId);
          if (!targetUid) continue;
          addCandidateSeed(candidates, actorUid, {
            uid: targetUid,
            contextRole: 'org_admin',
            relationLabel: 'Kurum Yöneticisi',
            orgId: mem.orgId,
            orgName: mem.orgName,
          });
        }
      }
    } else if (ORG_ADMIN_ROLE_IDS.has(actor.roleId)) {
      const orgIdsToScan = Array.from(actorMemberships.keys()).slice(0, 3);
      const nowMs = Date.now();
      for (const orgId of orgIdsToScan) {
        const memSummary = actorMemberships.get(orgId);
        const orgMemSnap = await db.collection('memberships').where('orgId', '==', orgId).limit(50).get();
        for (const mDoc of orgMemSnap.docs) {
          const m = mDoc.data();
          if (!isMembershipDocActive(m, nowMs)) continue;
          const targetUid = cleanOptionalString(m.userId);
          if (!targetUid) continue;
          const roleId = cleanOptionalString(m.roleId) ?? 'student';
          if (!ORG_COORDINATION_COUNTERPART_ROLES.has(roleId)) continue;

          const ctxRole = mapRoleToContextRole(roleId);
          const relationLabel =
            ctxRole === 'coach'
              ? 'Kurum Koçu'
              : ctxRole === 'private_tutor'
                ? 'Kurum Özel Ders Hocası'
                : ctxRole === 'org_admin'
                  ? 'Kurum Koordinatörü'
                  : 'Kurum Öğrencisi';

          addCandidateSeed(candidates, actorUid, {
            uid: targetUid,
            contextRole: ctxRole,
            relationLabel,
            orgId,
            orgName: memSummary?.orgName ?? null,
          });
        }
      }
    }

    // Tüm roller için en fazla 3 aktif Destek / HQ yetkilisi
    const [supModByRole, supModByStaffRole] = await Promise.all([
      db.collection(USERS_COLLECTION).where('roleId', '==', 'support_moderator').limit(3).get(),
      db.collection(USERS_COLLECTION).where('hqStaffRoleId', '==', 'support_moderator').limit(3).get(),
    ]);

    const supportSeedIds: string[] = [];
    for (const sDoc of [...supModByRole.docs, ...supModByStaffRole.docs]) {
      const sData = sDoc.data();
      if (!isUserDocActive(sData) || sDoc.id === actorUid) continue;
      if (!supportSeedIds.includes(sDoc.id)) {
        supportSeedIds.push(sDoc.id);
      }
    }

    if (supportSeedIds.length === 0) {
      const [hqByRole, hqByStaffRole] = await Promise.all([
        db.collection(USERS_COLLECTION).where('roleId', '==', 'hq_admin').limit(2).get(),
        db.collection(USERS_COLLECTION).where('hqStaffRoleId', '==', 'hq_admin').limit(2).get(),
      ]);
      for (const hDoc of [...hqByRole.docs, ...hqByStaffRole.docs]) {
        const hData = hDoc.data();
        if (!isUserDocActive(hData) || hDoc.id === actorUid) continue;
        if (!supportSeedIds.includes(hDoc.id)) {
          supportSeedIds.push(hDoc.id);
        }
      }
    }

    for (const supUid of supportSeedIds.slice(0, 3)) {
      addCandidateSeed(candidates, actorUid, {
        uid: supUid,
        contextRole: 'support',
        relationLabel: 'Canlı Destek Ekibi',
        orgId: null,
        orgName: null,
      });
    }

    const boundedSeeds = Array.from(candidates.values()).slice(0, MAX_CONTACTS_LIMIT + 15);
    const [userMap, orgNameMap] = await Promise.all([
      fetchUsersByUids(
        db,
        boundedSeeds.map((s) => s.uid)
      ),
      fetchOrgNamesByIds(
        db,
        boundedSeeds
          .filter((s) => s.orgId && !s.orgName)
          .map((s) => s.orgId as string)
      ),
    ]);

    const contacts: AuthorizedChatContactDto[] = [];
    for (const seed of boundedSeeds) {
      const userSummary = userMap.get(seed.uid);
      if (!userSummary) continue;
      contacts.push({
        uid: userSummary.uid,
        displayName: userSummary.displayName,
        roleId: userSummary.roleId,
        avatarUrl: userSummary.avatarUrl,
        contextRole: seed.contextRole,
        relationLabel: seed.relationLabel,
        orgId: seed.orgId,
        orgName: seed.orgName ?? (seed.orgId ? orgNameMap.get(seed.orgId) ?? null : null),
      });
    }

    contacts.sort((a, b) => {
      if (a.contextRole === 'support' && b.contextRole !== 'support') return -1;
      if (b.contextRole === 'support' && a.contextRole !== 'support') return 1;
      return a.displayName.localeCompare(b.displayName, 'tr');
    });

    return {
      contacts: contacts.slice(0, MAX_CONTACTS_LIMIT),
    };
  }
);

export const getOrCreateDirectConversation = onCall(
  { region: REGION, maxInstances: 20 },
  async (
    request: CallableRequest<GetOrCreateDirectConversationInput>
  ): Promise<GetOrCreateDirectConversationResult> => {
    const actorUid = request.auth?.uid?.trim();
    if (!actorUid) {
      throw new HttpsError('unauthenticated', 'AUTH_REQUIRED');
    }
    const token = (request.auth?.token ?? {}) as Record<string, unknown>;
    const data = (request.data ?? {}) as Partial<GetOrCreateDirectConversationInput>;
    const peerUid = cleanId(data.peerUid, 'INVALID_PEER_UID');

    if (actorUid === peerUid) {
      throw new HttpsError('invalid-argument', 'CANNOT_CHAT_WITH_SELF');
    }

    const [actor, peer] = await Promise.all([
      loadActiveUserSummary(db, actorUid, token),
      loadActiveUserSummary(db, peerUid),
    ]);

    if (!actor) {
      throw new HttpsError('failed-precondition', 'ACTOR_INACTIVE');
    }
    if (!peer) {
      throw new HttpsError('failed-precondition', 'TARGET_USER_INACTIVE');
    }

    const relation = await resolveAuthorizedChatRelationship(db, actor, peer);
    if (!relation.authorized) {
      throw new HttpsError('permission-denied', 'CONVERSATION_NOT_AUTHORIZED');
    }

    const conversationId = buildDirectConversationId(actor.uid, peer.uid);
    const convRef = db.collection(CONVERSATIONS_COLLECTION).doc(conversationId);
    const nowIso = new Date().toISOString();

    const txResult = await db.runTransaction(async (tx) => {
      const snap = await tx.get(convRef);
      const nextParticipantMeta: Record<string, ChatParticipantMetaDto> = {
        [actor.uid]: buildParticipantMeta(actor, relation.actorContextRole),
        [peer.uid]: buildParticipantMeta(peer, relation.peerContextRole),
      };

      if (snap.exists) {
        const existing = snap.data() ?? {};
        const participantIds = Array.isArray(existing.participantIds)
          ? existing.participantIds.filter((id): id is string => typeof id === 'string')
          : [actor.uid, peer.uid].sort();
        const unreadCounts = parseUnreadCounts(existing.unreadCounts);
        if (unreadCounts[actor.uid] === undefined) unreadCounts[actor.uid] = 0;
        if (unreadCounts[peer.uid] === undefined) unreadCounts[peer.uid] = 0;

        tx.update(convRef, {
          participantMeta: nextParticipantMeta,
          contextType: relation.contextType,
          orgId: relation.orgId ?? null,
          isDeleted: false,
          updatedAt: FieldValue.serverTimestamp(),
        });

        const dto: DirectConversationDto = {
          id: conversationId,
          participantIds,
          participantMeta: nextParticipantMeta,
          contextType: relation.contextType,
          orgId: relation.orgId ?? null,
          lastMessageText: cleanOptionalString(existing.lastMessageText),
          lastMessageAtIso: toIsoSafe(existing.lastMessageAt),
          lastSenderUid: cleanOptionalString(existing.lastSenderUid),
          unreadCounts,
          createdAtIso: toIsoSafe(existing.createdAt) ?? nowIso,
          updatedAtIso: nowIso,
        };
        return { created: false, conversation: dto };
      }

      const sortedParticipants = [actor.uid, peer.uid].sort();
      const initialUnreadCounts: Record<string, number> = {
        [actor.uid]: 0,
        [peer.uid]: 0,
      };

      tx.set(convRef, {
        id: conversationId,
        conversationType: 'direct',
        contextType: relation.contextType,
        orgId: relation.orgId ?? null,
        participantIds: sortedParticipants,
        participantMeta: nextParticipantMeta,
        contactMaskingEnabled: false,
        lastMessageText: null,
        lastMessageAt: null,
        lastSenderUid: null,
        unreadCounts: initialUnreadCounts,
        lastNotifiedAtMsByUid: {},
        isDeleted: false,
        createdByUid: actor.uid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      const dto: DirectConversationDto = {
        id: conversationId,
        participantIds: sortedParticipants,
        participantMeta: nextParticipantMeta,
        contextType: relation.contextType,
        orgId: relation.orgId ?? null,
        lastMessageText: null,
        lastMessageAtIso: null,
        lastSenderUid: null,
        unreadCounts: initialUnreadCounts,
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
      };
      return { created: true, conversation: dto };
    });

    return txResult;
  }
);

export const sendDirectChatMessage = onCall(
  { region: REGION, maxInstances: 30 },
  async (
    request: CallableRequest<SendDirectChatMessageInput>
  ): Promise<SendDirectChatMessageResult> => {
    const actorUid = request.auth?.uid?.trim();
    if (!actorUid) {
      throw new HttpsError('unauthenticated', 'AUTH_REQUIRED');
    }

    const token = (request.auth?.token ?? {}) as Record<string, unknown>;
    const data = (request.data ?? {}) as Partial<SendDirectChatMessageInput>;
    const conversationId = cleanId(data.conversationId, 'INVALID_CONVERSATION_ID');
    const text = sanitizeChatMessageText(data.text);

    assertChatMessageRateLimit(actorUid);

    const actor = await loadActiveUserSummary(db, actorUid, token);
    if (!actor) {
      throw new HttpsError('failed-precondition', 'ACTOR_INACTIVE');
    }

    const convRef = db.collection(CONVERSATIONS_COLLECTION).doc(conversationId);
    const msgRef = convRef.collection(MESSAGES_SUBCOLLECTION).doc();
    const previewText = text.replace(/\s+/g, ' ').trim().slice(0, LAST_MESSAGE_PREVIEW_LENGTH);
    const nowMs = Date.now();

    const txOutcome = await db.runTransaction(async (tx) => {
      const convSnap = await tx.get(convRef);
      if (!convSnap.exists) {
        throw new HttpsError('not-found', 'CONVERSATION_NOT_FOUND');
      }

      const convData = convSnap.data() ?? {};
      if (convData.isDeleted === true) {
        throw new HttpsError('failed-precondition', 'CONVERSATION_DELETED');
      }

      const participantIds = Array.isArray(convData.participantIds)
        ? convData.participantIds.filter((id): id is string => typeof id === 'string')
        : [];
      if (!participantIds.includes(actorUid)) {
        throw new HttpsError('permission-denied', 'CONVERSATION_NOT_AUTHORIZED');
      }

      const peerUid = participantIds.find((id) => id !== actorUid);
      if (!peerUid) {
        throw new HttpsError('failed-precondition', 'CONVERSATION_PEER_MISSING');
      }

      const peerSnap = await tx.get(db.collection(USERS_COLLECTION).doc(peerUid));
      const peerData = peerSnap.exists ? peerSnap.data() : undefined;
      if (!peerSnap.exists || !isUserDocActive(peerData)) {
        throw new HttpsError('failed-precondition', 'TARGET_USER_INACTIVE');
      }

      const peerNotifPrefs =
        peerData?.notificationPreferences && typeof peerData.notificationPreferences === 'object'
          ? (peerData.notificationPreferences as Record<string, unknown>)
          : null;
      const peerPushEnabled = peerNotifPrefs?.pushEnabled !== false;

      const lastNotifiedMap =
        convData.lastNotifiedAtMsByUid && typeof convData.lastNotifiedAtMsByUid === 'object'
          ? (convData.lastNotifiedAtMsByUid as Record<string, unknown>)
          : {};
      const lastNotifiedMs = toMsSafe(lastNotifiedMap[peerUid]);
      const shouldNotifyPeer = nowMs - lastNotifiedMs >= CHAT_NOTIFICATION_COOLDOWN_MS;

      const actorMeta = buildParticipantMeta(
        actor,
        parseParticipantMeta(convData.participantMeta)[actorUid]?.contextRole ??
          mapRoleToContextRole(actor.roleId, actor.isSuperAdmin || actor.isHqAdmin)
      );

      tx.set(msgRef, {
        id: msgRef.id,
        conversationId,
        senderUid: actorUid,
        senderId: actorUid,
        senderDisplayName: actor.displayName,
        senderRoleId: actor.roleId,
        text,
        messageText: text,
        attachmentUrl: null,
        attachmentType: null,
        readBy: [actorUid],
        isDeleted: false,
        createdAt: FieldValue.serverTimestamp(),
      });

      const convUpdates: Record<string, unknown> = {
        lastMessageText: previewText,
        lastMessageAt: FieldValue.serverTimestamp(),
        lastSenderUid: actorUid,
        updatedAt: FieldValue.serverTimestamp(),
        [`participantMeta.${actorUid}`]: actorMeta,
        [`unreadCounts.${peerUid}`]: FieldValue.increment(1),
        [`unreadCounts.${actorUid}`]: 0,
      };
      if (shouldNotifyPeer) {
        convUpdates[`lastNotifiedAtMsByUid.${peerUid}`] = nowMs;
      }
      tx.update(convRef, convUpdates);

      return {
        peerUid,
        peerPushEnabled,
        shouldNotifyPeer,
      };
    });

    if (txOutcome.shouldNotifyPeer) {
      try {
        const notifRef = db.collection(NOTIFICATIONS_COLLECTION).doc();
        await notifRef.set({
          id: notifRef.id,
          userId: txOutcome.peerUid,
          title: actor.displayName,
          body: previewText,
          message: previewText,
          category: 'chat',
          notifType: 'chat',
          read: false,
          isRead: false,
          urgent: false,
          actionUrl: null,
          actionLink: null,
          sourceConversationId: conversationId,
          isDeleted: false,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
          expiresAt: buildTtlTimestamp(90),
        });

        const isQuietHours = isWithinQuietHoursIstanbul(nowMs, 22, 8);
        if (!isQuietHours && txOutcome.peerPushEnabled) {
          const devicesSnap = await db
            .collection(USER_DEVICES_COLLECTION)
            .where('userId', '==', txOutcome.peerUid)
            .limit(25)
            .get();

          const activeDevices = devicesSnap.docs
            .map((d) => {
              const dev = d.data();
              const rawToken =
                typeof dev.fcmToken === 'string'
                  ? dev.fcmToken
                  : typeof dev.token === 'string'
                    ? dev.token
                    : '';
              return { ref: d.ref, isActive: dev.isActive === true, token: rawToken.trim() };
            })
            .filter(
              (entry) =>
                entry.isActive &&
                entry.token.length >= 20 &&
                !entry.token.startsWith(TURNSTILE_CARD_PREFIX)
            );

          if (activeDevices.length > 0) {
            const multicastResponse = await getMessaging(adminApp).sendEachForMulticast({
              tokens: activeDevices.map((entry) => entry.token),
              notification: {
                title: actor.displayName,
                body: previewText,
              },
              data: {
                notificationId: notifRef.id,
                category: 'chat',
                conversationId,
                messageId: msgRef.id,
                senderUid: actorUid,
              },
            });

            const staleRefs: Array<{ ref: DocumentReference; reason: string }> = [];
            multicastResponse.responses.forEach((resp, idx) => {
              const errCode = resp.error?.code;
              if (!resp.success && errCode && STALE_FCM_ERROR_CODES.has(errCode)) {
                const target = activeDevices[idx];
                if (target) staleRefs.push({ ref: target.ref, reason: errCode });
              }
            });

            if (staleRefs.length > 0) {
              const staleBatch = db.batch();
              for (const item of staleRefs) {
                staleBatch.update(item.ref, {
                  isActive: false,
                  deactivatedReason: item.reason,
                  deactivatedAt: FieldValue.serverTimestamp(),
                  updatedAt: FieldValue.serverTimestamp(),
                });
              }
              await staleBatch.commit();
            }
          }
        }
      } catch (notifyErr) {
        console.error('sendDirectChatMessage notification dispatch error:', conversationId, notifyErr);
      }
    }

    return {
      sent: true,
      conversationId,
      messageId: msgRef.id,
      createdAtMs: nowMs,
      notifiedPeer: txOutcome.shouldNotifyPeer,
    };
  }
);

export const markConversationRead = onCall(
  { region: REGION },
  async (
    request: CallableRequest<MarkConversationReadInput>
  ): Promise<MarkConversationReadResult> => {
    const actorUid = request.auth?.uid?.trim();
    if (!actorUid) {
      throw new HttpsError('unauthenticated', 'AUTH_REQUIRED');
    }

    const data = (request.data ?? {}) as Partial<MarkConversationReadInput>;
    const conversationId = cleanId(data.conversationId, 'INVALID_CONVERSATION_ID');
    const convRef = db.collection(CONVERSATIONS_COLLECTION).doc(conversationId);

    await db.runTransaction(async (tx) => {
      const convSnap = await tx.get(convRef);
      if (!convSnap.exists) {
        throw new HttpsError('not-found', 'CONVERSATION_NOT_FOUND');
      }
      const convData = convSnap.data() ?? {};
      const participantIds = Array.isArray(convData.participantIds)
        ? convData.participantIds.filter((id): id is string => typeof id === 'string')
        : [];

      if (!participantIds.includes(actorUid)) {
        throw new HttpsError('permission-denied', 'CONVERSATION_NOT_AUTHORIZED');
      }

      tx.update(convRef, {
        [`unreadCounts.${actorUid}`]: 0,
        [`lastReadAtByUid.${actorUid}`]: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    return {
      updated: true,
      conversationId,
    };
  }
);
