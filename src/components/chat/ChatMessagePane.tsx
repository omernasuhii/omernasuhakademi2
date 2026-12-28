// FILE: src/components/chat/ChatMessagePane.tsx
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowLeft, Loader2, Send } from 'lucide-react';
import {
  formatChatClockTime,
  formatChatDayDividerLabel,
  resolveConversationPeer,
  useLiveConversationMessages,
  type LiveConversationItem,
} from '@/lib/services/chat.service';
import {
  callMarkConversationRead,
  callSendDirectChatMessage,
} from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { formatIstanbulDateIso } from '@/lib/utils/firestore-safe';

export interface ChatMessagePaneProps {
  currentUid: string;
  conversation: LiveConversationItem;
  isPaneVisible: boolean;
  onBackToList: () => void;
}

const MAX_DRAFT_LENGTH = 2000;
const CHAR_WARNING_THRESHOLD = 1600;

function getPeerInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'K';
  if (parts.length === 1) return parts[0].slice(0, 2).toLocaleUpperCase('tr-TR');
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toLocaleUpperCase('tr-TR');
}

export function ChatMessagePane({
  currentUid,
  conversation,
  isPaneVisible,
  onBackToList,
}: ChatMessagePaneProps) {
  const { t } = useI18nStore();
  const { messages, isLoading, error: loadError } = useLiveConversationMessages(
    conversation.id,
    isPaneVisible
  );

  const [draftText, setDraftText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const lastMarkedKeyRef = useRef<string | null>(null);

  const peer = useMemo(
    () => resolveConversationPeer(conversation, currentUid),
    [conversation, currentUid]
  );

  const unreadCount = Math.max(0, Math.trunc(Number(conversation.unreadCounts[currentUid] ?? 0)));
  const latestMessageId = messages.length > 0 ? messages[messages.length - 1].id : '';

  useEffect(() => {
    setSendError(null);
  }, [conversation.id]);

  useEffect(() => {
    if (!isPaneVisible || unreadCount <= 0) return;
    const markKey = `${conversation.id}:${unreadCount}:${latestMessageId}`;
    if (lastMarkedKeyRef.current === markKey) return;
    lastMarkedKeyRef.current = markKey;
    void callMarkConversationRead({ conversationId: conversation.id }).catch(() => undefined);
  }, [isPaneVisible, conversation.id, unreadCount, latestMessageId]);

  useEffect(() => {
    if (!isPaneVisible) return;
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [isPaneVisible, messages.length, conversation.id]);

  const handleSend = async () => {
    const trimmed = draftText.trim();
    if (!trimmed || isSubmitting) return;

    setIsSubmitting(true);
    setSendError(null);
    try {
      await callSendDirectChatMessage({
        conversationId: conversation.id,
        text: trimmed,
      });
      setDraftText('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('CHAT_RATE_LIMITED')) {
        setSendError(t('chatWidget.rateLimitError'));
      } else {
        setSendError(t('chatWidget.sendError'));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void handleSend();
    }
  };

  const dividerLabels = useMemo(
    () => ({
      today: t('chatWidget.today'),
      yesterday: t('chatWidget.yesterday'),
    }),
    [t]
  );

  const trimmedLength = draftText.trim().length;
  const lineCount = Math.min(4, Math.max(1, draftText.split('\n').length));

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="h-14 px-3 pr-12 border-b border-[var(--border-subtle)] flex items-center gap-2.5 shrink-0 bg-[var(--bg-elevated)]">
        <button
          type="button"
          onClick={onBackToList}
          aria-label={t('chatWidget.backToList')}
          className="w-8 h-8 rounded-[var(--radius-sm)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer shrink-0"
        >
          <ArrowLeft size={17} aria-hidden={true} />
        </button>

        <div className="w-9 h-9 rounded-full bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center text-[length:var(--text-xs)] font-semibold overflow-hidden border border-[var(--border-subtle)] shrink-0">
          {peer.avatarUrl ? (
            <img
              src={peer.avatarUrl}
              alt={peer.displayName}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <span>{getPeerInitials(peer.displayName)}</span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] truncate leading-tight">
            {peer.displayName}
          </p>
          <p className="text-[11px] font-medium text-[var(--accent-primary)] truncate mt-0.5">
            {t(`chatWidget.contextRole.${peer.contextRole}`)}
          </p>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-2.5 bg-[var(--bg-canvas)]">
        {loadError && (
          <div className="px-3 py-2 rounded-[var(--radius-md)] bg-[var(--status-danger-soft)] text-[var(--status-danger)] text-[length:var(--text-xs)]">
            {loadError}
          </div>
        )}

        {isLoading ? (
          <div className="space-y-2.5 py-2" aria-busy="true">
            <div className="h-10 w-3/4 rounded-[var(--radius-md)] bg-[var(--bg-surface)] animate-pulse" />
            <div className="h-10 w-2/3 ml-auto rounded-[var(--radius-md)] bg-[var(--bg-surface)] animate-pulse" />
            <div className="h-12 w-4/5 rounded-[var(--radius-md)] bg-[var(--bg-surface)] animate-pulse" />
          </div>
        ) : messages.length === 0 ? (
          <div className="h-full flex items-center justify-center px-4 py-10 text-center">
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('chatWidget.noMessagesYet')}
            </p>
          </div>
        ) : (
          messages.map((msg, idx) => {
            const msgIso = formatIstanbulDateIso(msg.createdAtMs || Date.now());
            const prevIso =
              idx > 0 ? formatIstanbulDateIso(messages[idx - 1].createdAtMs || Date.now()) : null;
            const showDateDivider = idx === 0 || msgIso !== prevIso;
            const isOwn = msg.senderUid === currentUid;

            return (
              <div key={msg.id} className="space-y-2">
                {showDateDivider && (
                  <div className="flex items-center justify-center py-1">
                    <span className="px-2.5 py-0.5 rounded-[var(--radius-full)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-muted)]">
                      {formatChatDayDividerLabel(msg.createdAtMs, dividerLabels)}
                    </span>
                  </div>
                )}

                <div className={`flex ${isOwn ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[82%] px-3 py-2 rounded-[var(--radius-md)] text-[length:var(--text-sm)] leading-relaxed ${
                      isOwn
                        ? 'bg-[var(--accent-primary)] text-[var(--text-on-accent)] rounded-br-xs'
                        : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-bl-xs'
                    }`}
                  >
                    <p className="whitespace-pre-wrap [overflow-wrap:anywhere] [word-break:break-word]">
                      {msg.text}
                    </p>
                    <div
                      className={`mt-1 text-right text-[10px] tabular-nums ${
                        isOwn ? 'opacity-80' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {formatChatClockTime(msg.createdAtMs)}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} aria-hidden={true} />
      </div>

      <div className="p-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] shrink-0 space-y-1.5">
        {sendError && (
          <p className="px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--status-danger-soft)] text-[var(--status-danger)] text-[11px]">
            {sendError}
          </p>
        )}

        <div className="flex items-end gap-2">
          <textarea
            value={draftText}
            onChange={(e) => setDraftText(e.target.value.slice(0, MAX_DRAFT_LENGTH))}
            onKeyDown={handleKeyDown}
            rows={lineCount}
            maxLength={MAX_DRAFT_LENGTH}
            disabled={isSubmitting}
            placeholder={t('chatWidget.inputPlaceholder')}
            aria-label={t('chatWidget.inputPlaceholder')}
            className="flex-1 min-w-0 min-h-[40px] max-h-[104px] px-3 py-2 rounded-[var(--radius-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[length:var(--text-sm)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] resize-none focus:outline-none focus:border-[var(--border-focus)] disabled:opacity-60"
          />
          <button
            type="button"
            onClick={() => void handleSend()}
            disabled={isSubmitting || trimmedLength === 0}
            aria-label={isSubmitting ? t('chatWidget.sending') : t('chatWidget.sendButtonAria')}
            className="w-10 h-10 rounded-[var(--radius-md)] bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-45 text-[var(--text-on-accent)] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            {isSubmitting ? (
              <Loader2 size={17} className="animate-spin" aria-hidden={true} />
            ) : (
              <Send size={17} aria-hidden={true} />
            )}
          </button>
        </div>

        {draftText.length >= CHAR_WARNING_THRESHOLD && (
          <div className="text-right text-[11px] tabular-nums text-[var(--text-muted)]">
            {draftText.length} / {MAX_DRAFT_LENGTH}
          </div>
        )}
      </div>
    </div>
  );
}
