// FILE: src/lib/services/community.service.ts
import {
  collection,
  doc,
  increment,
  serverTimestamp,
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
import type { PaginatedResult } from '@/lib/types/primitives';
import { subcollectionPaths } from '@/lib/utils/ids';

export const COMMUNITY_POST_TYPES = [
  'question_help',
  'motivation',
  'exam_strategy',
  'resource_review',
  'discussion',
] as const;

export type CommunityPostType = (typeof COMMUNITY_POST_TYPES)[number];

export interface ListCommunityPostsFilters {
  orgId?: string | null;
  postType?: CommunityPostType | 'all';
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
}

export interface UpdateCommunityPostInput {
  postType?: CommunityPostType;
  title?: string | null;
  body?: string;
  tags?: string[];
}

export interface CommunityAuthorSummary {
  uid: string;
  displayName: string;
  avatarUrl: string | null;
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

function getPostCreatedMs(post: CommunityPostDoc): number {
  const ts = post.createdAt;
  return ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;
}

function getCommentCreatedMs(comment: CommunityPostCommentDoc): number {
  const ts = comment.createdAt;
  return ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;
}

export const communityService = {
  async listCommunityPostsPaginated(
    filters: ListCommunityPostsFilters = {}
  ): Promise<
    PaginatedResult<CommunityPostDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const safeLimit = filters.limit ?? 20;
    const whereClauses: WhereClause[] = [
      { field: 'orgId', op: '==', value: filters.orgId ?? null },
      { field: 'moderationStatus', op: '==', value: 'approved' },
    ];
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
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch {
      const fallback = await firestoreService.getPaginated('community_posts', {
        where: [
          { field: 'orgId', op: '==', value: filters.orgId ?? null },
          { field: 'moderationStatus', op: '==', value: 'approved' },
        ],
        limit: Math.min(safeLimit * 2, 50),
        cursor: filters.cursor ?? null,
      });
      const filteredFallback = fallback.items
        .filter((p) =>
          filters.postType && filters.postType !== 'all'
            ? p.postType === filters.postType
            : true
        )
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

    const filteredItems = page.items.filter((post) => {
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

  async createCommunityPost(input: CreateCommunityPostInput): Promise<string> {
    const cleanBody = input.body.trim();
    const cleanTitle = input.title?.trim() || null;
    const cleanTags = sanitizeCommunityTags(input.tags ?? []);
    const cleanMediaUrls = (input.mediaUrls ?? [])
      .map((u) => u.trim())
      .filter((u) => u.startsWith('https://') || u.startsWith('http://'))
      .slice(0, 4);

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
        moderationStatus: 'approved',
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
    await firestoreService.update(
      'community_posts',
      post.id,
      { moderationStatus: 'flagged' },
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
          to: 'flagged',
          before: post.moderationStatus,
          after: 'flagged',
        },
      },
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
