// FILE: src/pages/coach/student/CoachStudentAiChatsPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  AlertTriangle,
  Archive,
  Bot,
  MessageSquare,
  Sparkles,
} from 'lucide-react';
import { CoachStudentContextBar } from '@/components/coaching';
import {
  Badge,
  Button,
  DataStateBoundary,
  LockedState,
  Tabs,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  coachAiService,
  summarizeStudentAiFriction,
} from '@/lib/services/coach-ai.service';
import {
  coachPortfolioService,
  type CoachStudent360Bundle,
} from '@/lib/services/coach-portfolio.service';
import {
  studentAiVaultService,
  type StudentCurriculumOptions,
  type VaultReviewStatus,
} from '@/lib/services/student-ai-vault.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  AiChatDoc,
  QuestionVaultDoc,
} from '@/lib/types/domains/ai-crm-media';
import { StudentAiSessionsAuditTab } from './ai/StudentAiSessionsAuditTab';
import { StudentQuestionVaultAuditTab } from './ai/StudentQuestionVaultAuditTab';

export function CoachStudentAiChatsPage({
  params,
  onNavigate,
}: PageComponentProps) {
  const { firebaseUser, claims } = useAuthStore();
  const { t } = useI18nStore();

  const coachId = firebaseUser?.uid ?? null;
  const studentId = params.studentId ?? '';

  const [bundle, setBundle] = useState<CoachStudent360Bundle | null>(null);
  const [curriculum, setCurriculum] = useState<StudentCurriculumOptions>({
    subjects: [],
    topics: [],
    subjectNameMap: {},
    topicNameMap: {},
  });

  const [sessions, setSessions] = useState<AiChatDoc[]>([]);
  const [sessionsCursor, setSessionsCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [sessionsHasMore, setSessionsHasMore] = useState(false);
  const [isLoadingMoreSessions, setIsLoadingMoreSessions] = useState(false);

  const [vaultItems, setVaultItems] = useState<QuestionVaultDoc[]>([]);
  const [vaultCursor, setVaultCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [vaultHasMore, setVaultHasMore] = useState(false);
  const [isLoadingMoreVault, setIsLoadingMoreVault] = useState(false);

  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState('all');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<
    VaultReviewStatus | 'all'
  >('all');
  const [activeTab, setActiveTab] = useState<'sessions' | 'vault'>('sessions');

  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadVaultFirstPage = useCallback(
    async (
      targetStudentId: string,
      subjectFilter: string,
      statusFilter: VaultReviewStatus | 'all'
    ): Promise<void> => {
      const page = await coachAiService.listStudentVaultForCoachPaginated(
        targetStudentId,
        {
          subjectId: subjectFilter,
          reviewStatus: statusFilter,
          cursor: null,
          limit: 20,
        }
      );
      setVaultItems(page.items);
      setVaultCursor(page.lastCursor);
      setVaultHasMore(page.hasMore);
    },
    []
  );

  const loadAll = useCallback(async (): Promise<void> => {
    if (!coachId || !studentId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const accessBundle = await coachPortfolioService.getCoachStudent360Summary(
        coachId,
        studentId,
        claims.isSuperAdmin
      );
      setBundle(accessBundle);

      if (!accessBundle.access.allowed) {
        setIsLoading(false);
        return;
      }

      const [curriculumOpts, sessionsPage, vaultPage] = await Promise.all([
        studentAiVaultService.listActiveSubjectsAndTopics(),
        coachAiService.listStudentAiSessionsForCoachPaginated(
          studentId,
          null,
          20
        ),
        coachAiService.listStudentVaultForCoachPaginated(studentId, {
          subjectId: selectedSubjectFilter,
          reviewStatus: selectedStatusFilter,
          cursor: null,
          limit: 20,
        }),
      ]);

      setCurriculum(curriculumOpts);
      setSessions(sessionsPage.items);
      setSessionsCursor(sessionsPage.lastCursor);
      setSessionsHasMore(sessionsPage.hasMore);

      setVaultItems(vaultPage.items);
      setVaultCursor(vaultPage.lastCursor);
      setVaultHasMore(vaultPage.hasMore);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : t('coachStudentAiAudit.pageLoadError')
      );
    } finally {
      setIsLoading(false);
    }
  }, [
    coachId,
    studentId,
    claims.isSuperAdmin,
    selectedSubjectFilter,
    selectedStatusFilter,
    t,
  ]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleLoadMoreSessions = async (): Promise<void> => {
    if (!studentId || !sessionsHasMore || isLoadingMoreSessions) return;
    setIsLoadingMoreSessions(true);
    try {
      const next = await coachAiService.listStudentAiSessionsForCoachPaginated(
        studentId,
        sessionsCursor,
        20
      );
      setSessions((prev) => [...prev, ...next.items]);
      setSessionsCursor(next.lastCursor);
      setSessionsHasMore(next.hasMore);
    } finally {
      setIsLoadingMoreSessions(false);
    }
  };

  const handleLoadMoreVault = async (): Promise<void> => {
    if (!studentId || !vaultHasMore || isLoadingMoreVault) return;
    setIsLoadingMoreVault(true);
    try {
      const next = await coachAiService.listStudentVaultForCoachPaginated(
        studentId,
        {
          subjectId: selectedSubjectFilter,
          reviewStatus: selectedStatusFilter,
          cursor: vaultCursor,
          limit: 20,
        }
      );
      setVaultItems((prev) => [...prev, ...next.items]);
      setVaultCursor(next.lastCursor);
      setVaultHasMore(next.hasMore);
    } finally {
      setIsLoadingMoreVault(false);
    }
  };

  const handleSubjectFilterChange = (nextSubj: string): void => {
    setSelectedSubjectFilter(nextSubj);
    if (studentId) {
      void loadVaultFirstPage(studentId, nextSubj, selectedStatusFilter);
    }
  };

  const handleStatusFilterChange = (
    nextStatus: VaultReviewStatus | 'all'
  ): void => {
    setSelectedStatusFilter(nextStatus);
    if (studentId) {
      void loadVaultFirstPage(studentId, selectedSubjectFilter, nextStatus);
    }
  };

  const studentFullName = bundle?.student
    ? [bundle.student.firstName, bundle.student.lastName]
        .filter(Boolean)
        .join(' ') || bundle.student.username
    : bundle?.access.primaryLink?.studentSnapshot?.fullName ?? 'Öğrenci';

  const frictionSummary = useMemo(
    () =>
      summarizeStudentAiFriction(
        sessions,
        vaultItems,
        curriculum.subjectNameMap,
        curriculum.topicNameMap
      ),
    [sessions, vaultItems, curriculum.subjectNameMap, curriculum.topicNameMap]
  );

  return (
    <div className="max-w-[var(--container-max)] mx-auto space-y-[var(--space-5)]">
      <DataStateBoundary
        loading={isLoading}
        error={errorMessage}
        isEmpty={!bundle}
        onRetry={() => void loadAll()}
      >
        {bundle && !bundle.access.allowed ? (
          <LockedState
            decision={{
              allowed: false,
              reason: 'role_denied',
            }}
            title={t('coachStudent360.accessDeniedTitle')}
            actionLabel={t('coachStudent360.backToPortfolio')}
            onAction={() => onNavigate('/koc/ogrencilerim')}
          />
        ) : bundle ? (
          <div className="space-y-[var(--space-5)]">
            <CoachStudentContextBar
              studentId={studentId}
              studentName={studentFullName}
              studentAvatarUrl={bundle.student?.avatarUrl ?? null}
              studentSubtitle={[
                bundle.student?.city,
                bundle.student?.studentProfile?.branchCode,
                bundle.student?.studentProfile?.targetUniversity,
              ]
                .filter(Boolean)
                .join(' · ')}
              link={bundle.access.primaryLink}
              currentRoutePattern="/koc/ogrenciler/:studentId/ai-sohbetleri"
              onNavigate={onNavigate}
            />

            {/* Header Bar + Quick Jump to Coach ON Assistant Copilot */}
            <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Sparkles
                    className="h-4 w-4 text-[var(--accent-primary)]"
                    aria-hidden="true"
                  />
                  <h2 className="text-[length:var(--text-lg)] font-bold text-[var(--text-primary)]">
                    {t('coachStudentAiAudit.pageTitle')}
                  </h2>
                  <Badge tone="info">
                    {t('coachStudentAiAudit.readOnlyBadge')}
                  </Badge>
                </div>
                <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                  {t('coachStudentAiAudit.pageSubtitle')}
                </p>
              </div>

              <Button
                variant="primary"
                size="sm"
                onClick={() =>
                  onNavigate(
                    `/koc/on-asistan?studentId=${encodeURIComponent(studentId)}`
                  )
                }
              >
                <Bot className="h-4 w-4 mr-1.5" aria-hidden="true" />
                {t('coachStudentAiAudit.openCopilotWithStudentBtn')}
              </Button>
            </div>

            {/* 3 KPI Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    {t('coachStudentAiAudit.kpiSessionsLabel')}
                  </p>
                  <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
                    {frictionSummary.totalAiSessions}
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {frictionSummary.totalAiMessages}{' '}
                    {t('coachStudentAiAudit.messagesSuffix')}
                  </p>
                </div>
                <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                  <MessageSquare className="h-5 w-5" aria-hidden="true" />
                </div>
              </div>

              <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    {t('coachStudentAiAudit.kpiVaultLabel')}
                  </p>
                  <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
                    {frictionSummary.needsReviewCount} /{' '}
                    {frictionSummary.totalVaultItems}
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {t('coachStudentAiAudit.kpiVaultSub')}
                  </p>
                </div>
                <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-warning-soft)] text-[var(--status-warning)] flex items-center justify-center shrink-0">
                  <Archive className="h-5 w-5" aria-hidden="true" />
                </div>
              </div>

              <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    {t('coachStudentAiAudit.kpiTopStruggleLabel')}
                  </p>
                  <p className="text-[length:var(--text-base)] font-bold text-[var(--text-primary)] truncate">
                    {frictionSummary.topStruggleLabel}
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {t('coachStudentAiAudit.kpiTopStruggleSub')}
                  </p>
                </div>
                <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-danger-soft)] text-[var(--status-danger)] flex items-center justify-center shrink-0">
                  <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                </div>
              </div>
            </div>

            {/* Audit Tabs */}
            <Tabs
              activeKey={activeTab}
              onChange={(v: 'sessions' | 'vault') => setActiveTab(v)}
              ariaLabel={t('coachStudentAiAudit.pageTitle')}
              items={[
                {
                  key: 'sessions',
                  label: `${t('coachStudentAiAudit.tabSessionsLabel')} (${sessions.length})`,
                },
                {
                  key: 'vault',
                  label: `${t('coachStudentAiAudit.tabVaultLabel')} (${vaultItems.length})`,
                },
              ]}
            />

            {activeTab === 'sessions' ? (
              <StudentAiSessionsAuditTab
                studentId={studentId}
                studentName={studentFullName}
                sessions={sessions}
                hasMore={sessionsHasMore}
                isLoadingMore={isLoadingMoreSessions}
                onLoadMore={() => void handleLoadMoreSessions()}
              />
            ) : (
              <StudentQuestionVaultAuditTab
                studentId={studentId}
                coachId={coachId ?? ''}
                orgId={bundle.access.primaryLink?.orgId ?? null}
                vaultItems={vaultItems}
                subjects={curriculum.subjects}
                topics={curriculum.topics}
                subjectNameMap={curriculum.subjectNameMap}
                topicNameMap={curriculum.topicNameMap}
                selectedSubjectFilter={selectedSubjectFilter}
                selectedStatusFilter={selectedStatusFilter}
                onSubjectFilterChange={handleSubjectFilterChange}
                onStatusFilterChange={handleStatusFilterChange}
                hasMore={vaultHasMore}
                isLoadingMore={isLoadingMoreVault}
                onLoadMore={() => void handleLoadMoreVault()}
              />
            )}
          </div>
        ) : null}
      </DataStateBoundary>
    </div>
  );
}

export default CoachStudentAiChatsPage;
