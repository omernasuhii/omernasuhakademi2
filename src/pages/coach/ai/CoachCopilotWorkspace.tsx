// FILE: src/pages/coach/ai/CoachCopilotWorkspace.tsx
import React, { useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Calendar,
  FileText,
  History,
  MessageSquarePlus,
  Send,
  Sparkles,
  User,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  Drawer,
  Select,
  SkeletonLoader,
  Textarea,
} from '@/components/ui';
import { extractCopilotProposalFromMessage } from '@/lib/services/coach-ai.service';
import type { CoachPortfolioItem } from '@/lib/services/coach-portfolio.service';
import type {
  CoachCopilotMode,
  CoachCopilotStructuredProposal,
  RagSourceReference,
} from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  AiChatDoc,
  AiChatMessageDoc,
} from '@/lib/types/domains/ai-crm-media';
import { CopilotDraftProposalCard } from './CopilotDraftProposalCard';

export interface CoachCopilotWorkspaceProps {
  coachId: string;
  portfolioItems: readonly CoachPortfolioItem[];
  selectedStudentId: string;
  onSelectStudentId: (studentId: string) => void;
  activeMode: CoachCopilotMode;
  onSelectMode: (mode: CoachCopilotMode) => void;
  sessions: readonly AiChatDoc[];
  activeSessionId: string | null;
  onSelectSession: (sessionId: string | null) => void;
  messages: readonly AiChatMessageDoc[];
  latestProposalByMsgId: Record<string, CoachCopilotStructuredProposal>;
  latestRagByMsgId: Record<string, RagSourceReference[]>;
  isLoadingMessages: boolean;
  isSending: boolean;
  onSendPrompt: (promptText: string) => Promise<void>;
  onNavigate: (path: string) => void;
}

const MODE_OPTIONS: ReadonlyArray<{
  mode: CoachCopilotMode;
  icon: React.ReactNode;
}> = [
  { mode: 'weekly_plan_draft', icon: <Calendar className="h-3.5 w-3.5" /> },
  { mode: 'report_comment_draft', icon: <FileText className="h-3.5 w-3.5" /> },
  { mode: 'risk_intervention', icon: <AlertTriangle className="h-3.5 w-3.5" /> },
  { mode: 'general_coaching', icon: <Sparkles className="h-3.5 w-3.5" /> },
];

const QUICK_TEMPLATE_KEYS: Record<CoachCopilotMode, readonly string[]> = {
  weekly_plan_draft: [
    'template_weekly_balanced',
    'template_weekly_exam_remediation',
  ],
  report_comment_draft: [
    'template_report_constructive',
    'template_report_momentum',
  ],
  risk_intervention: ['template_risk_focus_drop', 'template_risk_parent_note'],
  general_coaching: ['template_general_pacing', 'template_general_anxiety'],
};

export const CoachCopilotWorkspace: React.FC<CoachCopilotWorkspaceProps> = ({
  coachId,
  portfolioItems,
  selectedStudentId,
  onSelectStudentId,
  activeMode,
  onSelectMode,
  sessions,
  activeSessionId,
  onSelectSession,
  messages,
  latestProposalByMsgId,
  latestRagByMsgId,
  isLoadingMessages,
  isSending,
  onSendPrompt,
  onNavigate,
}) => {
  const { t, formatDate } = useI18nStore();
  const [promptInput, setPromptInput] = useState('');
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);

  const selectedStudentItem =
    portfolioItems.find((it) => it.link.studentId === selectedStudentId) ??
    null;
  const activeOrgId = selectedStudentItem?.link.orgId ?? null;

  const studentSelectOptions = [
    { value: '', label: t('coachAiCopilot.generalNoStudentOption') },
    ...portfolioItems.map((item) => ({
      value: item.link.studentId,
      label: `${item.studentName}${item.studentGradeId ? ` (${item.studentGradeId})` : ''}`,
    })),
  ];

  const requiresStudent =
    activeMode !== 'general_coaching' && !selectedStudentId;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = promptInput.trim();
    if (!trimmed || isSending || requiresStudent) return;
    await onSendPrompt(trimmed);
    setPromptInput('');
  };

  return (
    <div className="space-y-4">
      <Card padding="md" className="space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-5">
            <Select
              label={t('coachAiCopilot.studentContextLabel')}
              value={selectedStudentId}
              onChange={(e) => onSelectStudentId(e.target.value)}
              options={studentSelectOptions}
            />
          </div>

          <div className="lg:col-span-5 space-y-1.5">
            <p className="text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)]">
              {t('coachAiCopilot.modeSelectorLabel')}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {MODE_OPTIONS.map((item) => {
                const isActive = activeMode === item.mode;
                return (
                  <button
                    key={item.mode}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => onSelectMode(item.mode)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-md)] text-[length:var(--text-xs)] font-medium border transition-colors ${
                      isActive
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {item.icon}
                    <span>{t(`coachAiCopilot.mode_${item.mode}`)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-2 flex items-center justify-end gap-2">
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<History className="h-3.5 w-3.5" />}
              onClick={() => setHistoryDrawerOpen(true)}
            >
              {t('coachAiCopilot.historyBtn')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<MessageSquarePlus className="h-3.5 w-3.5" />}
              onClick={() => onSelectSession(null)}
            >
              {t('coachAiCopilot.newSessionBtn')}
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
            {t('coachAiCopilot.quickTemplatesLabel')}:
          </span>
          {QUICK_TEMPLATE_KEYS[activeMode].map((tplKey) => {
            const textVal = t(`coachAiCopilot.${tplKey}`);
            return (
              <button
                key={tplKey}
                type="button"
                onClick={() => setPromptInput(textVal)}
                className="text-left text-[length:var(--text-xs)] px-2.5 py-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)] transition-colors"
              >
                {textVal}
              </button>
            );
          })}
        </div>
      </Card>

      <Card padding="lg" className="space-y-4">
        {isLoadingMessages ? (
          <SkeletonLoader variant="list" count={3} />
        ) : messages.length === 0 ? (
          <div className="rounded-[var(--radius-lg)] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-6 text-center space-y-2">
            <Bot className="h-8 w-8 text-[var(--accent-primary)] mx-auto" />
            <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
              {t('coachAiCopilot.welcomeTitle')}
            </h3>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] max-w-xl mx-auto leading-relaxed">
              {t('coachAiCopilot.welcomeDescription')}
            </p>
          </div>
        ) : (
          <div className="space-y-4 max-h-[540px] overflow-y-auto pr-1">
            {messages.map((msg) => {
              const isCoach = msg.senderRole === 'user';
              const proposal =
                latestProposalByMsgId[msg.id] ??
                extractCopilotProposalFromMessage(msg);
              const ragList = latestRagByMsgId[msg.id] ?? [];

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col gap-2 ${
                    isCoach ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-3xl rounded-[var(--radius-lg)] border px-4 py-3 space-y-2 ${
                      isCoach
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)]'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-[length:var(--text-xs)] text-[var(--text-muted)]">
                      {isCoach ? (
                        <User className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                      ) : (
                        <Bot className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                      )}
                      <span className="font-semibold">
                        {isCoach
                          ? t('coachAiCopilot.senderCoach')
                          : t('coachAiCopilot.senderCopilot')}
                      </span>
                    </div>

                    <p className="text-[length:var(--text-sm)] whitespace-pre-wrap leading-relaxed">
                      {msg.content}
                    </p>

                    {ragList.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {ragList.map((r) => (
                          <Badge key={r.chunkId} tone="info" size="sm">
                            RAG: {r.sourceCollection}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>

                  {!isCoach && proposal && (
                    <div className="w-full max-w-3xl">
                      <CopilotDraftProposalCard
                        proposal={proposal}
                        coachId={coachId}
                        studentId={selectedStudentId || null}
                        orgId={activeOrgId}
                        onNavigate={onNavigate}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-3 pt-3 border-t border-[var(--border-subtle)]"
        >
          {requiresStudent && (
            <div className="rounded-[var(--radius-md)] border border-[var(--status-warning)] bg-[var(--status-warning-soft)] px-3 py-2 text-[length:var(--text-xs)] text-[var(--text-primary)]">
              {t('coachAiCopilot.selectStudentRequiredNotice')}
            </div>
          )}

          <Textarea
            label={t('coachAiCopilot.promptInputLabel')}
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            placeholder={t('coachAiCopilot.promptInputPlaceholder')}
            rows={3}
            disabled={isSending}
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            {selectedStudentId ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  onNavigate(
                    `/koc/ogrenciler/${selectedStudentId}/ai-sohbetleri`
                  )
                }
              >
                {t('coachAiCopilot.openStudentAiAuditLink')}
              </Button>
            ) : (
              <span />
            )}

            <Button
              type="submit"
              variant="primary"
              leftIcon={<Send className="h-4 w-4" />}
              loading={isSending}
              disabled={isSending || !promptInput.trim() || requiresStudent}
            >
              {t('coachAiCopilot.generateProposalCta')}
            </Button>
          </div>
        </form>
      </Card>

      <Drawer
        open={historyDrawerOpen}
        onClose={() => setHistoryDrawerOpen(false)}
        title={t('coachAiCopilot.historyDrawerTitle')}
        widthClassName="max-w-md"
      >
        <div className="space-y-2">
          {sessions.length === 0 ? (
            <p className="text-[length:var(--text-sm)] text-[var(--text-muted)] py-4">
              {t('coachAiCopilot.noSessionsYet')}
            </p>
          ) : (
            sessions.map((session) => {
              const active = session.id === activeSessionId;
              return (
                <button
                  key={session.id}
                  type="button"
                  onClick={() => {
                    onSelectSession(session.id);
                    if (session.targetStudentId) {
                      onSelectStudentId(session.targetStudentId);
                    }
                    setHistoryDrawerOpen(false);
                  }}
                  className={`w-full text-left rounded-[var(--radius-md)] border p-3 transition-colors space-y-1 ${
                    active
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-muted)]'
                  }`}
                >
                  <p className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] truncate">
                    {session.title || t('coachAiCopilot.untitledSession')}
                  </p>
                  <div className="flex items-center justify-between text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    <span>
                      {session.messageCount} {t('studentAi.messageCountUnit')}
                    </span>
                    <span>
                      {session.updatedAt?.toDate
                        ? formatDate(session.updatedAt.toDate())
                        : ''}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </Drawer>
    </div>
  );
};
