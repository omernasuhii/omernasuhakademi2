// FILE: src/pages/coach/CoachOnAsistanPage.tsx
import React, { useCallback, useEffect, useState } from 'react';
import { Timestamp } from 'firebase/firestore';
import {
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  Badge,
  Card,
  DataStateBoundary,
  LockedState,
  toast,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  coachAiService,
  type CoachAiQuotaSnapshot,
} from '@/lib/services/coach-ai.service';
import {
  coachPortfolioService,
  type CoachPortfolioItem,
} from '@/lib/services/coach-portfolio.service';
import {
  callGenerateCoachCopilotResponse,
  type CoachCopilotMode,
  type CoachCopilotStructuredProposal,
  type RagSourceReference,
} from '@/lib/services/functions-client.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  AiChatDoc,
  AiChatMessageDoc,
} from '@/lib/types/domains/ai-crm-media';
import { CoachCopilotWorkspace } from './ai/CoachCopilotWorkspace';

function readInitialStudentIdFromQuery(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('studentId')?.trim() ?? '';
  } catch {
    return '';
  }
}

export const CoachOnAsistanPage: React.FC<PageComponentProps> = ({
  onNavigate,
}) => {
  const { t, formatNumber } = useI18nStore();
  const { firebaseUser } = useAuthStore();
  const coachId = firebaseUser?.uid ?? '';

  const [quota, setQuota] = useState<CoachAiQuotaSnapshot | null>(null);
  const [portfolioItems, setPortfolioItems] = useState<CoachPortfolioItem[]>(
    []
  );
  const [sessions, setSessions] = useState<AiChatDoc[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string>(() =>
    readInitialStudentIdFromQuery()
  );
  const [activeMode, setActiveMode] =
    useState<CoachCopilotMode>('weekly_plan_draft');
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiChatMessageDoc[]>([]);
  const [latestProposalByMsgId, setLatestProposalByMsgId] = useState<
    Record<string, CoachCopilotStructuredProposal>
  >({});
  const [latestRagByMsgId, setLatestRagByMsgId] = useState<
    Record<string, RagSourceReference[]>
  >({});

  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);

  const loadWorkspaceData = useCallback(async () => {
    if (!coachId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    try {
      const [quotaSnap, portfolioPage, sessionsPage] = await Promise.all([
        coachAiService.getCoachAiQuotaSnapshot(coachId),
        coachPortfolioService.listCoachPortfolioPaginated({
          coachId,
          limit: 40,
        }),
        coachAiService.listCoachCopilotSessionsPaginated(coachId, null, 20),
      ]);

      const activePortfolio = portfolioPage.items.filter(
        (item) =>
          item.link.accessStatus === 'active' ||
          item.link.accessStatus === 'grace_period'
      );

      setQuota(quotaSnap);
      setPortfolioItems(activePortfolio);
      setSessions(sessionsPage.items);

      setSelectedStudentId((prev) => {
        if (prev) return prev;
        return activePortfolio[0]?.link.studentId ?? '';
      });
    } catch (err) {
      setLoadError(err);
    } finally {
      setIsLoading(false);
    }
  }, [coachId]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  useEffect(() => {
    if (!activeSessionId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setIsLoadingMessages(true);
    coachAiService
      .listCopilotSessionMessages(activeSessionId, 60)
      .then((list) => {
        if (!cancelled) setMessages(list);
      })
      .catch(() => {
        if (!cancelled) toast.error(t('studentAi.messagesLoadError'));
      })
      .finally(() => {
        if (!cancelled) setIsLoadingMessages(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeSessionId, t]);

  const handleSendPrompt = async (promptText: string) => {
    if (!coachId || isSending) return;
    setIsSending(true);
    try {
      const result = await callGenerateCoachCopilotResponse({
        mode: activeMode,
        prompt: promptText,
        studentId: selectedStudentId || null,
        sessionId: activeSessionId,
      });

      const nowTs = Timestamp.now();
      const userMsg: AiChatMessageDoc = {
        id: `local_user_${Date.now()}`,
        chatId: result.sessionId,
        senderRole: 'user',
        content: promptText,
        retrievedChunkIds: [],
        toolCallsSummary: null,
        tokenUsage: null,
        isError: false,
        createdAt: nowTs,
      };
      const assistantMsg: AiChatMessageDoc = {
        id: result.assistantMessage.id,
        chatId: result.sessionId,
        senderRole: 'assistant',
        content: result.assistantMessage.content,
        retrievedChunkIds: result.assistantMessage.retrievedChunkIds,
        toolCallsSummary: null,
        tokenUsage: result.assistantMessage.tokenUsage,
        isError: false,
        createdAt: nowTs,
      };

      setActiveSessionId(result.sessionId);
      setMessages((prev) => [...prev, userMsg, assistantMsg]);

      if (result.structuredProposal) {
        setLatestProposalByMsgId((prev) => ({
          ...prev,
          [result.assistantMessage.id]: result.structuredProposal,
        }));
      }
      if (result.ragSources.length > 0) {
        setLatestRagByMsgId((prev) => ({
          ...prev,
          [result.assistantMessage.id]: result.ragSources,
        }));
      }

      if (result.remainingQuota !== null) {
        setQuota((prev) =>
          prev
            ? {
                ...prev,
                aiQuestionUsed: Math.max(
                  0,
                  prev.aiQuestionQuota - (result.remainingQuota ?? 0)
                ),
                remainingQuota: result.remainingQuota ?? prev.remainingQuota,
              }
            : prev
        );
      }

      const refreshedSessions =
        await coachAiService.listCoachCopilotSessionsPaginated(
          coachId,
          null,
          20
        );
      setSessions(refreshedSessions.items);
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('coachAiCopilot.generateFailedToast')
      );
    } finally {
      setIsSending(false);
    }
  };

  if (!coachId) {
    return (
      <LockedState
        decision={{ allowed: false, reason: 'unauthenticated' }}
        onAction={() => onNavigate('/giris')}
      />
    );
  }

  return (
    <div className="space-y-6">
      <Card
        padding="md"
        className="border-[var(--accent-primary)] bg-[var(--accent-soft)] flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="h-5 w-5 text-[var(--accent-primary)] shrink-0 mt-0.5" />
          <div>
            <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
              {t('coachAiCopilot.humanInLoopBannerTitle')}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              {t('coachAiCopilot.humanInLoopBannerDesc')}
            </p>
          </div>
        </div>
        <Badge tone="accent" size="sm">
          Human-in-the-Loop
        </Badge>
      </Card>

      <DataStateBoundary
        loading={isLoading}
        error={loadError}
        onRetry={() => void loadWorkspaceData()}
        isEmpty={false}
      >
        <section
          aria-label={t('coachAiCopilot.pageTitle')}
          className="grid grid-cols-1 md:grid-cols-3 gap-4"
        >
          <Card padding="md" className="space-y-1">
            <div className="flex items-center justify-between text-[length:var(--text-xs)] text-[var(--text-muted)]">
              <span>{t('coachAiCopilot.kpiQuotaTitle')}</span>
              <Sparkles className="h-4 w-4 text-[var(--accent-primary)]" />
            </div>
            <p className="text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
              {quota
                ? `${formatNumber(quota.remainingQuota)} / ${formatNumber(quota.aiQuestionQuota)}`
                : '—'}
            </p>
          </Card>

          <Card padding="md" className="space-y-1">
            <div className="flex items-center justify-between text-[length:var(--text-xs)] text-[var(--text-muted)]">
              <span>{t('coachAiCopilot.kpiActivePortfolioTitle')}</span>
              <Users className="h-4 w-4 text-[var(--status-success)]" />
            </div>
            <p className="text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
              {formatNumber(portfolioItems.length)}
            </p>
          </Card>

          <Card padding="md" className="space-y-1">
            <div className="flex items-center justify-between text-[length:var(--text-xs)] text-[var(--text-muted)]">
              <span>{t('coachAiCopilot.kpiSessionsTitle')}</span>
              <MessageSquare className="h-4 w-4 text-[var(--status-info)]" />
            </div>
            <p className="text-[length:var(--text-2xl)] font-bold tabular-nums text-[var(--text-primary)]">
              {formatNumber(sessions.length)}
            </p>
          </Card>
        </section>

        <CoachCopilotWorkspace
          coachId={coachId}
          portfolioItems={portfolioItems}
          selectedStudentId={selectedStudentId}
          onSelectStudentId={(nextId) => {
            setSelectedStudentId(nextId);
            if (!nextId && activeMode !== 'general_coaching') {
              setActiveMode('general_coaching');
            }
          }}
          activeMode={activeMode}
          onSelectMode={setActiveMode}
          sessions={sessions}
          activeSessionId={activeSessionId}
          onSelectSession={setActiveSessionId}
          messages={messages}
          latestProposalByMsgId={latestProposalByMsgId}
          latestRagByMsgId={latestRagByMsgId}
          isLoadingMessages={isLoadingMessages}
          isSending={isSending}
          onSendPrompt={handleSendPrompt}
          onNavigate={onNavigate}
        />
      </DataStateBoundary>
    </div>
  );
};

export default CoachOnAsistanPage;
