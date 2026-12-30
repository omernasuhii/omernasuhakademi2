// FILE: src/components/google/GoogleDriveAttachButton.tsx
import { useState } from 'react';
import { ExternalLink, FileText, HardDrive, Loader2 } from 'lucide-react';
import { Button, ConfirmModal, Modal, toast } from '@/components/ui';
import {
  googleDriveShareService,
  type SharedDriveFileItem,
} from '@/lib/services/google-drive-share.service';
import { useAuthStore } from '@/lib/stores/auth.store';

export interface GoogleDriveAttachButtonProps {
  label?: string;
  size?: 'sm' | 'md';
  onSelected: (file: SharedDriveFileItem) => void;
}

/**
 * Reusable Google Drive attachment button with mandatory user confirmation
 * before triggering incremental Google OAuth and listing recent Drive files.
 */
export function GoogleDriveAttachButton({
  label = "Google Drive'dan Seç",
  size = 'sm',
  onSelected,
}: GoogleDriveAttachButtonProps) {
  const { firebaseUser } = useAuthStore();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [files, setFiles] = useState<SharedDriveFileItem[]>([]);

  const handleConfirmConnect = async () => {
    const actorUid = firebaseUser?.uid ?? '';
    if (!actorUid) {
      toast.error('Google Drive bağlamak için oturum açmanız gerekir.');
      return;
    }
    setLoading(true);
    try {
      const list = await googleDriveShareService.listRecentDriveFiles(actorUid);
      setFiles(list);
      setConfirmOpen(false);
      setPickerOpen(true);
      if (list.length === 0) {
        toast.info('Google Drive hesabınızda son dosyalar bulunamadı.');
      }
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Google Drive dosyaları alınamadı.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size={size}
        leftIcon={<HardDrive className="h-3.5 w-3.5" />}
        onClick={() => setConfirmOpen(true)}
      >
        {label}
      </Button>

      <ConfirmModal
        open={confirmOpen}
        onClose={() => {
          if (!loading) setConfirmOpen(false);
        }}
        onConfirm={() => void handleConfirmConnect()}
        isSubmitting={loading}
        tone="primary"
        title="Google Drive Bağlantı Onayı"
        description="Google Drive hesabınızdaki son dokümanları salt okunur olarak listeleyip materyal bağlantısı eklemek için izin istenecektir. Devam etmek istiyor musunuz?"
        confirmLabel="Bağlan ve Dosyaları Listele"
      />

      <Modal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="Google Drive Materyal Seçimi"
        description="Eklemek istediğiniz dosyayı seçin. Yalnızca dosya başlığı ve Drive paylaşım bağlantısı eklenir."
        size="md"
        footer={
          <Button variant="outline" onClick={() => setPickerOpen(false)}>
            Kapat
          </Button>
        }
      >
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Dosyalar yükleniyor...
          </div>
        ) : files.length === 0 ? (
          <p className="py-6 text-center text-[length:var(--text-sm)] text-[var(--text-muted)]">
            Listelenecek Google Drive dosyası bulunamadı.
          </p>
        ) : (
          <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
            {files.map((file) => (
              <div
                key={file.id}
                className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileText className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
                  <div className="min-w-0">
                    <p className="truncate text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
                      {file.title}
                    </p>
                    {file.mimeType && (
                      <p className="truncate text-[11px] text-[var(--text-muted)]">
                        {file.mimeType}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <a
                    href={file.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    title="Drive'da Aç"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      onSelected(file);
                      setPickerOpen(false);
                      toast.success(`"${file.title}" materyal olarak eklendi.`);
                    }}
                  >
                    Seç
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </>
  );
}
