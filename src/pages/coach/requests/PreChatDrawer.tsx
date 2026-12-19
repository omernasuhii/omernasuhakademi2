// FILE: src/pages/coach/requests/PreChatDrawer.tsx
import { useEffect, useState } from 'react';
import { Send, ShieldCheck } from 'lucide-react';
import { Badge, Button, Drawer, Textarea, toast } from '@/components/ui';
import { discoveryService } from '@/lib/services/discovery.service';
import { callSendDiscoveryMessage } from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { ConversationMessageDoc } from '@/lib/types/domains/engagement';
import type { StudentProviderLinkDoc } from '@/lib/types/domains/identity';

export interface PreChatDrawerProps {
  open: boolean;
  onClose: () => void;
  link: StudentProviderLinkDoc | null;
  coachUid: string;
}

export function PreChatDrawer({
  open,
  onClose,
  link,
  coachUid,
}: PreChatDrawerProps) {
  const { t, formatDateTime } = useI18nStore();
  const [messages, setMessages] = useState<ConversationMessageDoc[]>([]);
  const [draft, setDraft] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [wasMaskedNotice, setWasMaskedNotice] = useState(false);

  const conversationId = link ? `discovery_${link.id}` : null;

  useEffect(() => {
    if (!open || !conversationId) {
      setMessages([]);
      setWasMaskedNotice(false);
      return;
    }

    const unsub = discoveryService.subscribeConversationMessages(
      conversationId,
      (items) => setMessages(items),
      () => {}
    );
    return () => unsub();
  }, [open, conversationId]);

  const handleSend = async () => {
    if (!conversationId || !draft.trim()) return;
    setIsSending(true);
    try {
      const res = await callSendDiscoveryMessage({
        conversationId,
        messageText: draft.trim(),
      });
      if (res.wasMasked) {
        setWasMaskedNotice(true);
        toast.warning(t('coachRequests.contactMaskedToast'));
      }
      setDraft('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsSending(false);
    }
  };

  const studentName =
    link?.studentSnapshot?.fullName || link?.studentId || t('coachRequests.studentFallback');

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={`${t('coachRequests.preChatDrawerTitle')} — ${studentName}`}
      description={t('coachRequests.preChatMaskingDesc')}
      widthClassName="max-w-lg"
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 py-2.5 text-xs">
          <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
            <ShieldCheck className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            {t('coachRequests.maskingActiveLabel')}
          </span>
          <Badge tone="accent">
            {link?.accessStatus === 'pending_approval'
              ? t('coachRequests.maskingOnBadge')
              : t('coachRequests.maskingLiftedBadge')}
          </Badge>
        </div>

        {wasMaskedNotice && (
          <div className="rounded-[var(--radius-sm)] border border-[var(--status-warning)] bg-[var(--status-warning-soft)] px-3 py-2 text-xs text-[var(--text-primary)]">
            {t('coachRequests.contactMaskedToast')}
          </div>
        )}

        <div className="max-h-[52dvh] overflow-y-auto space-y-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
          {messages.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              {t('coachRequests.noPreChatMessages')}
            </p>
          ) : (
            messages.map((msg) => {
              const isMine = msg.senderId === coachUid;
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
                  <div className="mt-1 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                    {formatDateTime(msg.createdAt)}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {conversationId && (
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Textarea
                placeholder={t('coachRequests.preChatPlaceholder')}
                rows={2}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
            </div>
            <Button
              variant="primary"
              size="sm"
              disabled={!draft.trim()}
              isSubmitting={isSending}
              onClick={() => void handleSend()}
            >
              <Send className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>
    </Drawer>
  );
}
