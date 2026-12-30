// FILE: src/pages/student/community/CommunityProfilePanel.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  FileText,
  Flame,
  Heart,
  MessageSquare,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import { Badge, Button, Card, DataStateBoundary } from '@/components/ui';
import {
  communityService,
  hasAcceptedCommunityRules,
} from '@/lib/services/community.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CommunityPostDoc } from '@/lib/types/domains/engagement';
import type { UserDoc } from '@/lib/types/domains/identity';
import { CommunityPostCard } from './CommunityPostCard';

export interface CommunityProfilePanelProps {
  currentUserId: string;
  currentUserName: string;
  profile: UserDoc | null;
  onOpenRules: () => void;
  onCreatePost: () => void;
  onEditPost: (post: CommunityPostDoc) => void;
  onDeletePost: (post: CommunityPostDoc) => void;
  onOpenComments: (post: CommunityPostDoc) => void;
}

export const CommunityProfilePanel: React.FC<CommunityProfilePanelProps> = ({
  currentUserId,
  currentUserName,
  profile,
  onOpenRules,
  onCreatePost,
  onEditPost,
  onDeletePost,
  onOpenComments,
}) => {
  const { formatNumber } = useI18nStore();
  const [myPosts, setMyPosts] = useState<CommunityPostDoc[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMyPosts = useCallback(async () => {
    if (!currentUserId) {
      setMyPosts([]);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const items = await communityService.listUserCommunityPosts(
        currentUserId,
        40
      );
      setMyPosts(items);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Topluluk profil gönderileri yüklenemedi.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [currentUserId]);

  useEffect(() => {
    void loadMyPosts();
  }, [loadMyPosts]);

  const stats = useMemo(() => {
    let totalLikes = 0;
    let totalComments = 0;
    let blogCount = 0;
    for (const p of myPosts) {
      totalLikes += Number(p.likesCount ?? 0);
      totalComments += Number(p.commentsCount ?? 0);
      if (p.postType === 'blog') blogCount += 1;
    }
    return {
      postsCount: myPosts.length,
      totalLikes,
      totalComments,
      blogCount,
    };
  }, [myPosts]);

  const rulesAccepted = hasAcceptedCommunityRules(profile);
  const totalXp = Number(profile?.xp ?? 0);
  const streakDays = Number(profile?.streakInfo?.currentStreak ?? 0);

  return (
    <div className="space-y-[var(--space-6)]">
      <Card padding="md">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="h-14 w-14 rounded-full bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] font-bold text-[length:var(--text-lg)] flex items-center justify-center shrink-0">
              {currentUserName.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)] truncate">
                  {currentUserName}
                </h2>
                {rulesAccepted ? (
                  <Badge tone="success" size="sm">
                    Kurallar Onaylı
                  </Badge>
                ) : (
                  <Badge tone="warning" size="sm">
                    Kurallar Bekliyor
                  </Badge>
                )}
              </div>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {profile?.studentProfile?.targetExamLevelIds?.[0] ||
                profile?.studentProfile?.trackId
                  ? `Hedef Sınav: ${profile.studentProfile.targetExamLevelIds?.[0] ?? profile.studentProfile.trackId}`
                  : 'FocusON Akademi Topluluk Üyesi'}
                {profile?.city ? ` · ${profile.city}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              leftIcon={<ShieldCheck className="h-4 w-4" />}
              onClick={onOpenRules}
            >
              Topluluk Kuralları
            </Button>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={onCreatePost}
            >
              Yeni Paylaşım
            </Button>
          </div>
        </div>

        <div className="mt-5 pt-4 border-t border-[var(--border-subtle)] grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="space-y-1">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)] flex items-center gap-1.5">
              <Award className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              Toplam XP
            </span>
            <p className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)] tabular-nums">
              {formatNumber(totalXp)}
            </p>
          </div>

          <div className="space-y-1">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)] flex items-center gap-1.5">
              <Flame className="h-3.5 w-3.5 text-[var(--status-warning)]" />
              Aktif Seri
            </span>
            <p className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)] tabular-nums">
              {streakDays} gün
            </p>
          </div>

          <div className="space-y-1">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)] flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
              Paylaşımlarım
            </span>
            <p className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)] tabular-nums">
              {formatNumber(stats.postsCount)}
            </p>
          </div>

          <div className="space-y-1">
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)] flex items-center gap-1.5">
              <Heart className="h-3.5 w-3.5 text-[var(--status-danger)]" />
              Alınan Beğeni / Yorum
            </span>
            <p className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)] tabular-nums">
              {formatNumber(stats.totalLikes)} / {formatNumber(stats.totalComments)}
            </p>
          </div>
        </div>
      </Card>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-[var(--accent-primary)]" />
            Paylaşım Geçmişim ({formatNumber(myPosts.length)})
          </h3>
          {stats.blogCount > 0 && (
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)] flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5 text-[var(--status-success)]" />
              {stats.blogCount} blog yazısı
            </span>
          )}
        </div>

        <DataStateBoundary
          loading={isLoading}
          error={error}
          onRetry={() => void loadMyPosts()}
          isEmpty={!isLoading && !error && myPosts.length === 0}
          emptyTitle="Henüz topluluk paylaşımın yok"
          emptyDescription="Forumda soru sorabilir, çalışma grubu kurabilir, Google Drive notlarını paylaşabilir veya blog yazısı gönderebilirsin."
          emptyActionLabel="İlk Paylaşımını Oluştur"
          onEmptyAction={onCreatePost}
        >
          <div className="grid grid-cols-1 gap-[var(--space-4)]">
            {myPosts.map((post) => (
              <CommunityPostCard
                key={post.id}
                post={post}
                currentUserId={currentUserId}
                currentUserName={currentUserName}
                showModerationBadge
                onEdit={onEditPost}
                onRequestDelete={onDeletePost}
                onRequestFlag={() => undefined}
                onTagToggle={() => undefined}
                onLike={() => undefined}
                onOpenComments={onOpenComments}
              />
            ))}
          </div>
        </DataStateBoundary>
      </section>
    </div>
  );
};
