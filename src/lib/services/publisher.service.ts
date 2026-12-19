// FILE: src/lib/services/publisher.service.ts
import { where, type DocumentData, type QueryDocumentSnapshot } from 'firebase/firestore';
import {
  ORG_TYPES,
  RESOURCE_TYPES,
  type ResourceType,
} from '@/lib/types/constants';
import type { PayoutAccrualDoc } from '@/lib/types/domains/commerce';
import type { OrganizationDoc } from '@/lib/types/domains/identity';
import type {
  PublisherDraftDoc,
  PublisherQuestionDoc,
  QuestionOption,
} from '@/lib/types/domains/institution-publisher';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';
import { AppError } from './error.service';
import {
  firestoreService,
  getActiveActorContext,
} from './firestore.service';
import {
  BRANDING_LOGO_ALLOWED_MIMES,
  BRANDING_LOGO_MAX_BYTES,
  CATALOG_COVER_ALLOWED_MIMES,
  CATALOG_COVER_MAX_BYTES,
  uploadMediaAsset,
  type UploadMediaAssetResult,
} from './media-upload.service';
import { resourcesCatalogService } from './resources-catalog.service';

export type QuestionReviewStatus =
  | 'draft'
  | 'pending_review'
  | 'approved'
  | 'rejected';

export type QuestionDifficulty = 'easy' | 'medium' | 'hard';
export type DraftTypeOption = 'question_bank' | 'topic_book' | 'mock_exam';

export interface SavePublisherQuestionInput {
  id?: string;
  publisherOrgId: string;
  draftId?: string | null;
  levelId: string;
  subjectId: string;
  topicId: string;
  difficulty: QuestionDifficulty;
  questionText?: string | null;
  questionImageUrl?: string | null;
  options: QuestionOption[];
  correctAnswer: 'A' | 'B' | 'C' | 'D' | 'E';
  solutionText?: string | null;
  solutionVideoUrl?: string | null;
  royaltyAmount: number;
  reviewStatus?: QuestionReviewStatus;
}

export interface SavePublisherDraftInput {
  id?: string;
  publisherOrgId: string;
  title: string;
  draftType: DraftTypeOption;
  levelId?: string | null;
  subjectId?: string | null;
  questionIds: string[];
  targetResourceId?: string | null;
  status?: 'draft' | 'in_review' | 'submitted_to_catalog' | 'published';
}

export interface SubmitCatalogProposalInput {
  id?: string;
  publisherOrgId: string;
  draftId?: string | null;
  isbn?: string | null;
  title: string;
  resourceType: ResourceType;
  levelId?: string | null;
  subjectId?: string | null;
  difficulty?: 'easy' | 'medium' | 'hard' | 'mixed';
  coveredTopicIds: string[];
  topicQuestionCounts: Record<string, number>;
  coverImageUrl?: string | null;
  digitalFileUrl?: string | null;
}

export interface SafePublisherProfileInput {
  orgId: string;
  name: string;
  city: string;
  district?: string | null;
  isDiscoverable: boolean;
  branding: {
    logoUrl?: string | null;
    primaryColor?: string;
    accentColor?: string;
  };
  contact: {
    phone?: string;
    email?: string;
    address?: string;
    taxOffice?: string;
    taxNumber?: string;
  };
}

class PublisherService {
  async listPublisherOrgs(): Promise<OrganizationDoc[]> {
    const res = await firestoreService.getPaginated('organizations', {
      where: [{ field: 'orgType', op: '==', value: ORG_TYPES.PUBLISHER }],
      limit: 30,
      enforceActiveOrg: false,
    });
    return res.items.filter((o) => !o.isDeleted);
  }

  async getPublisherOrg(orgId: string): Promise<OrganizationDoc | null> {
    if (!orgId.trim()) return null;
    const org = await firestoreService.getById('organizations', orgId.trim());
    if (!org || org.isDeleted || org.orgType !== ORG_TYPES.PUBLISHER) {
      return null;
    }
    return org;
  }

  async updatePublisherProfileSafe(
    input: SafePublisherProfileInput
  ): Promise<OrganizationDoc> {
    const existing = await this.getPublisherOrg(input.orgId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Yayınevi kurumu bulunamadı.');
    }
    const cleanName = input.name.trim();
    const cleanCity = input.city.trim();
    if (cleanName.length < 2 || cleanCity.length < 2) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Yayınevi adı ve şehir bilgisi en az 2 karakter olmalıdır.'
      );
    }

    await firestoreService.update(
      'organizations',
      input.orgId,
      {
        name: cleanName,
        city: cleanCity,
        district: input.district?.trim() || null,
        isDiscoverable: Boolean(input.isDiscoverable),
        shipsNationwide: existing.shipsNationwide ?? true,
        antiPoachingEnabled: existing.antiPoachingEnabled ?? false,
        branding: {
          logoUrl: input.branding.logoUrl?.trim() || existing.branding?.logoUrl || null,
          primaryColor:
            input.branding.primaryColor?.trim() ||
            existing.branding?.primaryColor ||
            '',
          accentColor:
            input.branding.accentColor?.trim() ||
            existing.branding?.accentColor ||
            '',
        },
        contact: {
          phone: input.contact.phone?.trim() || '',
          email: input.contact.email?.trim() || '',
          address: input.contact.address?.trim() || '',
          taxOffice: input.contact.taxOffice?.trim() || '',
          taxNumber: input.contact.taxNumber?.trim() || '',
        },
      },
      { audit: true, orgId: input.orgId }
    );

    const updated = await this.getPublisherOrg(input.orgId);
    if (!updated) {
      throw new AppError('NOT_FOUND', 'Güncellenen yayınevi doğrulanamadı.');
    }
    return updated;
  }

  async listQuestions(
    publisherOrgId: string,
    options?: {
      reviewStatus?: QuestionReviewStatus | 'all';
      subjectId?: string | 'all';
      limit?: number;
      cursor?: QueryDocumentSnapshot<DocumentData> | null;
    }
  ): Promise<PublisherQuestionDoc[]> {
    const clauses: Array<{
      field: string;
      op: '==';
      value: string;
    }> = [{ field: 'publisherOrgId', op: '==', value: publisherOrgId }];

    if (options?.reviewStatus && options.reviewStatus !== 'all') {
      clauses.push({
        field: 'reviewStatus',
        op: '==',
        value: options.reviewStatus,
      });
    } else if (options?.subjectId && options.subjectId !== 'all') {
      clauses.push({
        field: 'subjectId',
        op: '==',
        value: options.subjectId,
      });
    }

    const res = await firestoreService.getPaginated('publisher_questions', {
      where: clauses,
      orderBy: [{ field: 'updatedAt', direction: 'desc' }],
      limit: options?.limit ?? 80,
      cursor: options?.cursor ?? null,
      enforceActiveOrg: false,
    });

    return res.items.filter((q) => {
      if (
        options?.reviewStatus &&
        options.reviewStatus !== 'all' &&
        q.reviewStatus !== options.reviewStatus
      ) {
        return false;
      }
      if (
        options?.subjectId &&
        options.subjectId !== 'all' &&
        q.subjectId !== options.subjectId
      ) {
        return false;
      }
      return true;
    });
  }

  async saveQuestion(
    input: SavePublisherQuestionInput
  ): Promise<PublisherQuestionDoc> {
    const actor = getActiveActorContext();
    if (!actor?.uid) {
      throw new AppError('UNAUTHENTICATED', 'Oturum açmanız gerekmektedir.');
    }
    if (
      !input.levelId.trim() ||
      !input.subjectId.trim() ||
      !input.topicId.trim()
    ) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Soru için seviye, ders ve konu seçimi zorunludur.'
      );
    }

    const cleanOptions = input.options
      .map((opt) => ({
        key: opt.key,
        text: opt.text.trim(),
        imageUrl: opt.imageUrl?.trim() || null,
      }))
      .filter((opt) => opt.text.length > 0 || Boolean(opt.imageUrl));

    if (cleanOptions.length < 2) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'En az 2 dolu şık (ör. A ve B) tanımlanmalıdır.'
      );
    }

    const cleanText = input.questionText?.trim() || null;
    const cleanImg = input.questionImageUrl?.trim() || null;
    if (!cleanText && !cleanImg) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Soru metni veya soru görseli alanlarından en az biri doldurulmalıdır.'
      );
    }

    const royalty = Number.isFinite(input.royaltyAmount)
      ? Math.max(0, Math.min(50000, Number(input.royaltyAmount)))
      : 0;

    if (input.id?.trim()) {
      const existing = await firestoreService.getById(
        'publisher_questions',
        input.id.trim()
      );
      if (!existing || existing.publisherOrgId !== input.publisherOrgId) {
        throw new AppError('NOT_FOUND', 'Güncellenecek soru bulunamadı.');
      }

      await firestoreService.update(
        'publisher_questions',
        existing.id,
        {
          draftId: input.draftId?.trim() || null,
          levelId: input.levelId.trim(),
          subjectId: input.subjectId.trim(),
          topicId: input.topicId.trim(),
          difficulty: input.difficulty,
          questionText: cleanText,
          questionImageUrl: cleanImg,
          options: cleanOptions,
          correctAnswer: input.correctAnswer,
          solutionText: input.solutionText?.trim() || null,
          solutionVideoUrl: input.solutionVideoUrl?.trim() || null,
          royaltyAmount: royalty,
          reviewStatus: input.reviewStatus ?? existing.reviewStatus,
        },
        { audit: true, orgId: input.publisherOrgId }
      );

      const saved = await firestoreService.getById(
        'publisher_questions',
        existing.id
      );
      if (!saved) {
        throw new AppError('NOT_FOUND', 'Güncellenen soru doğrulanamadı.');
      }
      return saved;
    }

    const newId = await firestoreService.create(
      'publisher_questions',
      {
        publisherOrgId: input.publisherOrgId,
        authorUserId: actor.uid,
        draftId: input.draftId?.trim() || null,
        levelId: input.levelId.trim(),
        subjectId: input.subjectId.trim(),
        topicId: input.topicId.trim(),
        difficulty: input.difficulty,
        questionText: cleanText,
        questionImageUrl: cleanImg,
        options: cleanOptions,
        correctAnswer: input.correctAnswer,
        solutionText: input.solutionText?.trim() || null,
        solutionVideoUrl: input.solutionVideoUrl?.trim() || null,
        royaltyAmount: royalty,
        reviewStatus: input.reviewStatus ?? 'draft',
        reviewedBy: null,
      },
      { audit: true, orgId: input.publisherOrgId }
    );

    const created = await firestoreService.getById('publisher_questions', newId);
    if (!created) {
      throw new AppError('NOT_FOUND', 'Oluşturulan soru doğrulanamadı.');
    }
    return created;
  }

  async transitionQuestionReview(
    questionId: string,
    publisherOrgId: string,
    nextStatus: QuestionReviewStatus
  ): Promise<PublisherQuestionDoc> {
    const actor = getActiveActorContext();
    const existing = await firestoreService.getById(
      'publisher_questions',
      questionId
    );
    if (!existing || existing.publisherOrgId !== publisherOrgId) {
      throw new AppError('NOT_FOUND', 'Soru kaydı bulunamadı.');
    }

    const reviewedBy =
      nextStatus === 'approved' || nextStatus === 'rejected'
        ? actor?.uid ?? existing.reviewedBy ?? null
        : existing.reviewedBy;

    await firestoreService.update(
      'publisher_questions',
      questionId,
      {
        reviewStatus: nextStatus,
        reviewedBy,
      },
      { audit: true, orgId: publisherOrgId }
    );

    const updated = await firestoreService.getById(
      'publisher_questions',
      questionId
    );
    if (!updated) {
      throw new AppError('NOT_FOUND', 'Soru durumu doğrulanamadı.');
    }
    return updated;
  }

  async listDrafts(publisherOrgId: string): Promise<PublisherDraftDoc[]> {
    const res = await firestoreService.getPaginated('publisher_drafts', {
      where: [{ field: 'publisherOrgId', op: '==', value: publisherOrgId }],
      orderBy: [{ field: 'updatedAt', direction: 'desc' }],
      limit: 60,
      enforceActiveOrg: false,
    });
    return res.items;
  }

  async saveDraft(input: SavePublisherDraftInput): Promise<PublisherDraftDoc> {
    const actor = getActiveActorContext();
    if (!actor?.uid) {
      throw new AppError('UNAUTHENTICATED', 'Oturum açmanız gerekmektedir.');
    }
    const cleanTitle = input.title.trim();
    if (cleanTitle.length < 2) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Taslak başlığı en az 2 karakter olmalıdır.'
      );
    }
    const cleanQuestionIds = Array.from(
      new Set(input.questionIds.map((q) => q.trim()).filter(Boolean))
    ).slice(0, 500);

    if (input.id?.trim()) {
      const existing = await firestoreService.getById(
        'publisher_drafts',
        input.id.trim()
      );
      if (!existing || existing.publisherOrgId !== input.publisherOrgId) {
        throw new AppError('NOT_FOUND', 'Güncellenecek taslak bulunamadı.');
      }
      await firestoreService.update(
        'publisher_drafts',
        existing.id,
        {
          title: cleanTitle,
          draftType: input.draftType,
          levelId: input.levelId?.trim() || null,
          subjectId: input.subjectId?.trim() || null,
          questionIds: cleanQuestionIds,
          targetResourceId:
            input.targetResourceId !== undefined
              ? input.targetResourceId?.trim() || null
              : existing.targetResourceId,
          status: input.status ?? existing.status,
        },
        { audit: true, orgId: input.publisherOrgId }
      );
      const saved = await firestoreService.getById(
        'publisher_drafts',
        existing.id
      );
      if (!saved) {
        throw new AppError('NOT_FOUND', 'Güncellenen taslak doğrulanamadı.');
      }
      return saved;
    }

    const newId = await firestoreService.create(
      'publisher_drafts',
      {
        publisherOrgId: input.publisherOrgId,
        title: cleanTitle,
        draftType: input.draftType,
        levelId: input.levelId?.trim() || null,
        subjectId: input.subjectId?.trim() || null,
        questionIds: cleanQuestionIds,
        targetResourceId: input.targetResourceId?.trim() || null,
        status: input.status ?? 'draft',
        createdBy: actor.uid,
      },
      { audit: true, orgId: input.publisherOrgId }
    );

    const created = await firestoreService.getById('publisher_drafts', newId);
    if (!created) {
      throw new AppError('NOT_FOUND', 'Oluşturulan taslak doğrulanamadı.');
    }
    return created;
  }

  async listCatalogProposals(
    publisherOrgId: string
  ): Promise<ResourceCatalogDoc[]> {
    const res = await firestoreService.getPaginated('resources_catalog', {
      where: [{ field: 'publisherOrgId', op: '==', value: publisherOrgId }],
      orderBy: [{ field: 'updatedAt', direction: 'desc' }],
      limit: 60,
      enforceActiveOrg: false,
    });
    return res.items;
  }

  async submitCatalogProposal(
    input: SubmitCatalogProposalInput
  ): Promise<{ resource: ResourceCatalogDoc; draft: PublisherDraftDoc | null }> {
    const mappedType: ResourceType = Object.values(RESOURCE_TYPES).includes(
      input.resourceType
    )
      ? input.resourceType
      : RESOURCE_TYPES.QUESTION_BANK;

    const savedResource = await resourcesCatalogService.upsertResource({
      id: input.id,
      publisherOrgId: input.publisherOrgId,
      isbn: input.isbn ?? null,
      title: input.title,
      resourceType: mappedType,
      levelId: input.levelId ?? null,
      subjectId: input.subjectId ?? null,
      difficulty: input.difficulty ?? 'mixed',
      coveredTopicIds: input.coveredTopicIds,
      topicQuestionCounts: input.topicQuestionCounts,
      videos: [],
      digitalFileUrl: input.digitalFileUrl ?? null,
      coverImageUrl: input.coverImageUrl ?? null,
      verificationStatus: 'pending',
      isDefault: false,
    });

    let updatedDraft: PublisherDraftDoc | null = null;
    if (input.draftId?.trim()) {
      await firestoreService.update(
        'publisher_drafts',
        input.draftId.trim(),
        {
          targetResourceId: savedResource.id,
          status: 'submitted_to_catalog',
        },
        { audit: true, orgId: input.publisherOrgId }
      );
      updatedDraft = await firestoreService.getById(
        'publisher_drafts',
        input.draftId.trim()
      );
    }

    return { resource: savedResource, draft: updatedDraft };
  }

  async listPayoutAccruals(
    publisherOrgId: string
  ): Promise<PayoutAccrualDoc[]> {
    const res = await firestoreService.getPaginated('payout_accruals', {
      where: [{ field: 'payeeOrgId', op: '==', value: publisherOrgId }],
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      limit: 50,
      enforceActiveOrg: false,
    });
    return res.items;
  }

  async uploadCatalogOrQuestionImage(
    orgId: string,
    file: File,
    kind: 'catalog' | 'branding',
    onProgress?: (pct: number) => void
  ): Promise<UploadMediaAssetResult> {
    if (kind === 'branding') {
      return uploadMediaAsset({
        file,
        folder: 'general',
        storagePrefix: `organizations/${orgId}/branding`,
        allowedMimeTypes: BRANDING_LOGO_ALLOWED_MIMES,
        maxSizeBytes: BRANDING_LOGO_MAX_BYTES,
        orgId,
        onProgress,
      });
    }
    return uploadMediaAsset({
      file,
      folder: 'catalog_covers',
      storagePrefix: `organizations/${orgId}/catalog`,
      allowedMimeTypes: CATALOG_COVER_ALLOWED_MIMES,
      maxSizeBytes: CATALOG_COVER_MAX_BYTES,
      orgId,
      onProgress,
    });
  }
}

export const publisherService = new PublisherService();
export { where };
