"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.markConversationRead = exports.sendDirectChatMessage = exports.getOrCreateDirectConversation = exports.listAuthorizedChatContacts = exports.STALE_FCM_ERROR_CODES = exports.ORG_ADMIN_ROLE_IDS = exports.SUPPORT_ROLE_IDS = exports.MAX_CONTACTS_LIMIT = exports.MESSAGE_RATE_LIMIT_MAX = exports.MESSAGE_RATE_LIMIT_WINDOW_MS = exports.CHAT_NOTIFICATION_COOLDOWN_MS = exports.LAST_MESSAGE_PREVIEW_LENGTH = exports.MAX_MESSAGE_LENGTH = exports.TURNSTILE_CARD_PREFIX = exports.USER_DEVICES_COLLECTION = exports.NOTIFICATIONS_COLLECTION = exports.USERS_COLLECTION = exports.MESSAGES_SUBCOLLECTION = exports.CONVERSATIONS_COLLECTION = void 0;
exports.buildDirectConversationId = buildDirectConversationId;
exports.loadActiveUserSummary = loadActiveUserSummary;
exports.sanitizeChatMessageText = sanitizeChatMessageText;
exports.assertChatMessageRateLimit = assertChatMessageRateLimit;
exports.resolveAuthorizedChatRelationship = resolveAuthorizedChatRelationship;
// FILE: functions/src/comms/chat-widget.functions.ts
const node_crypto_1 = require("node:crypto");
const firestore_1 = require("firebase-admin/firestore");
const messaging_1 = require("firebase-admin/messaging");
const https_1 = require("firebase-functions/v2/https");
const staff_permissions_js_1 = require("../auth/staff-permissions.js");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const comms_utils_js_1 = require("./comms-utils.js");
const REGION = 'europe-west1';
exports.CONVERSATIONS_COLLECTION = 'conversations';
exports.MESSAGES_SUBCOLLECTION = 'messages';
exports.USERS_COLLECTION = 'users';
exports.NOTIFICATIONS_COLLECTION = 'notifications';
exports.USER_DEVICES_COLLECTION = 'user_devices';
exports.TURNSTILE_CARD_PREFIX = 'turnstile_card:';
exports.MAX_MESSAGE_LENGTH = 2000;
exports.LAST_MESSAGE_PREVIEW_LENGTH = 160;
exports.CHAT_NOTIFICATION_COOLDOWN_MS = 2 * 60 * 1000;
exports.MESSAGE_RATE_LIMIT_WINDOW_MS = 60 * 1000;
exports.MESSAGE_RATE_LIMIT_MAX = 30;
exports.MAX_CONTACTS_LIMIT = 50;
exports.SUPPORT_ROLE_IDS = new Set([
    'super_admin',
    'hq_admin',
    'support_moderator',
]);
exports.ORG_ADMIN_ROLE_IDS = new Set([
    'institution_admin',
    'exam_coordinator',
]);
exports.STALE_FCM_ERROR_CODES = new Set([
    'messaging/registration-token-not-registered',
    'messaging/invalid-registration-token',
    'messaging/mismatched-credential',
]);
const messageRateLimitMap = new Map();
function buildDirectConversationId(uidA, uidB) {
    const [first, second] = uidA < uidB ? [uidA, uidB] : [uidB, uidA];
    const digest = (0, node_crypto_1.createHash)('sha256').update(`${first}:${second}`).digest('hex').slice(0, 28);
    return `dm_${digest}`;
}
function cleanId(raw, errorCode) {
    if (typeof raw !== 'string') {
        throw new https_1.HttpsError('invalid-argument', errorCode);
    }
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > 128 || trimmed.includes('/') || /\s/.test(trimmed)) {
        throw new https_1.HttpsError('invalid-argument', errorCode);
    }
    return trimmed;
}
function cleanOptionalString(raw) {
    if (typeof raw !== 'string')
        return null;
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
}
function toMsSafe(value) {
    if (typeof value === 'number' && Number.isFinite(value))
        return value;
    if (value &&
        typeof value === 'object' &&
        'toMillis' in value &&
        typeof value.toMillis === 'function') {
        return value.toMillis();
    }
    if (value instanceof Date)
        return value.getTime();
    return 0;
}
function toIsoSafe(value) {
    const ms = toMsSafe(value);
    return ms > 0 ? new Date(ms).toISOString() : null;
}
function isUserDocActive(data) {
    if (!data)
        return false;
    if (data.isDeleted === true)
        return false;
    const status = typeof data.status === 'string' ? data.status.trim() : '';
    return status !== 'archived' && status !== 'suspended';
}
function resolveUserDisplayName(data) {
    const first = cleanOptionalString(data.firstName);
    const last = cleanOptionalString(data.lastName);
    const full = [first, last].filter((part) => Boolean(part)).join(' ').trim();
    if (full)
        return full;
    const fallbacks = [data.displayName, data.fullName, data.username];
    for (const candidate of fallbacks) {
        const cleaned = cleanOptionalString(candidate);
        if (cleaned)
            return cleaned;
    }
    return 'Kullanıcı';
}
function resolveUserRoleFromDoc(data, tokenClaims) {
    const activeRoleCtx = data.activeRoleContext && typeof data.activeRoleContext === 'object'
        ? data.activeRoleContext
        : null;
    const isSuperAdmin = tokenClaims ? (0, staff_permissions_js_1.isSuperAdminClaims)(tokenClaims) : false;
    const isHqAdmin = isSuperAdmin ||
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
function buildActiveUserSummaryFromData(uid, data, tokenClaims) {
    const activeRoleCtx = data.activeRoleContext && typeof data.activeRoleContext === 'object'
        ? data.activeRoleContext
        : null;
    const { roleId, isSuperAdmin, isHqAdmin } = resolveUserRoleFromDoc(data, tokenClaims);
    const orgId = cleanOptionalString(activeRoleCtx?.orgId) ??
        cleanOptionalString(data.activeOrgId) ??
        cleanOptionalString(data.defaultOrgId) ??
        cleanOptionalString(data.activeCoachOrgId) ??
        cleanOptionalString(data.activeCourseOrgId) ??
        cleanOptionalString(data.orgId) ??
        null;
    const notifPrefs = data.notificationPreferences && typeof data.notificationPreferences === 'object'
        ? data.notificationPreferences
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
async function loadActiveUserSummary(database, uid, tokenClaims) {
    const userSnap = await database.collection(exports.USERS_COLLECTION).doc(uid).get();
    if (!userSnap.exists)
        return null;
    const data = userSnap.data();
    if (!data || !isUserDocActive(data))
        return null;
    return buildActiveUserSummaryFromData(uid, data, tokenClaims);
}
function sanitizeChatMessageText(raw) {
    if (typeof raw !== 'string') {
        throw new https_1.HttpsError('invalid-argument', 'INVALID_MESSAGE_TEXT');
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
    if (trimmed.length === 0 || trimmed.length > exports.MAX_MESSAGE_LENGTH) {
        throw new https_1.HttpsError('invalid-argument', 'INVALID_MESSAGE_TEXT');
    }
    return trimmed;
}
function assertChatMessageRateLimit(actorUid) {
    const nowMs = Date.now();
    const cutoffMs = nowMs - exports.MESSAGE_RATE_LIMIT_WINDOW_MS;
    if (messageRateLimitMap.size > 5000) {
        for (const [uid, bucket] of messageRateLimitMap.entries()) {
            const recent = bucket.timestamps.filter((ts) => ts > cutoffMs);
            if (recent.length === 0) {
                messageRateLimitMap.delete(uid);
            }
            else {
                bucket.timestamps = recent;
            }
        }
    }
    const existingBucket = messageRateLimitMap.get(actorUid);
    const recentTimestamps = existingBucket
        ? existingBucket.timestamps.filter((ts) => ts > cutoffMs)
        : [];
    if (recentTimestamps.length >= exports.MESSAGE_RATE_LIMIT_MAX) {
        throw new https_1.HttpsError('resource-exhausted', 'CHAT_RATE_LIMITED');
    }
    recentTimestamps.push(nowMs);
    messageRateLimitMap.set(actorUid, { timestamps: recentTimestamps });
}
function isProviderLinkDocActive(data) {
    if (data.isDeleted === true)
        return false;
    return (data.accessStatus === 'active' ||
        data.accessStatus === 'grace_period' ||
        data.status === 'active');
}
function isFamilyLinkKvkkApproved(data) {
    if (data.kvkkConsent && typeof data.kvkkConsent === 'object') {
        return data.kvkkConsent.accepted === true;
    }
    return data.kvkkApproved !== false;
}
function isFamilyLinkDocActive(data) {
    return data.isDeleted !== true && data.status === 'active' && isFamilyLinkKvkkApproved(data);
}
function isMembershipDocActive(data, nowMs) {
    if (data.isDeleted === true || data.status !== 'active')
        return false;
    const expiresMs = toMsSafe(data.expiresAt);
    if (expiresMs > 0 && expiresMs <= nowMs)
        return false;
    return true;
}
function extractLinkStudentUid(data) {
    return cleanOptionalString(data.studentId) ?? cleanOptionalString(data.studentUid) ?? '';
}
function extractLinkProviderUid(data) {
    return cleanOptionalString(data.providerId) ?? cleanOptionalString(data.providerUid) ?? '';
}
function extractLinkProviderKind(data, fallbackRoleId) {
    const raw = cleanOptionalString(data.providerRole) ?? cleanOptionalString(data.providerType) ?? fallbackRoleId;
    return raw === 'private_tutor' ? 'private_tutor' : 'coach';
}
function extractFamilyParentUid(data) {
    return cleanOptionalString(data.parentUserId) ?? cleanOptionalString(data.parentUid) ?? '';
}
function extractFamilyStudentUid(data) {
    return cleanOptionalString(data.studentUserId) ?? cleanOptionalString(data.studentUid) ?? '';
}
function mapRoleToContextRole(roleId, isSupportFlag = false) {
    if (isSupportFlag || exports.SUPPORT_ROLE_IDS.has(roleId))
        return 'support';
    if (exports.ORG_ADMIN_ROLE_IDS.has(roleId))
        return 'org_admin';
    if (roleId === 'coach')
        return 'coach';
    if (roleId === 'private_tutor')
        return 'private_tutor';
    if (roleId === 'parent')
        return 'parent';
    return 'student';
}
async function loadActiveMembershipsForUser(database, uid) {
    const nowMs = Date.now();
    const snap = await database
        .collection('memberships')
        .where('userId', '==', uid)
        .limit(30)
        .get();
    const result = new Map();
    for (const docSnap of snap.docs) {
        const data = docSnap.data();
        if (!isMembershipDocActive(data, nowMs))
            continue;
        const orgId = cleanOptionalString(data.orgId);
        const roleId = cleanOptionalString(data.roleId) ?? 'student';
        if (!orgId)
            continue;
        const secondaryRoleIds = Array.isArray(data.secondaryRoleIds)
            ? data.secondaryRoleIds.filter((item) => typeof item === 'string' && item.trim().length > 0)
            : [];
        const orgSnapshot = data.orgSnapshot && typeof data.orgSnapshot === 'object'
            ? data.orgSnapshot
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
function membershipHasAnyRole(mem, targetRoles) {
    if (targetRoles.has(mem.roleId))
        return true;
    return mem.secondaryRoleIds.some((r) => targetRoles.has(r));
}
const ORG_COORDINATION_COUNTERPART_ROLES = new Set([
    'coach',
    'private_tutor',
    'student',
    'institution_admin',
    'exam_coordinator',
]);
async function resolveAuthorizedChatRelationship(database, actor, peer) {
    if (actor.uid === peer.uid) {
        throw new https_1.HttpsError('invalid-argument', 'CANNOT_CHAT_WITH_SELF');
    }
    const actorIsSupport = actor.isSuperAdmin || actor.isHqAdmin || exports.SUPPORT_ROLE_IDS.has(actor.roleId);
    const peerIsSupport = peer.isSuperAdmin || peer.isHqAdmin || exports.SUPPORT_ROLE_IDS.has(peer.roleId);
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
        const allDocs = [...byStudentId.docs, ...byLegacyStudentUid.docs];
        const matched = allDocs.find((docSnap) => {
            const d = docSnap.data();
            return isProviderLinkDocActive(d) && extractLinkProviderUid(d) === provider.uid;
        });
        if (matched) {
            const d = matched.data();
            const providerKind = extractLinkProviderKind(d, provider.roleId);
            const contextType = providerKind === 'private_tutor' ? 'student_tutor' : 'student_coach';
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
        const childUids = new Set();
        for (const famDoc of [...famByParentUserId.docs, ...famByLegacyParentUid.docs]) {
            const d = famDoc.data();
            if (!isFamilyLinkDocActive(d))
                continue;
            const stuUid = extractFamilyStudentUid(d);
            if (stuUid)
                childUids.add(stuUid);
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
                const contextType = providerKind === 'private_tutor' ? 'parent_tutor' : 'parent_coach';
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
        if (!peerMem)
            continue;
        const actorIsOrgAdmin = exports.ORG_ADMIN_ROLE_IDS.has(actor.roleId) || membershipHasAnyRole(actorMem, exports.ORG_ADMIN_ROLE_IDS);
        const peerIsOrgAdmin = exports.ORG_ADMIN_ROLE_IDS.has(peer.roleId) || membershipHasAnyRole(peerMem, exports.ORG_ADMIN_ROLE_IDS);
        const actorCanCoord = ORG_COORDINATION_COUNTERPART_ROLES.has(actor.roleId) ||
            membershipHasAnyRole(actorMem, ORG_COORDINATION_COUNTERPART_ROLES);
        const peerCanCoord = ORG_COORDINATION_COUNTERPART_ROLES.has(peer.roleId) ||
            membershipHasAnyRole(peerMem, ORG_COORDINATION_COUNTERPART_ROLES);
        if ((actorIsOrgAdmin && peerCanCoord) || (peerIsOrgAdmin && actorCanCoord)) {
            const actorCtx = actorIsOrgAdmin
                ? 'org_admin'
                : mapRoleToContextRole(actorMem.roleId || actor.roleId);
            const peerCtx = peerIsOrgAdmin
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
function buildParticipantMeta(user, contextRole) {
    return {
        uid: user.uid,
        displayName: user.displayName,
        roleId: user.roleId,
        avatarUrl: user.avatarUrl,
        contextRole,
    };
}
function parseParticipantMeta(raw) {
    if (!raw || typeof raw !== 'object')
        return {};
    const result = {};
    for (const [uid, entry] of Object.entries(raw)) {
        if (!entry || typeof entry !== 'object')
            continue;
        const item = entry;
        const roleId = cleanOptionalString(item.roleId) ?? 'student';
        const ctxRole = cleanOptionalString(item.contextRole);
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
function parseUnreadCounts(raw) {
    if (!raw || typeof raw !== 'object')
        return {};
    const out = {};
    for (const [uid, count] of Object.entries(raw)) {
        out[uid] = typeof count === 'number' && Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
    }
    return out;
}
async function fetchUsersByUids(database, uids) {
    const uniqueUids = Array.from(new Set(uids.filter((id) => id.length > 0 && !id.includes('/'))));
    const result = new Map();
    if (uniqueUids.length === 0)
        return result;
    for (let i = 0; i < uniqueUids.length; i += 100) {
        const chunk = uniqueUids.slice(i, i + 100);
        const refs = chunk.map((uid) => database.collection(exports.USERS_COLLECTION).doc(uid));
        const snaps = await database.getAll(...refs);
        for (const snap of snaps) {
            if (!snap.exists)
                continue;
            const data = snap.data();
            if (!data || !isUserDocActive(data))
                continue;
            result.set(snap.id, buildActiveUserSummaryFromData(snap.id, data));
        }
    }
    return result;
}
async function fetchOrgNamesByIds(database, orgIds) {
    const uniqueOrgIds = Array.from(new Set(orgIds.filter((id) => id.length > 0 && !id.includes('/'))));
    const result = new Map();
    if (uniqueOrgIds.length === 0)
        return result;
    const refs = uniqueOrgIds.slice(0, 30).map((orgId) => database.collection('organizations').doc(orgId));
    const snaps = await database.getAll(...refs);
    for (const snap of snaps) {
        if (!snap.exists)
            continue;
        const data = snap.data();
        if (!data || data.isDeleted === true)
            continue;
        const name = cleanOptionalString(data.name);
        if (name)
            result.set(snap.id, name);
    }
    return result;
}
function addCandidateSeed(map, actorUid, seed) {
    if (!seed.uid || seed.uid === actorUid)
        return;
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
    }
    else if (!existing.orgId && seed.orgId) {
        map.set(seed.uid, {
            ...existing,
            orgId: seed.orgId,
            orgName: seed.orgName ?? existing.orgName,
        });
    }
}
exports.listAuthorizedChatContacts = (0, https_1.onCall)({ region: REGION }, async (request) => {
    const actorUid = request.auth?.uid?.trim();
    if (!actorUid) {
        throw new https_1.HttpsError('unauthenticated', 'AUTH_REQUIRED');
    }
    const token = (request.auth?.token ?? {});
    const actor = await loadActiveUserSummary(firebase_admin_js_1.db, actorUid, token);
    if (!actor) {
        throw new https_1.HttpsError('failed-precondition', 'ACTOR_INACTIVE');
    }
    const candidates = new Map();
    const actorMemberships = await loadActiveMembershipsForUser(firebase_admin_js_1.db, actorUid);
    if (actor.roleId === 'student') {
        const [linksA, linksB] = await Promise.all([
            firebase_admin_js_1.db.collection('student_provider_links').where('studentId', '==', actorUid).limit(25).get(),
            firebase_admin_js_1.db.collection('student_provider_links').where('studentUid', '==', actorUid).limit(25).get(),
        ]);
        for (const linkDoc of [...linksA.docs, ...linksB.docs]) {
            const d = linkDoc.data();
            if (!isProviderLinkDocActive(d))
                continue;
            const providerUid = extractLinkProviderUid(d);
            if (!providerUid)
                continue;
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
            const orgMemSnap = await firebase_admin_js_1.db.collection('memberships').where('orgId', '==', mem.orgId).limit(30).get();
            const nowMs = Date.now();
            for (const mDoc of orgMemSnap.docs) {
                const m = mDoc.data();
                if (!isMembershipDocActive(m, nowMs))
                    continue;
                const mRole = cleanOptionalString(m.roleId) ?? '';
                if (!exports.ORG_ADMIN_ROLE_IDS.has(mRole))
                    continue;
                const targetUid = cleanOptionalString(m.userId);
                if (!targetUid)
                    continue;
                addCandidateSeed(candidates, actorUid, {
                    uid: targetUid,
                    contextRole: 'org_admin',
                    relationLabel: 'Kurum Yöneticisi',
                    orgId: mem.orgId,
                    orgName: mem.orgName,
                });
            }
        }
    }
    else if (actor.roleId === 'parent') {
        const [famA, famB] = await Promise.all([
            firebase_admin_js_1.db.collection('family_links').where('parentUserId', '==', actorUid).limit(10).get(),
            firebase_admin_js_1.db.collection('family_links').where('parentUid', '==', actorUid).limit(10).get(),
        ]);
        const childUids = new Set();
        for (const famDoc of [...famA.docs, ...famB.docs]) {
            const d = famDoc.data();
            if (!isFamilyLinkDocActive(d))
                continue;
            const stuUid = extractFamilyStudentUid(d);
            if (stuUid)
                childUids.add(stuUid);
        }
        const limitedChildren = Array.from(childUids).slice(0, 6);
        const childLinkSnaps = await Promise.all(limitedChildren.flatMap((stuUid) => [
            firebase_admin_js_1.db.collection('student_provider_links').where('studentId', '==', stuUid).limit(20).get(),
            firebase_admin_js_1.db.collection('student_provider_links').where('studentUid', '==', stuUid).limit(20).get(),
        ]));
        for (const snap of childLinkSnaps) {
            for (const linkDoc of snap.docs) {
                const d = linkDoc.data();
                if (!isProviderLinkDocActive(d))
                    continue;
                const providerUid = extractLinkProviderUid(d);
                if (!providerUid)
                    continue;
                const kind = extractLinkProviderKind(d);
                addCandidateSeed(candidates, actorUid, {
                    uid: providerUid,
                    contextRole: kind,
                    relationLabel: kind === 'private_tutor' ? 'Çocuğunuzun Özel Ders Hocası' : 'Çocuğunuzun Koçu',
                    orgId: cleanOptionalString(d.orgId),
                    orgName: null,
                });
            }
        }
    }
    else if (actor.roleId === 'coach' || actor.roleId === 'private_tutor') {
        const [provA, provB] = await Promise.all([
            firebase_admin_js_1.db.collection('student_provider_links').where('providerId', '==', actorUid).limit(60).get(),
            firebase_admin_js_1.db.collection('student_provider_links').where('providerUid', '==', actorUid).limit(60).get(),
        ]);
        const studentIds = new Set();
        for (const linkDoc of [...provA.docs, ...provB.docs]) {
            const d = linkDoc.data();
            if (!isProviderLinkDocActive(d))
                continue;
            const stuUid = extractLinkStudentUid(d);
            if (!stuUid)
                continue;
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
        const familySnaps = await Promise.all(limitedStudents.flatMap((stuUid) => [
            firebase_admin_js_1.db.collection('family_links').where('studentUserId', '==', stuUid).limit(5).get(),
            firebase_admin_js_1.db.collection('family_links').where('studentUid', '==', stuUid).limit(5).get(),
        ]));
        for (const famSnap of familySnaps) {
            for (const famDoc of famSnap.docs) {
                const d = famDoc.data();
                if (!isFamilyLinkDocActive(d))
                    continue;
                const parentUid = extractFamilyParentUid(d);
                if (!parentUid)
                    continue;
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
            const orgMemSnap = await firebase_admin_js_1.db.collection('memberships').where('orgId', '==', mem.orgId).limit(30).get();
            for (const mDoc of orgMemSnap.docs) {
                const m = mDoc.data();
                if (!isMembershipDocActive(m, nowMs))
                    continue;
                const mRole = cleanOptionalString(m.roleId) ?? '';
                if (!exports.ORG_ADMIN_ROLE_IDS.has(mRole))
                    continue;
                const targetUid = cleanOptionalString(m.userId);
                if (!targetUid)
                    continue;
                addCandidateSeed(candidates, actorUid, {
                    uid: targetUid,
                    contextRole: 'org_admin',
                    relationLabel: 'Kurum Yöneticisi',
                    orgId: mem.orgId,
                    orgName: mem.orgName,
                });
            }
        }
    }
    else if (exports.ORG_ADMIN_ROLE_IDS.has(actor.roleId)) {
        const orgIdsToScan = Array.from(actorMemberships.keys()).slice(0, 3);
        const nowMs = Date.now();
        for (const orgId of orgIdsToScan) {
            const memSummary = actorMemberships.get(orgId);
            const orgMemSnap = await firebase_admin_js_1.db.collection('memberships').where('orgId', '==', orgId).limit(50).get();
            for (const mDoc of orgMemSnap.docs) {
                const m = mDoc.data();
                if (!isMembershipDocActive(m, nowMs))
                    continue;
                const targetUid = cleanOptionalString(m.userId);
                if (!targetUid)
                    continue;
                const roleId = cleanOptionalString(m.roleId) ?? 'student';
                if (!ORG_COORDINATION_COUNTERPART_ROLES.has(roleId))
                    continue;
                const ctxRole = mapRoleToContextRole(roleId);
                const relationLabel = ctxRole === 'coach'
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
        firebase_admin_js_1.db.collection(exports.USERS_COLLECTION).where('roleId', '==', 'support_moderator').limit(3).get(),
        firebase_admin_js_1.db.collection(exports.USERS_COLLECTION).where('hqStaffRoleId', '==', 'support_moderator').limit(3).get(),
    ]);
    const supportSeedIds = [];
    for (const sDoc of [...supModByRole.docs, ...supModByStaffRole.docs]) {
        const sData = sDoc.data();
        if (!isUserDocActive(sData) || sDoc.id === actorUid)
            continue;
        if (!supportSeedIds.includes(sDoc.id)) {
            supportSeedIds.push(sDoc.id);
        }
    }
    if (supportSeedIds.length === 0) {
        const [hqByRole, hqByStaffRole] = await Promise.all([
            firebase_admin_js_1.db.collection(exports.USERS_COLLECTION).where('roleId', '==', 'hq_admin').limit(2).get(),
            firebase_admin_js_1.db.collection(exports.USERS_COLLECTION).where('hqStaffRoleId', '==', 'hq_admin').limit(2).get(),
        ]);
        for (const hDoc of [...hqByRole.docs, ...hqByStaffRole.docs]) {
            const hData = hDoc.data();
            if (!isUserDocActive(hData) || hDoc.id === actorUid)
                continue;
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
    const boundedSeeds = Array.from(candidates.values()).slice(0, exports.MAX_CONTACTS_LIMIT + 15);
    const [userMap, orgNameMap] = await Promise.all([
        fetchUsersByUids(firebase_admin_js_1.db, boundedSeeds.map((s) => s.uid)),
        fetchOrgNamesByIds(firebase_admin_js_1.db, boundedSeeds
            .filter((s) => s.orgId && !s.orgName)
            .map((s) => s.orgId)),
    ]);
    const contacts = [];
    for (const seed of boundedSeeds) {
        const userSummary = userMap.get(seed.uid);
        if (!userSummary)
            continue;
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
        if (a.contextRole === 'support' && b.contextRole !== 'support')
            return -1;
        if (b.contextRole === 'support' && a.contextRole !== 'support')
            return 1;
        return a.displayName.localeCompare(b.displayName, 'tr');
    });
    return {
        contacts: contacts.slice(0, exports.MAX_CONTACTS_LIMIT),
    };
});
exports.getOrCreateDirectConversation = (0, https_1.onCall)({ region: REGION, maxInstances: 20 }, async (request) => {
    const actorUid = request.auth?.uid?.trim();
    if (!actorUid) {
        throw new https_1.HttpsError('unauthenticated', 'AUTH_REQUIRED');
    }
    const token = (request.auth?.token ?? {});
    const data = (request.data ?? {});
    const peerUid = cleanId(data.peerUid, 'INVALID_PEER_UID');
    if (actorUid === peerUid) {
        throw new https_1.HttpsError('invalid-argument', 'CANNOT_CHAT_WITH_SELF');
    }
    const [actor, peer] = await Promise.all([
        loadActiveUserSummary(firebase_admin_js_1.db, actorUid, token),
        loadActiveUserSummary(firebase_admin_js_1.db, peerUid),
    ]);
    if (!actor) {
        throw new https_1.HttpsError('failed-precondition', 'ACTOR_INACTIVE');
    }
    if (!peer) {
        throw new https_1.HttpsError('failed-precondition', 'TARGET_USER_INACTIVE');
    }
    const relation = await resolveAuthorizedChatRelationship(firebase_admin_js_1.db, actor, peer);
    if (!relation.authorized) {
        throw new https_1.HttpsError('permission-denied', 'CONVERSATION_NOT_AUTHORIZED');
    }
    const conversationId = buildDirectConversationId(actor.uid, peer.uid);
    const convRef = firebase_admin_js_1.db.collection(exports.CONVERSATIONS_COLLECTION).doc(conversationId);
    const nowIso = new Date().toISOString();
    const txResult = await firebase_admin_js_1.db.runTransaction(async (tx) => {
        const snap = await tx.get(convRef);
        const nextParticipantMeta = {
            [actor.uid]: buildParticipantMeta(actor, relation.actorContextRole),
            [peer.uid]: buildParticipantMeta(peer, relation.peerContextRole),
        };
        if (snap.exists) {
            const existing = snap.data() ?? {};
            const participantIds = Array.isArray(existing.participantIds)
                ? existing.participantIds.filter((id) => typeof id === 'string')
                : [actor.uid, peer.uid].sort();
            const unreadCounts = parseUnreadCounts(existing.unreadCounts);
            if (unreadCounts[actor.uid] === undefined)
                unreadCounts[actor.uid] = 0;
            if (unreadCounts[peer.uid] === undefined)
                unreadCounts[peer.uid] = 0;
            tx.update(convRef, {
                participantMeta: nextParticipantMeta,
                contextType: relation.contextType,
                orgId: relation.orgId ?? null,
                isDeleted: false,
                updatedAt: firestore_1.FieldValue.serverTimestamp(),
            });
            const dto = {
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
        const initialUnreadCounts = {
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
            createdAt: firestore_1.FieldValue.serverTimestamp(),
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
        });
        const dto = {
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
});
exports.sendDirectChatMessage = (0, https_1.onCall)({ region: REGION, maxInstances: 30 }, async (request) => {
    const actorUid = request.auth?.uid?.trim();
    if (!actorUid) {
        throw new https_1.HttpsError('unauthenticated', 'AUTH_REQUIRED');
    }
    const token = (request.auth?.token ?? {});
    const data = (request.data ?? {});
    const conversationId = cleanId(data.conversationId, 'INVALID_CONVERSATION_ID');
    const text = sanitizeChatMessageText(data.text);
    assertChatMessageRateLimit(actorUid);
    const actor = await loadActiveUserSummary(firebase_admin_js_1.db, actorUid, token);
    if (!actor) {
        throw new https_1.HttpsError('failed-precondition', 'ACTOR_INACTIVE');
    }
    const convRef = firebase_admin_js_1.db.collection(exports.CONVERSATIONS_COLLECTION).doc(conversationId);
    const msgRef = convRef.collection(exports.MESSAGES_SUBCOLLECTION).doc();
    const previewText = text.replace(/\s+/g, ' ').trim().slice(0, exports.LAST_MESSAGE_PREVIEW_LENGTH);
    const nowMs = Date.now();
    const txOutcome = await firebase_admin_js_1.db.runTransaction(async (tx) => {
        const convSnap = await tx.get(convRef);
        if (!convSnap.exists) {
            throw new https_1.HttpsError('not-found', 'CONVERSATION_NOT_FOUND');
        }
        const convData = convSnap.data() ?? {};
        if (convData.isDeleted === true) {
            throw new https_1.HttpsError('failed-precondition', 'CONVERSATION_DELETED');
        }
        const participantIds = Array.isArray(convData.participantIds)
            ? convData.participantIds.filter((id) => typeof id === 'string')
            : [];
        if (!participantIds.includes(actorUid)) {
            throw new https_1.HttpsError('permission-denied', 'CONVERSATION_NOT_AUTHORIZED');
        }
        const peerUid = participantIds.find((id) => id !== actorUid);
        if (!peerUid) {
            throw new https_1.HttpsError('failed-precondition', 'CONVERSATION_PEER_MISSING');
        }
        const peerSnap = await tx.get(firebase_admin_js_1.db.collection(exports.USERS_COLLECTION).doc(peerUid));
        const peerData = peerSnap.exists ? peerSnap.data() : undefined;
        if (!peerSnap.exists || !isUserDocActive(peerData)) {
            throw new https_1.HttpsError('failed-precondition', 'TARGET_USER_INACTIVE');
        }
        const peerNotifPrefs = peerData?.notificationPreferences && typeof peerData.notificationPreferences === 'object'
            ? peerData.notificationPreferences
            : null;
        const peerPushEnabled = peerNotifPrefs?.pushEnabled !== false;
        const lastNotifiedMap = convData.lastNotifiedAtMsByUid && typeof convData.lastNotifiedAtMsByUid === 'object'
            ? convData.lastNotifiedAtMsByUid
            : {};
        const lastNotifiedMs = toMsSafe(lastNotifiedMap[peerUid]);
        const shouldNotifyPeer = nowMs - lastNotifiedMs >= exports.CHAT_NOTIFICATION_COOLDOWN_MS;
        const actorMeta = buildParticipantMeta(actor, parseParticipantMeta(convData.participantMeta)[actorUid]?.contextRole ??
            mapRoleToContextRole(actor.roleId, actor.isSuperAdmin || actor.isHqAdmin));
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
            createdAt: firestore_1.FieldValue.serverTimestamp(),
        });
        const convUpdates = {
            lastMessageText: previewText,
            lastMessageAt: firestore_1.FieldValue.serverTimestamp(),
            lastSenderUid: actorUid,
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
            [`participantMeta.${actorUid}`]: actorMeta,
            [`unreadCounts.${peerUid}`]: firestore_1.FieldValue.increment(1),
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
            const notifRef = firebase_admin_js_1.db.collection(exports.NOTIFICATIONS_COLLECTION).doc();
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
                createdAt: firestore_1.FieldValue.serverTimestamp(),
                updatedAt: firestore_1.FieldValue.serverTimestamp(),
                expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(90),
            });
            const isQuietHours = (0, comms_utils_js_1.isWithinQuietHoursIstanbul)(nowMs, 22, 8);
            if (!isQuietHours && txOutcome.peerPushEnabled) {
                const devicesSnap = await firebase_admin_js_1.db
                    .collection(exports.USER_DEVICES_COLLECTION)
                    .where('userId', '==', txOutcome.peerUid)
                    .limit(25)
                    .get();
                const activeDevices = devicesSnap.docs
                    .map((d) => {
                    const dev = d.data();
                    const rawToken = typeof dev.fcmToken === 'string'
                        ? dev.fcmToken
                        : typeof dev.token === 'string'
                            ? dev.token
                            : '';
                    return { ref: d.ref, isActive: dev.isActive === true, token: rawToken.trim() };
                })
                    .filter((entry) => entry.isActive &&
                    entry.token.length >= 20 &&
                    !entry.token.startsWith(exports.TURNSTILE_CARD_PREFIX));
                if (activeDevices.length > 0) {
                    const multicastResponse = await (0, messaging_1.getMessaging)(firebase_admin_js_1.adminApp).sendEachForMulticast({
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
                    const staleRefs = [];
                    multicastResponse.responses.forEach((resp, idx) => {
                        const errCode = resp.error?.code;
                        if (!resp.success && errCode && exports.STALE_FCM_ERROR_CODES.has(errCode)) {
                            const target = activeDevices[idx];
                            if (target)
                                staleRefs.push({ ref: target.ref, reason: errCode });
                        }
                    });
                    if (staleRefs.length > 0) {
                        const staleBatch = firebase_admin_js_1.db.batch();
                        for (const item of staleRefs) {
                            staleBatch.update(item.ref, {
                                isActive: false,
                                deactivatedReason: item.reason,
                                deactivatedAt: firestore_1.FieldValue.serverTimestamp(),
                                updatedAt: firestore_1.FieldValue.serverTimestamp(),
                            });
                        }
                        await staleBatch.commit();
                    }
                }
            }
        }
        catch (notifyErr) {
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
});
exports.markConversationRead = (0, https_1.onCall)({ region: REGION }, async (request) => {
    const actorUid = request.auth?.uid?.trim();
    if (!actorUid) {
        throw new https_1.HttpsError('unauthenticated', 'AUTH_REQUIRED');
    }
    const data = (request.data ?? {});
    const conversationId = cleanId(data.conversationId, 'INVALID_CONVERSATION_ID');
    const convRef = firebase_admin_js_1.db.collection(exports.CONVERSATIONS_COLLECTION).doc(conversationId);
    await firebase_admin_js_1.db.runTransaction(async (tx) => {
        const convSnap = await tx.get(convRef);
        if (!convSnap.exists) {
            throw new https_1.HttpsError('not-found', 'CONVERSATION_NOT_FOUND');
        }
        const convData = convSnap.data() ?? {};
        const participantIds = Array.isArray(convData.participantIds)
            ? convData.participantIds.filter((id) => typeof id === 'string')
            : [];
        if (!participantIds.includes(actorUid)) {
            throw new https_1.HttpsError('permission-denied', 'CONVERSATION_NOT_AUTHORIZED');
        }
        tx.update(convRef, {
            [`unreadCounts.${actorUid}`]: 0,
            [`lastReadAtByUid.${actorUid}`]: firestore_1.FieldValue.serverTimestamp(),
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
        });
    });
    return {
        updated: true,
        conversationId,
    };
});
//# sourceMappingURL=chat-widget.functions.js.map