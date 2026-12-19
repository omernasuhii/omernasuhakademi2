// FILE: src/pages/tutor/TutorQuestionVaultView.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { HelpCircle, Send } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  Drawer,
  Select,
  Textarea,
  toast,
} from '@/components/ui';
import { privateTutorService } from '@/lib/services/private-tutor.service';
import { parseVaultSolution } from '@/lib/services/student-ai-vault.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { QuestionVaultDoc } from '@/lib/types/domains/ai-crm-media';
import type { StudentProviderLinkDoc } from '@/lib/types/domains/identity';

export function TutorQuestionVaultView() {
  const { t, formatDateTime } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const tutorUid = firebaseUser?.uid ?? profile?.uid ?? '';

  const [questions, setQuestions] = useState<QuestionVaultDoc[]>([]);
  const [links, setLinks] = useState<StudentProviderLinkDoc[]>([]);
  const [studentFilter, setStudentFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('needs_review');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [selectedQuestion, setSelectedQuestion] =
    useState<QuestionVaultDoc | null>(null);
  const [tutorNotes, setTutorNotes] = useState('');
  const [nextStatus, setNextStatus] = useState<
    'tutor_answered' | 'practiced' | 'mastered'
  >('tutor_answered');
  const [isSaving, setIsSaving] = useState(false);

  const loadData = useCallback(async () => {
    if (!tutorUid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [qPage, linksPage] = await Promise.all([
        privateTutorService.listTutorQuestionVaultPaginated(tutorUid, {
          studentId: studentFilter,
          status: statusFilter,
          limit: 30,
        }),
        privateTutorService.listTutorLinks(tutorUid, 'all', 40),
      ]);
      setQuestions(qPage.items);
      setLinks(linksPage.items);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [tutorUid, studentFilter, statusFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const studentNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of links) {
      map.set(l.studentId, l.studentSnapshot?.fullName || l.studentId);
    }
    return map;
  }, [links]);

  const handleOpenQuestion = (q: QuestionVaultDoc) => {
    setSelectedQuestion(q);
    setTutorNotes(q.tutorNotes ?? '');
    setNextStatus('tutor_answered');
  };

  const handleSaveAnswer = async () => {
    if (!selectedQuestion || !tutorUid) return;
    setIsSaving(true);
    try {
      await privateTutorService.saveTutorQuestionAnswer({
        question: selectedQuestion,
        tutorUid,
        tutorNotes,
        nextStatus,
      });
      toast.success(t('privateTutor.questionAnsweredToast'));
      setSelectedQuestion(null);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsSaving(false);
    }
  };

  const parsedSolution = selectedQuestion
    ? parseVaultSolution(selectedQuestion.aiSolutionText)
    : null;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
          <HelpCircle className="h-5 w-5 text-[var(--accent-primary)]" />
          <span>{t('privateTutor.questionVaultTitle')}</span>
        </h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          {t('privateTutor.questionVaultSubtitle')}
        </p>
      </header>

      <Card className="p-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t('privateTutor.filterStudentLabel')}
          value={studentFilter}
          onChange={(e) => setStudentFilter(e.target.value)}
          options={[
            { value: 'all', label: t('common.all') },
            ...links.map((l) => ({
              value: l.studentId,
              label: l.studentSnapshot?.fullName || l.studentId,
            })),
          ]}
        />
        <Select
          label={t('privateTutor.filterStatusLabel')}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          options={[
            { value: 'needs_review', label: t('privateTutor.statusNeedsReview') },
            { value: 'tutor_answered', label: t('privateTutor.statusTutorAnswered') },
            { value: 'practiced', label: t('privateTutor.statusPracticed') },
            { value: 'mastered', label: t('privateTutor.statusMastered') },
            { value: 'all', label: t('common.all') },
          ]}
        />
      </Card>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={questions.length === 0}
        emptyTitle={t('privateTutor.emptyQuestionsTitle')}
        emptyDescription={t('privateTutor.emptyQuestionsDesc')}
        onRetry={() => void loadData()}
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {questions.map((q) => {
            const parsed = parseVaultSolution(q.aiSolutionText);
            return (
              <Card key={q.id} className="p-4 flex flex-col justify-between gap-3">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--text-primary)]">
                      {studentNameMap.get(q.studentId) ?? q.studentId}
                    </span>
                    <Badge
                      tone={
                        q.status === 'needs_review'
                          ? 'warning'
                          : q.status === 'tutor_answered'
                            ? 'success'
                            : 'info'
                      }
                    >
                      {q.status}
                    </Badge>
                  </div>

                  {q.questionImageUrl && (
                    <img
                      src={q.questionImageUrl}
                      alt={t('privateTutor.questionImageAlt')}
                      className="h-40 w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] object-cover"
                    />
                  )}

                  <p className="text-xs text-[var(--text-secondary)] line-clamp-3">
                    {q.questionText || parsed.summary || t('privateTutor.photoQuestionLabel')}
                  </p>
                  <div className="text-xs text-[var(--text-muted)]">
                    {q.createdAt ? formatDateTime(q.createdAt) : ''}
                  </div>
                </div>

                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => handleOpenQuestion(q)}
                >
                  {q.tutorNotes
                    ? t('privateTutor.editAnswerCta')
                    : t('privateTutor.answerQuestionCta')}
                </Button>
              </Card>
            );
          })}
        </div>
      </DataStateBoundary>

      <Drawer
        open={Boolean(selectedQuestion)}
        onClose={() => setSelectedQuestion(null)}
        title={t('privateTutor.questionDrawerTitle')}
        description={
          selectedQuestion
            ? studentNameMap.get(selectedQuestion.studentId) ??
              selectedQuestion.studentId
            : ''
        }
        widthClassName="max-w-2xl"
      >
        {selectedQuestion && parsedSolution && (
          <div className="space-y-4">
            {selectedQuestion.questionImageUrl && (
              <img
                src={selectedQuestion.questionImageUrl}
                alt={t('privateTutor.questionImageAlt')}
                className="max-h-72 w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] object-contain bg-[var(--bg-surface)]"
              />
            )}

            {selectedQuestion.questionText && (
              <Card className="p-3.5 text-sm text-[var(--text-primary)]">
                {selectedQuestion.questionText}
              </Card>
            )}

            {parsedSolution.stepByStepSolution && (
              <Card className="p-3.5 space-y-1">
                <div className="text-xs font-semibold text-[var(--accent-primary)]">
                  {t('privateTutor.aiAttemptSummaryLabel')}
                </div>
                <p className="text-xs whitespace-pre-wrap text-[var(--text-secondary)]">
                  {parsedSolution.stepByStepSolution}
                </p>
              </Card>
            )}

            <Select
              label={t('privateTutor.nextQuestionStatusLabel')}
              value={nextStatus}
              onChange={(e) =>
                setNextStatus(
                  e.target.value as 'tutor_answered' | 'practiced' | 'mastered'
                )
              }
              options={[
                {
                  value: 'tutor_answered',
                  label: t('privateTutor.statusTutorAnswered'),
                },
                { value: 'practiced', label: t('privateTutor.statusPracticed') },
                { value: 'mastered', label: t('privateTutor.statusMastered') },
              ]}
            />

            <Textarea
              label={t('privateTutor.tutorSolutionNotesLabel')}
              rows={5}
              value={tutorNotes}
              onChange={(e) => setTutorNotes(e.target.value)}
              placeholder={t('privateTutor.tutorSolutionNotesPlaceholder')}
            />

            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSelectedQuestion(null)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                isSubmitting={isSaving}
                onClick={() => void handleSaveAnswer()}
              >
                <Send className="h-4 w-4 mr-1.5" />
                {t('privateTutor.sendAnswerCta')}
              </Button>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
}
