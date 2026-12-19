// FILE: src/components/courses/CourseLessonEditorForm.tsx
import { useState, type ChangeEvent } from 'react';
import { FileText, Plus, Trash2, Upload } from 'lucide-react';
import {
  Button,
  Input,
  Switch,
  Textarea,
  toast,
} from '@/components/ui';
import { onlineCoursesService } from '@/lib/services/online-courses.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  CourseLessonAttachment,
  CourseLessonDoc,
} from '@/lib/types/domains/academic';
import { validateSafeCourseUrl } from '@/lib/utils/course-media';

export interface CourseLessonEditorFormProps {
  courseId: string;
  instructorId: string;
  orgId: string | null;
  editingLesson: CourseLessonDoc | null;
  nextSortOrder: number;
  onSaved: () => Promise<void> | void;
  onCancel: () => void;
}

export function CourseLessonEditorForm({
  courseId,
  instructorId,
  orgId,
  editingLesson,
  nextSortOrder,
  onSaved,
  onCancel,
}: CourseLessonEditorFormProps) {
  const { t } = useI18nStore();

  const [title, setTitle] = useState(editingLesson?.title ?? '');
  const [description, setDescription] = useState(editingLesson?.description ?? '');
  const [videoUrl, setVideoUrl] = useState(editingLesson?.videoUrl ?? '');
  const [liveMeetingUrl, setLiveMeetingUrl] = useState(
    editingLesson?.liveMeetingUrl ?? ''
  );
  const [durationMinutes, setDurationMinutes] = useState(
    editingLesson ? Math.max(1, Math.round(editingLesson.durationSeconds / 60)) : 20
  );
  const [sortOrder, setSortOrder] = useState(
    editingLesson?.sortOrder ?? nextSortOrder
  );
  const [isFreePreview, setIsFreePreview] = useState(
    editingLesson?.isFreePreview ?? false
  );
  const [attachments, setAttachments] = useState<CourseLessonAttachment[]>(
    editingLesson?.attachments ?? []
  );
  const [newAttTitle, setNewAttTitle] = useState('');
  const [newAttUrl, setNewAttUrl] = useState('');
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleUploadPdf = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingPdf(true);
    try {
      const res = await onlineCoursesService.uploadCourseAsset({
        instructorId,
        courseId,
        file,
        kind: 'attachment',
        orgId,
      });
      setAttachments((prev) => [
        ...prev,
        {
          id: `att_${Date.now()}`,
          title: file.name.replace(/\.pdf$/i, ''),
          fileUrl: res.publicUrl,
          mimeType: file.type || 'application/pdf',
        },
      ]);
      toast.success(t('onlineCourses.pdfUploadedToast'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setUploadingPdf(false);
    }
  };

  const handleAddAttachmentLink = () => {
    const check = validateSafeCourseUrl(newAttUrl, { allowEmpty: false });
    if (!check.valid || !check.normalizedUrl) {
      toast.error(check.reason ?? t('onlineCourses.invalidHttpsUrl'));
      return;
    }
    if (!newAttTitle.trim()) {
      toast.error(t('onlineCourses.attachmentTitleRequired'));
      return;
    }
    setAttachments((prev) => [
      ...prev,
      {
        id: `att_${Date.now()}`,
        title: newAttTitle.trim().slice(0, 120),
        fileUrl: check.normalizedUrl!,
        mimeType: 'application/pdf',
      },
    ]);
    setNewAttTitle('');
    setNewAttUrl('');
  };

  const handleSubmit = async () => {
    setIsSubmitting(true);
    try {
      await onlineCoursesService.upsertCourseLesson({
        id: editingLesson?.id,
        courseId,
        title,
        description,
        videoUrl,
        liveMeetingUrl,
        attachments,
        durationSeconds: Math.max(60, Math.round((Number(durationMinutes) || 1) * 60)),
        sortOrder: Math.max(1, Math.round(Number(sortOrder) || 1)),
        isFreePreview,
      });
      toast.success(t('onlineCourses.lessonSavedToast'));
      await onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold text-[var(--text-primary)]">
          {editingLesson
            ? t('onlineCourses.editLessonHeading')
            : t('onlineCourses.newLessonHeading')}
        </h4>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="sm:col-span-2">
          <Input
            label={t('onlineCourses.lessonTitleLabel')}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('onlineCourses.lessonTitlePlaceholder')}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Input
            label={t('onlineCourses.lessonOrderLabel')}
            type="number"
            min={1}
            value={sortOrder}
            onChange={(e) => setSortOrder(Number(e.target.value))}
          />
          <Input
            label={t('onlineCourses.lessonDurationMinLabel')}
            type="number"
            min={1}
            value={durationMinutes}
            onChange={(e) => setDurationMinutes(Number(e.target.value))}
          />
        </div>
      </div>

      <Textarea
        label={t('onlineCourses.lessonDescLabel')}
        rows={2}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label={t('onlineCourses.videoUrlLabel')}
          value={videoUrl}
          onChange={(e) => setVideoUrl(e.target.value)}
          placeholder="https://www.youtube.com/watch?v=..."
          hint={t('onlineCourses.httpsOnlyHint')}
        />
        <Input
          label={t('onlineCourses.liveMeetingUrlLabel')}
          value={liveMeetingUrl}
          onChange={(e) => setLiveMeetingUrl(e.target.value)}
          placeholder="https://meet.google.com/..."
          hint={t('onlineCourses.httpsOnlyHint')}
        />
      </div>

      <Switch
        checked={isFreePreview}
        onChange={(nextChecked) => setIsFreePreview(nextChecked)}
        label={t('onlineCourses.freePreviewToggleLabel')}
      />

      <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--text-secondary)]">
            {t('onlineCourses.attachmentsTitle')}
          </span>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-elevated)]">
            <Upload className="h-3.5 w-3.5" />
            <span>
              {uploadingPdf
                ? t('onlineCourses.uploadingLabel')
                : t('onlineCourses.uploadPdfCta')}
            </span>
            <input
              type="file"
              accept="application/pdf"
              disabled={uploadingPdf}
              onChange={(e) => void handleUploadPdf(e)}
              className="hidden"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <Input
            placeholder={t('onlineCourses.attachmentTitlePlaceholder')}
            value={newAttTitle}
            onChange={(e) => setNewAttTitle(e.target.value)}
          />
          <Input
            placeholder="https://..."
            value={newAttUrl}
            onChange={(e) => setNewAttUrl(e.target.value)}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={handleAddAttachmentLink}
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            {t('common.add')}
          </Button>
        </div>

        {attachments.length > 0 && (
          <ul className="space-y-1.5">
            {attachments.map((att) => (
              <li
                key={att.id}
                className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
              >
                <span className="flex items-center gap-1.5 truncate text-[var(--text-primary)]">
                  <FileText className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
                  {att.title}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setAttachments((prev) => prev.filter((a) => a.id !== att.id))
                  }
                  className="text-[var(--status-danger)] hover:opacity-80"
                  title={t('common.delete')}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button
          variant="primary"
          size="sm"
          isSubmitting={isSubmitting}
          onClick={() => void handleSubmit()}
        >
          {t('onlineCourses.saveLessonCta')}
        </Button>
      </div>
    </div>
  );
}
