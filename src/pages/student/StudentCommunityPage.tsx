// FILE: src/pages/student/StudentCommunityPage.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  BookOpen,
  FileUp,
  Globe2,
  MessageSquare,
  Plus,
  Search,
  ShieldCheck,
  Trophy,
  UserCircle2,
  Users,
  UsersRound,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  DataStateBoundary,
  Input,
  Tabs,
  toast,
  type TabItem,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  COMMUNITY_SECTION_POST_TYPES,
  communityService,
  hasAcceptedCommunityRules,
  type CommunityPostType,
  type CommunitySectionKey,
} from '@/lib/services/community.service';
import { authStore, useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CommunityPostDoc } from '@/lib/types/domains/engagement';
import { CommunityLeaderboardPanel } from './community/CommunityLeaderboardPanel';
import { CommunityPostCard } from './community/CommunityPostCard';
import { CommunityProfilePanel } from './community/CommunityProfilePanel';
import { CommunityRulesModal } from './community/CommunityRulesModal';
import { CreateCommunityPostModal } from './community/CreateCommunityPostModal';
import { PostCommentsDrawer } from './community/PostCommentsDrawer';

type CommunityTopTab = 'global' | 'org' | 'profile';

const SECTION_DEFAULT_POST_TYPE: Record<
  Exclude<CommunitySectionKey, 'leaderboard'>,
  CommunityPostType
> = {
  forum: 'forum',
  study_groups: 'study_group',
  file_share: 'file_share',
  blog: 'blog',
};

const SUB_SECTIONS: ReadonlyArray<{
  key: CommunitySectionKey;
  label: string;
  icon: React.ReactNode;
}> = [
  { key: 'leaderboard', label: 'Şampiyonlar Ligi', icon: <Trophy className="h-4 w-4" /> },
  { key: 'forum', label: 'Forum', icon: <MessageSquare className="h-4 w-4" /> },
  { key: 'study_groups', label: 'Çalışma Grupları', icon: <UsersRound className="h-4 w-4" /> },
  { key: 'file_share', label: 'Dosya Paylaşımı', icon: <FileUp className="h-4 w-4" /> },
  { key: 'blog', label: 'Blog', icon: <BookOpen className="h-4 w-4" /> },
];

export const StudentCommunityPage: React.FC<PageComponentProps> = () => {
  const { t } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const currentUserId = firebaseUser?.uid ?? '';
  const studentOrgId =
    profile?.activeCourseOrgId ?? profile?.activeCoachOrgId ?? null;
  const currentUserName = useMemo(() => {
    const full = `${profile?.firstName ?? ''} ${profile?.lastName ?? ''}`.trim();
    return full || profile?.username || t('community.youAuthorLabel');
  }, [profile?.firstName, profile?.lastName, profile?.username, t]);

  const [topTab, setTopTab] = useState<CommunityTopTab>('global');
  const [activeSection, setActiveSection] =
    useState<CommunitySectionKey>('forum');
  const [tagFilter, setTagFilter] = useState('');
  const [searchText, setSearchText] = useState('');

  const [posts, setPosts] = useState<CommunityPostDoc[]>([]);
  const [cursor, setCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [rulesModalOpen, setRulesModalOpen] = useState(false);
  const [pendingActionAfterRules, setPendingActionAfterRules] =
    useState<boolean>(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<CommunityPostDoc | null>(null);
  const [commentsPost, setCommentsPost] = useState<CommunityPostDoc | null>(
    null
  );
  const [postToDelete, setPostToDelete] = useState<CommunityPostDoc | null>(
    null
  );
  const [postToFlag, setPostToFlag] = useState<CommunityPostDoc | null>(null);
  const [isMutating, setIsMutating] = useState(false);

  const rulesAccepted = hasAcceptedCommunityRules(profile);
  const activeOrgId = topTab === 'org' ? studentOrgId : null;
  const isFeedSection = topTab !== 'profile' && activeSection !== 'leaderboard';

  const activePostTypes = useMemo(() => {
    if (activeSection === 'leaderboard') return undefined;
    return COMMUNITY_SECTION_POST_TYPES[activeSection];
  }, [activeSection]);

  const loadPosts = useCallback(async () => {
    if (!isFeedSection) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    try {
      const page = await communityService.listCommunityPostsPaginated({
        orgId: activeOrgId,
        postTypes: activePostTypes,
        tag: tagFilter,
        searchText,
        limit: 20,
      });
      setPosts(page.items);
      setCursor(page.lastCursor);
      setHasMore(page.hasMore);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : t('community.loadError')
      );
    } finally {
      setIsLoading(false);
    }
  }, [activeOrgId, activePostTypes, isFeedSection, searchText, t, tagFilter]);

  useEffect(() => {
    void loadPosts();
  }, [loadPosts]);

  const requestOpenCreateModal = (): void => {
    if (!rulesAccepted) {
      setPendingActionAfterRules(true);
      setRulesModalOpen(true);
      return;
    }
    setEditingPost(null);
    setCreateModalOpen(true);
  };

  const handleLoadMore = async (): Promise<void> => {
    if (!cursor || isLoadingMore || !isFeedSection) return;
    setIsLoadingMore(true);
    try {
      const next = await communityService.listCommunityPostsPaginated({
        orgId: activeOrgId,
        postTypes: activePostTypes,
        tag: tagFilter,
        searchText,
        limit: 20,
        cursor,
      });
      setPosts((prev) => [...prev, ...next.items]);
      setCursor(next.lastCursor);
      setHasMore(next.hasMore);
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleLikePost = async (post: CommunityPostDoc): Promise<void> => {
    setPosts((prev) =>
      prev.map((p) =>
        p.id === post.id ? { ...p, likesCount: (p.likesCount ?? 0) + 1 } : p
      )
    );
    try {
      await communityService.likeCommunityPost(post.id, 1);
    } catch {
      await loadPosts();
    }
  };

  const handleConfirmDeletePost = async (): Promise<void> => {
    if (!postToDelete || isMutating) return;
    setIsMutating(true);
    try {
      await communityService.softDeleteCommunityPost(
        postToDelete.id,
        postToDelete.orgId
      );
      setPosts((prev) => prev.filter((p) => p.id !== postToDelete.id));
      setPostToDelete(null);
      toast.success(t('community.postDeletedToast'));
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('community.postDeleteError')
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleConfirmFlagPost = async (): Promise<void> => {
    if (!postToFlag || !currentUserId || isMutating) return;
    setIsMutating(true);
    try {
      await communityService.flagCommunityPost(postToFlag, currentUserId);
      setPosts((prev) => prev.filter((p) => p.id !== postToFlag.id));
      setPostToFlag(null);
      toast.success(t('community.postFlaggedToast'));
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('community.postFlagError')
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleCommentCountChanged = (postId: string, delta: number): void => {
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? { ...p, commentsCount: Math.max(0, (p.commentsCount ?? 0) + delta) }
          : p
      )
    );
    setCommentsPost((prev) =>
      prev && prev.id === postId
        ? {
            ...prev,
            commentsCount: Math.max(0, (prev.commentsCount ?? 0) + delta),
          }
        : prev
    );
  };

  const topTabs: TabItem<CommunityTopTab>[] = useMemo(
    () => [
      {
        key: 'global',
        label: t('community.tabGlobal'),
        icon: <Globe2 className="h-4 w-4" />,
      },
      {
        key: 'org',
        label: t('community.tabOrg'),
        icon: <Users className="h-4 w-4" />,
        disabled: !studentOrgId,
      },
      {
        key: 'profile',
        label: 'Topluluk Profilim',
        icon: <UserCircle2 className="h-4 w-4" />,
      },
    ],
    [studentOrgId, t]
  );

  const defaultPostType: CommunityPostType =
    activeSection === 'leaderboard'
      ? 'forum'
      : SECTION_DEFAULT_POST_TYPE[activeSection];

  return (
    <div className="space-y-[var(--space-6)]">
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
            {t('community.pageTitle')}
          </h1>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            {t('community.pageSubtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<ShieldCheck className="h-4 w-4" />}
            onClick={() => {
              setPendingActionAfterRules(false);
              setRulesModalOpen(true);
            }}
          >
            Topluluk Kuralları
          </Button>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={requestOpenCreateModal}
          >
            {t('community.newPostCta')}
          </Button>
        </div>
      </header>

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <Tabs
          items={topTabs}
          activeKey={topTab}
          onChange={setTopTab}
          ariaLabel={t('community.scopeTabsAria')}
        />
        {!studentOrgId && (
          <Badge tone="neutral">{t('community.noOrgFeedHint')}</Badge>
        )}
      </div>

      {topTab === 'profile' ? (
        <CommunityProfilePanel
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          profile={profile}
          onOpenRules={() => {
            setPendingActionAfterRules(false);
            setRulesModalOpen(true);
          }}
          onCreatePost={requestOpenCreateModal}
          onEditPost={(target) => {
            setEditingPost(target);
            setCreateModalOpen(true);
          }}
          onDeletePost={setPostToDelete}
          onOpenComments={setCommentsPost}
        />
      ) : (
        <div className="space-y-[var(--space-5)]">
          {/* Genel & Kurum Alt Modül Navigasyonu */}
          <nav
            aria-label="Topluluk alt bölümleri"
            className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-[var(--border-subtle)]"
          >
            {SUB_SECTIONS.map((sec) => {
              const isSelected = activeSection === sec.key;
              return (
                <button
                  key={sec.key}
                  type="button"
                  onClick={() => setActiveSection(sec.key)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 text-[length:var(--text-sm)] font-medium rounded-t-[var(--radius-md)] border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-[var(--accent-primary)] text-[var(--accent-primary)] bg-[var(--accent-primary-soft)]/50'
                      : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  {sec.icon}
                  <span>{sec.label}</span>
                </button>
              );
            })}
          </nav>

          {activeSection === 'leaderboard' ? (
            <CommunityLeaderboardPanel
              orgId={activeOrgId}
              currentUserId={currentUserId}
            />
          ) : (
            <div className="space-y-[var(--space-4)]">
              <Card padding="sm">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <Input
                    placeholder={t('community.searchPlaceholder')}
                    leftAddon={<Search className="h-4 w-4" />}
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                  />
                  <Input
                    placeholder={t('community.tagFilterPlaceholder')}
                    value={tagFilter}
                    onChange={(e) => setTagFilter(e.target.value)}
                  />
                </div>
              </Card>

              <DataStateBoundary
                loading={isLoading}
                error={loadError}
                onRetry={() => void loadPosts()}
                isEmpty={!isLoading && !loadError && posts.length === 0}
                emptyTitle={t('community.emptyTitle')}
                emptyDescription={t('community.emptyDesc')}
                emptyActionLabel={t('community.newPostCta')}
                onEmptyAction={requestOpenCreateModal}
              >
                <div className="grid grid-cols-1 gap-[var(--space-4)]">
                  {posts.map((post) => (
                    <CommunityPostCard
                      key={post.id}
                      post={post}
                      currentUserId={currentUserId}
                      currentUserName={currentUserName}
                      onEdit={(target) => {
                        setEditingPost(target);
                        setCreateModalOpen(true);
                      }}
                      onRequestDelete={setPostToDelete}
                      onRequestFlag={setPostToFlag}
                      onTagToggle={(tag) =>
                        setTagFilter((prev) => (prev === tag ? '' : tag))
                      }
                      onLike={(target) => void handleLikePost(target)}
                      onOpenComments={setCommentsPost}
                    />
                  ))}

                  {hasMore && (
                    <div className="flex justify-center pt-2">
                      <Button
                        variant="outline"
                        isSubmitting={isLoadingMore}
                        onClick={() => void handleLoadMore()}
                      >
                        {t('community.loadMorePostsCta')}
                      </Button>
                    </div>
                  )}
                </div>
              </DataStateBoundary>
            </div>
          )}
        </div>
      )}

      <CommunityRulesModal
        open={rulesModalOpen}
        onClose={() => {
          setRulesModalOpen(false);
          setPendingActionAfterRules(false);
        }}
        userId={currentUserId}
        alreadyAccepted={rulesAccepted}
        onAccepted={() => {
          void authStore.reloadProfile();
          if (pendingActionAfterRules) {
            setPendingActionAfterRules(false);
            setEditingPost(null);
            setCreateModalOpen(true);
          }
        }}
      />

      <CreateCommunityPostModal
        open={createModalOpen}
        onClose={() => {
          setCreateModalOpen(false);
          setEditingPost(null);
        }}
        authorId={currentUserId}
        orgId={activeOrgId}
        defaultPostType={defaultPostType}
        editingPost={editingPost}
        onSaved={loadPosts}
      />

      <PostCommentsDrawer
        open={Boolean(commentsPost)}
        onClose={() => setCommentsPost(null)}
        post={commentsPost}
        currentUserId={currentUserId}
        currentUserName={currentUserName}
        onCommentCountChanged={handleCommentCountChanged}
      />

      <ConfirmModal
        open={Boolean(postToDelete)}
        onClose={() => setPostToDelete(null)}
        onConfirm={handleConfirmDeletePost}
        isSubmitting={isMutating}
        title={t('community.deletePostConfirmTitle')}
        description={t('community.deletePostConfirmDesc')}
        confirmLabel={t('common.delete')}
      />

      <ConfirmModal
        open={Boolean(postToFlag)}
        onClose={() => setPostToFlag(null)}
        onConfirm={handleConfirmFlagPost}
        isSubmitting={isMutating}
        title={t('community.flagPostConfirmTitle')}
        description={t('community.flagPostConfirmDesc')}
        confirmLabel={t('community.flagPostCta')}
      />
    </div>
  );
};

export default StudentCommunityPage;
