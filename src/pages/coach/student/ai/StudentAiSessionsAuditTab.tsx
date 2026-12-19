// FILE: src/pages/coach/student/ai/StudentAiSessionsAuditTab.tsx
import { useCallback, useState } from 'react';
import {
  BookOpen,
  Bot,
  Eye,
  Lock,
  MessageSquare,
  Sparkles,
  User,
} from 'lucide-react';
import {
  Badge,
  Button,
  DataStateBoundary,
  DataTable,
  Drawer,
  type ColumnDef,
} from '@/components/ui';
import { coachAiService } from '@/lib/services/coach-ai.service';
import { extractMessageRagSources } from '@/lib/services/student-ai-vault.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  AiChatDoc,
  AiChatMessageDoc,
} from '@/lib/types/domains/ai-crm-media';
import type { FirestoreTimestamp } from '@/lib/types/primitives';

export interface StudentAiSessionsAuditTabProps {
  studentId: string;
  studentName: string;
  sessions: readonly AiChatDoc[];
  hasMore: boolean;
  isLoadingMore: boolean;
  onLoadMore: () => void;
}

function formatTs(ts: FirestoreTimestamp | null | undefined): string {
  if (!ts) return '—';
  const date =
    typeof (ts as { toDate?: () => Date }).toDate === 'function'
      ? (ts as { toDate: () => Date }).toDate()
      : new Date(String(ts));
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('tr-TR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);
}

export function StudentAiSessionsAuditTab({
  studentName,
  sessions,
  hasMore,
  isLoadingMore,
  onLoadMore,
}: StudentAiSessionsAuditTabProps) {
  const { t } = useI18nStore();

  const [selectedSession, setSelectedSession] = useState<AiChatDoc | null>(
    null
  );
  const [transcriptMessages, setTranscriptMessages] = useState<
    AiChatMessageDoc[]
  >([]);
  const [isTranscriptLoading, setIsTranscriptLoading] = useState(false);
  const [transcriptError, setTranscriptError] = useState<string | null>(null);

  const openTranscript = useCallback(
    async (session: AiChatDoc): Promise<void> => {
      setSelectedSession(session);
      setIsTranscriptLoading(true);
      setTranscriptError(null);
      try {
        const msgs = await coachAiService.listStudentAiMessagesForCoach(
          session.id,
          60
        );
        setTranscriptMessages(msgs);
      } catch (err) {
        setTranscriptError(
          err instanceof Error
            ? err.message
            : t('coachStudentAiAudit.transcriptLoadError')
        );
      } finally {
        setIsTranscriptLoading(false);
      }
    },
    [t]
  );

  const columns: ColumnDef<AiChatDoc>[] = [
    {
      key: 'title',
      label: t('coachStudentAiAudit.colSessionTitle'),
      render: (row) => (
        <div className="space-y-0.5">
          <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] line-clamp-1">
            {row.title || t('coachStudentAiAudit.untitledSession')}
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {row.assistantType === 'student_assistant'
              ? t('coachStudentAiAudit.assistantTypeStudent')
              : row.assistantType}
          </p>
        </div>
      ),
    },
    {
      key: 'messageCount',
      label: t('coachStudentAiAudit.colMessageCount'),
      render: (row) => (
        <Badge tone="neutral">
          {row.messageCount || 0} {t('coachStudentAiAudit.messagesSuffix')}
        </Badge>
      ),
    },
    {
      key: 'lastMessageAt',
      label: t('coachStudentAiAudit.colUpdatedAt'),
      render: (row) => (
        <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
          {formatTs(row.lastMessageAt ?? row.updatedAt)}
        </span>
      ),
    },
    {
      key: 'actions',
      label: t('coachStudentAiAudit.colActions'),
      align: 'right',
      render: (row) => (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void openTranscript(row)}
        >
          <Eye className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
          {t('coachStudentAiAudit.inspectTranscriptBtn')}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-[var(--space-4)]">
      <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Lock
            className="h-4 w-4 text-[var(--accent-primary)] shrink-0"
            aria-hidden="true"
          />
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            {t('coachStudentAiAudit.sessionsReadOnlyNotice')}
          </p>
        </div>
        <Badge tone="info">{t('coachStudentAiAudit.readOnlyBadge')}</Badge>
      </div>

      <DataTable
        columns={columns}
        data={sessions}
        getRowKey={(row) => row.id}
        hasMore={hasMore}
        isLoadingMore={isLoadingMore}
        onLoadMore={onLoadMore}
        emptyTitle={t('coachStudentAiAudit.sessionsEmptyTitle')}
        emptyDescription={t('coachStudentAiAudit.sessionsEmptyDesc')}
      />

      {/* Read-Only Student AI Transcript Drawer */}
      <Drawer
        open={Boolean(selectedSession)}
        onClose={() => {
          setSelectedSession(null);
          setTranscriptMessages([]);
          setTranscriptError(null);
        }}
        widthClassName="max-w-xl"
        title={
          selectedSession?.title ||
          t('coachStudentAiAudit.transcriptDrawerTitle')
        }
        description={`${studentName} • ${t('coachStudentAiAudit.transcriptDrawerSub')}`}
      >
        <div className="space-y-4">
          <div className="rounded-[var(--radius-md)] border border-[var(--status-info)]/30 bg-[var(--status-info-soft)]/30 px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Lock
                className="h-3.5 w-3.5 text-[var(--status-info)] shrink-0"
                aria-hidden="true"
              />
              <span className="text-[length:var(--text-xs)] text-[var(--text-primary)]">
                {t('coachStudentAiAudit.transcriptReadOnlyBanner')}
              </span>
            </div>
            <Badge tone="info">{t('coachStudentAiAudit.readOnlyBadge')}</Badge>
          </div>

          <DataStateBoundary
            loading={isTranscriptLoading}
            error={transcriptError}
            isEmpty={transcriptMessages.length === 0}
            emptyTitle={t('coachStudentAiAudit.transcriptEmptyTitle')}
            emptyDescription={t('coachStudentAiAudit.transcriptEmptyDesc')}
            onRetry={() => {
              if (selectedSession) {
                void openTranscript(selectedSession);
              }
            }}
          >
            <div className="space-y-3">
              {transcriptMessages.map((msg) => {
                const isUser = msg.senderRole === 'user';
                const { ragSources } = extractMessageRagSources(msg);

                return (
                  <div
                    key={msg.id}
                    className={`rounded-[var(--radius-md)] border p-3.5 space-y-2 ${
                      isUser
                        ? 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'
                        : 'border-[var(--accent-primary)]/25 bg-[var(--bg-surface)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {isUser ? (
                          <span className="h-6 w-6 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-secondary)]">
                            <User className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                        ) : (
                          <span className="h-6 w-6 rounded-full bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center">
                            <Bot className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                        )}
                        <span className="text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
                          {isUser
                            ? studentName
                            : t('coachStudentAiAudit.studentAssistantLabel')}
                        </span>
                      </div>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {formatTs(msg.createdAt)}
                      </span>
                    </div>

                    <p className="text-[length:var(--text-sm)] text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                      {msg.content}
                    </p>

                    {!isUser && ragSources.length > 0 && (
                      <div className="pt-1.5 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
                          <BookOpen className="h-3 w-3" aria-hidden="true" />
                          {t('coachStudentAiAudit.ragSourcesLabel')}:
                        </span>
                        {ragSources.map((src) => (
                          <Badge key={src.chunkId} tone="neutral">
                            <Sparkles
                              className="h-2.5 w-2.5 mr-1 inline"
                              aria-hidden="true"
                            />
                            {src.sourceCollection}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </DataStateBoundary>

          <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between text-[length:var(--text-xs)] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
              {transcriptMessages.length}{' '}
              {t('coachStudentAiAudit.messagesSuffix')}
            </span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSelectedSession(null)}
            >
              {t('common.close')}
            </Button>
          </div>
        </div>
      </Drawer>
    </div>
  );
}
