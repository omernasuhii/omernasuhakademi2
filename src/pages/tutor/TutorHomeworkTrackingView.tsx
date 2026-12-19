// FILE: src/pages/tutor/TutorHomeworkTrackingView.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Plus,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  Input,
  Select,
  Textarea,
  toast,
} from '@/components/ui';
import {
  formatIsoDateKey,
  getMondayOfWeek,
  getWeekDateKeys,
  shiftWeekMonday,
} from '@/lib/services/daily-program.service';
import {
  privateTutorService,
  type TutorHomeworkWeekBundle,
} from '@/lib/services/private-tutor.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { LINK_ACCESS_STATUSES } from '@/lib/types/constants';
import type { StudentProviderLinkDoc } from '@/lib/types/domains/identity';

export function TutorHomeworkTrackingView() {
  const { t, formatNumber } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const tutorUid = firebaseUser?.uid ?? profile?.uid ?? '';

  const [links, setLinks] = useState<StudentProviderLinkDoc[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [weekMonday, setWeekMonday] = useState(() =>
    getMondayOfWeek(new Date())
  );
  const [bundle, setBundle] = useState<TutorHomeworkWeekBundle | null>(null);
  const [loadingLinks, setLoadingLinks] = useState(true);
  const [loadingWeek, setLoadingWeek] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const [taskDate, setTaskDate] = useState(() => formatIsoDateKey(new Date()));
  const [taskType, setTaskType] = useState('soru_cozumu');
  const [subjectId, setSubjectId] = useState('');
  const [topicId, setTopicId] = useState('');
  const [resourceId, setResourceId] = useState('');
  const [targetCount, setTargetCount] = useState(30);
  const [tutorNote, setTutorNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const weekKeys = useMemo(() => getWeekDateKeys(weekMonday), [weekMonday]);

  const loadLinks = useCallback(async () => {
    if (!tutorUid) {
      setLoadingLinks(false);
      return;
    }
    setLoadingLinks(true);
    setError(null);
    try {
      const page = await privateTutorService.listTutorLinks(tutorUid, 'all', 40);
      const active = page.items.filter(
        (l) =>
          l.accessStatus === LINK_ACCESS_STATUSES.ACTIVE ||
          l.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD
      );
      setLinks(active);
      setSelectedStudentId((prev) => prev || active[0]?.studentId || '');
    } catch (err) {
      setError(err);
    } finally {
      setLoadingLinks(false);
    }
  }, [tutorUid]);

  useEffect(() => {
    void loadLinks();
  }, [loadLinks]);

  const loadWeek = useCallback(async () => {
    if (!tutorUid || !selectedStudentId) {
      setBundle(null);
      return;
    }
    setLoadingWeek(true);
    setError(null);
    try {
      const data = await privateTutorService.listTutorHomeworkWeek(
        tutorUid,
        selectedStudentId,
        weekKeys
      );
      setBundle(data);
    } catch (err) {
      setError(err);
    } finally {
      setLoadingWeek(false);
    }
  }, [tutorUid, selectedStudentId, weekKeys]);

  useEffect(() => {
    void loadWeek();
  }, [loadWeek]);

  const subjectMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of bundle?.subjects ?? []) map.set(s.id, s.name);
    return map;
  }, [bundle]);

  const filteredTopics = useMemo(
    () =>
      (bundle?.topics ?? []).filter(
        (tp) => !subjectId || tp.subjectId === subjectId
      ),
    [bundle, subjectId]
  );

  const handleAddHomework = async () => {
    if (!bundle?.activeLink || !selectedStudentId) {
      toast.error(t('privateTutor.selectActiveStudentError'));
      return;
    }
    setIsSubmitting(true);
    try {
      await privateTutorService.addTutorHomeworkTask({
        tutorUid,
        studentId: selectedStudentId,
        link: bundle.activeLink,
        dateKey: taskDate,
        taskType,
        subjectId: subjectId || null,
        topicId: topicId || null,
        resourceId: resourceId || null,
        targetCount,
        tutorNote,
      });
      toast.success(t('privateTutor.homeworkAddedToast'));
      setTutorNote('');
      await loadWeek();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
          <CheckSquare className="h-5 w-5 text-[var(--accent-primary)]" />
          <span>{t('privateTutor.homeworkTitle')}</span>
        </h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          {t('privateTutor.homeworkSubtitle')}
        </p>
      </header>

      <DataStateBoundary
        loading={loadingLinks}
        error={error}
        isEmpty={links.length === 0}
        emptyTitle={t('privateTutor.emptyStudentsTitle')}
        emptyDescription={t('privateTutor.emptyStudentsDesc')}
        onRetry={() => void loadLinks()}
      >
        <Card className="p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="min-w-[240px]">
            <Select
              label={t('privateTutor.selectStudentLabel')}
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
              options={links.map((l) => ({
                value: l.studentId,
                label: l.studentSnapshot?.fullName || l.studentId,
              }))}
            />
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                setWeekMonday((prev) => shiftWeekMonday(prev, -1))
              }
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)] px-2">
              {weekKeys[0]} — {weekKeys[6]}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setWeekMonday((prev) => shiftWeekMonday(prev, 1))}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </Card>

        <DataStateBoundary
          loading={loadingWeek}
          error={error}
          isEmpty={!bundle}
          onRetry={() => void loadWeek()}
        >
          {bundle && (
            <div className="space-y-6">
              <Card className="p-5 space-y-4">
                <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                  <Plus className="h-4 w-4 text-[var(--accent-primary)]" />
                  <span>{t('privateTutor.addHomeworkHeading')}</span>
                </h2>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Input
                    label={t('privateTutor.homeworkDateLabel')}
                    type="date"
                    value={taskDate}
                    onChange={(e) => setTaskDate(e.target.value)}
                  />
                  <Select
                    label={t('privateTutor.homeworkTypeLabel')}
                    value={taskType}
                    onChange={(e) => setTaskType(e.target.value)}
                    options={[
                      { value: 'soru_cozumu', label: t('privateTutor.taskTypeQuestion') },
                      { value: 'konu_tekrari', label: t('privateTutor.taskTypeReview') },
                      { value: 'video_izleme', label: t('privateTutor.taskTypeVideo') },
                      { value: 'brans_denemesi', label: t('privateTutor.taskTypeExam') },
                    ]}
                  />
                  <Select
                    label={t('privateTutor.subjectLabel')}
                    value={subjectId}
                    onChange={(e) => {
                      setSubjectId(e.target.value);
                      setTopicId('');
                    }}
                    options={[
                      { value: '', label: t('privateTutor.selectSubjectOption') },
                      ...bundle.subjects.map((s) => ({
                        value: s.id,
                        label: s.name,
                      })),
                    ]}
                  />
                  <Select
                    label={t('privateTutor.topicLabel')}
                    value={topicId}
                    onChange={(e) => setTopicId(e.target.value)}
                    options={[
                      { value: '', label: t('privateTutor.selectTopicOption') },
                      ...filteredTopics.map((tp) => ({
                        value: tp.id,
                        label: tp.name,
                      })),
                    ]}
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Select
                    label={t('privateTutor.bookOptionalLabel')}
                    value={resourceId}
                    onChange={(e) => setResourceId(e.target.value)}
                    options={[
                      { value: '', label: t('privateTutor.noBookOption') },
                      ...bundle.studentBooks.map((b) => ({
                        value: b.book.resourceId,
                        label: b.title || b.book.resourceId,
                      })),
                    ]}
                  />
                  <Input
                    label={t('privateTutor.targetCountLabel')}
                    type="number"
                    min={1}
                    value={targetCount}
                    onChange={(e) => setTargetCount(Number(e.target.value))}
                  />
                  <Textarea
                    label={t('privateTutor.tutorDayNoteLabel')}
                    rows={1}
                    value={tutorNote}
                    onChange={(e) => setTutorNote(e.target.value)}
                  />
                </div>

                <div className="flex justify-end">
                  <Button
                    variant="primary"
                    size="sm"
                    isSubmitting={isSubmitting}
                    onClick={() => void handleAddHomework()}
                  >
                    <Plus className="h-4 w-4 mr-1" />
                    {t('privateTutor.assignHomeworkCta')}
                  </Button>
                </div>
              </Card>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {weekKeys.map((dk) => {
                  const prog = bundle.programsByDate[dk];
                  const tasks = prog?.tasks ?? [];
                  return (
                    <Card key={dk} className="p-4 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-bold tabular-nums text-[var(--text-primary)]">
                          {dk}
                        </span>
                        <Badge tone="neutral">
                          {formatNumber(tasks.length)} {t('privateTutor.taskShort')}
                        </Badge>
                      </div>

                      {tasks.length === 0 ? (
                        <p className="text-xs text-[var(--text-muted)]">
                          {t('privateTutor.emptyDayTasksMsg')}
                        </p>
                      ) : (
                        <ul className="space-y-1.5">
                          {tasks.map((task) => {
                            const isMine = task.assignedById === tutorUid;
                            return (
                              <li
                                key={task.id}
                                className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-medium text-[var(--text-primary)] truncate">
                                    {task.subjectId
                                      ? subjectMap.get(task.subjectId) ??
                                        task.subjectId
                                      : task.type}
                                  </span>
                                  <Badge tone={isMine ? 'accent' : 'neutral'}>
                                    {isMine
                                      ? t('privateTutor.myTaskBadge')
                                      : task.assignedByRole}
                                  </Badge>
                                </div>
                                <div className="mt-1 flex items-center justify-between text-[var(--text-muted)] tabular-nums">
                                  <span>
                                    {formatNumber(task.completedCount)} /{' '}
                                    {formatNumber(task.targetCount)}
                                  </span>
                                  {task.isDone && (
                                    <CheckCircle2 className="h-3.5 w-3.5 text-[var(--status-success)]" />
                                  )}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </Card>
                  );
                })}
              </div>

              {bundle.studentBooks.length > 0 && (
                <Card className="p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-[var(--accent-primary)]" />
                    <span>{t('privateTutor.studentBooksReadOnlyTitle')}</span>
                  </h3>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {bundle.studentBooks.map((item) => (
                      <div
                        key={item.book.id}
                        className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
                      >
                        <div className="font-semibold text-[var(--text-primary)] truncate">
                          {item.title || item.book.resourceId}
                        </div>
                        <div className="mt-1 font-mono text-[var(--text-muted)] tabular-nums">
                          %{formatNumber(item.completionPercentage)} ·{' '}
                          {formatNumber(item.solvedQuestions)} /{' '}
                          {formatNumber(item.totalQuestions)}
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>
              )}
            </div>
          )}
        </DataStateBoundary>
      </DataStateBoundary>
    </div>
  );
}
