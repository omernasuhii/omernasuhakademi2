// FILE: src/pages/student/discovery/DiscoveryPreChatBox.tsx
import { Send } from 'lucide-react';
import { Button, Textarea } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { ConversationMessageDoc } from '@/lib/types/domains/engagement';

export interface DiscoveryPreChatBoxProps {
  messages: ConversationMessageDoc[];
  studentUid: string;
  activeConversationId: string | null;
  chatText: string;
  onChatTextChange: (value: string) => void;
  isSendingChat: boolean;
  onSendChat: () => void;
}

export function DiscoveryPreChatBox({
  messages,
  studentUid,
  activeConversationId,
  chatText,
  onChatTextChange,
  isSendingChat,
  onSendChat,
}: DiscoveryPreChatBoxProps) {
  const { t, formatDateTime } = useI18nStore();

  return (
    <div className="space-y-3">
      <div className="max-h-60 overflow-y-auto space-y-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
        {messages.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">
            {t('studentDiscovery.noMessagesYet')}
          </p>
        ) : (
          messages.map((msg) => {
            const isMine = msg.senderId === studentUid;
            return (
              <div
                key={msg.id}
                className={`rounded-[var(--radius-md)] px-3 py-2 text-xs max-w-[85%] ${
                  isMine
                    ? 'ml-auto bg-[var(--accent-primary-soft)] text-[var(--text-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-primary)]'
                }`}
              >
                <p className="whitespace-pre-wrap break-words">{msg.messageText}</p>
                <div className="mt-1 text-[10px] text-[var(--text-muted)] font-mono tabular-nums">
                  {formatDateTime(msg.createdAt)}
                </div>
              </div>
            );
          })
        )}
      </div>

      {activeConversationId && (
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <Textarea
              placeholder={t('studentDiscovery.chatInputPlaceholder')}
              rows={2}
              value={chatText}
              onChange={(e) => onChatTextChange(e.target.value)}
            />
          </div>
          <Button
            variant="primary"
            size="sm"
            disabled={!chatText.trim()}
            isSubmitting={isSendingChat}
            onClick={onSendChat}
          >
            <Send className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      )}
    </div>
  );
}
