// FILE: src/pages/student/StudentAiAssistantPage.tsx
import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  ArrowUpRight,
  Bot,
  Camera,
  GraduationCap,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  LockedState,
  SkeletonLoader,
  Tabs,
  type TabItem,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import type { StudentAssistantMode } from '@/lib/services/functions-client.service';
import {
  studentAiVaultService,
  type StudentAiQuotaSnapshot,
  type StudentCurriculumOptions,
} from '@/lib/services/student-ai-vault.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  PhotoQuestionSolverTab,
  type SolverPrefillContext,
} from './ai/PhotoQuestionSolverTab';
import { QuestionVaultTab } from './ai/QuestionVaultTab';
import {
  StudentAiChatTab,
  type ChatPrefillRequest,
} from './ai/StudentAiChatTab';

type StudentAiTabKey = 'chat' | 'photo_solver' | 'vault';

const EMPTY_CURRICULUM: StudentCurriculumOptions = {
  subjects: [],
  topics: [],
  subjectNameMap: {},
  topicNameMap: {},
};

export function StudentAiAssistantPage({ onNavigate }: PageComponentProps) {
  const { t } = useI18nStore();
  const { firebaseUser, profile: userProfile } = useAuthStore();
  const studentId = firebaseUser?.uid ?? '';

  const [activeTab, setActiveTab] = useState<StudentAiTabKey>('chat');
  const [assistantMode, setAssistantMode] =
    useState<StudentAssistantMode>('socratic_tutor');
  const [quota, setQuota] = useState<StudentAiQuotaSnapshot | null>(null);
  const [curriculum, setCurriculum] =
    useState<StudentCurriculumOptions>(EMPTY_CURRICULUM);
  const [vaultStats, setVaultStats] = useState({ total: 0, needsReview: 0 });
  const [vaultRefreshSignal, setVaultRefreshSignal] = useState(0);

  const [isLoadingHeader, setIsLoadingHeader] = useState(true);
  const [headerError, setHeaderError] = useState<unknown>(null);

  const [chatPrefill, setChatPrefill] = useState<ChatPrefillRequest | null>(
    null
  );
  const [solverPrefill, setSolverPrefill] =
    useState<SolverPrefillContext | null>(null);

  const loadSummary = useCallback(async () => {
    if (!studentId) {
      setIsLoadingHeader(false);
      return;
    }
    setIsLoadingHeader(true);
    setHeaderError(null);
    try {
      const [quotaSnap, currOpts, vaultPage] = await Promise.all([
        studentAiVaultService.getStudentAiQuotaSnapshot(studentId),
        studentAiVaultService.listActiveSubjectsAndTopics(),
        studentAiVaultService.listQuestionVaultPaginated(studentId, {
          limit: 50,
        }),
      ]);
      setQuota(quotaSnap);
      setCurriculum(currOpts);
      setVaultStats({
        total: vaultPage.items.length,
        needsReview: vaultPage.items.filter(
          (item) => item.status === 'needs_review'
        ).length,
      });
    } catch (err) {
      setHeaderError(err);
    } finally {
      setIsLoadingHeader(false);
    }
  }, [studentId]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const refreshQuotaOnly = useCallback(async () => {
    if (!studentId) return;
    try {
      const nextQuota =
        await studentAiVaultService.getStudentAiQuotaSnapshot(studentId);
      setQuota(nextQuota);
    } catch {
      // Sessiz kota yenileme başarısız olursa mevcut değer korunur
    }
  }, [studentId]);

  if (!studentId) {
    return (
      <LockedState
        decision={{ allowed: false, reason: 'unauthenticated' }}
        onAction={() => onNavigate('/giris')}
      />
    );
  }

  const tabs: readonly TabItem<StudentAiTabKey>[] = [
    {
      key: 'chat',
      label: t('studentAi.tabChat'),
      icon: <Bot className="h-4 w-4" />,
    },
    {
      key: 'photo_solver',
      label: t('studentAi.tabPhotoSolver'),
      icon: <Camera className="h-4 w-4" />,
    },
    {
      key: 'vault',
      label: t('studentAi.tabVault'),
      icon: <Archive className="h-4 w-4" />,
      badgeCount: vaultStats.needsReview,
    },
  ];

  const gradeLabel =
    userProfile?.studentProfile?.gradeId ||
    t('studentAi.defaultGradeFallback');
  const branchLabel = userProfile?.studentProfile?.branchCode || '';

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
              {t('studentAi.pageTitle')}
            </h1>
            <Badge tone="accent" icon={<Sparkles className="h-3.5 w-3.5" />}>
              ON Asistan
            </Badge>
          </div>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] max-w-3xl">
            {t('studentAi.pageSubtitle')}
          </p>
        </div>

        <Button
          variant="secondary"
          leftIcon={<RefreshCw className="h-4 w-4" />}
          loading={isLoadingHeader}
          onClick={() => void loadSummary()}
        >
          {t('common.refresh')}
        </Button>
      </header>

      {isLoadingHeader && !quota ? (
        <SkeletonLoader variant="card" count={3} />
      ) : headerError ? (
        <ErrorState error={headerError} onRetry={() => void loadSummary()} />
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card padding="sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                {t('studentAi.kpiQuotaTitle')}
              </span>
              <Button
                size="sm"
                variant="ghost"
                rightIcon={<ArrowUpRight className="h-3.5 w-3.5" />}
                onClick={() => onNavigate('/ogrenci/abonelikler')}
              >
                {t('studentAi.kpiSubscriptionsLink')}
              </Button>
            </div>
            <p className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)] mt-1">
              {quota?.aiQuestionUsed ?? 0} / {quota?.aiQuestionQuota ?? 0}
            </p>
            <progress
              value={quota?.usagePercent ?? 0}
              max={100}
              className="w-full h-2 rounded-full overflow-hidden accent-[var(--accent-primary)] mt-2"
            />
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-1">
              {quota?.isExhausted
                ? t('studentAi.kpiQuotaEmpty')
                : `${quota?.remaining ?? 0} ${t('studentAi.kpiQuotaRemainingUnit')}`}
            </p>
            {quota && quota.pools.length > 0 && (
              <div className="mt-2.5 pt-2 border-t border-[var(--border-subtle)] space-y-1">
                <p className="text-[11px] font-semibold text-[var(--text-muted)]">
                  {t('aiQuotaPools.priorityHeading')}
                </p>
                {quota.pools.map((pool) => (
                  <div
                    key={`${pool.priorityOrder}_${pool.poolType}`}
                    className="flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span
                      className={
                        pool.isActivePriority
                          ? 'font-semibold text-[var(--text-primary)] truncate'
                          : 'text-[var(--text-secondary)] truncate'
                      }
                    >
                      {pool.priorityOrder}. {t(pool.labelKey)}
                    </span>
                    <span className="font-mono text-[var(--text-muted)] shrink-0">
                      [{pool.used}/{pool.quota}]
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between">
              <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                {t('studentAi.kpiVaultTitle')}
              </span>
              <Archive className="h-4 w-4 text-[var(--accent-primary)]" />
            </div>
            <p className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)] mt-1">
              {vaultStats.total}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-2">
              {vaultStats.needsReview} {t('studentAi.kpiNeedsReviewUnit')}
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between">
              <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-muted)]">
                {t('studentAi.kpiModeContextTitle')}
              </span>
              <GraduationCap className="h-4 w-4 text-[var(--status-info)]" />
            </div>
            <p className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] mt-1.5">
              {t(`studentAi.mode_${assistantMode}`)}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] mt-1.5">
              {gradeLabel}
              {branchLabel ? ` · ${branchLabel}` : ''}
            </p>
          </Card>
        </section>
      )}

      <Tabs
        items={tabs}
        activeKey={activeTab}
        onChange={setActiveTab}
        ariaLabel={t('studentAi.pageTitle')}
      />

      {activeTab === 'chat' && (
        <StudentAiChatTab
          studentId={studentId}
          quota={quota}
          curriculum={curriculum}
          assistantMode={assistantMode}
          onAssistantModeChange={setAssistantMode}
          prefillRequest={chatPrefill}
          onQuotaChanged={() => void refreshQuotaOnly()}
          onNavigate={onNavigate}
        />
      )}

      {activeTab === 'photo_solver' && (
        <PhotoQuestionSolverTab
          studentId={studentId}
          quota={quota}
          curriculum={curriculum}
          prefillContext={solverPrefill}
          onSolved={() => {
            void refreshQuotaOnly();
            setVaultRefreshSignal((prev) => prev + 1);
          }}
          onContinueInChat={(payload) => {
            setChatPrefill({
              id: Date.now(),
              message: payload.message,
              subjectId: payload.subjectId,
              topicId: payload.topicId,
            });
            setActiveTab('chat');
          }}
          onNavigate={onNavigate}
        />
      )}

      {activeTab === 'vault' && (
        <QuestionVaultTab
          studentId={studentId}
          curriculum={curriculum}
          refreshSignal={vaultRefreshSignal}
          onVaultStatsChange={setVaultStats}
          onTransferToPhotoSolver={(payload) => {
            setSolverPrefill({
              id: Date.now(),
              subjectId: payload.subjectId,
              topicId: payload.topicId,
              studentNote: payload.studentNote,
            });
            setActiveTab('photo_solver');
          }}
        />
      )}
    </div>
  );
}

export default StudentAiAssistantPage;
