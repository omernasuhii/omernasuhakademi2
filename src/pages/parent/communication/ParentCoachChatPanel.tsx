// FILE: src/pages/parent/communication/ParentCoachChatPanel.tsx
import React, { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Lock,
  MessageCircle,
  Send,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  SkeletonLoader,
  Textarea,
} from '@/components/ui';
import {
  parentCommunicationService,
  type ChildActiveCoachSummary,
} from '@/lib/services/parent-communication.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { toastStore } from '@/lib/stores/toast.store';
import type { ConversationMessageDoc } from '@/lib/types/domains/engagement';
import type { FamilyLinkDoc } from '@/lib/types/domains/identity';
import { formatDateTimeTr } from '@/lib/utils/date';

const MAX_MESSAGE_LENGTH = 2000;

export interface ParentCoachChatPanelProps {
  familyLink: FamilyLinkDoc;
  studentName: string;
  coachSummary: ChildActiveCoachSummary | null;
}

export const ParentCoachChatPanel: React.FC<ParentCoachChatPanelProps> = ({
  familyLink,
  studentName,
  coachSummary,
}) => {
  const { t } = useI18nStore();

  const [conversationId, setConversationId] = useState<string | null>(
    coachSummary?.existingConversationId ?? null
  );
  const [openingChat, setOpeningChat] = useState<boolean>(false);
  const [loadingMessages, setLoadingMessages] = useState<boolean>(false);
  const [messages, setMessages] = useState<ConversationMessageDoc[]>([]);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [draftText, setDraftText] = useState<string>('');
  const [sending, setSending] = useState<boolean>(false);

  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setConversationId(coachSummary?.existingConversationId ?? null);
    setMessages([]);
    setStreamError(null);
    setDraftText('');
  }, [
    familyLink.studentUserId,
    coachSummary?.coachId,
    coachSummary?.existingConversationId,
  ]);

  useEffect(() => {
    if (!conversationId) {
      setMessages([]);
      setLoadingMessages(false);
      return;
    }

    setLoadingMessages(true);
    setStreamError(null);

    const unsubscribe = parentCommunicationService.subscribeParentCoachMessages(
      conversationId,
      (nextMessages) => {
        setMessages(nextMessages);
        setLoadingMessages(false);
      },
      (err) => {
        setStreamError(err.message);
        setLoadingMessages(false);
      },
      50
    );

    return () => {
      unsubscribe();
    };
  }, [conversationId]);

  useEffect(() => {
    if (messages.length > 0) {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length]);

  const handleOpenConversation = async (): Promise<void> => {
    if (!coachSummary || !coachSummary.canCommunicate || openingChat) return;
    setOpeningChat(true);
    setStreamError(null);
    try {
      const { result } =
        await parentCommunicationService.openOrGetParentCoachConversation(
          familyLink
        );
      setConversationId(result.conversationId);
      if (result.created) {
        toastStore.success(t('parentCommunication.chatOpenedSuccess'));
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : t('parentCommunication.chatOpenError');
      setStreamError(msg);
      toastStore.error(msg);
    } finally {
      setOpeningChat(false);
    }
  };

  const handleSendMessage = async (): Promise<void> => {
    if (!conversationId || !coachSummary || sending) return;
    const clean = draftText.trim();
    if (!clean) return;

    setSending(true);
    try {
      await parentCommunicationService.sendParentCoachMessage(
        familyLink,
        conversationId,
        coachSummary.coachId,
        clean
      );
      setDraftText('');
    } catch (err) {
      toastStore.error(
        err instanceof Error
          ? err.message
          : t('parentCommunication.messageSendError')
      );
    } finally {
      setSending(false);
    }
  };

  if (!coachSummary) {
    return (
      <Card className="p-6">
        <EmptyState
          icon={<UserCheck className="h-6 w-6" aria-hidden="true" />}
          title={t('parentCommunication.noActiveCoachTitle')}
          description={t('parentCommunication.noActiveCoachDesc', {
            studentName,
          })}
        />
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3 min-w-0">
          {coachSummary.avatarUrl ? (
            <img
              src={coachSummary.avatarUrl}
              alt={coachSummary.fullName}
              className="h-11 w-11 shrink-0 rounded-full object-cover border border-[var(--border-subtle)]"
            />
          ) : (
            <div
              aria-hidden="true"
              className="h-11 w-11 shrink-0 rounded-full bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--border-subtle)] flex items-center justify-center text-[length:var(--text-sm)] font-semibold"
            >
              {coachSummary.fullName.slice(0, 2).toLocaleUpperCase('tr-TR')}
            </div>
          )}
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] truncate">
                {coachSummary.fullName}
              </h3>
              {coachSummary.isVerified && (
                <Badge tone="success">
                  <span className="inline-flex items-center gap-1">
                    <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('parentCommunication.verifiedCoachBadge')}
                  </span>
                </Badge>
              )}
              <Badge tone={coachSummary.canCommunicate ? 'info' : 'warning'}>
                {coachSummary.canCommunicate
                  ? t('parentCommunication.coachActiveBadge')
                  : t('parentCommunication.coachPausedBadge')}
              </Badge>
            </div>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] truncate">
              {coachSummary.headline ||
                t('parentCommunication.coachDefaultSubtitle', { studentName })}
            </p>
          </div>
        </div>

        {!conversationId && coachSummary.canCommunicate && (
          <Button
            variant="primary"
            size="sm"
            isSubmitting={openingChat}
            leftIcon={<MessageCircle className="h-4 w-4" aria-hidden="true" />}
            onClick={() => void handleOpenConversation()}
          >
            {t('parentCommunication.openChatCta')}
          </Button>
        )}
      </Card>

      {!coachSummary.canCommunicate ? (
        <Card className="p-6">
          <EmptyState
            icon={<Lock className="h-6 w-6" aria-hidden="true" />}
            title={t('parentCommunication.chatPausedTitle')}
            description={t('parentCommunication.chatPausedDesc')}
          />
        </Card>
      ) : !conversationId ? (
        <Card className="p-6 space-y-4 text-center">
          <EmptyState
            icon={<MessageCircle className="h-6 w-6" aria-hidden="true" />}
            title={t('parentCommunication.chatNotOpenedTitle')}
            description={t('parentCommunication.chatNotOpenedDesc', {
              coachName: coachSummary.fullName,
            })}
          />
          <div className="flex justify-center">
            <Button
              variant="primary"
              isSubmitting={openingChat}
              leftIcon={<MessageCircle className="h-4 w-4" aria-hidden="true" />}
              onClick={() => void handleOpenConversation()}
            >
              {t('parentCommunication.openChatCta')}
            </Button>
          </div>
        </Card>
      ) : (
        <Card className="p-0 overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] flex items-center justify-between gap-2">
            <span className="text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]">
              {t('parentCommunication.chatStreamHeader', {
                studentName,
                coachName: coachSummary.fullName,
              })}
            </span>
            <Badge tone="neutral">{t('parentCommunication.directChannelBadge')}</Badge>
          </div>

          <div className="p-4 h-96 overflow-y-auto space-y-3 bg-[var(--bg-canvas)]">
            {loadingMessages ? (
              <SkeletonLoader variant="card" count={3} />
            ) : streamError ? (
              <div className="rounded-[var(--radius-md)] border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] p-4 flex items-center gap-2.5 text-[length:var(--text-sm)] text-[var(--status-danger)]">
                <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{streamError}</span>
              </div>
            ) : messages.length === 0 ? (
              <div className="h-full flex items-center justify-center">
                <EmptyState
                  icon={
                    <MessageCircle className="h-6 w-6" aria-hidden="true" />
                  }
                  title={t('parentCommunication.emptyMessagesTitle')}
                  description={t('parentCommunication.emptyMessagesDesc')}
                />
              </div>
            ) : (
              messages.map((msg) => {
                const isOwn = msg.senderId === familyLink.parentUserId;
                const timeLabel =
                  msg.createdAt && typeof msg.createdAt.toDate === 'function'
                    ? formatDateTimeTr(msg.createdAt.toDate())
                    : '';
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isOwn ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[82%] rounded-[var(--radius-lg)] px-3.5 py-2.5 space-y-1 border ${
                        isOwn
                          ? 'bg-[var(--accent-primary)] text-[var(--text-on-accent)] border-transparent'
                          : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-subtle)]'
                      }`}
                    >
                      <p className="text-[length:var(--text-sm)] whitespace-pre-wrap break-words leading-relaxed">
                        {msg.messageText ?? ''}
                      </p>
                      {timeLabel && (
                        <p
                          className={`text-[length:var(--text-xs)] text-right ${
                            isOwn
                              ? 'text-[var(--text-on-accent)]/80'
                              : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {timeLabel}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={listEndRef} />
          </div>

          <form
            className="p-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendMessage();
            }}
          >
            <Textarea
              aria-label={t('parentCommunication.messageInputAria')}
              placeholder={t('parentCommunication.messageInputPlaceholder')}
              value={draftText}
              maxLength={MAX_MESSAGE_LENGTH}
              rows={2}
              disabled={sending}
              onChange={(e) => setDraftText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendMessage();
                }
              }}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-muted)]">
                {draftText.length} / {MAX_MESSAGE_LENGTH}
              </span>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                isSubmitting={sending}
                disabled={!draftText.trim() || sending}
                leftIcon={<Send className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                {t('parentCommunication.sendMessageCta')}
              </Button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
};
