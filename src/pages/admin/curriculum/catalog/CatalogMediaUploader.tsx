// FILE: src/pages/admin/curriculum/catalog/CatalogMediaUploader.tsx
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { BookOpen, FileText, ImagePlus, Trash2, Upload } from 'lucide-react';
import { Button, FormField, Input, toast } from '@/components/ui';
import {
  AppError,
  CATALOG_COVER_ALLOWED_MIMES,
  CATALOG_COVER_MAX_BYTES,
  CATALOG_PDF_ALLOWED_MIMES,
  CATALOG_PDF_MAX_BYTES,
  uploadMediaAsset,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface CatalogMediaUploaderProps {
  coverImageUrl: string;
  onCoverImageUrlChange: (url: string) => void;
  digitalFileUrl: string;
  onDigitalFileUrlChange: (url: string) => void;
  showPdfUploader: boolean;
  orgId?: string | null;
}

export function CatalogMediaUploader({
  coverImageUrl,
  onCoverImageUrlChange,
  digitalFileUrl,
  onDigitalFileUrlChange,
  showPdfUploader,
  orgId,
}: CatalogMediaUploaderProps) {
  const { t } = useI18nStore();
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);

  const [coverProgress, setCoverProgress] = useState<number | null>(null);
  const [pdfProgress, setPdfProgress] = useState<number | null>(null);
  const [coverImgError, setCoverImgError] = useState(false);

  useEffect(() => {
    setCoverImgError(false);
  }, [coverImageUrl]);

  const handleCoverSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setCoverProgress(0);
    try {
      const result = await uploadMediaAsset({
        file,
        folder: 'catalog_covers',
        storagePrefix: 'catalog/covers',
        allowedMimeTypes: CATALOG_COVER_ALLOWED_MIMES,
        maxSizeBytes: CATALOG_COVER_MAX_BYTES,
        orgId: orgId ?? null,
        onProgress: setCoverProgress,
      });
      onCoverImageUrlChange(result.publicUrl);
      toast.success(t('mediaUpload.uploadSuccessToast'));
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setCoverProgress(null);
    }
  };

  const handlePdfSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setPdfProgress(0);
    try {
      const result = await uploadMediaAsset({
        file,
        folder: 'catalog_pdfs',
        storagePrefix: 'catalog/pdfs',
        allowedMimeTypes: CATALOG_PDF_ALLOWED_MIMES,
        maxSizeBytes: CATALOG_PDF_MAX_BYTES,
        orgId: orgId ?? null,
        onProgress: setPdfProgress,
      });
      onDigitalFileUrlChange(result.publicUrl);
      toast.success(t('mediaUpload.uploadSuccessToast'));
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setPdfProgress(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr] gap-4 items-start p-3.5 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]">
        <div className="h-[150px] w-[112px] rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden flex items-center justify-center shrink-0">
          {coverImageUrl && !coverImgError ? (
            <img
              src={coverImageUrl}
              alt={t('adminCatalog.fieldCoverImageUrlLabel')}
              referrerPolicy="no-referrer"
              onError={() => setCoverImgError(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex flex-col items-center gap-1 text-[var(--text-muted)] p-2 text-center">
              <BookOpen className="h-7 w-7" aria-hidden="true" />
            </div>
          )}
        </div>

        <div className="space-y-2.5 min-w-0">
          <FormField
            label={t('adminCatalog.fieldCoverImageUrlLabel')}
            hint={t('mediaUpload.coverHint')}
          >
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={coverInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => void handleCoverSelect(e)}
                className="hidden"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                isSubmitting={coverProgress !== null}
                leftIcon={<ImagePlus className="h-4 w-4" aria-hidden="true" />}
                onClick={() => coverInputRef.current?.click()}
              >
                {coverImageUrl
                  ? t('mediaUpload.replaceCoverCta')
                  : t('mediaUpload.uploadCoverCta')}
              </Button>
              {coverImageUrl && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={coverProgress !== null}
                  leftIcon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                  onClick={() => onCoverImageUrlChange('')}
                >
                  {t('mediaUpload.removeFileCta')}
                </Button>
              )}
            </div>
          </FormField>

          {coverProgress !== null && (
            <div className="space-y-1">
              <progress
                value={coverProgress}
                max={100}
                className="w-full h-2 overflow-hidden rounded-[var(--radius-full)] accent-[var(--accent-primary)]"
              />
              <p className="text-[length:var(--text-xs)] tabular-nums text-[var(--text-secondary)]">
                {t('mediaUpload.uploadingProgress', { percent: coverProgress })}
              </p>
            </div>
          )}

          <Input
            placeholder="https://..."
            value={coverImageUrl}
            onChange={(e) => onCoverImageUrlChange(e.target.value)}
          />
        </div>
      </div>

      {showPdfUploader && (
        <div className="space-y-2.5 p-3.5 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]">
          <FormField
            label={t('adminCatalog.fieldDigitalFileUrlLabel')}
            hint={t('mediaUpload.pdfHint')}
          >
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={pdfInputRef}
                type="file"
                accept="application/pdf"
                onChange={(e) => void handlePdfSelect(e)}
                className="hidden"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                isSubmitting={pdfProgress !== null}
                leftIcon={<Upload className="h-4 w-4" aria-hidden="true" />}
                onClick={() => pdfInputRef.current?.click()}
              >
                {digitalFileUrl
                  ? t('mediaUpload.replacePdfCta')
                  : t('mediaUpload.uploadPdfCta')}
              </Button>
              {digitalFileUrl && (
                <span className="inline-flex items-center gap-1.5 text-[length:var(--text-xs)] text-[var(--status-success)] font-medium">
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('mediaUpload.currentFileReady')}
                </span>
              )}
            </div>
          </FormField>

          {pdfProgress !== null && (
            <div className="space-y-1">
              <progress
                value={pdfProgress}
                max={100}
                className="w-full h-2 overflow-hidden rounded-[var(--radius-full)] accent-[var(--accent-primary)]"
              />
              <p className="text-[length:var(--text-xs)] tabular-nums text-[var(--text-secondary)]">
                {t('mediaUpload.uploadingProgress', { percent: pdfProgress })}
              </p>
            </div>
          )}

          <Input
            placeholder="https://..."
            value={digitalFileUrl}
            onChange={(e) => onDigitalFileUrlChange(e.target.value)}
          />
        </div>
      )}
    </div>
  );
}
