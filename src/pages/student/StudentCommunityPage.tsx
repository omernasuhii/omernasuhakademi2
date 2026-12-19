// FILE: src/pages/student/StudentCommunityPage.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Globe2, Plus, Search, Users } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  DataStateBoundary,
  Input,
  Select,
  Tabs,
  toast,
  type SelectOption,
  type TabItem,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  COMMUNITY_POST_TYPES,
  communityService,
  type CommunityPostType,
} from '@/lib/services/community.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CommunityPostDoc } from '@/lib/types/domains/engagement';
import { CommunityPostCard } from './community/CommunityPostCard';
import { CreateCommunityPostModal } from './community/CreateCommunityPostModal';
import { PostCommentsDrawer } from './community/PostCommentsDrawer';

type CommunityScopeTab = 'global' | 'org';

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

  const [scopeTab, setScopeTab] = useState<CommunityScopeTab>('global');
  const [postTypeFilter, setPostTypeFilter] = useState<CommunityPostType | 'all'>(
    'all'
  );
  const [tagFilter, setTagFilter] = useState('');
  const [searchText, setSearchText] = useState('');

  const [posts, setPosts] = useState<CommunityPostDoc[]>([]);
  const [cursor, setCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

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

  const activeOrgId = scopeTab === 'org' ? studentOrgId : null;

  const loadPosts = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const page = await communityService.listCommunityPostsPaginated({
        orgId: activeOrgId,
        postType: postTypeFilter,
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
  }, [activeOrgId, postTypeFilter, searchText, t, tagFilter]);

  useEffect(() => {
    void loadPosts();
  }, [loadPosts]);

  const handleLoadMore = async (): Promise<void> => {
    if (!cursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const next = await communityService.listCommunityPostsPaginated({
        orgId: activeOrgId,
        postType: postTypeFilter,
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

  const scopeTabs: TabItem<CommunityScopeTab>[] = useMemo(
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
    ],
    [studentOrgId, t]
  );

  const typeOptions: SelectOption[] = useMemo(
    () => [
      { value: 'all', label: t('community.filterAllTypes') },
      ...COMMUNITY_POST_TYPES.map((typeKey) => ({
        value: typeKey,
        label: t(`community.type_${typeKey}`),
      })),
    ],
    [t]
  );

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
        <Button
          variant="primary"
          leftIcon={<Plus className="h-4 w-4" />}
          onClick={() => {
            setEditingPost(null);
            setCreateModalOpen(true);
          }}
        >
          {t('community.newPostCta')}
        </Button>
      </header>

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <Tabs
          items={scopeTabs}
          activeKey={scopeTab}
          onChange={setScopeTab}
          ariaLabel={t('community.scopeTabsAria')}
        />
        {!studentOrgId && (
          <Badge tone="neutral">{t('community.noOrgFeedHint')}</Badge>
        )}
      </div>

      <Card padding="sm">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <Input
            placeholder={t('community.searchPlaceholder')}
            leftAddon={<Search className="h-4 w-4" />}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
          <Select
            value={postTypeFilter}
            options={typeOptions}
            onChange={(e) =>
              setPostTypeFilter(e.target.value as CommunityPostType | 'all')
            }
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
        onEmptyAction={() => {
          setEditingPost(null);
          setCreateModalOpen(true);
        }}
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

      <CreateCommunityPostModal
        open={createModalOpen}
        onClose={() => {
          setCreateModalOpen(false);
          setEditingPost(null);
        }}
        authorId={currentUserId}
        orgId={activeOrgId}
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
