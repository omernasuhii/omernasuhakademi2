// FILE: src/pages/student/community/CreateCommunityPostModal.tsx
import React, { useEffect, useMemo, useState } from 'react';
import { FolderPlus, Link2, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  ConfirmModal,
  Input,
  Modal,
  Select,
  Textarea,
  toast,
  type SelectOption,
} from '@/components/ui';
import {
  COMMUNITY_POST_TYPES,
  communityService,
  sanitizeCommunityTags,
  type CommunityPostType,
} from '@/lib/services/community.service';
import {
  googleDriveShareService,
  type SharedDriveFileItem,
} from '@/lib/services/google-drive-share.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CommunityPostDoc } from '@/lib/types/domains/engagement';

const TYPE_FALLBACK_LABELS: Record<CommunityPostType, string> = {
  forum: 'Forum Tartışması',
  study_group: 'Çalışma Grubu',
  file_share: 'Dosya Paylaşımı',
  blog: 'Blog Yazısı',
  question_help: 'Soru Yardımı',
  motivation: 'Motivasyon',
  exam_strategy: 'Sınav Stratejisi',
  resource_review: 'Kaynak İncelemesi',
  discussion: 'Tartışma & Sohbet',
};

export interface CreateCommunityPostModalProps {
  open: boolean;
  onClose: () => void;
  authorId: string;
  orgId: string | null;
  defaultPostType?: CommunityPostType;
  editingPost?: CommunityPostDoc | null;
  onSaved: () => Promise<void>;
}

export const CreateCommunityPostModal: React.FC<
  CreateCommunityPostModalProps
> = ({
  open,
  onClose,
  authorId,
  orgId,
  defaultPostType = 'forum',
  editingPost = null,
  onSaved,
}) => {
  const { t } = useI18nStore();

  const [postType, setPostType] = useState<CommunityPostType>(defaultPostType);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tagsRaw, setTagsRaw] = useState('');
  const [mediaUrls, setMediaUrls] = useState<string[]>([]);
  const [manualUrl, setManualUrl] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [driveConfirmOpen, setDriveConfirmOpen] = useState(false);
  const [isLoadingDrive, setIsLoadingDrive] = useState(false);
  const [recentDriveFiles, setRecentDriveFiles] = useState<
    SharedDriveFileItem[]
  >([]);

  useEffect(() => {
    if (!open) return;
    setRecentDriveFiles([]);
    setManualUrl('');
    if (editingPost) {
      const normalizedType = COMMUNITY_POST_TYPES.includes(
        editingPost.postType as CommunityPostType
      )
        ? (editingPost.postType as CommunityPostType)
        : 'discussion';
      setPostType(normalizedType);
      setTitle(editingPost.title ?? '');
      setBody(editingPost.body ?? '');
      setTagsRaw((editingPost.tags ?? []).join(', '));
      setMediaUrls(editingPost.mediaUrls ?? []);
    } else {
      setPostType(defaultPostType);
      setTitle('');
      setBody('');
      setTagsRaw('');
      setMediaUrls([]);
    }
  }, [open, editingPost, defaultPostType]);

  const previewTags = useMemo(
    () => sanitizeCommunityTags(tagsRaw),
    [tagsRaw]
  );

  const typeOptions: SelectOption[] = COMMUNITY_POST_TYPES.map((typeKey) => {
    const k = `community.type_${typeKey}`;
    const label = t(k);
    return {
      value: typeKey,
      label: label && label !== k ? label : TYPE_FALLBACK_LABELS[typeKey],
    };
  });

  const handleAddManualUrl = (): void => {
    const clean = manualUrl.trim();
    if (!clean.startsWith('https://') && !clean.startsWith('http://')) {
      toast.warning('Geçerli bir https:// dosya veya Google Drive bağlantısı girin.');
      return;
    }
    if (mediaUrls.length >= 4) {
      toast.warning('En fazla 4 dosya bağlantısı ekleyebilirsiniz.');
      return;
    }
    if (!mediaUrls.includes(clean)) {
      setMediaUrls((prev) => [...prev, clean]);
    }
    setManualUrl('');
  };

  const handleConnectGoogleDrive = async (): Promise<void> => {
    if (!authorId || isLoadingDrive) return;
    setIsLoadingDrive(true);
    try {
      const files = await googleDriveShareService.listRecentDriveFiles(authorId);
      setDriveConfirmOpen(false);
      if (files.length === 0) {
        toast.info('Google Drive hesabınızda paylaşılabilir dosya bulunamadı.');
        return;
      }
      setRecentDriveFiles(files.slice(0, 8));
      toast.success('Google Drive dosyalarınız listelendi. Eklemek istediğiniz dosyayı seçin.');
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Google Drive dosyaları alınamadı.'
      );
    } finally {
      setIsLoadingDrive(false);
    }
  };

  const handleAttachDriveFile = (item: SharedDriveFileItem): void => {
    if (mediaUrls.length >= 4) {
      toast.warning('En fazla 4 dosya ekleyebilirsiniz.');
      return;
    }
    if (!mediaUrls.includes(item.url)) {
      setMediaUrls((prev) => [...prev, item.url]);
      if (!title.trim()) {
        setTitle(item.title.slice(0, 120));
      }
      toast.success(`"${item.title}" paylaşıma eklendi.`);
    }
  };

  const handleSubmit = async (
    e: React.FormEvent<HTMLFormElement>
  ): Promise<void> => {
    e.preventDefault();
    if (!authorId || isSubmitting) return;
    const cleanBody = body.trim();
    if (cleanBody.length < 5) {
      toast.warning(t('community.bodyTooShortWarning'));
      return;
    }

    setIsSubmitting(true);
    try {
      if (editingPost) {
        await communityService.updateCommunityPost(
          editingPost.id,
          {
            postType,
            title: title.trim() || null,
            body: cleanBody,
            mediaUrls,
            tags: previewTags,
          },
          editingPost.orgId
        );
        toast.success(t('community.postUpdatedToast'));
      } else {
        await communityService.createCommunityPost({
          orgId,
          authorId,
          postType,
          title: title.trim() || null,
          body: cleanBody,
          mediaUrls,
          tags: previewTags,
        });
        toast.success(
          postType === 'blog'
            ? 'Blog yazınız moderasyon onayına gönderildi. Onaylandığında yayınlanacaktır.'
            : t('community.postCreatedToast')
        );
      }
      await onSaved();
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('community.postSaveError')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        size="lg"
        title={
          editingPost
            ? t('community.editModalTitle')
            : t('community.createModalTitle')
        }
        description={
          orgId
            ? t('community.scopeOrgHint')
            : t('community.scopeGlobalHint')
        }
      >
        <form onSubmit={handleSubmit} className="space-y-[var(--space-4)]">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-[var(--space-3)]">
            <Select
              label={t('community.fieldPostType')}
              required
              value={postType}
              options={typeOptions}
              onChange={(e) =>
                setPostType(e.target.value as CommunityPostType)
              }
            />
            <Input
              label={t('community.fieldTitle')}
              placeholder={t('community.fieldTitlePlaceholder')}
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          {postType === 'blog' && !editingPost && (
            <div className="p-3 rounded-[var(--radius-md)] border border-[var(--status-warning)]/40 bg-[var(--status-warning-soft)] text-[length:var(--text-xs)] text-[var(--text-primary)]">
              Blog yazıları yönetici onayından (Blog & CMS Moderasyonu) geçtikten sonra toplulukta yayınlanır.
            </div>
          )}

          <Textarea
            label={t('community.fieldBody')}
            required
            rows={5}
            maxLength={3000}
            placeholder={t('community.fieldBodyPlaceholder')}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />

          <div className="space-y-2.5 p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
                Dosya ve Google Drive Ekleri (Maks. 4)
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<FolderPlus className="h-3.5 w-3.5" />}
                onClick={() => setDriveConfirmOpen(true)}
              >
                Google Drive&apos;dan Seç
              </Button>
            </div>

            <div className="flex gap-2">
              <Input
                placeholder="https://drive.google.com/... veya dosya bağlantısı"
                leftAddon={<Link2 className="h-4 w-4" />}
                value={manualUrl}
                onChange={(e) => setManualUrl(e.target.value)}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAddManualUrl}
              >
                Ekle
              </Button>
            </div>

            {recentDriveFiles.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  Son Google Drive Dosyalarınız (eklemek için tıklayın):
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto">
                  {recentDriveFiles.map((file) => (
                    <button
                      key={file.id}
                      type="button"
                      onClick={() => handleAttachDriveFile(file)}
                      className="text-left px-2.5 py-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent-primary)] transition-colors cursor-pointer"
                    >
                      <p className="text-[length:var(--text-xs)] font-medium text-[var(--text-primary)] truncate">
                        {file.title}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] truncate">
                        {file.modifiedLabel ?? file.mimeType}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {mediaUrls.length > 0 && (
              <div className="space-y-1.5">
                {mediaUrls.map((url) => (
                  <div
                    key={url}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                  >
                    <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)] truncate">
                      {url}
                    </span>
                    <button
                      type="button"
                      aria-label="Bağlantıyı kaldır"
                      onClick={() =>
                        setMediaUrls((prev) => prev.filter((u) => u !== url))
                      }
                      className="text-[var(--status-danger)] hover:opacity-80 cursor-pointer shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Input
              label={t('community.fieldTags')}
              hint={t('community.fieldTagsHint')}
              placeholder="tyt, matematik, motivasyon"
              value={tagsRaw}
              onChange={(e) => setTagsRaw(e.target.value)}
            />
            {previewTags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {previewTags.map((tag) => (
                  <Badge key={tag} size="sm" tone="accent">
                    #{tag}
                  </Badge>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" isSubmitting={isSubmitting}>
              {editingPost ? t('common.save') : t('community.publishPostCta')}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={driveConfirmOpen}
        onClose={() => setDriveConfirmOpen(false)}
        onConfirm={handleConnectGoogleDrive}
        isSubmitting={isLoadingDrive}
        tone="primary"
        title="Google Drive Bağlantısı"
        description="Google Drive hesabınızdaki dosyaları salt okunur listeleyip seçtiğiniz dosyanın bağlantısını bu topluluk paylaşımına eklemek için izin istenecektir. Devam etmek istiyor musunuz?"
        confirmLabel="Google Drive'a Bağlan"
      />
    </>
  );
};
