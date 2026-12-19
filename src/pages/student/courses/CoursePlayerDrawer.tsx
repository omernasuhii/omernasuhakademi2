// FILE: src/pages/student/courses/CoursePlayerDrawer.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  ExternalLink,
  FileText,
  Lock,
  Radio,
  Video,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  Drawer,
  toast,
} from '@/components/ui';
import { callUpdateCourseLessonProgress } from '@/lib/services/functions-client.service';
import { onlineCoursesService } from '@/lib/services/online-courses.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  CourseDoc,
  CourseEnrollmentDoc,
  CourseLessonDoc,
} from '@/lib/types/domains/academic';
import {
  formatLessonDuration,
  toEmbeddableVideoInfo,
  validateSafeCourseUrl,
} from '@/lib/utils/course-media';

export interface CoursePlayerDrawerProps {
  open: boolean;
  onClose: () => void;
  course: CourseDoc | null;
  studentId: string;
  onProgressUpdated: () => Promise<void> | void;
}

export function CoursePlayerDrawer({
  open,
  onClose,
  course,
  studentId,
  onProgressUpdated,
}: CoursePlayerDrawerProps) {
  const { t, formatNumber } = useI18nStore();

  const [lessons, setLessons] = useState<CourseLessonDoc[]>([]);
  const [enrollment, setEnrollment] = useState<CourseEnrollmentDoc | null>(null);
  const [activeLessonId, setActiveLessonId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const isLockedEnrollment = Boolean(
    enrollment && enrollment.status && enrollment.status !== 'active'
  );

  const loadPlayerData = useCallback(async () => {
    if (!course || !studentId) return;
    setLoading(true);
    setError(null);
    try {
      const enrollDoc = await onlineCoursesService.getCourseEnrollment(
        course.id,
        studentId
      );
      setEnrollment(enrollDoc);

      if (!enrollDoc || (enrollDoc.status && enrollDoc.status !== 'active')) {
        setLessons([]);
        setActiveLessonId(null);
        return;
      }

      const courseRes = await onlineCoursesService.getCourseWithLessons(
        course.id,
        {
          previewOnly: false,
        }
      );
      setLessons(courseRes.lessons);
      const preferredId =
        enrollDoc?.lastLessonId &&
        courseRes.lessons.some((l) => l.id === enrollDoc.lastLessonId)
          ? enrollDoc.lastLessonId
          : courseRes.lessons[0]?.id ?? null;
      setActiveLessonId((prev) =>
        prev && courseRes.lessons.some((l) => l.id === prev) ? prev : preferredId
      );
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [course, studentId]);

  useEffect(() => {
    if (open && course) {
      void loadPlayerData();
    } else {
      setLessons([]);
      setEnrollment(null);
      setActiveLessonId(null);
    }
  }, [open, course, loadPlayerData]);

  const activeLesson = useMemo(
    () => lessons.find((l) => l.id === activeLessonId) ?? lessons[0] ?? null,
    [lessons, activeLessonId]
  );

  const completedSet = useMemo(
    () => new Set(enrollment?.completedLessonIds ?? []),
    [enrollment]
  );

  const handleToggleCompleted = async (lesson: CourseLessonDoc) => {
    if (!course || isLockedEnrollment) return;
    const nextCompleted = !completedSet.has(lesson.id);
    setTogglingId(lesson.id);
    try {
      const res = await callUpdateCourseLessonProgress({
        courseId: course.id,
        lessonId: lesson.id,
        completed: nextCompleted,
      });
      setEnrollment((prev) =>
        prev
          ? {
              ...prev,
              completedLessonIds: res.completedLessonIds,
              progressPercent: res.progressPercent,
              lastLessonId: lesson.id,
            }
          : prev
      );
      if (res.isCompleted) {
        toast.success(t('onlineCourses.courseCompletedToast'));
      } else {
        toast.success(t('onlineCourses.progressUpdatedToast'));
      }
      await onProgressUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setTogglingId(null);
    }
  };

  const videoInfo = activeLesson
    ? toEmbeddableVideoInfo(activeLesson.videoUrl)
    : null;
  const safeLiveCheck = activeLesson
    ? validateSafeCourseUrl(activeLesson.liveMeetingUrl, { allowEmpty: true })
    : null;
  const progressPct = enrollment?.progressPercent ?? 0;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={course?.title ?? ''}
      description={
        isLockedEnrollment
          ? t('onlineCourses.pendingApprovalBadge')
          : t('onlineCourses.playerProgressSummary', {
              pct: formatNumber(progressPct),
            })
      }
      widthClassName="max-w-4xl"
    >
      {isLockedEnrollment ? (
        <Card className="p-8 text-center space-y-3">
          <Lock className="mx-auto h-10 w-10 text-[var(--status-warning)]" />
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            {t('onlineCourses.playerLockedPendingTitle')}
          </h3>
          <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
            {t('onlineCourses.playerLockedPendingDesc')}
          </p>
        </Card>
      ) : (
        <DataStateBoundary
          loading={loading}
          error={error}
          isEmpty={lessons.length === 0}
          emptyTitle={t('onlineCourses.emptyLessonsMsg')}
          emptyDescription={t('onlineCourses.emptyLessonsDesc')}
          onRetry={() => void loadPlayerData()}
        >
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-4 py-2.5">
            <div className="flex items-center gap-3 flex-1 min-w-[200px]">
              <progress
                value={progressPct}
                max={100}
                className="h-2 flex-1 overflow-hidden rounded-full accent-[var(--accent-primary)]"
              />
              <span className="font-mono text-xs font-bold tabular-nums text-[var(--text-primary)]">
                %{formatNumber(progressPct)}
              </span>
            </div>
            {progressPct >= 100 && (
              <Badge tone="success">
                <CheckCircle2 className="h-3.5 w-3.5 mr-1 inline" />
                {t('onlineCourses.completedBadge')}
              </Badge>
            )}
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <div className="lg:col-span-2 space-y-4">
              {activeLesson && (
                <>
                  {videoInfo?.embedUrl ? (
                    videoInfo.kind === 'direct_video' ? (
                      <video
                        controls
                        src={videoInfo.embedUrl}
                        className="w-full aspect-video rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-black"
                      />
                    ) : (
                      <div className="aspect-video w-full overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-black">
                        <iframe
                          src={videoInfo.embedUrl}
                          title={activeLesson.title}
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                          className="h-full w-full border-0"
                        />
                      </div>
                    )
                  ) : (
                    <Card className="p-6 text-center text-xs text-[var(--text-muted)]">
                      <Video className="mx-auto mb-2 h-6 w-6 text-[var(--accent-primary)]" />
                      {activeLesson.liveMeetingUrl
                        ? t('onlineCourses.liveOnlyLessonNotice')
                        : t('onlineCourses.noVideoUrlNotice')}
                    </Card>
                  )}

                  <Card className="p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-semibold text-[var(--text-primary)]">
                        {activeLesson.sortOrder}. {activeLesson.title}
                      </h3>
                      <Button
                        variant={
                          completedSet.has(activeLesson.id)
                            ? 'secondary'
                            : 'primary'
                        }
                        size="sm"
                        isSubmitting={togglingId === activeLesson.id}
                        onClick={() => void handleToggleCompleted(activeLesson)}
                      >
                        {completedSet.has(activeLesson.id) ? (
                          <>
                            <CheckCircle2 className="h-4 w-4 mr-1.5" />
                            {t('onlineCourses.completedLessonBtn')}
                          </>
                        ) : (
                          <>
                            <Circle className="h-4 w-4 mr-1.5" />
                            {t('onlineCourses.markLessonDoneBtn')}
                          </>
                        )}
                      </Button>
                    </div>

                    {activeLesson.description && (
                      <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap">
                        {activeLesson.description}
                      </p>
                    )}

                    {safeLiveCheck?.valid && safeLiveCheck.normalizedUrl && (
                      <a
                        href={safeLiveCheck.normalizedUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--accent-primary)] bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90"
                      >
                        <Radio className="h-4 w-4" />
                        <span>{t('onlineCourses.joinLiveLessonCta')}</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}

                    {activeLesson.attachments.length > 0 && (
                      <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-3">
                        <div className="text-xs font-semibold text-[var(--text-secondary)]">
                          {t('onlineCourses.attachmentsTitle')}
                        </div>
                        <ul className="space-y-1">
                          {activeLesson.attachments.map((att) => {
                            const safeAtt = validateSafeCourseUrl(att.fileUrl, {
                              allowEmpty: false,
                            });
                            if (!safeAtt.valid || !safeAtt.normalizedUrl) {
                              return null;
                            }
                            return (
                              <li key={att.id}>
                                <a
                                  href={safeAtt.normalizedUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 text-xs text-[var(--accent-primary)] hover:underline"
                                >
                                  <FileText className="h-3.5 w-3.5" />
                                  <span>{att.title}</span>
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}
                  </Card>
                </>
              )}
            </div>

            <Card className="p-3.5 space-y-2 max-h-[65dvh] overflow-y-auto">
              <div className="text-xs font-semibold text-[var(--text-secondary)] px-1">
                {t('onlineCourses.fullCurriculumHeading')} ({lessons.length})
              </div>
              <ul className="space-y-1.5">
                {lessons.map((lesson) => {
                  const isActive = activeLesson?.id === lesson.id;
                  const isDone = completedSet.has(lesson.id);
                  return (
                    <li key={lesson.id}>
                      <button
                        type="button"
                        onClick={() => setActiveLessonId(lesson.id)}
                        className={`w-full text-left rounded-[var(--radius-sm)] border px-3 py-2 transition-colors ${
                          isActive
                            ? 'border-[var(--accent-primary)] bg-[var(--bg-surface-elevated)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-medium text-[var(--text-primary)]">
                            {lesson.sortOrder}. {lesson.title}
                          </span>
                          {isDone ? (
                            <CheckCircle2 className="h-4 w-4 text-[var(--status-success)] shrink-0" />
                          ) : (
                            <Circle className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
                          )}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                          {formatLessonDuration(lesson.durationSeconds)}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </div>
        </div>
        </DataStateBoundary>
      )}
    </Drawer>
  );
}
