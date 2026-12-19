// FILE: src/pages/student/community/CommunityPostCard.tsx
import React from 'react';
import { Edit2, Flag, Heart, MessageSquare, Trash2 } from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CommunityPostDoc } from '@/lib/types/domains/engagement';
import { formatDateTimeTr } from '@/lib/utils/date';

interface CommunityPostCardProps {
  post: CommunityPostDoc;
  currentUserId: string;
  currentUserName: string;
  onEdit: (post: CommunityPostDoc) => void;
  onRequestDelete: (post: CommunityPostDoc) => void;
  onRequestFlag: (post: CommunityPostDoc) => void;
  onTagToggle: (tag: string) => void;
  onLike: (post: CommunityPostDoc) => void;
  onOpenComments: (post: CommunityPostDoc) => void;
}

export const CommunityPostCard: React.FC<CommunityPostCardProps> = ({
  post,
  currentUserId,
  currentUserName,
  onEdit,
  onRequestDelete,
  onRequestFlag,
  onTagToggle,
  onLike,
  onOpenComments,
}) => {
  const { t, formatNumber } = useI18nStore();
  const isOwn = post.authorId === currentUserId;
  const authorLabel = isOwn
    ? currentUserName
    : `Akademi Öğrencisi · #${post.authorId.slice(0, 6)}`;

  return (
    <Card padding="md" className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="accent">{t(`community.type_${post.postType}`)}</Badge>
            <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-primary)]">
              {authorLabel}
            </span>
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {post.createdAt && typeof post.createdAt.toDate === 'function'
                ? formatDateTimeTr(post.createdAt.toDate())
                : ''}
            </span>
          </div>
          {post.title && (
            <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
              {post.title}
            </h2>
          )}
        </div>

        <div className="flex items-center gap-1">
          {isOwn && (
            <>
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('common.edit')}
                onClick={() => onEdit(post)}
              >
                <Edit2 className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('common.delete')}
                onClick={() => onRequestDelete(post)}
              >
                <Trash2 className="h-4 w-4 text-[var(--status-danger)]" />
              </Button>
            </>
          )}
          {!isOwn && (
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('community.flagPostCta')}
              onClick={() => onRequestFlag(post)}
            >
              <Flag className="h-4 w-4 text-[var(--status-warning)]" />
            </Button>
          )}
        </div>
      </div>

      <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
        {post.body}
      </p>

      {(post.tags ?? []).length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {post.tags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => onTagToggle(tag)}
              className="text-[length:var(--text-xs)] px-2 py-0.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface-muted)] text-[var(--accent-primary)] hover:bg-[var(--accent-primary-soft)] transition-colors cursor-pointer"
            >
              #{tag}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[var(--border-subtle)]">
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<Heart className="h-4 w-4" />}
          onClick={() => onLike(post)}
        >
          {formatNumber(post.likesCount ?? 0)}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<MessageSquare className="h-4 w-4" />}
          onClick={() => onOpenComments(post)}
        >
          {t('community.commentsButton', {
            count: formatNumber(post.commentsCount ?? 0),
          })}
        </Button>
      </div>
    </Card>
  );
};
