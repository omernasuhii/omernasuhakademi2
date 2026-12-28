// FILE: src/components/chat/ChatConversationList.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, MessageSquare, MessageSquarePlus, RefreshCw, Search, UserCheck } from 'lucide-react';
import {
  callGetOrCreateDirectConversation, callListAuthorizedChatContacts,
  type AuthorizedChatContactDto, type DirectConversationDto,
} from '@/lib/services/functions-client.service';
import { resolveConversationPeer, type LiveConversationItem } from '@/lib/services/chat.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { safeTimestampToMs } from '@/lib/utils/firestore-safe';
import { formatNotificationBadgeCount, formatNotificationRelativeTime } from '@/lib/utils/notification-listener-guard';

export interface ChatConversationListProps {
  currentUid: string;
  conversations: readonly LiveConversationItem[];
  isLoadingConversations: boolean;
  conversationsError: string | null;
  onSelectConversation: (conversationId: string, fallbackMeta?: LiveConversationItem) => void;
}

type ListMode = 'conversations' | 'new_chat';

function mapDtoToLiveConversation(dto: DirectConversationDto): LiveConversationItem {
  return {
    id: dto.id, participantIds: dto.participantIds, participantMeta: dto.participantMeta,
    contextType: dto.contextType, orgId: dto.orgId, lastMessageText: dto.lastMessageText,
    lastMessageAtMs: safeTimestampToMs(dto.lastMessageAtIso, 0), lastSenderUid: dto.lastSenderUid,
    unreadCounts: dto.unreadCounts, createdAtMs: safeTimestampToMs(dto.createdAtIso, Date.now()),
    updatedAtMs: safeTimestampToMs(dto.updatedAtIso, Date.now()),
  };
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'K';
  if (parts.length === 1) return parts[0].slice(0, 2).toLocaleUpperCase('tr-TR');
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toLocaleUpperCase('tr-TR');
}

function AvatarCircle({ name, avatarUrl, hasUnread }: { name: string; avatarUrl: string | null; hasUnread?: boolean }) {
  return (
    <div className="relative shrink-0 w-10 h-10 rounded-full bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center text-[length:var(--text-xs)] font-semibold overflow-hidden border border-[var(--border-subtle)]">
      {avatarUrl ? <img src={avatarUrl} alt={name} referrerPolicy="no-referrer" className="w-full h-full object-cover" /> : <span>{getInitials(name)}</span>}
      {hasUnread && <span aria-hidden={true} className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[var(--accent-primary)] ring-2 ring-[var(--bg-elevated)]" />}
    </div>
  );
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (val: string) => void; placeholder: string }) {
  return (
    <div className="relative flex-1 min-w-0">
      <Search size={15} aria-hidden={true} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />
      <input
        type="text" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder}
        className="w-full h-9 pl-9 pr-3 rounded-[var(--radius-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[length:var(--text-xs)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-focus)]"
      />
    </div>
  );
}

export function ChatConversationList({
  currentUid, conversations, isLoadingConversations, conversationsError, onSelectConversation,
}: ChatConversationListProps) {
  const { t } = useI18nStore();
  const [mode, setMode] = useState<ListMode>('conversations');
  const [searchTerm, setSearchTerm] = useState('');
  const [contactSearchTerm, setContactSearchTerm] = useState('');
  const [contacts, setContacts] = useState<AuthorizedChatContactDto[]>([]);
  const [hasLoadedContacts, setHasLoadedContacts] = useState(false);
  const [isLoadingContacts, setIsLoadingContacts] = useState(false);
  const [contactsError, setContactsError] = useState<string | null>(null);
  const [startingPeerUid, setStartingPeerUid] = useState<string | null>(null);

  const fetchContacts = useCallback(async () => {
    setIsLoadingContacts(true);
    setContactsError(null);
    try {
      const res = await callListAuthorizedChatContacts();
      setContacts(res.contacts);
      setHasLoadedContacts(true);
    } catch {
      setContactsError(t('chatWidget.startConversationError'));
    } finally {
      setIsLoadingContacts(false);
    }
  }, [t]);

  useEffect(() => {
    if (mode === 'new_chat' && !hasLoadedContacts && !isLoadingContacts) void fetchContacts();
  }, [mode, hasLoadedContacts, isLoadingContacts, fetchContacts]);

  const filteredConversations = useMemo(() => {
    const q = searchTerm.trim().toLocaleLowerCase('tr-TR');
    return q ? conversations.filter((c) => resolveConversationPeer(c, currentUid).displayName.toLocaleLowerCase('tr-TR').includes(q)) : conversations;
  }, [conversations, currentUid, searchTerm]);

  const filteredContacts = useMemo(() => {
    const q = contactSearchTerm.trim().toLocaleLowerCase('tr-TR');
    return q ? contacts.filter((c) => `${c.displayName} ${c.relationLabel} ${c.orgName ?? ''}`.toLocaleLowerCase('tr-TR').includes(q)) : contacts;
  }, [contacts, contactSearchTerm]);

  const handleStartConversation = async (contact: AuthorizedChatContactDto) => {
    if (startingPeerUid) return;
    setStartingPeerUid(contact.uid);
    setContactsError(null);
    try {
      const res = await callGetOrCreateDirectConversation({ peerUid: contact.uid, preferredContextRole: contact.contextRole });
      setMode('conversations');
      setContactSearchTerm('');
      onSelectConversation(res.conversation.id, mapDtoToLiveConversation(res.conversation));
    } catch {
      setContactsError(t('chatWidget.startConversationError'));
    } finally {
      setStartingPeerUid((prev) => (prev === contact.uid ? null : prev));
    }
  };

  if (mode === 'new_chat') {
    return (
      <div className="flex-1 min-h-0 flex flex-col">
        <div className="px-3 py-2.5 border-b border-[var(--border-subtle)] flex items-center gap-2">
          <button
            type="button" onClick={() => setMode('conversations')} aria-label={t('chatWidget.backToList')}
            className="w-8 h-8 rounded-[var(--radius-sm)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft size={16} aria-hidden={true} />
          </button>
          <span className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] truncate flex-1">{t('chatWidget.newChatTitle')}</span>
          <button
            type="button" onClick={() => void fetchContacts()} disabled={isLoadingContacts} aria-label={t('chatWidget.refreshContacts')}
            className="w-8 h-8 rounded-[var(--radius-sm)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-50 transition-colors cursor-pointer shrink-0"
          >
            <RefreshCw size={15} className={isLoadingContacts ? 'animate-spin' : ''} aria-hidden={true} />
          </button>
        </div>

        <div className="p-3 border-b border-[var(--border-subtle)] flex">
          <SearchBox value={contactSearchTerm} onChange={setContactSearchTerm} placeholder={t('chatWidget.searchContactsPlaceholder')} />
        </div>

        {contactsError && (
          <div className="mx-3 mt-2.5 px-3 py-2 rounded-[var(--radius-md)] bg-[var(--status-danger-soft)] text-[var(--status-danger)] text-[length:var(--text-xs)]">{contactsError}</div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1">
          {isLoadingContacts && contacts.length === 0 ? (
            <div className="space-y-2 p-1" aria-busy="true">
              {[0, 1, 2].map((idx) => <div key={idx} className="h-14 rounded-[var(--radius-md)] bg-[var(--bg-surface)] animate-pulse" />)}
            </div>
          ) : filteredContacts.length === 0 ? (
            <div className="px-4 py-10 text-center flex flex-col items-center gap-2">
              <UserCheck size={24} className="text-[var(--text-muted)]" aria-hidden={true} />
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {contactSearchTerm.trim() ? t('chatWidget.noSearchMatch') : t('chatWidget.emptyContacts')}
              </p>
            </div>
          ) : (
            filteredContacts.map((contact) => (
              <button
                key={contact.uid} type="button" disabled={Boolean(startingPeerUid)} onClick={() => void handleStartConversation(contact)}
                className="w-full px-2.5 py-2 rounded-[var(--radius-md)] flex items-center gap-3 text-left hover:bg-[var(--bg-surface-hover)] disabled:opacity-60 transition-colors cursor-pointer"
              >
                <AvatarCircle name={contact.displayName} avatarUrl={contact.avatarUrl} />
                <div className="min-w-0 flex-1">
                  <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">{contact.displayName}</p>
                  <p className="text-[11px] text-[var(--text-muted)] truncate">
                    <span className="text-[var(--accent-primary)] font-medium">{contact.relationLabel}</span>
                    {contact.orgName ? ` · ${contact.orgName}` : ''}
                  </p>
                </div>
                {startingPeerUid === contact.uid && <span className="text-[11px] text-[var(--accent-primary)] font-medium shrink-0">...</span>}
              </button>
            ))
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="p-3 border-b border-[var(--border-subtle)] flex items-center gap-2">
        <SearchBox value={searchTerm} onChange={setSearchTerm} placeholder={t('chatWidget.searchConversationsPlaceholder')} />
        <button
          type="button" onClick={() => setMode('new_chat')}
          className="h-9 px-3 rounded-[var(--radius-md)] bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--text-on-accent)] text-[length:var(--text-xs)] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          <MessageSquarePlus size={15} aria-hidden={true} />
          <span>{t('chatWidget.newChatButton')}</span>
        </button>
      </div>

      {conversationsError && (
        <div className="mx-3 mt-2.5 px-3 py-2 rounded-[var(--radius-md)] bg-[var(--status-danger-soft)] text-[var(--status-danger)] text-[length:var(--text-xs)]">{conversationsError}</div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1">
        {isLoadingConversations ? (
          <div className="space-y-2 p-1" aria-busy="true">
            {[0, 1, 2].map((idx) => <div key={idx} className="h-14 rounded-[var(--radius-md)] bg-[var(--bg-surface)] animate-pulse" />)}
          </div>
        ) : filteredConversations.length === 0 ? (
          <div className="px-4 py-10 text-center flex flex-col items-center gap-2.5">
            <MessageSquare size={26} className="text-[var(--text-muted)]" aria-hidden={true} />
            <div className="space-y-1">
              <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                {searchTerm.trim() ? t('chatWidget.noSearchMatch') : t('chatWidget.emptyConversations')}
              </p>
              {!searchTerm.trim() && (
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] max-w-[26ch]">{t('chatWidget.emptyConversationsHint')}</p>
              )}
            </div>
            {!searchTerm.trim() && (
              <button
                type="button" onClick={() => setMode('new_chat')}
                className="mt-1 h-9 px-3.5 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-[var(--text-on-accent)] text-[length:var(--text-xs)] font-semibold transition-colors cursor-pointer"
              >
                {t('chatWidget.newChatTitle')}
              </button>
            )}
          </div>
        ) : (
          filteredConversations.map((conv) => {
            const peer = resolveConversationPeer(conv, currentUid);
            const unreadCount = Math.max(0, Math.trunc(Number(conv.unreadCounts[currentUid] ?? 0)));
            const badgeText = formatNotificationBadgeCount(unreadCount);
            return (
              <button
                key={conv.id} type="button" onClick={() => onSelectConversation(conv.id, conv)}
                className="w-full px-2.5 py-2.5 rounded-[var(--radius-md)] flex items-center gap-3 text-left hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
              >
                <AvatarCircle name={peer.displayName} avatarUrl={peer.avatarUrl} hasUnread={unreadCount > 0} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">{peer.displayName}</span>
                    <span aria-hidden={true} className="text-[11px] text-[var(--text-muted)] shrink-0">·</span>
                    <span className="text-[11px] font-medium text-[var(--accent-primary)] shrink-0">{t(`chatWidget.contextRole.${peer.contextRole}`)}</span>
                  </div>
                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate mt-0.5">
                    {conv.lastMessageText || t('chatWidget.lastMessageEmpty')}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  {conv.lastMessageAtMs > 0 && (
                    <span className="text-[11px] tabular-nums text-[var(--text-muted)]">{formatNotificationRelativeTime(conv.lastMessageAtMs)}</span>
                  )}
                  {badgeText && (
                    <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[var(--accent-primary)] text-[var(--text-on-accent)] text-[11px] font-semibold tabular-nums flex items-center justify-center">{badgeText}</span>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
