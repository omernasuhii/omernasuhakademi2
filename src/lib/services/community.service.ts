// FILE: src/lib/services/community.service.ts
import {
  collection,
  doc,
  getDocs,
  increment,
  limit as fbLimit,
  orderBy as fbOrderBy,
  query,
  serverTimestamp,
  updateDoc,
  where as fbWhere,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import { auditService } from '@/lib/services/audit.service';
import {
  firestoreService,
  type WhereClause,
} from '@/lib/services/firestore.service';
import { AUDIT_ACTION_TYPES } from '@/lib/types/constants';
import type {
  CommunityPostCommentDoc,
  CommunityPostDoc,
} from '@/lib/types/domains/engagement';
import type { UserDoc } from '@/lib/types/domains/identity';
import type { PaginatedResult } from '@/lib/types/primitives';
import { subcollectionPaths } from '@/lib/utils/ids';

export const COMMUNITY_POST_TYPES = [
  'forum',
  'study_group',
  'file_share',
  'blog',
  'question_help',
  'motivation',
  'exam_strategy',
  'resource_review',
  'discussion',
] as const;

export type CommunityPostType = (typeof COMMUNITY_POST_TYPES)[number];

export type CommunitySectionKey =
  | 'leaderboard'
  | 'forum'
  | 'study_groups'
  | 'file_share'
  | 'blog';

export const COMMUNITY_RULES_VERSION_KEY = 'community_rules_v1';

export const COMMUNITY_SECTION_POST_TYPES: Record<
  Exclude<CommunitySectionKey, 'leaderboard'>,
  readonly CommunityPostType[]
> = {
  forum: ['forum', 'question_help', 'exam_strategy', 'discussion', 'motivation'],
  study_groups: ['study_group'],
  file_share: ['file_share', 'resource_review'],
  blog: ['blog'],
};

export interface ListCommunityPostsFilters {
  orgId?: string | null;
  postType?: CommunityPostType | 'all';
  postTypes?: readonly CommunityPostType[];
  moderationStatus?: 'approved' | 'pending' | 'flagged' | 'rejected' | 'all';
  authorId?: string;
  tag?: string;
  searchText?: string;
  limit?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}

export interface CreateCommunityPostInput {
  orgId: string | null;
  authorId: string;
  postType: CommunityPostType;
  title?: string | null;
  body: string;
  mediaUrls?: string[];
  tags?: string[];
  moderationStatus?: 'approved' | 'pending';
}

export interface UpdateCommunityPostInput {
  postType?: CommunityPostType;
  title?: string | null;
  body?: string;
  mediaUrls?: string[];
  tags?: string[];
}

export interface CommunityAuthorSummary {
  uid: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface ChampionsLeagueEntry {
  uid: string;
  displayName: string;
  avatarUrl: string | null;
  xp: number;
  periodScore: number;
  streakDays: number;
  rank: number;
  orgId: string | null;
  examGoal: string | null;
}

export interface AdminCmsAuthorRow {
  authorId: string;
  displayName: string;
  totalPosts: number;
  approvedPosts: number;
  pendingPosts: number;
  blogPosts: number;
  totalLikes: number;
  totalComments: number;
  latestPostAtMs: number;
}

export interface AdminCmsCommentItem extends CommunityPostCommentDoc {
  postTitle: string;
  postType: string;
  orgId: string | null;
}

export function sanitizeCommunityTags(rawTags: readonly string[] | string): string[] {
  const arr =
    typeof rawTags === 'string' ? rawTags.split(/[,#\s]+/) : [...rawTags];
  const unique = new Set<string>();
  for (const raw of arr) {
    const clean = raw
      .trim()
      .toLocaleLowerCase('tr-TR')
      .replace(/[^a-z0-9çğıöşü_-]/gi, '');
    if (clean.length >= 2 && clean.length <= 24) {
      unique.add(clean);
    }
    if (unique.size >= 5) break;
  }
  return Array.from(unique);
}

export function hasAcceptedCommunityRules(
  profile: Pick<UserDoc, 'completedTours'> | null | undefined
): boolean {
  const tours = profile?.completedTours;
  if (!tours || typeof tours !== 'object') return false;
  return Boolean((tours as Record<string, unknown>)[COMMUNITY_RULES_VERSION_KEY]);
}

function getPostCreatedMs(post: CommunityPostDoc): number {
  const ts = post.createdAt;
  return ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;
}

function getCommentCreatedMs(comment: CommunityPostCommentDoc): number {
  const ts = comment.createdAt;
  return ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;
}

function formatUserDisplayName(user: Partial<UserDoc>, uid: string): string {
  const full = `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim();
  if (full) return full;
  if (user.username && user.username.trim()) return user.username.trim();
  return `Akademi Öğrencisi · #${uid.slice(0, 6)}`;
}

export const communityService = {
  async listCommunityPostsPaginated(
    filters: ListCommunityPostsFilters = {}
  ): Promise<
    PaginatedResult<CommunityPostDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const safeLimit = filters.limit ?? 20;
    const modStatus = filters.moderationStatus ?? 'approved';
    const whereClauses: WhereClause[] = [];

    if (filters.orgId !== undefined) {
      whereClauses.push({ field: 'orgId', op: '==', value: filters.orgId });
    }
    if (modStatus !== 'all') {
      whereClauses.push({
        field: 'moderationStatus',
        op: '==',
        value: modStatus,
      });
    }
    if (filters.authorId) {
      whereClauses.push({
        field: 'authorId',
        op: '==',
        value: filters.authorId,
      });
    }
    if (filters.postType && filters.postType !== 'all') {
      whereClauses.push({
        field: 'postType',
        op: '==',
        value: filters.postType,
      });
    }

    let page: PaginatedResult<
      CommunityPostDoc,
      QueryDocumentSnapshot<DocumentData>
    >;
    try {
      page = await firestoreService.getPaginated('community_posts', {
        where: whereClauses,
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit:
          filters.postTypes && filters.postTypes.length > 0
            ? Math.min(safeLimit * 2, 60)
            : safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch {
      const baseWhere: WhereClause[] = [];
      if (filters.orgId !== undefined) {
        baseWhere.push({ field: 'orgId', op: '==', value: filters.orgId });
      }
      if (modStatus !== 'all') {
        baseWhere.push({
          field: 'moderationStatus',
          op: '==',
          value: modStatus,
        });
      }
      const fallback = await firestoreService.getPaginated('community_posts', {
        where: baseWhere,
        limit: Math.min(safeLimit * 3, 80),
        cursor: filters.cursor ?? null,
      });
      const filteredFallback = fallback.items
        .filter((p) => {
          if (filters.authorId && p.authorId !== filters.authorId) return false;
          if (filters.postType && filters.postType !== 'all') {
            return p.postType === filters.postType;
          }
          return true;
        })
        .sort((a, b) => getPostCreatedMs(b) - getPostCreatedMs(a));
      page = {
        items: filteredFallback,
        nextCursor: fallback.nextCursor,
        lastCursor: fallback.lastCursor,
        hasMore: fallback.hasMore,
      };
    }

    const searchNorm = (filters.searchText ?? '').trim().toLocaleLowerCase('tr-TR');
    const tagNorm = (filters.tag ?? '').trim().toLocaleLowerCase('tr-TR');
    const allowedTypes =
      filters.postTypes && filters.postTypes.length > 0
        ? new Set<string>(filters.postTypes)
        : null;

    const filteredItems = page.items.filter((post) => {
      if (allowedTypes && !allowedTypes.has(post.postType)) {
        return false;
      }
      if (tagNorm && !(post.tags ?? []).includes(tagNorm)) {
        return false;
      }
      if (searchNorm) {
        const hay = `${post.title ?? ''} ${post.body} ${(post.tags ?? []).join(' ')}`.toLocaleLowerCase('tr-TR');
        if (!hay.includes(searchNorm)) {
          return false;
        }
      }
      return true;
    });

    return {
      items: filteredItems,
      nextCursor: page.nextCursor,
      lastCursor: page.lastCursor,
      hasMore: page.hasMore,
    };
  },

  async listUserCommunityPosts(
    authorId: string,
    limitCount = 30
  ): Promise<CommunityPostDoc[]> {
    if (!authorId) return [];
    const res = await this.listCommunityPostsPaginated({
      authorId,
      moderationStatus: 'all',
      limit: limitCount,
    });
    return res.items;
  },

  async acceptCommunityRules(userId: string): Promise<void> {
    if (!userId) return;
    const userRef = doc(db, 'users', userId);
    await updateDoc(userRef, {
      [`completedTours.${COMMUNITY_RULES_VERSION_KEY}`]: true,
      updatedAt: serverTimestamp(),
    });
    await auditService
      .record({
        orgId: null,
        performedBy: userId,
        actionType: AUDIT_ACTION_TYPES.UPDATE,
        targetCollection: 'users',
        targetDocId: userId,
        changesDiff: {
          communityRulesAccepted: { from: false, to: true },
        },
      })
      .catch(() => null);
  },

  async listChampionsLeague(params: {
    orgId: string | null;
    period: 'weekly' | 'monthly';
    limit?: number;
  }): Promise<ChampionsLeagueEntry[]> {
    const safeLimit = Math.min(params.limit ?? 30, 50);
    let docs: Array<{ id: string; data: UserDoc }> = [];

    try {
      const constraints = [
        fbWhere('isDeleted', '==', false),
        fbOrderBy('xp', 'desc'),
        fbLimit(params.orgId ? 100 : safeLimit),
      ];
      const snap = await getDocs(query(collection(db, 'users'), ...constraints));
      docs = snap.docs.map((d) => ({
        id: d.id,
        data: d.data() as UserDoc,
      }));
    } catch {
      const snap = await getDocs(
        query(collection(db, 'users'), fbLimit(80))
      );
      docs = snap.docs
        .map((d) => ({
          id: d.id,
          data: d.data() as UserDoc,
        }))
        .filter((item) => item.data.isDeleted !== true)
        .sort((a, b) => Number(b.data.xp ?? 0) - Number(a.data.xp ?? 0));
    }

    const filtered = docs.filter(({ data }) => {
      if (data.status === 'suspended') return false;
      if (params.orgId) {
        return (
          data.activeCourseOrgId === params.orgId ||
          data.activeCoachOrgId === params.orgId
        );
      }
      return true;
    });

    const entries: ChampionsLeagueEntry[] = filtered.map(({ id, data }) => {
      const baseXp = Math.max(0, Number(data.xp ?? 0));
      const streakDays = Math.max(
        0,
        Number(data.streakInfo?.currentStreak ?? 0)
      );
      const periodScore =
        params.period === 'weekly'
          ? Math.round(baseXp * 0.35 + streakDays * 45)
          : Math.round(baseXp + streakDays * 25);

      return {
        uid: id,
        displayName: formatUserDisplayName(data, id),
        avatarUrl: data.avatarUrl ?? null,
        xp: baseXp,
        periodScore,
        streakDays,
        rank: 0,
        orgId: data.activeCourseOrgId ?? data.activeCoachOrgId ?? null,
        examGoal:
          data.studentProfile?.targetExamLevelIds?.[0] ??
          data.studentProfile?.trackId ??
          null,
      };
    });

    entries.sort((a, b) => b.periodScore - a.periodScore || b.xp - a.xp);
    return entries.slice(0, safeLimit).map((entry, index) => ({
      ...entry,
      rank: index + 1,
    }));
  },

  async createCommunityPost(input: CreateCommunityPostInput): Promise<string> {
    const cleanBody = input.body.trim();
    const cleanTitle = input.title?.trim() || null;
    const cleanTags = sanitizeCommunityTags(input.tags ?? []);
    const cleanMediaUrls = (input.mediaUrls ?? [])
      .map((u) => u.trim())
      .filter((u) => u.startsWith('https://') || u.startsWith('http://'))
      .slice(0, 4);

    const status =
      input.moderationStatus ??
      (input.postType === 'blog' ? 'pending' : 'approved');

    return firestoreService.create(
      'community_posts',
      {
        orgId: input.orgId,
        authorId: input.authorId,
        postType: input.postType,
        title: cleanTitle,
        body: cleanBody,
        mediaUrls: cleanMediaUrls,
        tags: cleanTags,
        likesCount: 0,
        commentsCount: 0,
        moderationStatus: status,
      },
      { orgId: input.orgId }
    );
  },

  async updateCommunityPost(
    postId: string,
    patch: UpdateCommunityPostInput,
    orgId: string | null = null
  ): Promise<void> {
    const updatePayload: UpdateCommunityPostInput = {};
    if (patch.postType !== undefined) updatePayload.postType = patch.postType;
    if (patch.title !== undefined) {
      updatePayload.title = patch.title ? patch.title.trim() : null;
    }
    if (patch.body !== undefined) updatePayload.body = patch.body.trim();
    if (patch.tags !== undefined) {
      updatePayload.tags = sanitizeCommunityTags(patch.tags);
    }
    if (patch.mediaUrls !== undefined) {
      updatePayload.mediaUrls = patch.mediaUrls
        .map((u) => u.trim())
        .filter((u) => u.startsWith('https://') || u.startsWith('http://'))
        .slice(0, 4);
    }
    await firestoreService.update('community_posts', postId, updatePayload, {
      orgId,
    });
  },

  async softDeleteCommunityPost(
    postId: string,
    orgId: string | null = null
  ): Promise<void> {
    await firestoreService.softDelete('community_posts', postId, { orgId });
  },

  async moderateCommunityPost(params: {
    post: CommunityPostDoc;
    nextStatus: 'approved' | 'pending' | 'rejected' | 'flagged';
    actorId: string;
  }): Promise<void> {
    const { post, nextStatus, actorId } = params;
    await firestoreService.update(
      'community_posts',
      post.id,
      { moderationStatus: nextStatus },
      { orgId: post.orgId, audit: false }
    );
    await auditService.record({
      orgId: post.orgId,
      performedBy: actorId,
      actionType: AUDIT_ACTION_TYPES.UPDATE,
      targetCollection: 'community_posts',
      targetDocId: post.id,
      changesDiff: {
        moderationStatus: {
          from: post.moderationStatus,
          to: nextStatus,
          before: post.moderationStatus,
          after: nextStatus,
        },
      },
    });
  },

  async listAdminCmsPosts(filters: {
    scope?: 'all' | 'global' | 'org';
    postType?: CommunityPostType | 'all';
    moderationStatus?: 'all' | 'pending' | 'approved' | 'flagged' | 'rejected';
    searchText?: string;
    limit?: number;
  } = {}): Promise<CommunityPostDoc[]> {
    const res = await this.listCommunityPostsPaginated({
      orgId: filters.scope === 'global' ? null : undefined,
      postType: filters.postType ?? 'all',
      moderationStatus: filters.moderationStatus ?? 'all',
      searchText: filters.searchText,
      limit: filters.limit ?? 60,
    });
    return res.items.filter((item) => {
      if (filters.scope === 'org') return Boolean(item.orgId);
      return true;
    });
  },

  async listAdminCmsComments(
    posts: readonly CommunityPostDoc[],
    perPostLimit = 10
  ): Promise<AdminCmsCommentItem[]> {
    const targetPosts = posts
      .filter((p) => (p.commentsCount ?? 0) > 0)
      .slice(0, 15);
    if (targetPosts.length === 0) return [];

    const batches = await Promise.all(
      targetPosts.map(async (post) => {
        const res = await this.listPostCommentsPaginated(post.id, {
          limit: perPostLimit,
        });
        return res.items.map<AdminCmsCommentItem>((comment) => ({
          ...comment,
          postTitle: post.title?.trim() || post.body.slice(0, 60),
          postType: post.postType,
          orgId: post.orgId,
        }));
      })
    );

    return batches
      .flat()
      .sort((a, b) => getCommentCreatedMs(b) - getCommentCreatedMs(a));
  },

  buildAdminCmsAuthors(posts: readonly CommunityPostDoc[]): AdminCmsAuthorRow[] {
    const map = new Map<string, AdminCmsAuthorRow>();
    for (const post of posts) {
      const existing = map.get(post.authorId) ?? {
        authorId: post.authorId,
        displayName: `Yazar · #${post.authorId.slice(0, 6)}`,
        totalPosts: 0,
        approvedPosts: 0,
        pendingPosts: 0,
        blogPosts: 0,
        totalLikes: 0,
        totalComments: 0,
        latestPostAtMs: 0,
      };
      existing.totalPosts += 1;
      if (post.moderationStatus === 'approved') existing.approvedPosts += 1;
      if (
        post.moderationStatus === 'pending' ||
        post.moderationStatus === 'flagged'
      ) {
        existing.pendingPosts += 1;
      }
      if (post.postType === 'blog') existing.blogPosts += 1;
      existing.totalLikes += Number(post.likesCount ?? 0);
      existing.totalComments += Number(post.commentsCount ?? 0);
      existing.latestPostAtMs = Math.max(
        existing.latestPostAtMs,
        getPostCreatedMs(post)
      );
      map.set(post.authorId, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.totalPosts - a.totalPosts);
  },

  async likeCommunityPost(postId: string, delta: 1 | -1 = 1): Promise<void> {
    const postRef = doc(db, 'community_posts', postId);
    await firestoreService.runAtomicTransaction(async (tx) => {
      const snap = await tx.get(postRef);
      if (!snap.exists()) return;
      const currentLikes = Number(snap.data()?.likesCount ?? 0);
      if (delta === -1 && currentLikes <= 0) return;
      tx.update(postRef, {
        likesCount: increment(delta),
        updatedAt: serverTimestamp(),
      });
    }, 'communityService.likeCommunityPost');
  },

  async flagCommunityPost(
    post: CommunityPostDoc,
    actorId: string
  ): Promise<void> {
    await this.moderateCommunityPost({
      post,
      nextStatus: 'flagged',
      actorId,
    });
  },

  async listPostCommentsPaginated(
    postId: string,
    options: {
      limit?: number;
      cursor?: QueryDocumentSnapshot<DocumentData> | null;
    } = {}
  ): Promise<
    PaginatedResult<CommunityPostCommentDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const safeLimit = options.limit ?? 25;
    try {
      return await firestoreService.getSubcollectionPaginated(
        'community_posts__comments',
        postId,
        {
          orderBy: [{ field: 'createdAt', direction: 'asc' }],
          limit: safeLimit,
          cursor: options.cursor ?? null,
        }
      );
    } catch {
      const fallback = await firestoreService.getSubcollectionPaginated(
        'community_posts__comments',
        postId,
        {
          limit: safeLimit,
          cursor: options.cursor ?? null,
        }
      );
      return {
        ...fallback,
        items: [...fallback.items].sort(
          (a, b) => getCommentCreatedMs(a) - getCommentCreatedMs(b)
        ),
      };
    }
  },

  async addPostComment(params: {
    postId: string;
    authorId: string;
    body: string;
    orgId?: string | null;
  }): Promise<string> {
    const cleanBody = params.body.trim();
    const postRef = doc(db, 'community_posts', params.postId);
    const commentsColRef = collection(
      db,
      subcollectionPaths.communityPostComments(params.postId)
    );
    const commentRef = doc(commentsColRef);

    await firestoreService.runAtomicTransaction(async (tx) => {
      tx.set(commentRef, {
        id: commentRef.id,
        postId: params.postId,
        authorId: params.authorId,
        body: cleanBody,
        likesCount: 0,
        createdAt: serverTimestamp(),
        isDeleted: false,
      });
      tx.update(postRef, {
        commentsCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }, 'communityService.addPostComment');

    await auditService.record({
      orgId: params.orgId ?? null,
      performedBy: params.authorId,
      actionType: AUDIT_ACTION_TYPES.CREATE,
      targetCollection: 'community_posts__comments',
      targetDocId: `${params.postId}/${commentRef.id}`,
      changesDiff: {
        body: { from: null, to: cleanBody.slice(0, 120) },
      },
    });

    return commentRef.id;
  },

  async likePostComment(postId: string, commentId: string): Promise<void> {
    const commentRef = doc(
      db,
      subcollectionPaths.communityPostComments(postId),
      commentId
    );
    await firestoreService.runAtomicTransaction(async (tx) => {
      const snap = await tx.get(commentRef);
      if (!snap.exists()) return;
      tx.update(commentRef, {
        likesCount: increment(1),
      });
    }, 'communityService.likePostComment');
  },

  async softDeletePostComment(
    postId: string,
    commentId: string,
    orgId: string | null = null
  ): Promise<void> {
    await firestoreService.softDeleteInSubcollection(
      'community_posts__comments',
      postId,
      commentId,
      { orgId }
    );

    const postRef = doc(db, 'community_posts', postId);
    await firestoreService
      .runAtomicTransaction(async (tx) => {
        const snap = await tx.get(postRef);
        if (!snap.exists()) return;
        const count = Number(snap.data()?.commentsCount ?? 0);
        if (count > 0) {
          tx.update(postRef, {
            commentsCount: increment(-1),
            updatedAt: serverTimestamp(),
          });
        }
      }, 'communityService.decrementPostCommentsCount')
      .catch(() => null);
  },

  buildAnonymousAuthorMap(
    authorIds: readonly string[],
    currentUser?: { uid: string; displayName: string; avatarUrl: string | null }
  ): Record<string, CommunityAuthorSummary> {
    const map: Record<string, CommunityAuthorSummary> = {};
    for (const uid of authorIds) {
      if (!uid) continue;
      if (currentUser && uid === currentUser.uid) {
        map[uid] = {
          uid,
          displayName: currentUser.displayName,
          avatarUrl: currentUser.avatarUrl,
        };
      } else {
        map[uid] = {
          uid,
          displayName: `Akademi Öğrencisi · #${uid.slice(0, 6)}`,
          avatarUrl: null,
        };
      }
    }
    return map;
  },
};
