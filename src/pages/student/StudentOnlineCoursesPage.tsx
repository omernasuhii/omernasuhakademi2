// FILE: src/pages/student/StudentOnlineCoursesPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  BookOpen,
  Clock,
  GraduationCap,
  PlayCircle,
  Search,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  Input,
  Select,
  Tabs,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { firestoreService } from '@/lib/services/firestore.service';
import { callGetPublicProviderDisplayBatch } from '@/lib/services/functions-client.service';
import { onlineCoursesService } from '@/lib/services/online-courses.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  COURSE_TYPES,
  type CourseType,
} from '@/lib/types/constants';
import type {
  CourseDoc,
  CourseEnrollmentDoc,
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
} from '@/lib/types/domains/academic';
import { CourseDetailModal } from './courses/CourseDetailModal';
import { CoursePlayerDrawer } from './courses/CoursePlayerDrawer';

type CoursesTabKey = 'catalog' | 'enrolled';

export default function StudentOnlineCoursesPage({ page }: PageComponentProps) {
  const { t, formatCurrency, formatNumber } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const studentUid = firebaseUser?.uid ?? profile?.uid ?? '';

  const [activeTab, setActiveTab] = useState<CoursesTabKey>('catalog');
  const [courses, setCourses] = useState<CourseDoc[]>([]);
  const [enrollments, setEnrollments] = useState<CourseEnrollmentDoc[]>([]);
  const [levels, setLevels] = useState<CurriculumLevelDoc[]>([]);
  const [subjects, setSubjects] = useState<CurriculumSubjectDoc[]>([]);
  const [instructorNames, setInstructorNames] = useState<Record<string, string>>(
    {}
  );

  const [cursor, setCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(
    null
  );
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const [search, setSearch] = useState('');
  const [courseTypeFilter, setCourseTypeFilter] = useState<CourseType | 'all'>(
    'all'
  );
  const [subjectFilter, setSubjectFilter] = useState<string>('all');

  const [detailCourse, setDetailCourse] = useState<CourseDoc | null>(null);
  const [playerCourse, setPlayerCourse] = useState<CourseDoc | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [coursesPage, enrollPage, levelsPage, subjectsPage] =
        await Promise.all([
          onlineCoursesService.listPublishedCoursesPaginated({
            courseType: courseTypeFilter,
            subjectId: subjectFilter,
            search,
            limit: 24,
          }),
          studentUid
            ? onlineCoursesService.listStudentCourseEnrollmentsPaginated(
                studentUid,
                40
              )
            : Promise.resolve({ items: [] as CourseEnrollmentDoc[] }),
          firestoreService
            .getPaginated('curriculum_levels', {
              where: [{ field: 'isActive', op: '==', value: true }],
              orderBy: [{ field: 'sortOrder', direction: 'asc' }],
              limit: 25,
            })
            .catch(() => ({ items: [] as CurriculumLevelDoc[] })),
          firestoreService
            .getPaginated('curriculum_subjects', {
              where: [{ field: 'isActive', op: '==', value: true }],
              orderBy: [{ field: 'sortOrder', direction: 'asc' }],
              limit: 60,
            })
            .catch(() => ({ items: [] as CurriculumSubjectDoc[] })),
        ]);

      setCourses(coursesPage.items);
      setCursor(coursesPage.lastCursor);
      setHasMore(coursesPage.hasMore);
      setEnrollments(enrollPage.items);
      setLevels(levelsPage.items);
      setSubjects(subjectsPage.items);

      const instructorIds = Array.from(
        new Set(coursesPage.items.map((c) => c.instructorId).filter(Boolean))
      );
      if (instructorIds.length > 0) {
        const displayMap = await callGetPublicProviderDisplayBatch(
          instructorIds
        ).catch(() => ({}));
        const names: Record<string, string> = {};
        for (const [uid, info] of Object.entries(displayMap)) {
          if (info?.fullName) names[uid] = info.fullName;
        }
        setInstructorNames(names);
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [courseTypeFilter, subjectFilter, search, studentUid]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleLoadMore = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const next = await onlineCoursesService.listPublishedCoursesPaginated({
        courseType: courseTypeFilter,
        subjectId: subjectFilter,
        search,
        limit: 24,
        cursor,
      });
      setCourses((prev) => [...prev, ...next.items]);
      setCursor(next.lastCursor);
      setHasMore(next.hasMore);
    } finally {
      setLoadingMore(false);
    }
  };

  const enrollmentByCourseId = useMemo(() => {
    const map = new Map<string, CourseEnrollmentDoc>();
    for (const enr of enrollments) {
      map.set(enr.courseId, enr);
    }
    return map;
  }, [enrollments]);

  const subjectMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of subjects) map.set(s.id, s.name);
    return map;
  }, [subjects]);

  const levelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of levels) map.set(l.id, l.shortName || l.name);
    return map;
  }, [levels]);

  const enrolledCourses = useMemo(
    () => courses.filter((c) => enrollmentByCourseId.has(c.id)),
    [courses, enrollmentByCourseId]
  );

  const avgProgress = useMemo(() => {
    if (enrollments.length === 0) return 0;
    const total = enrollments.reduce(
      (sum, e) => sum + (Number(e.progressPercent) || 0),
      0
    );
    return Math.round(total / enrollments.length);
  }, [enrollments]);

  const renderCourseGrid = (list: CourseDoc[]) => (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
      {list.map((course) => {
        const enrollment = enrollmentByCourseId.get(course.id) ?? null;
        const isActiveEnrollment = Boolean(
          enrollment && (!enrollment.status || enrollment.status === 'active')
        );
        const isPendingApproval =
          enrollment?.status === 'pending_instructor_approval';
        const isRejectedEnrollment = enrollment?.status === 'rejected';

        return (
          <Card
            key={course.id}
            className="overflow-hidden flex flex-col justify-between"
          >
            <div>
              {course.thumbnailUrl ? (
                <img
                  src={course.thumbnailUrl}
                  alt={course.title}
                  className="h-36 w-full object-cover border-b border-[var(--border-subtle)]"
                />
              ) : (
                <div className="flex h-36 w-full items-center justify-center bg-[var(--bg-surface-elevated)] border-b border-[var(--border-subtle)]">
                  <GraduationCap className="h-10 w-10 text-[var(--accent-primary)]" />
                </div>
              )}

              <div className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Badge tone="info">{course.courseType}</Badge>
                    {isPendingApproval && (
                      <Badge tone="warning" size="sm">
                        {t('onlineCourses.pendingApprovalBadge')}
                      </Badge>
                    )}
                    {isRejectedEnrollment && (
                      <Badge tone="danger" size="sm">
                        {t('onlineCourses.rejectedBadge')}
                      </Badge>
                    )}
                  </div>
                  <span className="font-mono text-xs font-bold tabular-nums text-[var(--text-primary)]">
                    {course.price > 0
                      ? formatCurrency(course.price)
                      : t('onlineCourses.freeLabel')}
                  </span>
                </div>

                <h3 className="text-sm font-bold text-[var(--text-primary)] line-clamp-2">
                  {course.title}
                </h3>

                <div className="text-xs text-[var(--text-muted)]">
                  {instructorNames[course.instructorId] ??
                    t('onlineCourses.instructorFallback')}{' '}
                  {course.subjectId
                    ? `· ${subjectMap.get(course.subjectId) ?? course.subjectId}`
                    : ''}
                </div>

                <div className="flex items-center gap-3 text-xs text-[var(--text-muted)] tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <BookOpen className="h-3.5 w-3.5" />
                    {formatNumber(course.totalLessons)}{' '}
                    {t('onlineCourses.lessonUnit')}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" />
                    {formatNumber(course.totalDurationMinutes)}{' '}
                    {t('onlineCourses.minuteUnit')}
                  </span>
                </div>

                {isActiveEnrollment && enrollment && (
                  <div className="pt-1 space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-secondary)]">
                      <span>{t('onlineCourses.progressLabel')}</span>
                      <span className="font-mono tabular-nums">
                        %{formatNumber(enrollment.progressPercent)}
                      </span>
                    </div>
                    <progress
                      value={enrollment.progressPercent}
                      max={100}
                      className="h-1.5 w-full overflow-hidden rounded-full accent-[var(--accent-primary)]"
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="px-4 pb-4 pt-2 flex items-center justify-end gap-2">
              {isActiveEnrollment ? (
                <Button
                  variant="primary"
                  size="sm"
                  className="w-full"
                  onClick={() => setPlayerCourse(course)}
                >
                  <PlayCircle className="h-4 w-4 mr-1.5" />
                  {t('onlineCourses.continueCourseCta')}
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => setDetailCourse(course)}
                >
                  {isPendingApproval
                    ? t('onlineCourses.pendingApprovalCta')
                    : t('onlineCourses.inspectCourseCta')}
                </Button>
              )}
            </div>
          </Card>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
          <GraduationCap className="h-5 w-5 text-[var(--accent-primary)]" />
          <span>{t(page.titleKey)}</span>
        </h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          {t('onlineCourses.studentPageSubtitle')}
        </p>
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <div className="text-xs text-[var(--text-muted)]">
            {t('onlineCourses.kpiCatalogCount')}
          </div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {formatNumber(courses.length)}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--text-muted)]">
            {t('onlineCourses.kpiEnrolledCount')}
          </div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[var(--accent-primary)]">
            {formatNumber(enrollments.length)}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--text-muted)]">
            {t('onlineCourses.kpiAvgProgress')}
          </div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[var(--status-success)]">
            %{formatNumber(avgProgress)}
          </div>
        </Card>
      </div>

      <Card className="p-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Input
          label={t('onlineCourses.searchLabel')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('onlineCourses.searchPlaceholder')}
          leftAddon={<Search className="h-4 w-4" />}
        />
        <Select
          label={t('onlineCourses.courseTypeLabel')}
          value={courseTypeFilter}
          onChange={(e) =>
            setCourseTypeFilter(e.target.value as CourseType | 'all')
          }
          options={[
            { value: 'all', label: t('common.all') },
            { value: COURSE_TYPES.RECORDED, label: t('onlineCourses.typeRecorded') },
            { value: COURSE_TYPES.LIVE, label: t('onlineCourses.typeLive') },
            { value: COURSE_TYPES.HYBRID, label: t('onlineCourses.typeHybrid') },
          ]}
        />
        <Select
          label={t('onlineCourses.subjectLabel')}
          value={subjectFilter}
          onChange={(e) => setSubjectFilter(e.target.value)}
          options={[
            { value: 'all', label: t('onlineCourses.allSubjectsOption') },
            ...subjects.map((s) => ({ value: s.id, label: s.name })),
          ]}
        />
      </Card>

      <Tabs
        activeKey={activeTab}
        onChange={(k) => setActiveTab(k as CoursesTabKey)}
        items={[
          {
            key: 'catalog',
            label: `${t('onlineCourses.tabCatalog')} (${formatNumber(courses.length)})`,
          },
          {
            key: 'enrolled',
            label: `${t('onlineCourses.tabEnrolled')} (${formatNumber(enrolledCourses.length)})`,
          },
        ]}
      />

      {activeTab === 'catalog' && (
        <DataStateBoundary
          loading={loading}
          error={error}
          isEmpty={courses.length === 0}
          emptyTitle={t('onlineCourses.emptyCatalogTitle')}
          emptyDescription={t('onlineCourses.emptyCatalogDesc')}
          onRetry={() => void loadAll()}
        >
          {renderCourseGrid(courses)}
          {hasMore && (
            <div className="mt-4 flex justify-center">
              <Button
                variant="outline"
                size="sm"
                isSubmitting={loadingMore}
                onClick={() => void handleLoadMore()}
              >
                {t('onlineCourses.loadMoreCta')}
              </Button>
            </div>
          )}
        </DataStateBoundary>
      )}

      {activeTab === 'enrolled' && (
        <DataStateBoundary
          loading={loading}
          error={error}
          isEmpty={enrolledCourses.length === 0}
          emptyTitle={t('onlineCourses.emptyEnrolledTitle')}
          emptyDescription={t('onlineCourses.emptyEnrolledDesc')}
          onRetry={() => void loadAll()}
        >
          {renderCourseGrid(enrolledCourses)}
        </DataStateBoundary>
      )}

      <CourseDetailModal
        open={Boolean(detailCourse)}
        onClose={() => setDetailCourse(null)}
        course={detailCourse}
        enrollment={
          detailCourse
            ? enrollmentByCourseId.get(detailCourse.id) ?? null
            : null
        }
        subjectName={
          detailCourse?.subjectId
            ? subjectMap.get(detailCourse.subjectId) ?? detailCourse.subjectId
            : undefined
        }
        levelName={
          detailCourse?.levelId
            ? levelMap.get(detailCourse.levelId) ?? detailCourse.levelId
            : undefined
        }
        instructorName={
          detailCourse
            ? instructorNames[detailCourse.instructorId]
            : undefined
        }
        onEnrolled={async () => {
          await loadAll();
        }}
        onOpenPlayer={(c) => setPlayerCourse(c)}
      />

      <CoursePlayerDrawer
        open={Boolean(playerCourse)}
        onClose={() => setPlayerCourse(null)}
        course={playerCourse}
        studentId={studentUid}
        onProgressUpdated={loadAll}
      />
    </div>
  );
}
