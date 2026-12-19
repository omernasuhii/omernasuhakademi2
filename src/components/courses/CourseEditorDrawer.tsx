// FILE: src/components/courses/CourseEditorDrawer.tsx
import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import { Pencil, Plus, Trash2, Upload, Video } from 'lucide-react';
import {
  Badge,
  Button,
  Drawer,
  Input,
  Select,
  Textarea,
  toast,
} from '@/components/ui';
import {
  onlineCoursesService,
  type CourseStatusValue,
} from '@/lib/services/online-courses.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  CONTEXT_TYPES,
  COURSE_TYPES,
  type ContextType,
  type CourseType,
} from '@/lib/types/constants';
import type {
  CourseDoc,
  CourseLessonDoc,
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
} from '@/lib/types/domains/academic';
import { formatLessonDuration } from '@/lib/utils/course-media';
import { CourseLessonEditorForm } from './CourseLessonEditorForm';

export interface CourseEditorDrawerProps {
  open: boolean;
  onClose: () => void;
  instructorId: string;
  orgId: string | null;
  contextType?: ContextType;
  course: CourseDoc | null;
  levels: readonly CurriculumLevelDoc[];
  subjects: readonly CurriculumSubjectDoc[];
  onSaved: () => Promise<void> | void;
}

export function CourseEditorDrawer({
  open,
  onClose,
  instructorId,
  orgId,
  contextType = CONTEXT_TYPES.INDEPENDENT,
  course,
  levels,
  subjects,
  onSaved,
}: CourseEditorDrawerProps) {
  const { t } = useI18nStore();

  const [savedCourse, setSavedCourse] = useState<CourseDoc | null>(course);
  const [lessons, setLessons] = useState<CourseLessonDoc[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [courseType, setCourseType] = useState<CourseType>(COURSE_TYPES.RECORDED);
  const [subjectId, setSubjectId] = useState('');
  const [levelId, setLevelId] = useState('');
  const [price, setPrice] = useState(0);
  const [status, setStatus] = useState<CourseStatusValue>('draft');
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [uploadingCover, setUploadingCover] = useState(false);
  const [isSavingCourse, setIsSavingCourse] = useState(false);

  const [lessonEditorOpen, setLessonEditorOpen] = useState(false);
  const [editingLesson, setEditingLesson] = useState<CourseLessonDoc | null>(null);

  const loadLessons = useCallback(async (courseId: string) => {
    const res = await onlineCoursesService.getCourseWithLessons(courseId);
    if (res.course) {
      setSavedCourse(res.course);
    }
    setLessons(res.lessons);
  }, []);

  useEffect(() => {
    if (!open) return;
    setSavedCourse(course);
    setTitle(course?.title ?? '');
    setDescription(course?.description ?? '');
    setCourseType(course?.courseType ?? COURSE_TYPES.RECORDED);
    setSubjectId(course?.subjectId ?? '');
    setLevelId(course?.levelId ?? '');
    setPrice(course?.price ?? 0);
    setStatus((course?.status as CourseStatusValue) ?? 'draft');
    setThumbnailUrl(course?.thumbnailUrl ?? '');
    setLessonEditorOpen(false);
    setEditingLesson(null);

    if (course?.id) {
      void loadLessons(course.id);
    } else {
      setLessons([]);
    }
  }, [open, course, loadLessons]);

  const handleSaveCourse = async () => {
    setIsSavingCourse(true);
    try {
      const next = await onlineCoursesService.upsertOnlineCourse({
        id: savedCourse?.id,
        instructorId,
        orgId,
        contextType,
        title,
        description,
        thumbnailUrl: thumbnailUrl || null,
        levelId: levelId || null,
        subjectId: subjectId || null,
        courseType,
        price,
        status,
      });
      setSavedCourse(next);
      toast.success(t('onlineCourses.courseSavedToast'));
      await onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsSavingCourse(false);
    }
  };

  const handleUploadCover = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !savedCourse?.id) return;
    setUploadingCover(true);
    try {
      const res = await onlineCoursesService.uploadCourseAsset({
        instructorId,
        courseId: savedCourse.id,
        file,
        kind: 'thumbnail',
        orgId,
      });
      setThumbnailUrl(res.publicUrl);
      toast.success(t('onlineCourses.coverUploadedToast'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setUploadingCover(false);
    }
  };

  const handleDeleteLesson = async (lessonId: string) => {
    if (!savedCourse?.id) return;
    try {
      await onlineCoursesService.deleteCourseLesson(savedCourse.id, lessonId);
      toast.success(t('onlineCourses.lessonDeletedToast'));
      await loadLessons(savedCourse.id);
      await onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={
        savedCourse
          ? t('onlineCourses.editCourseDrawerTitle')
          : t('onlineCourses.createCourseDrawerTitle')
      }
      description={t('onlineCourses.courseDrawerDesc')}
      widthClassName="max-w-2xl"
    >
      <div className="space-y-6">
        <div className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <Input
            label={t('onlineCourses.courseTitleLabel')}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('onlineCourses.courseTitlePlaceholder')}
          />

          <Textarea
            label={t('onlineCourses.courseDescLabel')}
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Select
              label={t('onlineCourses.courseTypeLabel')}
              value={courseType}
              onChange={(e) => setCourseType(e.target.value as CourseType)}
              options={[
                { value: COURSE_TYPES.RECORDED, label: t('onlineCourses.typeRecorded') },
                { value: COURSE_TYPES.LIVE, label: t('onlineCourses.typeLive') },
                { value: COURSE_TYPES.HYBRID, label: t('onlineCourses.typeHybrid') },
              ]}
            />
            <Select
              label={t('onlineCourses.subjectLabel')}
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              options={[
                { value: '', label: t('onlineCourses.allSubjectsOption') },
                ...subjects.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
            <Select
              label={t('onlineCourses.levelLabel')}
              value={levelId}
              onChange={(e) => setLevelId(e.target.value)}
              options={[
                { value: '', label: t('onlineCourses.allLevelsOption') },
                ...levels.map((l) => ({ value: l.id, label: l.shortName || l.name })),
              ]}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input
              label={t('onlineCourses.priceTryLabel')}
              type="number"
              min={0}
              value={price}
              onChange={(e) => setPrice(Number(e.target.value))}
              hint={t('onlineCourses.freeIfZeroHint')}
            />
            <Select
              label={t('onlineCourses.statusLabel')}
              value={status}
              onChange={(e) => setStatus(e.target.value as CourseStatusValue)}
              options={[
                { value: 'draft', label: t('onlineCourses.statusDraft') },
                { value: 'published', label: t('onlineCourses.statusPublished') },
                { value: 'archived', label: t('onlineCourses.statusArchived') },
              ]}
            />
            <Input
              label={t('onlineCourses.thumbnailUrlLabel')}
              value={thumbnailUrl}
              onChange={(e) => setThumbnailUrl(e.target.value)}
              placeholder="https://..."
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {savedCourse?.id ? (
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)]">
                <Upload className="h-3.5 w-3.5" />
                <span>
                  {uploadingCover
                    ? t('onlineCourses.uploadingLabel')
                    : t('onlineCourses.uploadCoverCta')}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={uploadingCover}
                  onChange={(e) => void handleUploadCover(e)}
                  className="hidden"
                />
              </label>
            ) : (
              <span className="text-xs text-[var(--text-muted)]">
                {t('onlineCourses.saveFirstForLessonsHint')}
              </span>
            )}
            <Button
              variant="primary"
              size="sm"
              isSubmitting={isSavingCourse}
              onClick={() => void handleSaveCourse()}
            >
              {t('onlineCourses.saveCourseCta')}
            </Button>
          </div>
        </div>

        {savedCourse?.id && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
                <Video className="h-4 w-4 text-[var(--accent-primary)]" />
                <span>
                  {t('onlineCourses.curriculumHeading')} ({lessons.length})
                </span>
              </h3>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setEditingLesson(null);
                  setLessonEditorOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5 mr-1" />
                {t('onlineCourses.addLessonCta')}
              </Button>
            </div>

            {lessonEditorOpen && (
              <CourseLessonEditorForm
                courseId={savedCourse.id}
                instructorId={instructorId}
                orgId={orgId}
                editingLesson={editingLesson}
                nextSortOrder={lessons.length + 1}
                onCancel={() => {
                  setLessonEditorOpen(false);
                  setEditingLesson(null);
                }}
                onSaved={async () => {
                  setLessonEditorOpen(false);
                  setEditingLesson(null);
                  await loadLessons(savedCourse.id);
                  await onSaved();
                }}
              />
            )}

            {lessons.length === 0 ? (
              <p className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] p-4 text-center text-xs text-[var(--text-muted)]">
                {t('onlineCourses.emptyLessonsMsg')}
              </p>
            ) : (
              <ul className="space-y-2">
                {lessons.map((lesson) => (
                  <li
                    key={lesson.id}
                    className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-[var(--text-muted)] tabular-nums">
                          #{lesson.sortOrder}
                        </span>
                        <span className="truncate text-sm font-medium text-[var(--text-primary)]">
                          {lesson.title}
                        </span>
                        {lesson.isFreePreview && (
                          <Badge tone="success">
                            {t('onlineCourses.freePreviewBadge')}
                          </Badge>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                        {formatLessonDuration(lesson.durationSeconds)} ·{' '}
                        {lesson.attachments.length} {t('onlineCourses.attachmentShort')}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setEditingLesson(lesson);
                          setLessonEditorOpen(true);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => void handleDeleteLesson(lesson.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Drawer>
  );
}
