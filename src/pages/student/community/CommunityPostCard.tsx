// FILE: src/pages/student/community/CommunityPostCard.tsx
import React from 'react';
import {
  Edit2,
  ExternalLink,
  Flag,
  FolderOpen,
  Heart,
  MessageSquare,
  Trash2,
} from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CommunityPostDoc } from '@/lib/types/domains/engagement';
import { formatDateTimeTr } from '@/lib/utils/date';

const POST_TYPE_FALLBACK_LABELS: Record<string, string> = {
  forum: 'Forum',
  study_group: 'Çalışma Grubu',
  file_share: 'Dosya Paylaşımı',
  blog: 'Blog',
  question_help: 'Soru Yardımı',
  motivation: 'Motivasyon',
  exam_strategy: 'Sınav Stratejisi',
  resource_review: 'Kaynak İncelemesi',
  discussion: 'Tartışma',
};

interface CommunityPostCardProps {
  post: CommunityPostDoc;
  currentUserId: string;
  currentUserName: string;
  showModerationBadge?: boolean;
  onEdit: (post: CommunityPostDoc) => void;
  onRequestDelete: (post: CommunityPostDoc) => void;
  onRequestFlag: (post: CommunityPostDoc) => void;
  onTagToggle: (tag: string) => void;
  onLike: (post: CommunityPostDoc) => void;
  onOpenComments: (post: CommunityPostDoc) => void;
}

function getModerationBadgeProps(status: string): {
  tone: 'success' | 'warning' | 'danger' | 'neutral';
  label: string;
} {
  if (status === 'approved') return { tone: 'success', label: 'Yayında' };
  if (status === 'pending') return { tone: 'warning', label: 'Onay Bekliyor' };
  if (status === 'flagged') return { tone: 'warning', label: 'İncelemede' };
  if (status === 'rejected') return { tone: 'danger', label: 'Reddedildi' };
  return { tone: 'neutral', label: status };
}

function formatAttachmentLabel(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes('drive.google.com')) {
      return 'Google Drive Dosyası';
    }
    if (parsed.hostname.includes('docs.google.com')) {
      return 'Google Doküman / Tablo';
    }
    const seg = parsed.pathname.split('/').filter(Boolean).pop();
    return seg ? decodeURIComponent(seg).slice(0, 48) : parsed.hostname;
  } catch {
    return 'Ekli Dosya / Bağlantı';
  }
}

export const CommunityPostCard: React.FC<CommunityPostCardProps> = ({
  post,
  currentUserId,
  currentUserName,
  showModerationBadge = false,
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

  const typeKey = `community.type_${post.postType}`;
  const translatedType = t(typeKey);
  const typeLabel =
    translatedType && translatedType !== typeKey
      ? translatedType
      : POST_TYPE_FALLBACK_LABELS[post.postType] ?? post.postType;

  const modBadge = showModerationBadge
    ? getModerationBadgeProps(post.moderationStatus)
    : null;

  return (
    <Card padding="md" className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="accent" size="sm">
              {typeLabel}
            </Badge>
            {post.orgId && (
              <Badge tone="info" size="sm">
                Kurum
              </Badge>
            )}
            {modBadge && (
              <Badge tone={modBadge.tone} size="sm">
                {modBadge.label}
              </Badge>
            )}
            <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-primary)]">
              {authorLabel}
            </span>
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)] tabular-nums">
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

      {(post.mediaUrls ?? []).length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {post.mediaUrls.map((url) => (
            <a
              key={url}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] hover:border-[var(--accent-primary)] text-[length:var(--text-xs)] font-medium text-[var(--text-primary)] transition-colors"
            >
              <FolderOpen className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />
              <span className="truncate max-w-[220px]">
                {formatAttachmentLabel(url)}
              </span>
              <ExternalLink className="h-3 w-3 text-[var(--text-muted)] shrink-0" />
            </a>
          ))}
        </div>
      )}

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
          <span className="tabular-nums">{formatNumber(post.likesCount ?? 0)}</span>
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
