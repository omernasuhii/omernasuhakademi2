// FILE: src/components/courses/CourseParticipantsModal.tsx
import { useCallback, useEffect, useState } from 'react';
import { Check, CheckCircle2, Clock, Users, X } from 'lucide-react';
import {
  Badge,
  Button,
  DataStateBoundary,
  DataTable,
  Modal,
  toast,
  type ColumnDef,
} from '@/components/ui';
import { useUserNamesMap } from '@/lib/hooks/useUserNamesMap';
import { callApproveThirdPartyCourseEnrollment } from '@/lib/services/functions-client.service';
import { onlineCoursesService } from '@/lib/services/online-courses.service';
import { resolveUserLabel } from '@/lib/services/user-directory.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  CourseDoc,
  CourseEnrollmentDoc,
} from '@/lib/types/domains/academic';

export interface CourseParticipantsModalProps {
  open: boolean;
  onClose: () => void;
  course: CourseDoc | null;
}

export function CourseParticipantsModal({
  open,
  onClose,
  course,
}: CourseParticipantsModalProps) {
  const { t, formatDateTime, formatNumber } = useI18nStore();
  const [enrollments, setEnrollments] = useState<CourseEnrollmentDoc[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [processingKey, setProcessingKey] = useState<string | null>(null);

  const studentNamesMap = useUserNamesMap(
    enrollments.map((e) => e.studentId),
    { orgId: course?.orgId ?? null }
  );

  const loadParticipants = useCallback(async () => {
    if (!course) return;
    setLoading(true);
    setError(null);
    try {
      const page = await onlineCoursesService.listCourseEnrollmentsByCoursePaginated(
        course.id,
        50
      );
      setEnrollments(page.items);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [course]);

  useEffect(() => {
    if (open && course) {
      void loadParticipants();
    } else {
      setEnrollments([]);
    }
  }, [open, course, loadParticipants]);

  const handleDecision = async (
    row: CourseEnrollmentDoc,
    decision: 'approve' | 'reject'
  ) => {
    if (!course || processingKey) return;
    const key = `${row.studentId}:${decision}`;
    setProcessingKey(key);
    try {
      await callApproveThirdPartyCourseEnrollment({
        courseId: course.id,
        studentId: row.studentId,
        decision,
      });
      toast.success(
        decision === 'approve'
          ? t('onlineCourses.enrollmentApprovedToast')
          : t('onlineCourses.enrollmentRejectedToast')
      );
      await loadParticipants();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setProcessingKey(null);
    }
  };

  const pendingCount = enrollments.filter(
    (e) => e.status === 'pending_instructor_approval'
  ).length;

  const columns: ColumnDef<CourseEnrollmentDoc>[] = [
    {
      key: 'studentId',
      label: t('onlineCourses.colStudent'),
      render: (row) => (
        <div className="space-y-0.5">
          <span className="text-xs font-medium text-[var(--text-primary)]">
            {resolveUserLabel(row.studentId, studentNamesMap, 'Öğrenci')}
          </span>
          {row.paymentStatus && (
            <div className="text-[11px] text-[var(--text-muted)]">
              {row.paymentStatus === 'direct_to_instructor'
                ? t('onlineCourses.paymentDirectToInstructor')
                : row.paymentStatus === 'paid'
                  ? t('onlineCourses.paymentPlatformPaid')
                  : t('onlineCourses.freeLabel')}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'progressPercent',
      label: t('onlineCourses.colProgress'),
      render: (row) => (
        <div className="flex items-center gap-2 min-w-[140px]">
          <progress
            value={row.progressPercent}
            max={100}
            className="h-2 w-24 overflow-hidden rounded-full accent-[var(--accent-primary)]"
          />
          <span className="font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
            %{formatNumber(row.progressPercent)}
          </span>
        </div>
      ),
    },
    {
      key: 'completedLessonIds',
      label: t('onlineCourses.colCompletedLessons'),
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs tabular-nums text-[var(--text-secondary)]">
          {formatNumber(row.completedLessonIds.length)} /{' '}
          {formatNumber(course?.totalLessons ?? 0)}
        </span>
      ),
    },
    {
      key: 'status',
      label: t('onlineCourses.colStatus'),
      render: (row) => {
        if (row.status === 'pending_instructor_approval') {
          return (
            <Badge tone="warning" size="sm">
              <Clock className="h-3 w-3 mr-1 inline" />
              {t('onlineCourses.pendingApprovalBadge')}
            </Badge>
          );
        }
        if (row.status === 'rejected') {
          return (
            <Badge tone="danger" size="sm">
              {t('onlineCourses.rejectedBadge')}
            </Badge>
          );
        }
        if (row.completedAt) {
          return (
            <Badge tone="success" size="sm">
              <CheckCircle2 className="h-3 w-3 mr-1 inline" />
              {t('onlineCourses.completedBadge')}
            </Badge>
          );
        }
        return (
          <Badge tone="info" size="sm">
            {t('onlineCourses.inProgressBadge')}
          </Badge>
        );
      },
    },
    {
      key: 'enrolledAt',
      label: t('onlineCourses.colEnrolledAt'),
      render: (row) => (
        <span className="text-xs text-[var(--text-muted)]">
          {row.enrolledAt ? formatDateTime(row.enrolledAt) : '-'}
        </span>
      ),
    },
    {
      key: 'actions',
      label: t('onlineCourses.colActions'),
      align: 'right',
      render: (row) =>
        row.status === 'pending_instructor_approval' ? (
          <div className="flex items-center justify-end gap-1.5">
            <Button
              size="sm"
              variant="primary"
              leftIcon={<Check className="h-3.5 w-3.5" />}
              isSubmitting={processingKey === `${row.studentId}:approve`}
              disabled={Boolean(processingKey)}
              onClick={() => void handleDecision(row, 'approve')}
            >
              {t('onlineCourses.approveAccessCta')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              leftIcon={<X className="h-3.5 w-3.5" />}
              isSubmitting={processingKey === `${row.studentId}:reject`}
              disabled={Boolean(processingKey)}
              onClick={() => void handleDecision(row, 'reject')}
            >
              {t('onlineCourses.rejectAccessCta')}
            </Button>
          </div>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">—</span>
        ),
    },
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${t('onlineCourses.participantsTitle')} — ${course?.title ?? ''}`}
      description={t('onlineCourses.participantsSubtitle')}
      size="xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[var(--accent-primary)]" />
            <span>
              {t('onlineCourses.totalParticipantsLabel')}:{' '}
              <strong className="text-[var(--text-primary)] tabular-nums">
                {formatNumber(enrollments.length)}
              </strong>
            </span>
          </div>
          {pendingCount > 0 && (
            <Badge tone="warning" size="sm">
              {t('onlineCourses.pendingApprovalCountBadge', {
                count: formatNumber(pendingCount),
              })}
            </Badge>
          )}
        </div>

        <DataStateBoundary
          loading={loading}
          error={error}
          isEmpty={enrollments.length === 0}
          emptyTitle={t('onlineCourses.emptyParticipantsTitle')}
          emptyDescription={t('onlineCourses.emptyParticipantsDesc')}
          onRetry={() => void loadParticipants()}
        >
          <DataTable
            data={enrollments}
            columns={columns}
            getRowKey={(row) => row.id}
          />
        </DataStateBoundary>
      </div>
    </Modal>
  );
}
