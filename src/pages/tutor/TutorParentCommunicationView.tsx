// FILE: src/pages/tutor/TutorParentCommunicationView.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { MessageCircle, Send, ShieldCheck } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  Textarea,
  toast,
} from '@/components/ui';
import { callOpenTutorParentConversation } from '@/lib/services/functions-client.service';
import {
  privateTutorService,
  type TutorParentChatBundle,
  type TutorParentLinkCandidate,
} from '@/lib/services/private-tutor.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  ConversationDoc,
  ConversationMessageDoc,
} from '@/lib/types/domains/engagement';

export function TutorParentCommunicationView() {
  const { t, formatDateTime } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const tutorUid = firebaseUser?.uid ?? profile?.uid ?? '';

  const [bundle, setBundle] = useState<TutorParentChatBundle | null>(null);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ConversationMessageDoc[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const loadData = useCallback(async () => {
    if (!tutorUid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await privateTutorService.listTutorParentChatBundle(tutorUid);
      setBundle(data);
      setSelectedConvId((prev) => prev || data.conversations[0]?.id || null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [tutorUid]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!selectedConvId) {
      setMessages([]);
      return;
    }
    const unsub = privateTutorService.subscribeTutorParentMessages(
      selectedConvId,
      (items) => setMessages(items),
      () => {}
    );
    return () => unsub();
  }, [selectedConvId]);

  const selectedConversation: ConversationDoc | null = useMemo(
    () =>
      bundle?.conversations.find((c) => c.id === selectedConvId) ?? null,
    [bundle, selectedConvId]
  );

  const handleOpenConversation = async (candidate: TutorParentLinkCandidate) => {
    if (candidate.existingConversationId) {
      setSelectedConvId(candidate.existingConversationId);
      return;
    }
    setOpeningId(candidate.familyLink.id);
    try {
      const res = await callOpenTutorParentConversation({
        studentId: candidate.studentId,
        parentUserId: candidate.familyLink.parentUserId,
      });
      await loadData();
      setSelectedConvId(res.conversationId);
      toast.success(t('privateTutor.parentChatOpenedToast'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setOpeningId(null);
    }
  };

  const handleSend = async () => {
    if (!selectedConversation || !draft.trim() || !tutorUid) return;
    setIsSending(true);
    try {
      await privateTutorService.sendTutorParentMessage({
        conversation: selectedConversation,
        tutorUid,
        messageText: draft.trim(),
      });
      setDraft('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
          <MessageCircle className="h-5 w-5 text-[var(--accent-primary)]" />
          <span>{t('privateTutor.parentChatTitle')}</span>
        </h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          {t('privateTutor.parentChatSubtitle')}
        </p>
      </header>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={
          !bundle ||
          (bundle.candidates.length === 0 && bundle.conversations.length === 0)
        }
        emptyTitle={t('privateTutor.emptyParentChatTitle')}
        emptyDescription={t('privateTutor.emptyParentChatDesc')}
        onRetry={() => void loadData()}
      >
        {bundle && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <Card className="p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
                <ShieldCheck className="h-4 w-4 text-[var(--status-success)]" />
                <span>{t('privateTutor.kvkkVerifiedParentsHeading')}</span>
              </div>

              {bundle.candidates.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  {t('privateTutor.noKvkkParentsMsg')}
                </p>
              ) : (
                <ul className="space-y-2">
                  {bundle.candidates.map((cand) => {
                    const isSelected =
                      cand.existingConversationId !== null &&
                      cand.existingConversationId === selectedConvId;
                    return (
                      <li
                        key={cand.familyLink.id}
                        className={`rounded-[var(--radius-md)] border p-3 ${
                          isSelected
                            ? 'border-[var(--accent-primary)] bg-[var(--bg-surface-elevated)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                              {cand.parentDisplayName}
                            </div>
                            <div className="text-xs text-[var(--text-muted)] truncate">
                              {cand.studentName} · {cand.familyLink.relationType}
                            </div>
                          </div>
                          <Badge tone="success">KVKK</Badge>
                        </div>
                        <Button
                          variant={isSelected ? 'primary' : 'outline'}
                          size="sm"
                          className="mt-2 w-full"
                          isSubmitting={openingId === cand.familyLink.id}
                          onClick={() => void handleOpenConversation(cand)}
                        >
                          {cand.existingConversationId
                            ? t('privateTutor.openChatCta')
                            : t('privateTutor.startParentChatCta')}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>

            <Card className="p-4 lg:col-span-2 flex flex-col justify-between gap-4 min-h-[420px]">
              {!selectedConversation ? (
                <div className="flex flex-1 items-center justify-center text-sm text-[var(--text-muted)]">
                  {t('privateTutor.selectParentChatPrompt')}
                </div>
              ) : (
                <>
                  <div className="flex-1 space-y-2.5 overflow-y-auto max-h-[46dvh] pr-1">
                    {messages.length === 0 ? (
                      <p className="text-xs text-[var(--text-muted)]">
                        {t('privateTutor.noMessagesYetMsg')}
                      </p>
                    ) : (
                      messages.map((msg) => {
                        const isMine = msg.senderId === tutorUid;
                        return (
                          <div
                            key={msg.id}
                            className={`flex flex-col ${
                              isMine ? 'items-end' : 'items-start'
                            }`}
                          >
                            <div
                              className={`max-w-[80%] rounded-[var(--radius-md)] px-3.5 py-2 text-sm ${
                                isMine
                                  ? 'bg-[var(--accent-primary)] text-white'
                                  : 'bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)]'
                              }`}
                            >
                              {msg.messageText}
                            </div>
                            <span className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                              {msg.createdAt ? formatDateTime(msg.createdAt) : ''}
                            </span>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <div className="flex items-end gap-2 border-t border-[var(--border-subtle)] pt-3">
                    <div className="flex-1">
                      <Textarea
                        rows={2}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        placeholder={t('privateTutor.messageInputPlaceholder')}
                      />
                    </div>
                    <Button
                      variant="primary"
                      size="sm"
                      isSubmitting={isSending}
                      disabled={!draft.trim()}
                      onClick={() => void handleSend()}
                    >
                      <Send className="h-4 w-4 mr-1" />
                      {t('common.send')}
                    </Button>
                  </div>
                </>
              )}
            </Card>
          </div>
        )}
      </DataStateBoundary>
    </div>
  );
}
