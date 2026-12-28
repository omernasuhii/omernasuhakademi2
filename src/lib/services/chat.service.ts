// FILE: src/lib/services/chat.service.ts
import { useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query, where, type DocumentData } from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import { errorService } from '@/lib/services/error.service';
import type { ChatContactContextRole, ChatParticipantMetaDto, DirectConversationContextType } from '@/lib/services/functions-client.service';
import { addDaysToIsoDate, formatIstanbulDateIso, ISTANBUL_TIME_ZONE, safeSortByDateAsc, safeSortByDateDesc, safeTimestampToMs } from '@/lib/utils/firestore-safe';

export interface LiveConversationItem {
  id: string;
  participantIds: string[];
  participantMeta: Record<string, ChatParticipantMetaDto>;
  contextType: DirectConversationContextType;
  orgId: string | null;
  lastMessageText: string | null;
  lastMessageAtMs: number;
  lastSenderUid: string | null;
  unreadCounts: Record<string, number>;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface LiveChatMessageItem {
  id: string;
  conversationId: string;
  senderUid: string;
  senderDisplayName: string;
  senderRoleId: string;
  text: string;
  createdAtMs: number;
}

export interface LiveConversationsState {
  conversations: LiveConversationItem[];
  totalUnreadCount: number;
  isLoading: boolean;
  error: string | null;
}

export interface LiveMessagesState {
  messages: LiveChatMessageItem[];
  isLoading: boolean;
  error: string | null;
}

const VALID_CONTEXT_TYPES = new Set<DirectConversationContextType>(['student_coach', 'student_tutor', 'parent_coach', 'parent_tutor', 'org_coordination', 'support']);
const VALID_CONTEXT_ROLES = new Set<ChatContactContextRole>(['coach', 'private_tutor', 'student', 'parent', 'org_admin', 'support']);
const CLOCK_FORMATTER = new Intl.DateTimeFormat('tr-TR', { timeZone: ISTANBUL_TIME_ZONE, hour: '2-digit', minute: '2-digit', hour12: false });
const DAY_DIVIDER_FORMATTER = new Intl.DateTimeFormat('tr-TR', { timeZone: ISTANBUL_TIME_ZONE, day: '2-digit', month: 'long', year: 'numeric' });

function strOrNull(raw: unknown): string | null {
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

function inferContextRole(roleId: string): ChatContactContextRole {
  if (roleId === 'super_admin' || roleId === 'hq_admin' || roleId === 'support_moderator') return 'support';
  if (roleId === 'institution_admin' || roleId === 'exam_coordinator') return 'org_admin';
  if (roleId === 'coach' || roleId === 'private_tutor' || roleId === 'parent') return roleId;
  return 'student';
}

function normalizeParticipantMeta(raw: unknown): Record<string, ChatParticipantMetaDto> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, ChatParticipantMetaDto> = {};
  for (const [uid, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!val || typeof val !== 'object') continue;
    const item = val as Record<string, unknown>;
    const roleId = strOrNull(item['roleId']) ?? 'student';
    const rawCtxRole = strOrNull(item['contextRole']) ?? '';
    out[uid] = {
      uid: strOrNull(item['uid']) ?? uid,
      displayName: strOrNull(item['displayName']) ?? strOrNull(item['fullName']) ?? 'Kullanıcı',
      roleId,
      avatarUrl: strOrNull(item['avatarUrl']),
      contextRole: VALID_CONTEXT_ROLES.has(rawCtxRole as ChatContactContextRole)
        ? (rawCtxRole as ChatContactContextRole)
        : inferContextRole(roleId),
    };
  }
  return out;
}

function mapConversationDoc(docId: string, data: DocumentData): LiveConversationItem {
  const rawCtx = strOrNull(data['contextType']) ?? '';
  const rawUnread = data['unreadCounts'] && typeof data['unreadCounts'] === 'object' ? (data['unreadCounts'] as Record<string, unknown>) : {};
  const unreadCounts: Record<string, number> = {};
  for (const [uid, count] of Object.entries(rawUnread)) {
    const parsed = Number(count);
    unreadCounts[uid] = Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : 0;
  }
  return {
    id: docId,
    participantIds: Array.isArray(data['participantIds'])
      ? data['participantIds'].filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : [],
    participantMeta: normalizeParticipantMeta(data['participantMeta']),
    contextType: VALID_CONTEXT_TYPES.has(rawCtx as DirectConversationContextType) ? (rawCtx as DirectConversationContextType) : 'support',
    orgId: strOrNull(data['orgId']),
    lastMessageText: typeof data['lastMessageText'] === 'string' ? data['lastMessageText'] : null,
    lastMessageAtMs: safeTimestampToMs(data['lastMessageAt'], 0),
    lastSenderUid: strOrNull(data['lastSenderUid']),
    unreadCounts,
    createdAtMs: safeTimestampToMs(data['createdAt'], 0),
    updatedAtMs: safeTimestampToMs(data['updatedAt'], 0),
  };
}

function mapMessageDoc(docId: string, data: DocumentData, conversationId: string): LiveChatMessageItem {
  return {
    id: docId,
    conversationId,
    senderUid: strOrNull(data['senderUid']) ?? strOrNull(data['senderId']) ?? '',
    senderDisplayName: strOrNull(data['senderDisplayName']) ?? 'Kullanıcı',
    senderRoleId: strOrNull(data['senderRoleId']) ?? 'student',
    text: typeof data['text'] === 'string' ? data['text'] : (typeof data['messageText'] === 'string' ? data['messageText'] : ''),
    createdAtMs: safeTimestampToMs(data['createdAt'], 0),
  };
}

export function subscribeUserConversations(
  uid: string,
  onData: (items: LiveConversationItem[]) => void,
  onError?: (message: string) => void,
  maxItems = 30
): () => void {
  const q = query(collection(db, 'conversations'), where('participantIds', 'array-contains', uid), limit(Math.max(1, Math.min(50, maxItems))));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.filter((d) => d.data()['isDeleted'] !== true).map((d) => mapConversationDoc(d.id, d.data()));
      onData(safeSortByDateDesc(items, (c) => c.lastMessageAtMs || c.updatedAtMs || c.createdAtMs));
    },
    (err) => {
      onError?.(err.message || 'Sohbet listesi yüklenemedi.');
      void errorService.capture(err, { source: 'client', severity: 'warning', operation: 'subscribeUserConversations' });
    }
  );
}

export function subscribeConversationMessages(
  conversationId: string,
  onData: (items: LiveChatMessageItem[]) => void,
  onError?: (message: string) => void,
  maxItems = 60
): () => void {
  const q = query(collection(db, 'conversations', conversationId, 'messages'), orderBy('createdAt', 'desc'), limit(Math.max(1, Math.min(100, maxItems))));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.filter((d) => d.data()['isDeleted'] !== true).map((d) => mapMessageDoc(d.id, d.data(), conversationId));
      onData(safeSortByDateAsc(items, (m) => (m.createdAtMs > 0 ? m.createdAtMs : Number.POSITIVE_INFINITY)));
    },
    (err) => {
      onError?.(err.message || 'Mesajlar yüklenemedi.');
      void errorService.capture(err, { source: 'client', severity: 'warning', operation: 'subscribeConversationMessages' });
    }
  );
}

export function useLiveUserConversations(uid: string | null | undefined): LiveConversationsState {
  const [conversations, setConversations] = useState<LiveConversationItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(uid));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) {
      setConversations([]); setIsLoading(false); setError(null);
      return;
    }
    setConversations([]); setIsLoading(true); setError(null);
    return subscribeUserConversations(
      uid,
      (items) => { setConversations(items); setIsLoading(false); setError(null); },
      (errMessage) => { setIsLoading(false); setError(errMessage); }
    );
  }, [uid]);

  const totalUnreadCount = useMemo(() => {
    if (!uid) return 0;
    return conversations.reduce((acc, c) => acc + Math.max(0, Math.trunc(Number(c.unreadCounts[uid] ?? 0))), 0);
  }, [conversations, uid]);

  return { conversations, totalUnreadCount, isLoading, error };
}

export function useLiveConversationMessages(conversationId: string | null | undefined, enabled: boolean): LiveMessagesState {
  const [messages, setMessages] = useState<LiveChatMessageItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(enabled && conversationId));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || !conversationId) {
      setMessages([]); setIsLoading(false); setError(null);
      return;
    }
    setMessages([]); setIsLoading(true); setError(null);
    return subscribeConversationMessages(
      conversationId,
      (items) => { setMessages(items); setIsLoading(false); setError(null); },
      (errMessage) => { setIsLoading(false); setError(errMessage); }
    );
  }, [conversationId, enabled]);

  return { messages, isLoading, error };
}

export function resolveConversationPeer(conversation: LiveConversationItem, currentUid: string): ChatParticipantMetaDto {
  const peerUid = conversation.participantIds.find((id) => id !== currentUid) ?? currentUid;
  return conversation.participantMeta[peerUid] ?? {
    uid: peerUid, displayName: 'Kullanıcı', roleId: 'student', avatarUrl: null, contextRole: 'student',
  };
}

export function formatChatDayDividerLabel(
  timestampMs: number,
  labels: { today: string; yesterday: string },
  nowMs = Date.now()
): string {
  const safeTs = timestampMs > 0 ? timestampMs : nowMs;
  const targetIso = formatIstanbulDateIso(safeTs);
  const todayIso = formatIstanbulDateIso(nowMs);
  if (targetIso === todayIso) return labels.today;
  if (targetIso === addDaysToIsoDate(todayIso, -1)) return labels.yesterday;
  return DAY_DIVIDER_FORMATTER.format(new Date(safeTs));
}

export function formatChatClockTime(timestampMs: number): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return '--:--';
  return CLOCK_FORMATTER.format(new Date(timestampMs));
}
