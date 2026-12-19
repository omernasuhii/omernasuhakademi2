// FILE: src/pages/student/community/CreateCommunityPostModal.tsx
import React, { useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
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
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CommunityPostDoc } from '@/lib/types/domains/engagement';

export interface CreateCommunityPostModalProps {
  open: boolean;
  onClose: () => void;
  authorId: string;
  orgId: string | null;
  editingPost?: CommunityPostDoc | null;
  onSaved: () => Promise<void>;
}

export const CreateCommunityPostModal: React.FC<
  CreateCommunityPostModalProps
> = ({ open, onClose, authorId, orgId, editingPost = null, onSaved }) => {
  const { t } = useI18nStore();

  const [postType, setPostType] = useState<CommunityPostType>('question_help');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tagsRaw, setTagsRaw] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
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
    } else {
      setPostType('question_help');
      setTitle('');
      setBody('');
      setTagsRaw('');
    }
  }, [open, editingPost]);

  const previewTags = useMemo(
    () => sanitizeCommunityTags(tagsRaw),
    [tagsRaw]
  );

  const typeOptions: SelectOption[] = COMMUNITY_POST_TYPES.map((typeKey) => ({
    value: typeKey,
    label: t(`community.type_${typeKey}`),
  }));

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
          tags: previewTags,
        });
        toast.success(t('community.postCreatedToast'));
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

        <Textarea
          label={t('community.fieldBody')}
          required
          rows={5}
          maxLength={3000}
          placeholder={t('community.fieldBodyPlaceholder')}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />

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
  );
};
