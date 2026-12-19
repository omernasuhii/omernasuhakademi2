// FILE: src/pages/admin/media/MediaUploadModal.tsx
import { useState, type ChangeEvent } from 'react';
import { UploadCloud } from 'lucide-react';
import {
  Button,
  Input,
  Modal,
  Select,
  toast,
} from '@/components/ui';
import {
  formatBytes,
  GENERAL_MEDIA_MAX_BYTES,
  mediaI18nMarketingService,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';

interface MediaUploadModalProps {
  open: boolean;
  onClose: () => void;
  onUploaded: () => Promise<void>;
}

export function MediaUploadModal({
  open,
  onClose,
  onUploaded,
}: MediaUploadModalProps) {
  const { t } = useI18nStore();
  const [folder, setFolder] = useState<'general' | 'marketing'>('general');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number>(0);
  const [uploading, setUploading] = useState(false);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setSelectedFile(file);
    setProgress(0);
  };

  const handleClose = () => {
    if (uploading) return;
    setSelectedFile(null);
    setProgress(0);
    onClose();
  };

  const handleUpload = async () => {
    if (!selectedFile) {
      toast.warning(t('adminMedia.selectFileWarning'));
      return;
    }
    setUploading(true);
    try {
      await mediaI18nMarketingService.uploadLibraryMedia({
        file: selectedFile,
        folder,
        onProgress: setProgress,
      });
      toast.success(t('adminMedia.uploadSuccessToast'));
      setSelectedFile(null);
      setProgress(0);
      await onUploaded();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('errors.unknown_error'));
    } finally {
      setUploading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={t('adminMedia.uploadModalTitle')}
      description={t('adminMedia.uploadModalDesc')}
      size="md"
      footer={
        <div className="flex justify-end gap-2">
          <Button
            variant="ghost"
            onClick={handleClose}
            disabled={uploading}
          >
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={() => void handleUpload()}
            loading={uploading}
            disabled={!selectedFile}
            leftIcon={<UploadCloud className="h-4 w-4" aria-hidden="true" />}
          >
            {t('adminMedia.uploadStartCta')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Select
          label={t('adminMedia.fieldFolderLabel')}
          value={folder}
          onChange={(e) =>
            setFolder(e.target.value === 'marketing' ? 'marketing' : 'general')
          }
          options={[
            { value: 'general', label: t('adminMedia.folderGeneral') },
            { value: 'marketing', label: t('adminMedia.folderMarketing') },
          ]}
        />

        <div className="space-y-2">
          <Input
            type="file"
            label={t('adminMedia.fieldFileLabel')}
            accept="image/jpeg,image/png,image/webp,image/svg+xml,application/pdf"
            onChange={handleFileChange}
            disabled={uploading}
            hint={t('adminMedia.uploadRulesHint', {
              maxMb: Math.round(GENERAL_MEDIA_MAX_BYTES / (1024 * 1024)),
            })}
          />

          {selectedFile && (
            <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">
                  {selectedFile.name}
                </div>
                <div className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {selectedFile.type || 'application/octet-stream'} ·{' '}
                  {formatBytes(selectedFile.size)}
                </div>
              </div>
              {uploading && (
                <span className="text-[length:var(--text-xs)] font-semibold text-[var(--accent-primary)] shrink-0">
                  %{progress}
                </span>
              )}
            </div>
          )}

          {uploading && (
            <progress
              value={progress}
              max={100}
              className="h-2 w-full rounded-[var(--radius-full)] accent-[var(--accent-primary)]"
            />
          )}
        </div>
      </div>
    </Modal>
  );
}
