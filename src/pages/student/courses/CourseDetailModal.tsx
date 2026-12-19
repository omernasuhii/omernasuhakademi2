// FILE: src/pages/student/courses/CourseDetailModal.tsx
import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Clock,
  Info,
  Lock,
  PlayCircle,
  Users,
} from 'lucide-react';
import {
  Badge,
  Button,
  DataStateBoundary,
  Modal,
  toast,
} from '@/components/ui';
import { PaymentCheckoutModal } from '@/components/payments/PaymentCheckoutModal';
import { callEnrollInOnlineCourse } from '@/lib/services/functions-client.service';
import { onlineCoursesService } from '@/lib/services/online-courses.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  CourseDoc,
  CourseEnrollmentDoc,
  CourseLessonDoc,
} from '@/lib/types/domains/academic';
import { formatLessonDuration } from '@/lib/utils/course-media';

export interface CourseDetailModalProps {
  open: boolean;
  onClose: () => void;
  course: CourseDoc | null;
  enrollment: CourseEnrollmentDoc | null;
  subjectName?: string;
  levelName?: string;
  instructorName?: string;
  onEnrolled: (course: CourseDoc) => Promise<void> | void;
  onOpenPlayer: (course: CourseDoc) => void;
}

export function CourseDetailModal({
  open,
  onClose,
  course,
  enrollment,
  subjectName,
  levelName,
  instructorName,
  onEnrolled,
  onOpenPlayer,
}: CourseDetailModalProps) {
  const { t, formatCurrency, formatNumber } = useI18nStore();

  const [previewLessons, setPreviewLessons] = useState<CourseLessonDoc[]>([]);
  const [participantCount, setParticipantCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [isEnrolling, setIsEnrolling] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  const enrollmentStatus = enrollment
    ? enrollment.status ?? 'active'
    : null;
  const isActiveEnrollment = enrollmentStatus === 'active';
  const isPendingApproval = enrollmentStatus === 'pending_instructor_approval';
  const isRejectedEnrollment = enrollmentStatus === 'rejected';
  const isThirdPartyOrgCourse = Boolean(course?.orgId);

  const loadDetails = useCallback(async () => {
    if (!course) return;
    setLoading(true);
    setError(null);
    try {
      const [res, count] = await Promise.all([
        onlineCoursesService.getCourseWithLessons(course.id, {
          previewOnly: !isActiveEnrollment,
        }),
        onlineCoursesService.getCourseEnrollmentCount(course.id),
      ]);
      setPreviewLessons(res.lessons);
      setParticipantCount(count);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [course, isActiveEnrollment]);

  useEffect(() => {
    if (open && course) {
      void loadDetails();
    } else {
      setPreviewLessons([]);
    }
  }, [open, course, loadDetails]);

  const handleEnroll = async () => {
    if (!course) return;
    setIsEnrolling(true);
    try {
      const result = await callEnrollInOnlineCourse({
        courseId: course.id,
      });

      if (result.status === 'pending_instructor_approval') {
        toast.success(t('onlineCourses.pendingApprovalSubmittedToast'));
        await onEnrolled(course);
        onClose();
        return;
      }

      toast.success(t('onlineCourses.enrolledSuccessToast'));
      await onEnrolled(course);
      onClose();
      onOpenPlayer(course);
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('common.error');
      if (msg.includes('PAYMENT_REQUIRED_USE_CHECKOUT')) {
        setCheckoutOpen(true);
      } else {
        toast.error(msg);
      }
    } finally {
      setIsEnrolling(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={course?.title ?? ''}
      description={
        instructorName
          ? `${instructorName} · ${subjectName ?? ''}`
          : subjectName
      }
      size="lg"
    >
      {course && (
        <div className="space-y-5">
          {course.thumbnailUrl && (
            <img
              src={course.thumbnailUrl}
              alt={course.title}
              className="h-48 w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] object-cover"
            />
          )}

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge tone="info">{course.courseType}</Badge>
            {levelName && <Badge tone="neutral">{levelName}</Badge>}
            {isPendingApproval && (
              <Badge tone="warning">
                {t('onlineCourses.pendingApprovalBadge')}
              </Badge>
            )}
            {isRejectedEnrollment && (
              <Badge tone="danger">
                {t('onlineCourses.rejectedBadge')}
              </Badge>
            )}
            <span className="inline-flex items-center gap-1 text-[var(--text-muted)] tabular-nums">
              <BookOpen className="h-3.5 w-3.5" />
              {formatNumber(course.totalLessons)} {t('onlineCourses.lessonUnit')}
            </span>
            <span className="inline-flex items-center gap-1 text-[var(--text-muted)] tabular-nums">
              <Clock className="h-3.5 w-3.5" />
              {formatNumber(course.totalDurationMinutes)}{' '}
              {t('onlineCourses.minuteUnit')}
            </span>
            <span className="inline-flex items-center gap-1 text-[var(--text-muted)] tabular-nums">
              <Users className="h-3.5 w-3.5" />
              {formatNumber(participantCount)}{' '}
              {t('onlineCourses.participantUnit')}
            </span>
          </div>

          {course.description && (
            <p className="text-sm text-[var(--text-secondary)] whitespace-pre-wrap">
              {course.description}
            </p>
          )}

          {isPendingApproval && (
            <div className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--status-warning)] bg-[var(--status-warning-soft)] p-3 text-xs text-[var(--text-primary)]">
              <Clock className="h-4 w-4 shrink-0 text-[var(--status-warning)] mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  {t('onlineCourses.pendingApprovalBadge')}
                </p>
                <p className="text-[var(--text-secondary)]">
                  {t('onlineCourses.pendingApprovalBanner')}
                </p>
              </div>
            </div>
          )}

          {isRejectedEnrollment && (
            <div className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--status-danger)] bg-[var(--status-danger-soft)] p-3 text-xs text-[var(--text-primary)]">
              <AlertCircle className="h-4 w-4 shrink-0 text-[var(--status-danger)] mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  {t('onlineCourses.rejectedBadge')}
                </p>
                <p className="text-[var(--text-secondary)]">
                  {enrollment?.approvalNote || t('onlineCourses.rejectedBanner')}
                </p>
              </div>
            </div>
          )}

          {!isActiveEnrollment && course.price > 0 && (
            <div className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3 text-xs text-[var(--text-secondary)]">
              <Info className="h-4 w-4 shrink-0 text-[var(--accent-primary)] mt-0.5" />
              <p>
                {isThirdPartyOrgCourse
                  ? t('onlineCourses.thirdPartyDirectPaymentInfo')
                  : t('onlineCourses.paidCoursePaymentInfo')}
              </p>
            </div>
          )}

          <div className="space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              {isActiveEnrollment
                ? t('onlineCourses.fullCurriculumHeading')
                : t('onlineCourses.previewLessonsHeading')}
            </h4>

            <DataStateBoundary
              loading={loading}
              error={error}
              isEmpty={previewLessons.length === 0}
              emptyTitle={
                isActiveEnrollment
                  ? t('onlineCourses.emptyLessonsMsg')
                  : t('onlineCourses.noFreePreviewTitle')
              }
              emptyDescription={
                isActiveEnrollment
                  ? t('onlineCourses.emptyLessonsMsg')
                  : t('onlineCourses.noFreePreviewDesc')
              }
              onRetry={() => void loadDetails()}
            >
              <ul className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {previewLessons.map((lesson) => (
                  <li
                    key={lesson.id}
                    className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <PlayCircle className="h-4 w-4 text-[var(--accent-primary)] shrink-0" />
                      <span className="truncate font-medium text-[var(--text-primary)]">
                        {lesson.sortOrder}. {lesson.title}
                      </span>
                      {lesson.isFreePreview && (
                        <Badge tone="success">
                          {t('onlineCourses.freePreviewBadge')}
                        </Badge>
                      )}
                    </div>
                    <span className="font-mono text-[var(--text-muted)] tabular-nums shrink-0">
                      {formatLessonDuration(lesson.durationSeconds)}
                    </span>
                  </li>
                ))}
              </ul>
            </DataStateBoundary>

            {!isActiveEnrollment &&
              course.totalLessons > previewLessons.length && (
                <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                  <Lock className="h-3.5 w-3.5" />
                  <span>
                    {t('onlineCourses.lockedLessonsNotice', {
                      count: formatNumber(
                        course.totalLessons - previewLessons.length
                      ),
                    })}
                  </span>
                </div>
              )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
            <div className="font-mono text-lg font-bold tabular-nums text-[var(--text-primary)]">
              {course.price > 0
                ? formatCurrency(course.price)
                : t('onlineCourses.freeLabel')}
            </div>

            {isActiveEnrollment ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  onClose();
                  onOpenPlayer(course);
                }}
              >
                <PlayCircle className="h-4 w-4 mr-1.5" />
                {t('onlineCourses.continueCourseCta')}
              </Button>
            ) : isPendingApproval ? (
              <Button variant="outline" size="sm" disabled>
                <Clock className="h-4 w-4 mr-1.5" />
                {t('onlineCourses.pendingApprovalCta')}
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                isSubmitting={isEnrolling}
                onClick={() => void handleEnroll()}
              >
                {course.price === 0
                  ? t('onlineCourses.enrollFreeCta')
                  : isRejectedEnrollment
                    ? t('onlineCourses.reRequestEnrollCta')
                    : isThirdPartyOrgCourse
                      ? t('onlineCourses.requestInstructorApprovalCta')
                      : t('onlineCourses.enrollPaidCta')}
              </Button>
            )}
          </div>
        </div>
      )}

      {course && (
        <PaymentCheckoutModal
          open={checkoutOpen}
          onClose={() => setCheckoutOpen(false)}
          paymentType="platform_online_course"
          referenceId={course.id}
          title={course.title}
          subtitle={instructorName}
          baseAmount={course.price}
          allowCoupon
          orgId={null}
          onPaymentSuccess={async () => {
            setCheckoutOpen(false);
            await onEnrolled(course);
            onClose();
            onOpenPlayer(course);
          }}
        />
      )}
    </Modal>
  );
}
