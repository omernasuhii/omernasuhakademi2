// FILE: src/pages/student/ai/StudentAiChatTab.tsx
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Bot,
  MessageSquarePlus,
  Send,
  Sparkles,
  User,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Select,
  SkeletonLoader,
  Textarea,
  toast,
} from '@/components/ui';
import {
  callSendStudentAiMessage,
  type StudentAssistantMode,
} from '@/lib/services/functions-client.service';
import {
  extractMessageRagSources,
  studentAiVaultService,
  type StudentAiQuotaSnapshot,
  type StudentCurriculumOptions,
} from '@/lib/services/student-ai-vault.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  AiChatDoc,
  AiChatMessageDoc,
} from '@/lib/types/domains/ai-crm-media';

export interface ChatPrefillRequest {
  id: number;
  message: string;
  subjectId?: string | null;
  topicId?: string | null;
}

interface StudentAiChatTabProps {
  studentId: string;
  quota: StudentAiQuotaSnapshot | null;
  curriculum: StudentCurriculumOptions;
  assistantMode: StudentAssistantMode;
  onAssistantModeChange: (mode: StudentAssistantMode) => void;
  prefillRequest: ChatPrefillRequest | null;
  onQuotaChanged: () => void;
  onNavigate: (routePath: string) => void;
}

const MODE_LIST: readonly StudentAssistantMode[] = [
  'socratic_tutor',
  'concept_explainer',
  'study_coach',
];

export function StudentAiChatTab({
  studentId,
  quota,
  curriculum,
  assistantMode,
  onAssistantModeChange,
  prefillRequest,
  onQuotaChanged,
  onNavigate,
}: StudentAiChatTabProps) {
  const { t } = useI18nStore();
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const [sessions, setSessions] = useState<AiChatDoc[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiChatMessageDoc[]>([]);
  const [isLoadingSessions, setIsLoadingSessions] = useState(true);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);

  const [subjectId, setSubjectId] = useState<string>('');
  const [topicId, setTopicId] = useState<string>('');
  const [draftMessage, setDraftMessage] = useState('');
  const [isSending, setIsSending] = useState(false);

  const isQuotaExhausted = Boolean(quota?.isExhausted);

  const loadSessions = useCallback(async () => {
    if (!studentId) return;
    setIsLoadingSessions(true);
    setLoadError(null);
    try {
      const page = await studentAiVaultService.listStudentAiSessionsPaginated(
        studentId,
        null,
        20
      );
      setSessions(page.items);
      if (page.items.length > 0 && !activeSessionId) {
        setActiveSessionId(page.items[0]?.id ?? null);
      }
    } catch (err) {
      setLoadError(err);
    } finally {
      setIsLoadingSessions(false);
    }
  }, [activeSessionId, studentId]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const loadMessages = useCallback(async (sessionId: string | null) => {
    if (!sessionId) {
      setMessages([]);
      return;
    }
    setIsLoadingMessages(true);
    try {
      const list = await studentAiVaultService.listAiSessionMessages(
        sessionId,
        50
      );
      setMessages(list);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('studentAi.messagesLoadError')
      );
    } finally {
      setIsLoadingMessages(false);
    }
  }, [t]);

  useEffect(() => {
    void loadMessages(activeSessionId);
  }, [activeSessionId, loadMessages]);

  useEffect(() => {
    if (!prefillRequest) return;
    setActiveSessionId(null);
    setMessages([]);
    setDraftMessage(prefillRequest.message);
    setSubjectId(prefillRequest.subjectId ?? '');
    setTopicId(prefillRequest.topicId ?? '');
  }, [prefillRequest]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const filteredTopics = useMemo(() => {
    if (!subjectId) return curriculum.topics;
    return curriculum.topics.filter((topic) => topic.subjectId === subjectId);
  }, [curriculum.topics, subjectId]);

  const handleNewChat = () => {
    setActiveSessionId(null);
    setMessages([]);
    setDraftMessage('');
  };

  const handleSend = async () => {
    const clean = draftMessage.trim();
    if (!clean || isSending || isQuotaExhausted) return;

    setIsSending(true);
    try {
      const result = await callSendStudentAiMessage({
        sessionId: activeSessionId,
        message: clean,
        assistantMode,
        subjectId: subjectId || null,
        topicId: topicId || null,
      });

      setDraftMessage('');
      setActiveSessionId(result.sessionId);
      await loadMessages(result.sessionId);

      const refreshed = await studentAiVaultService.listStudentAiSessionsPaginated(
        studentId,
        null,
        20
      );
      setSessions(refreshed.items);
      onQuotaChanged();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : t('studentAi.sendFailed');
      toast.error(msg);
      onQuotaChanged();
    } finally {
      setIsSending(false);
    }
  };

  if (isLoadingSessions) {
    return <SkeletonLoader variant="card" count={2} />;
  }

  if (loadError) {
    return (
      <ErrorState error={loadError} onRetry={() => void loadSessions()} />
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <Card
        className="lg:col-span-4"
        header={
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
              {t('studentAi.sessionsTitle')}
            </h2>
            <Button
              size="sm"
              variant="primary"
              leftIcon={<MessageSquarePlus className="h-3.5 w-3.5" />}
              onClick={handleNewChat}
            >
              {t('studentAi.newChatCta')}
            </Button>
          </div>
        }
      >
        {sessions.length === 0 ? (
          <EmptyState
            title={t('studentAi.noSessionsTitle')}
            description={t('studentAi.noSessionsDesc')}
          />
        ) : (
          <div className="space-y-2 max-h-[480px] overflow-y-auto pr-1">
            {sessions.map((session) => {
              const isSelected = session.id === activeSessionId;
              return (
                <button
                  key={session.id}
                  type="button"
                  onClick={() => setActiveSessionId(session.id)}
                  className={`w-full text-left p-3 rounded-[var(--radius-md)] border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--accent-primary-soft)] border-[var(--accent-primary)]/40 text-[var(--text-primary)]'
                      : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]'
                  }`}
                >
                  <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">
                    {session.title || t('studentAi.untitledSession')}
                  </p>
                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] mt-0.5">
                    {session.messageCount} {t('studentAi.messageCountUnit')}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </Card>

      <Card
        className="lg:col-span-8 flex flex-col"
        header={
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {MODE_LIST.map((mode) => {
                const active = assistantMode === mode;
                return (
                  <Button
                    key={mode}
                    size="sm"
                    variant={active ? 'primary' : 'secondary'}
                    leftIcon={<Sparkles className="h-3.5 w-3.5" />}
                    onClick={() => onAssistantModeChange(mode)}
                  >
                    {t(`studentAi.mode_${mode}`)}
                  </Button>
                );
              })}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label={t('studentAi.contextSubjectLabel')}
                options={[
                  { value: '', label: t('studentAi.optionalNone') },
                  ...curriculum.subjects.map((s) => ({
                    value: s.id,
                    label: s.name,
                  })),
                ]}
                value={subjectId}
                onChange={(e) => {
                  setSubjectId(e.target.value);
                  setTopicId('');
                }}
              />
              <Select
                label={t('studentAi.contextTopicLabel')}
                options={[
                  { value: '', label: t('studentAi.optionalNone') },
                  ...filteredTopics.map((topic) => ({
                    value: topic.id,
                    label: topic.name,
                  })),
                ]}
                value={topicId}
                onChange={(e) => setTopicId(e.target.value)}
              />
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="min-h-[320px] max-h-[440px] overflow-y-auto space-y-3 pr-1">
            {isLoadingMessages ? (
              <SkeletonLoader variant="card" count={2} />
            ) : messages.length === 0 ? (
              <EmptyState
                title={t('studentAi.chatWelcomeTitle')}
                description={t('studentAi.chatWelcomeDesc')}
              />
            ) : (
              messages.map((msg) => {
                const isUser = msg.senderRole === 'user';
                const meta = extractMessageRagSources(msg);
                return (
                  <div
                    key={msg.id}
                    className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-[var(--radius-lg)] p-3.5 space-y-2 border ${
                        isUser
                          ? 'bg-[var(--accent-primary-soft)] border-[var(--accent-primary)]/30 text-[var(--text-primary)]'
                          : 'bg-[var(--bg-surface-elevated)] border-[var(--border-subtle)] text-[var(--text-primary)]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2 text-[length:var(--text-xs)] text-[var(--text-muted)]">
                        {isUser ? (
                          <User className="h-3.5 w-3.5" />
                        ) : (
                          <Bot className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                        )}
                        <span className="font-medium">
                          {isUser
                            ? t('studentAi.senderStudent')
                            : t('studentAi.senderAssistant')}
                        </span>
                        {!isUser && meta.providerMode === 'emulator_stub' && (
                          <Badge tone="warning" size="sm">
                            Emulator Stub
                          </Badge>
                        )}
                      </div>

                      <p className="text-[length:var(--text-sm)] whitespace-pre-wrap leading-relaxed">
                        {msg.content}
                      </p>

                      {!isUser && meta.ragSources.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[var(--border-subtle)]">
                          {meta.ragSources.map((src) => (
                            <Badge
                              key={src.chunkId}
                              tone="info"
                              size="sm"
                              icon={<BookOpen className="h-3 w-3" />}
                            >
                              {src.sourceCollection}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          {isQuotaExhausted ? (
            <div className="p-4 rounded-[var(--radius-md)] bg-[var(--status-warning-soft)] border border-[var(--status-warning)]/30 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 text-[var(--status-warning)] shrink-0 mt-0.5" />
                <p className="text-[length:var(--text-sm)] text-[var(--text-primary)]">
                  {t('studentAi.quotaExhaustedMessage')}
                </p>
              </div>
              <Button
                size="sm"
                variant="primary"
                onClick={() => onNavigate('/ogrenci/abonelikler')}
              >
                {t('studentAi.upgradeQuotaCta')}
              </Button>
            </div>
          ) : (
            <div className="space-y-2 pt-3 border-t border-[var(--border-subtle)]">
              <Textarea
                label={t('studentAi.messageInputLabel')}
                placeholder={t('studentAi.messageInputPlaceholder')}
                rows={3}
                maxLength={2000}
                value={draftMessage}
                onChange={(e) => setDraftMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {draftMessage.length} / 2000
                </span>
                <Button
                  variant="primary"
                  leftIcon={<Send className="h-4 w-4" />}
                  loading={isSending}
                  disabled={!draftMessage.trim() || isSending}
                  onClick={() => void handleSend()}
                >
                  {t('studentAi.sendMessageCta')}
                </Button>
              </div>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
