// FILE: src/pages/admin/media/AdminCmsModerationTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Clock,
  FileText,
  Globe,
  MessageSquare,
  RefreshCw,
  Search,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import {
  Badge,
  type BadgeTone,
  Button,
  Card,
  ConfirmModal,
  DataStateBoundary,
  EmptyState,
  Input,
  Select,
  Tabs,
  toast,
} from '@/components/ui';
import { useUserNamesMap } from '@/lib/hooks/useUserNamesMap';
import {
  communityService,
  resolveUserLabel,
  type AdminCmsAuthorRow,
  type AdminCmsCommentItem,
  type CommunityPostType,
} from '@/lib/services';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CommunityPostDoc } from '@/lib/types/domains/engagement';

type CmsSubTab = 'posts' | 'authors' | 'comments';
type ScopeFilter = 'all' | 'global' | 'org';
type ModerationFilter = 'all' | 'pending' | 'approved' | 'flagged' | 'rejected';

const POST_TYPE_LABELS: Record<string, string> = {
  blog: 'Blog',
  forum: 'Forum',
  study_group: 'Çalışma Grubu',
  file_share: 'Dosya Paylaşımı',
  question: 'Soru',
  resource: 'Kaynak',
  discussion: 'Tartışma',
  achievement: 'Başarı',
};

const MODERATION_META: Record<
  string,
  { label: string; tone: BadgeTone }
> = {
  approved: { label: 'Onaylı', tone: 'success' },
  pending: { label: 'Onay Bekliyor', tone: 'warning' },
  flagged: { label: 'Şikayet / İnceleme', tone: 'danger' },
  rejected: { label: 'Reddedildi', tone: 'neutral' },
};

function formatPostDate(
  value: CommunityPostDoc['createdAt'] | AdminCmsCommentItem['createdAt']
): string {
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof value.toDate === 'function'
  ) {
    return value.toDate().toLocaleString('tr-TR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return '—';
}

export interface AdminCmsModerationTabProps {
  onDataChanged?: () => void;
}

export function AdminCmsModerationTab({
  onDataChanged,
}: AdminCmsModerationTabProps) {
  const { t } = useI18nStore();
  const { firebaseUser } = useAuthStore();

  const [subTab, setSubTab] = useState<CmsSubTab>('posts');
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('all');
  const [typeFilter, setTypeFilter] = useState<CommunityPostType | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<ModerationFilter>('all');
  const [searchText, setSearchText] = useState('');

  const [posts, setPosts] = useState<CommunityPostDoc[]>([]);
  const [comments, setComments] = useState<AdminCmsCommentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingComments, setLoadingComments] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const [busyPostId, setBusyPostId] = useState<string | null>(null);
  const [postToDelete, setPostToDelete] = useState<CommunityPostDoc | null>(null);
  const [commentToDelete, setCommentToDelete] =
    useState<AdminCmsCommentItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadPosts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await communityService.listAdminCmsPosts({
        scope: scopeFilter,
        postType: typeFilter,
        moderationStatus: statusFilter,
        searchText: searchText.trim() || undefined,
        limit: 80,
      });
      setPosts(items);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [scopeFilter, searchText, statusFilter, typeFilter]);

  useEffect(() => {
    void loadPosts();
  }, [loadPosts]);

  const loadComments = useCallback(async (sourcePosts: readonly CommunityPostDoc[]) => {
    setLoadingComments(true);
    try {
      const list = await communityService.listAdminCmsComments(sourcePosts, 12);
      setComments(list);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Yorumlar yüklenemedi.'
      );
    } finally {
      setLoadingComments(false);
    }
  }, []);

  useEffect(() => {
    if (subTab === 'comments' && posts.length > 0) {
      void loadComments(posts);
    }
  }, [subTab, posts, loadComments]);

  const authors = useMemo<AdminCmsAuthorRow[]>(
    () => communityService.buildAdminCmsAuthors(posts),
    [posts]
  );

  const allUids = useMemo(() => {
    const set = new Set<string>();
    for (const p of posts) if (p.authorId) set.add(p.authorId);
    for (const c of comments) if (c.authorId) set.add(c.authorId);
    return Array.from(set);
  }, [posts, comments]);

  const userNamesMap = useUserNamesMap(allUids);

  const pendingCount = useMemo(
    () =>
      posts.filter(
        (p) =>
          p.moderationStatus === 'pending' || p.moderationStatus === 'flagged'
      ).length,
    [posts]
  );

  const handleModerate = async (
    post: CommunityPostDoc,
    nextStatus: 'approved' | 'rejected' | 'pending'
  ) => {
    if (!firebaseUser?.uid) return;
    setBusyPostId(post.id);
    try {
      await communityService.moderateCommunityPost({
        post,
        nextStatus,
        actorId: firebaseUser.uid,
      });
      setPosts((prev) =>
        prev.map((item) =>
          item.id === post.id ? { ...item, moderationStatus: nextStatus } : item
        )
      );
      toast.success(
        nextStatus === 'approved'
          ? 'İçerik onaylandı ve yayına alındı.'
          : nextStatus === 'rejected'
            ? 'İçerik reddedildi.'
            : 'İçerik inceleme kuyruğuna alındı.'
      );
      onDataChanged?.();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.unknown_error')
      );
    } finally {
      setBusyPostId(null);
    }
  };

  const handleConfirmDeletePost = async () => {
    if (!postToDelete) return;
    setIsDeleting(true);
    try {
      await communityService.softDeleteCommunityPost(
        postToDelete.id,
        postToDelete.orgId
      );
      setPosts((prev) => prev.filter((p) => p.id !== postToDelete.id));
      toast.success('İçerik arşivlendi (soft-delete).');
      setPostToDelete(null);
      onDataChanged?.();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const handleConfirmDeleteComment = async () => {
    if (!commentToDelete) return;
    setIsDeleting(true);
    try {
      await communityService.softDeletePostComment(
        commentToDelete.postId,
        commentToDelete.id,
        commentToDelete.orgId
      );
      setComments((prev) => prev.filter((c) => c.id !== commentToDelete.id));
      toast.success('Yorum kaldırıldı.');
      setCommentToDelete(null);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[length:var(--text-lg)] font-semibold text-[var(--text-primary)]">
            Blog & Topluluk CMS Yönetimi
          </h2>
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            Genel platform ve kurumlara ait blog yazıları, forum paylaşımları,
            yazarlar ve yorumları tek merkezden onaylayın veya denetleyin.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {pendingCount > 0 && (
            <Badge tone="warning" icon={<Clock className="h-3.5 w-3.5" />}>
              {pendingCount} içerik onay/inceleme bekliyor
            </Badge>
          )}
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<RefreshCw className="h-4 w-4" />}
            loading={loading}
            onClick={() => void loadPosts()}
          >
            {t('common.refresh')}
          </Button>
        </div>
      </div>

      <Tabs<CmsSubTab>
        activeKey={subTab}
        onChange={setSubTab}
        items={[
          {
            key: 'posts',
            label: 'Blog & Gönderiler',
            icon: <FileText className="h-4 w-4" />,
            badgeCount: posts.length,
          },
          {
            key: 'authors',
            label: 'Yazarlar',
            icon: <Users className="h-4 w-4" />,
            badgeCount: authors.length,
          },
          {
            key: 'comments',
            label: 'Yorumlar',
            icon: <MessageSquare className="h-4 w-4" />,
            badgeCount: comments.length,
          },
        ]}
      />

      {/* Filtre Şeridi */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <Input
            placeholder="Başlık, içerik veya etiket ara..."
            className="pl-9"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </div>
        <Select
          value={scopeFilter}
          onChange={(e) => setScopeFilter(e.target.value as ScopeFilter)}
          options={[
            { value: 'all', label: 'Tüm Kapsamlar (Genel + Kurum)' },
            { value: 'global', label: 'Yalnızca Genel Platform' },
            { value: 'org', label: 'Yalnızca Kurum İçi' },
          ]}
        />
        <Select
          value={typeFilter}
          onChange={(e) =>
            setTypeFilter(e.target.value as CommunityPostType | 'all')
          }
          options={[
            { value: 'all', label: 'Tüm İçerik Türleri' },
            { value: 'blog', label: 'Blog Yazıları' },
            { value: 'forum', label: 'Forum' },
            { value: 'study_group', label: 'Çalışma Grupları' },
            { value: 'file_share', label: 'Dosya Paylaşımı' },
            { value: 'question', label: 'Soru' },
            { value: 'resource', label: 'Kaynak' },
            { value: 'discussion', label: 'Tartışma' },
            { value: 'achievement', label: 'Başarı' },
          ]}
        />
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as ModerationFilter)}
          options={[
            { value: 'all', label: 'Tüm Onay Durumları' },
            { value: 'pending', label: 'Onay Bekleyenler' },
            { value: 'flagged', label: 'Şikayet / İnceleme' },
            { value: 'approved', label: 'Onaylı Yayında' },
            { value: 'rejected', label: 'Reddedilenler' },
          ]}
        />
      </div>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={false}
        onRetry={() => void loadPosts()}
      >
        {subTab === 'posts' && (
          <div className="space-y-3">
            {posts.length === 0 ? (
              <EmptyState
                icon={<FileText className="h-8 w-8" />}
                title="Eşleşen içerik bulunamadı"
                description="Filtreleri genişleterek genel veya kurumsal topluluk ve blog gönderilerini görüntüleyebilirsiniz."
              />
            ) : (
              posts.map((post) => {
                const modMeta = MODERATION_META[post.moderationStatus] ?? {
                  label: post.moderationStatus,
                  tone: 'neutral' as BadgeTone,
                };
                const isBusy = busyPostId === post.id;
                const authorLabel = resolveUserLabel(
                  post.authorId,
                  userNamesMap
                );
                return (
                  <Card key={post.id} padding="sm" className="space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={modMeta.tone}>{modMeta.label}</Badge>
                          <Badge tone="info">
                            {POST_TYPE_LABELS[post.postType] ?? post.postType}
                          </Badge>
                          {post.orgId ? (
                            <Badge
                              tone="neutral"
                              icon={<Building2 className="h-3 w-3" />}
                            >
                              Kurum · #{post.orgId.slice(0, 6)}
                            </Badge>
                          ) : (
                            <Badge
                              tone="neutral"
                              icon={<Globe className="h-3 w-3" />}
                            >
                              Genel
                            </Badge>
                          )}
                        </div>
                        <h3 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                          {post.title?.trim() || 'Başlıksız Gönderi'}
                        </h3>
                        <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] line-clamp-3 whitespace-pre-wrap">
                          {post.body}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {post.moderationStatus !== 'approved' && (
                          <Button
                            size="sm"
                            variant="primary"
                            isSubmitting={isBusy}
                            leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                            onClick={() => void handleModerate(post, 'approved')}
                          >
                            Onayla
                          </Button>
                        )}
                        {post.moderationStatus !== 'rejected' && (
                          <Button
                            size="sm"
                            variant="secondary"
                            isSubmitting={isBusy}
                            leftIcon={<XCircle className="h-3.5 w-3.5" />}
                            onClick={() => void handleModerate(post, 'rejected')}
                          >
                            Reddet
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={isBusy}
                          leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                          onClick={() => setPostToDelete(post)}
                        >
                          Sil
                        </Button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)] text-[length:var(--text-xs)] text-[var(--text-muted)]">
                      <span>
                        Yazar: <strong className="text-[var(--text-secondary)]">{authorLabel}</strong> ·{' '}
                        {formatPostDate(post.createdAt)}
                      </span>
                      <span className="font-mono tabular-nums">
                        {post.likesCount ?? 0} beğeni · {post.commentsCount ?? 0} yorum
                      </span>
                    </div>
                  </Card>
                );
              })
            )}
          </div>
        )}

        {subTab === 'authors' && (
          <div className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-subtle)]">
            {authors.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<Users className="h-8 w-8" />}
                  title="Henüz yazar kaydı yok"
                  description="Seçili filtrelerde gönderi oluşturan kullanıcılar burada özetlenir."
                />
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-[length:var(--text-xs)]">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
                    <th className="py-2.5 px-3 font-semibold">Yazar</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Toplam</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Blog</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Onaylı</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Bekleyen</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Etkileşim</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {authors.map((row) => (
                    <tr
                      key={row.authorId}
                      className="hover:bg-[var(--bg-surface-hover)] transition-colors"
                    >
                      <td className="py-2.5 px-3 font-medium text-[var(--text-primary)]">
                        {resolveUserLabel(row.authorId, userNamesMap)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {row.totalPosts}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {row.blogPosts}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[var(--status-success)]">
                        {row.approvedPosts}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[var(--status-warning)]">
                        {row.pendingPosts}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                        {row.totalLikes} beğeni / {row.totalComments} yorum
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {subTab === 'comments' && (
          <div className="space-y-3">
            {loadingComments ? (
              <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] py-6 text-center">
                Yorumlar yükleniyor...
              </p>
            ) : comments.length === 0 ? (
              <EmptyState
                icon={<MessageSquare className="h-8 w-8" />}
                title="Denetlenecek yorum bulunamadı"
                description="Seçili gönderilere ait aktif yorum bulunmuyor."
              />
            ) : (
              comments.map((comment) => (
                <Card key={`${comment.postId}_${comment.id}`} padding="sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-[length:var(--text-xs)]">
                        <strong className="text-[var(--text-primary)]">
                          {resolveUserLabel(comment.authorId, userNamesMap)}
                        </strong>
                        <Badge tone="neutral">
                          {POST_TYPE_LABELS[comment.postType] ?? comment.postType}
                        </Badge>
                        <span className="text-[var(--text-muted)]">
                          Gönderi: {comment.postTitle}
                        </span>
                      </div>
                      <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] whitespace-pre-wrap">
                        {comment.body}
                      </p>
                      <span className="block text-[length:var(--text-xs)] text-[var(--text-muted)]">
                        {formatPostDate(comment.createdAt)}
                      </span>
                    </div>
                    <Button
                      size="sm"
                      variant="danger"
                      leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                      onClick={() => setCommentToDelete(comment)}
                    >
                      Kaldır
                    </Button>
                  </div>
                </Card>
              ))
            )}
          </div>
        )}
      </DataStateBoundary>

      <ConfirmModal
        open={Boolean(postToDelete)}
        onClose={() => setPostToDelete(null)}
        onConfirm={() => void handleConfirmDeletePost()}
        isSubmitting={isDeleting}
        tone="danger"
        title="İçeriği Arşivle"
        description="Bu topluluk/blog gönderisi yayından kaldırılacak ve arşivlenecektir (soft-delete). Devam etmek istiyor musunuz?"
        confirmLabel="Evet, Arşivle"
      />

      <ConfirmModal
        open={Boolean(commentToDelete)}
        onClose={() => setCommentToDelete(null)}
        onConfirm={() => void handleConfirmDeleteComment()}
        isSubmitting={isDeleting}
        tone="danger"
        title="Yorumu Kaldır"
        description="Bu kullanıcı yorumu moderasyon nedeniyle kaldırılacaktır. Onaylıyor musunuz?"
        confirmLabel="Evet, Kaldır"
      />
    </div>
  );
}
