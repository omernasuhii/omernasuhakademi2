// FILE: src/components/courses/InstructorCoursesManagerView.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Eye,
  GraduationCap,
  Pencil,
  Plus,
  Trash2,
  Users,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  DataStateBoundary,
  DataTable,
  toast,
  type ColumnDef,
} from '@/components/ui';
import {
  onlineCoursesService,
  type CourseStatusValue,
} from '@/lib/services/online-courses.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { CONTEXT_TYPES, type ContextType } from '@/lib/types/constants';
import type {
  CourseDoc,
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
} from '@/lib/types/domains/academic';
import { CourseEditorDrawer } from './CourseEditorDrawer';
import { CourseParticipantsModal } from './CourseParticipantsModal';

export interface InstructorCoursesManagerViewProps {
  instructorId: string;
  orgId?: string | null;
  contextType?: ContextType;
  levels: readonly CurriculumLevelDoc[];
  subjects: readonly CurriculumSubjectDoc[];
}

export function InstructorCoursesManagerView({
  instructorId,
  orgId = null,
  contextType = CONTEXT_TYPES.INDEPENDENT,
  levels,
  subjects,
}: InstructorCoursesManagerViewProps) {
  const { t, formatCurrency, formatNumber } = useI18nStore();

  const [courses, setCourses] = useState<CourseDoc[]>([]);
  const [enrollmentCounts, setEnrollmentCounts] = useState<Record<string, number>>(
    {}
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<CourseDoc | null>(null);
  const [participantsCourse, setParticipantsCourse] = useState<CourseDoc | null>(
    null
  );
  const [deleteTarget, setDeleteTarget] = useState<CourseDoc | null>(null);
  const [isMutating, setIsMutating] = useState(false);

  const loadCourses = useCallback(async () => {
    if (!instructorId) return;
    setLoading(true);
    setError(null);
    try {
      const page = await onlineCoursesService.listInstructorCoursesPaginated(
        instructorId,
        30
      );
      setCourses(page.items);
      const counts = await Promise.all(
        page.items.map((c) => onlineCoursesService.getCourseEnrollmentCount(c.id))
      );
      const map: Record<string, number> = {};
      page.items.forEach((c, idx) => {
        map[c.id] = counts[idx] ?? 0;
      });
      setEnrollmentCounts(map);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [instructorId]);

  useEffect(() => {
    void loadCourses();
  }, [loadCourses]);

  const subjectMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of subjects) map.set(s.id, s.name);
    return map;
  }, [subjects]);

  const handleToggleStatus = async (course: CourseDoc) => {
    const nextStatus: CourseStatusValue =
      course.status === 'published' ? 'draft' : 'published';
    setIsMutating(true);
    try {
      await onlineCoursesService.changeCourseStatus(course.id, nextStatus);
      toast.success(t('onlineCourses.statusUpdatedToast'));
      await loadCourses();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsMutating(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsMutating(true);
    try {
      await onlineCoursesService.softDeleteOnlineCourse(deleteTarget.id);
      toast.success(t('onlineCourses.courseDeletedToast'));
      setDeleteTarget(null);
      await loadCourses();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsMutating(false);
    }
  };

  const totalPublished = courses.filter((c) => c.status === 'published').length;
  const totalStudents = Object.values(enrollmentCounts).reduce((a, b) => a + b, 0);

  const columns: ColumnDef<CourseDoc>[] = [
    {
      key: 'title',
      label: t('onlineCourses.colCourseTitle'),
      render: (row) => (
        <div className="min-w-[180px]">
          <div className="font-semibold text-[var(--text-primary)]">{row.title}</div>
          <div className="text-xs text-[var(--text-muted)]">
            {row.subjectId ? subjectMap.get(row.subjectId) ?? row.subjectId : '-'}{' '}
            · {row.courseType}
          </div>
        </div>
      ),
    },
    {
      key: 'lessons',
      label: t('onlineCourses.colLessonsDuration'),
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs tabular-nums text-[var(--text-secondary)]">
          {formatNumber(row.totalLessons)} {t('onlineCourses.lessonUnit')} ·{' '}
          {formatNumber(row.totalDurationMinutes)} {t('onlineCourses.minuteUnit')}
        </span>
      ),
    },
    {
      key: 'price',
      label: t('onlineCourses.colPrice'),
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
          {row.price > 0 ? formatCurrency(row.price) : t('onlineCourses.freeLabel')}
        </span>
      ),
    },
    {
      key: 'participants',
      label: t('onlineCourses.colParticipants'),
      align: 'right',
      render: (row) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setParticipantsCourse(row)}
        >
          <Users className="h-3.5 w-3.5 mr-1" />
          <span className="tabular-nums">
            {formatNumber(enrollmentCounts[row.id] ?? 0)}
          </span>
        </Button>
      ),
    },
    {
      key: 'status',
      label: t('onlineCourses.colStatus'),
      render: (row) => (
        <Badge
          tone={
            row.status === 'published'
              ? 'success'
              : row.status === 'archived'
                ? 'neutral'
                : 'warning'
          }
        >
          {row.status}
        </Badge>
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <div className="flex items-center justify-end gap-1.5">
          <Button
            variant="outline"
            size="sm"
            disabled={isMutating}
            onClick={() => void handleToggleStatus(row)}
            title={
              row.status === 'published'
                ? t('onlineCourses.unpublishCta')
                : t('onlineCourses.publishCta')
            }
          >
            <Eye className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setEditingCourse(row);
              setEditorOpen(true);
            }}
            title={t('common.edit')}
          >
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={() => setDeleteTarget(row)}
            title={t('common.delete')}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <GraduationCap className="h-4 w-4 text-[var(--accent-primary)]" />
            <span>{t('onlineCourses.studioTitle')}</span>
          </h3>
          <p className="text-xs text-[var(--text-muted)]">
            {t('onlineCourses.studioSubtitle')}
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            setEditingCourse(null);
            setEditorOpen(true);
          }}
        >
          <Plus className="h-4 w-4 mr-1" />
          {t('onlineCourses.newCourseCta')}
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <div className="text-xs text-[var(--text-muted)]">
            {t('onlineCourses.kpiTotalCourses')}
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[var(--text-primary)]">
            {formatNumber(courses.length)}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--text-muted)]">
            {t('onlineCourses.kpiPublishedCourses')}
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[var(--status-success)]">
            {formatNumber(totalPublished)}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--text-muted)]">
            {t('onlineCourses.kpiTotalEnrollments')}
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[var(--accent-primary)]">
            {formatNumber(totalStudents)}
          </div>
        </Card>
      </div>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={courses.length === 0}
        emptyTitle={t('onlineCourses.emptyStudioTitle')}
        emptyDescription={t('onlineCourses.emptyStudioDesc')}
        onRetry={() => void loadCourses()}
      >
        <DataTable
          data={courses}
          columns={columns}
          getRowKey={(row) => row.id}
        />
      </DataStateBoundary>

      <CourseEditorDrawer
        open={editorOpen}
        onClose={() => {
          setEditorOpen(false);
          setEditingCourse(null);
        }}
        instructorId={instructorId}
        orgId={orgId}
        contextType={contextType}
        course={editingCourse}
        levels={levels}
        subjects={subjects}
        onSaved={loadCourses}
      />

      <CourseParticipantsModal
        open={Boolean(participantsCourse)}
        onClose={() => setParticipantsCourse(null)}
        course={participantsCourse}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!isMutating) setDeleteTarget(null);
        }}
        onConfirm={() => void handleConfirmDelete()}
        title={t('onlineCourses.confirmDeleteTitle')}
        description={t('onlineCourses.confirmDeleteDesc', {
          title: deleteTarget?.title ?? '',
        })}
        tone="danger"
        isSubmitting={isMutating}
      />
    </div>
  );
}
