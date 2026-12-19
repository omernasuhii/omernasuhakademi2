// FILE: src/pages/student/community/PostCommentsDrawer.tsx
import React, { useCallback, useEffect, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Heart, MessageSquare, Send, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  DataStateBoundary,
  Drawer,
  Textarea,
  toast,
} from '@/components/ui';
import { communityService } from '@/lib/services/community.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  CommunityPostCommentDoc,
  CommunityPostDoc,
} from '@/lib/types/domains/engagement';
import { formatDateTimeTr } from '@/lib/utils/date';

export interface PostCommentsDrawerProps {
  open: boolean;
  onClose: () => void;
  post: CommunityPostDoc | null;
  currentUserId: string;
  currentUserName: string;
  onCommentCountChanged: (postId: string, delta: number) => void;
}

export const PostCommentsDrawer: React.FC<PostCommentsDrawerProps> = ({
  open,
  onClose,
  post,
  currentUserId,
  currentUserName,
  onCommentCountChanged,
}) => {
  const { t, formatNumber } = useI18nStore();

  const [comments, setComments] = useState<CommunityPostCommentDoc[]>([]);
  const [cursor, setCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [replyText, setReplyText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [commentToDelete, setCommentToDelete] =
    useState<CommunityPostCommentDoc | null>(null);

  const loadComments = useCallback(async () => {
    if (!post?.id) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const page = await communityService.listPostCommentsPaginated(post.id, {
        limit: 25,
      });
      setComments(page.items);
      setCursor(page.lastCursor);
      setHasMore(page.hasMore);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : t('community.commentsLoadError')
      );
    } finally {
      setIsLoading(false);
    }
  }, [post?.id, t]);

  useEffect(() => {
    if (open && post?.id) {
      setReplyText('');
      void loadComments();
    }
  }, [open, post?.id, loadComments]);

  const handleLoadMore = async (): Promise<void> => {
    if (!post?.id || !cursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const next = await communityService.listPostCommentsPaginated(post.id, {
        limit: 25,
        cursor,
      });
      setComments((prev) => [...prev, ...next.items]);
      setCursor(next.lastCursor);
      setHasMore(next.hasMore);
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleSubmitReply = async (
    e: React.FormEvent<HTMLFormElement>
  ): Promise<void> => {
    e.preventDefault();
    if (!post || !currentUserId || isSubmitting) return;
    const clean = replyText.trim();
    if (clean.length < 2) {
      toast.warning(t('community.commentTooShortWarning'));
      return;
    }

    setIsSubmitting(true);
    try {
      await communityService.addPostComment({
        postId: post.id,
        authorId: currentUserId,
        body: clean,
        orgId: post.orgId,
      });
      setReplyText('');
      onCommentCountChanged(post.id, 1);
      toast.success(t('community.commentAddedToast'));
      await loadComments();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('community.commentAddError')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLikeComment = async (
    comment: CommunityPostCommentDoc
  ): Promise<void> => {
    if (!post) return;
    setComments((prev) =>
      prev.map((c) =>
        c.id === comment.id ? { ...c, likesCount: (c.likesCount ?? 0) + 1 } : c
      )
    );
    try {
      await communityService.likePostComment(post.id, comment.id);
    } catch {
      await loadComments();
    }
  };

  const handleConfirmDeleteComment = async (): Promise<void> => {
    if (!post || !commentToDelete || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await communityService.softDeletePostComment(
        post.id,
        commentToDelete.id,
        post.orgId
      );
      setComments((prev) => prev.filter((c) => c.id !== commentToDelete.id));
      onCommentCountChanged(post.id, -1);
      setCommentToDelete(null);
      toast.success(t('community.commentDeletedToast'));
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('community.commentDeleteError')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!post) {
    return null;
  }

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        widthClassName="max-w-xl"
        title={post.title || t('community.commentsDrawerTitle')}
        description={t(`community.type_${post.postType}`)}
      >
        <div className="space-y-[var(--space-4)]">
          <Card padding="md" className="bg-[var(--bg-surface-elevated)] space-y-3">
            <p className="text-[length:var(--text-sm)] text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
              {post.body}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Badge size="sm" tone="neutral">
                <Heart className="h-3 w-3 mr-1" />
                {formatNumber(post.likesCount ?? 0)}
              </Badge>
              <Badge size="sm" tone="accent">
                <MessageSquare className="h-3 w-3 mr-1" />
                {formatNumber(post.commentsCount ?? 0)}
              </Badge>
              {(post.tags ?? []).map((tag) => (
                <Badge key={tag} size="sm" tone="info">
                  #{tag}
                </Badge>
              ))}
            </div>
          </Card>

          <form onSubmit={handleSubmitReply} className="space-y-2">
            <Textarea
              label={t('community.replyLabel')}
              placeholder={t('community.replyPlaceholder')}
              rows={3}
              maxLength={1500}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
            />
            <div className="flex justify-end">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                isSubmitting={isSubmitting}
                leftIcon={<Send className="h-3.5 w-3.5" />}
              >
                {t('community.sendCommentCta')}
              </Button>
            </div>
          </form>

          <DataStateBoundary
            loading={isLoading}
            error={loadError}
            onRetry={() => void loadComments()}
            isEmpty={!isLoading && !loadError && comments.length === 0}
            emptyTitle={t('community.commentsEmptyTitle')}
            emptyDescription={t('community.commentsEmptyDesc')}
          >
            <div className="space-y-2.5">
              {comments.map((comment) => {
                const isOwn = comment.authorId === currentUserId;
                const authorLabel = isOwn
                  ? currentUserName
                  : `Akademi Öğrencisi · #${comment.authorId.slice(0, 6)}`;
                return (
                  <Card key={comment.id} padding="sm" className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
                        {authorLabel}
                      </span>
                      <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                        {comment.createdAt &&
                        typeof comment.createdAt.toDate === 'function'
                          ? formatDateTimeTr(comment.createdAt.toDate())
                          : ''}
                      </span>
                    </div>
                    <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] whitespace-pre-wrap">
                      {comment.body}
                    </p>
                    <div className="flex items-center justify-between pt-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        leftIcon={<Heart className="h-3.5 w-3.5" />}
                        onClick={() => void handleLikeComment(comment)}
                      >
                        {formatNumber(comment.likesCount ?? 0)}
                      </Button>
                      {isOwn && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t('common.delete')}
                          onClick={() => setCommentToDelete(comment)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[var(--status-danger)]" />
                        </Button>
                      )}
                    </div>
                  </Card>
                );
              })}

              {hasMore && (
                <div className="flex justify-center pt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    isSubmitting={isLoadingMore}
                    onClick={() => void handleLoadMore()}
                  >
                    {t('community.loadMoreCommentsCta')}
                  </Button>
                </div>
              )}
            </div>
          </DataStateBoundary>
        </div>
      </Drawer>

      <ConfirmModal
        open={Boolean(commentToDelete)}
        onClose={() => setCommentToDelete(null)}
        onConfirm={handleConfirmDeleteComment}
        isSubmitting={isSubmitting}
        title={t('community.deleteCommentConfirmTitle')}
        description={t('community.deleteCommentConfirmDesc')}
        confirmLabel={t('common.delete')}
      />
    </>
  );
};
