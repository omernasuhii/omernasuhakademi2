// FILE: src/lib/services/store-admin.service.ts
import { Timestamp } from 'firebase/firestore';
import {
  ORG_TYPES,
  RESOURCE_TYPES,
  STORE_PRODUCT_CATEGORIES,
  type ResourceType,
  type StoreProductCategory,
} from '@/lib/types/constants';
import type {
  CouponDoc,
  OrderReturnDoc,
  PayoutAccrualDoc,
  StoreOrderDoc,
  StoreProductDoc,
  SubscriptionDoc,
} from '@/lib/types/domains/commerce';
import type { OrganizationDoc } from '@/lib/types/domains/identity';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';
import type { RiskAlertDoc } from '@/lib/types/domains/system';
import { AppError } from './error.service';
import { firestoreService } from './firestore.service';
import {
  BRANDING_LOGO_ALLOWED_MIMES,
  BRANDING_LOGO_MAX_BYTES,
  LIBRARY_IMAGE_ALLOWED_MIMES,
  LIBRARY_IMAGE_MAX_BYTES,
  uploadMediaAsset,
  type UploadMediaAssetResult,
} from './media-upload.service';
import { resourcesCatalogService } from './resources-catalog.service';

export interface UpsertStoreProductInput {
  id?: string;
  sellerOrgId: string;
  sellerCity: string;
  sellerDistrict?: string | null;
  shipsNationwide: boolean;
  resourceId?: string | null;
  title: string;
  description?: string | null;
  category: StoreProductCategory;
  sku?: string | null;
  price: number;
  compareAtPrice?: number | null;
  stockQuantity: number;
  criticalStockThreshold: number;
  imageUrls: string[];
  isCampaignFeatured: boolean;
  isActive: boolean;
}

export interface UpsertStoreCouponInput {
  id?: string;
  orgId: string;
  code: string;
  name: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  applicableTo?: string;
  maxUsage?: number | null;
  startsAtIso?: string | null;
  endsAtIso?: string | null;
  isActive: boolean;
}

export interface SubmitStoreCatalogProposalInput {
  isbn?: string | null;
  title: string;
  resourceType: ResourceType;
  levelId?: string | null;
  subjectId?: string | null;
  difficulty?: 'easy' | 'medium' | 'hard' | 'mixed';
  coveredTopicIds: string[];
  topicQuestionCounts: Record<string, number>;
  coverImageUrl?: string | null;
}

export interface SafeStoreProfileInput {
  orgId: string;
  name: string;
  city: string;
  district?: string | null;
  isDiscoverable: boolean;
  shipsNationwide: boolean;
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

function parseIsoToTimestampOrNull(iso: string | null | undefined): Timestamp | null {
  const clean = iso?.trim();
  if (!clean) return null;
  const parsed = new Date(clean);
  if (Number.isNaN(parsed.getTime())) return null;
  return Timestamp.fromDate(parsed);
}

class StoreAdminService {
  async listStoreOrgs(): Promise<OrganizationDoc[]> {
    const res = await firestoreService.getPaginated('organizations', {
      where: [{ field: 'orgType', op: '==', value: ORG_TYPES.BOOKSTORE }],
      limit: 30,
      enforceActiveOrg: false,
    });
    return res.items.filter((o) => !o.isDeleted);
  }

  async getStoreOrg(orgId: string): Promise<OrganizationDoc | null> {
    if (!orgId.trim()) return null;
    const org = await firestoreService.getById('organizations', orgId.trim());
    if (!org || org.isDeleted || org.orgType !== ORG_TYPES.BOOKSTORE) {
      return null;
    }
    return org;
  }

  async updateStoreProfileSafe(
    input: SafeStoreProfileInput
  ): Promise<OrganizationDoc> {
    const existing = await this.getStoreOrg(input.orgId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Mağaza kurumu bulunamadı.');
    }
    const cleanName = input.name.trim();
    const cleanCity = input.city.trim();
    if (cleanName.length < 2 || cleanCity.length < 2) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Mağaza adı ve şehir bilgisi en az 2 karakter olmalıdır.'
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
        shipsNationwide: Boolean(input.shipsNationwide),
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

    const updated = await this.getStoreOrg(input.orgId);
    if (!updated) {
      throw new AppError('NOT_FOUND', 'Güncellenen mağaza doğrulanamadı.');
    }
    return updated;
  }

  async listStoreProducts(
    sellerOrgId: string,
    options?: { includeDeleted?: boolean; limit?: number }
  ): Promise<StoreProductDoc[]> {
    const res = await firestoreService.getPaginated('store_products', {
      where: [{ field: 'sellerOrgId', op: '==', value: sellerOrgId }],
      orderBy: [{ field: 'updatedAt', direction: 'desc' }],
      limit: options?.limit ?? 100,
      includeDeleted: options?.includeDeleted ?? false,
      enforceActiveOrg: false,
    });
    return res.items;
  }

  async upsertStoreProduct(
    input: UpsertStoreProductInput
  ): Promise<StoreProductDoc> {
    const cleanTitle = input.title.trim();
    if (cleanTitle.length < 2) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Ürün adı en az 2 karakter olmalıdır.'
      );
    }
    const cleanCity = input.sellerCity.trim();
    if (cleanCity.length < 2) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Mağaza şehir bilgisi zorunludur.'
      );
    }
    const validCategories = new Set<string>(
      Object.values(STORE_PRODUCT_CATEGORIES)
    );
    if (!validCategories.has(input.category)) {
      throw new AppError('INVALID_ARGUMENT', 'Geçersiz ürün kategorisi.');
    }

    const price = Number.isFinite(input.price)
      ? Math.max(0, Math.min(500000, Number(input.price)))
      : 0;
    const compareAt =
      typeof input.compareAtPrice === 'number' &&
      Number.isFinite(input.compareAtPrice) &&
      input.compareAtPrice > 0
        ? Math.min(500000, input.compareAtPrice)
        : null;
    const stockQty = Number.isFinite(input.stockQuantity)
      ? Math.max(0, Math.min(1000000, Math.round(input.stockQuantity)))
      : 0;
    const criticalThreshold = Number.isFinite(input.criticalStockThreshold)
      ? Math.max(0, Math.min(10000, Math.round(input.criticalStockThreshold)))
      : 5;

    const cleanImages = input.imageUrls
      .map((u) => u.trim())
      .filter((u) => u.startsWith('https://'))
      .slice(0, 8);

    const payload = {
      sellerOrgId: input.sellerOrgId,
      sellerCity: cleanCity,
      sellerDistrict: input.sellerDistrict?.trim() || null,
      shipsNationwide: Boolean(input.shipsNationwide),
      resourceId: input.resourceId?.trim() || null,
      title: cleanTitle,
      description: input.description?.trim() || null,
      category: input.category,
      sku: input.sku?.trim() || null,
      price,
      compareAtPrice: compareAt,
      stockQuantity: stockQty,
      criticalStockThreshold: criticalThreshold,
      imageUrls: cleanImages,
      isCampaignFeatured: Boolean(input.isCampaignFeatured),
      isActive: Boolean(input.isActive),
    };

    if (input.id?.trim()) {
      const existing = await firestoreService.getById(
        'store_products',
        input.id.trim()
      );
      if (!existing || existing.sellerOrgId !== input.sellerOrgId) {
        throw new AppError('NOT_FOUND', 'Güncellenecek ürün bulunamadı.');
      }
      await firestoreService.update(
        'store_products',
        existing.id,
        payload,
        { audit: true, orgId: input.sellerOrgId }
      );
      const updated = await firestoreService.getById(
        'store_products',
        existing.id
      );
      if (!updated) {
        throw new AppError('NOT_FOUND', 'Güncellenen ürün doğrulanamadı.');
      }
      return updated;
    }

    const newId = await firestoreService.create('store_products', payload, {
      audit: true,
      orgId: input.sellerOrgId,
    });
    const created = await firestoreService.getById('store_products', newId);
    if (!created) {
      throw new AppError('NOT_FOUND', 'Oluşturulan ürün doğrulanamadı.');
    }
    return created;
  }

  async adjustProductStock(
    productId: string,
    sellerOrgId: string,
    nextStockQuantity: number
  ): Promise<StoreProductDoc> {
    const existing = await firestoreService.getById('store_products', productId);
    if (!existing || existing.sellerOrgId !== sellerOrgId) {
      throw new AppError('NOT_FOUND', 'Ürün kaydı bulunamadı.');
    }
    const safeStock = Math.max(0, Math.min(1000000, Math.round(nextStockQuantity)));
    await firestoreService.update(
      'store_products',
      productId,
      { stockQuantity: safeStock },
      { audit: true, orgId: sellerOrgId }
    );
    const updated = await firestoreService.getById('store_products', productId);
    if (!updated) {
      throw new AppError('NOT_FOUND', 'Güncellenen ürün doğrulanamadı.');
    }
    return updated;
  }

  async updateProductCampaign(
    productId: string,
    sellerOrgId: string,
    patch: {
      isCampaignFeatured: boolean;
      price: number;
      compareAtPrice: number | null;
    }
  ): Promise<StoreProductDoc> {
    const existing = await firestoreService.getById('store_products', productId);
    if (!existing || existing.sellerOrgId !== sellerOrgId) {
      throw new AppError('NOT_FOUND', 'Ürün kaydı bulunamadı.');
    }
    await firestoreService.update(
      'store_products',
      productId,
      {
        isCampaignFeatured: Boolean(patch.isCampaignFeatured),
        price: Math.max(0, Number(patch.price) || 0),
        compareAtPrice:
          patch.compareAtPrice !== null && patch.compareAtPrice > 0
            ? patch.compareAtPrice
            : null,
      },
      { audit: true, orgId: sellerOrgId }
    );
    const updated = await firestoreService.getById('store_products', productId);
    if (!updated) {
      throw new AppError('NOT_FOUND', 'Kampanya güncellemesi doğrulanamadı.');
    }
    return updated;
  }

  async softDeleteStoreProduct(
    productId: string,
    sellerOrgId: string
  ): Promise<void> {
    const existing = await firestoreService.getById('store_products', productId);
    if (!existing || existing.sellerOrgId !== sellerOrgId) {
      throw new AppError('NOT_FOUND', 'Ürün kaydı bulunamadı.');
    }
    await firestoreService.softDelete('store_products', productId, {
      audit: true,
      orgId: sellerOrgId,
    });
  }

  async listStoreOrders(
    sellerOrgId: string,
    options?: { orderStatus?: string; limit?: number }
  ): Promise<StoreOrderDoc[]> {
    const clauses: Array<{ field: string; op: '=='; value: string }> = [
      { field: 'sellerOrgId', op: '==', value: sellerOrgId },
    ];
    if (options?.orderStatus && options.orderStatus !== 'all') {
      clauses.push({
        field: 'orderStatus',
        op: '==',
        value: options.orderStatus,
      });
    }
    const res = await firestoreService.getPaginated('store_orders', {
      where: clauses,
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      limit: options?.limit ?? 80,
      enforceActiveOrg: false,
    });
    return res.items;
  }

  async listOrderReturns(sellerOrgId: string): Promise<OrderReturnDoc[]> {
    const res = await firestoreService.getPaginated('order_returns', {
      where: [{ field: 'sellerOrgId', op: '==', value: sellerOrgId }],
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      limit: 60,
      enforceActiveOrg: false,
    });
    return res.items;
  }

  async processOrderReturn(
    returnId: string,
    sellerOrgId: string,
    nextStatus: 'approved' | 'rejected' | 'refunded',
    refundAmount: number
  ): Promise<OrderReturnDoc> {
    const existing = await firestoreService.getById('order_returns', returnId);
    if (!existing || existing.sellerOrgId !== sellerOrgId) {
      throw new AppError('NOT_FOUND', 'İade/değişim talebi bulunamadı.');
    }
    await firestoreService.update(
      'order_returns',
      returnId,
      {
        status: nextStatus,
        refundAmount: Math.max(0, Number(refundAmount) || 0),
      },
      { audit: true, orgId: sellerOrgId }
    );
    const updated = await firestoreService.getById('order_returns', returnId);
    if (!updated) {
      throw new AppError('NOT_FOUND', 'Güncellenen iade kaydı doğrulanamadı.');
    }
    return updated;
  }

  async listStoreCoupons(orgId: string): Promise<CouponDoc[]> {
    const res = await firestoreService.getPaginated('coupons', {
      where: [{ field: 'orgId', op: '==', value: orgId }],
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      limit: 50,
      enforceActiveOrg: false,
    });
    return res.items;
  }

  async upsertStoreCoupon(input: UpsertStoreCouponInput): Promise<CouponDoc> {
    const cleanCode = input.code.trim().toUpperCase().replace(/\s+/g, '');
    if (cleanCode.length < 2 || cleanCode.length > 64) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Kupon kodu 2 ile 64 karakter arasında olmalıdır.'
      );
    }
    const cleanName = input.name.trim() || cleanCode;
    const discountValue = Number.isFinite(input.discountValue)
      ? Math.max(0, Number(input.discountValue))
      : 0;
    if (
      input.discountType === 'percentage' &&
      (discountValue <= 0 || discountValue > 100)
    ) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'Yüzde indirim değeri 1 ile 100 arasında olmalıdır.'
      );
    }

    const payload = {
      orgId: input.orgId,
      code: cleanCode,
      name: cleanName,
      discountType: input.discountType,
      discountValue,
      applicableTo: input.applicableTo?.trim() || 'store_order',
      maxUsage:
        typeof input.maxUsage === 'number' && input.maxUsage > 0
          ? Math.round(input.maxUsage)
          : null,
      startsAt: parseIsoToTimestampOrNull(input.startsAtIso),
      endsAt: parseIsoToTimestampOrNull(input.endsAtIso),
      isActive: Boolean(input.isActive),
    };

    if (input.id?.trim()) {
      const existing = await firestoreService.getById('coupons', input.id.trim());
      if (!existing || existing.orgId !== input.orgId) {
        throw new AppError('NOT_FOUND', 'Kupon kaydı bulunamadı.');
      }
      await firestoreService.update('coupons', existing.id, payload, {
        audit: true,
        orgId: input.orgId,
      });
      const updated = await firestoreService.getById('coupons', existing.id);
      if (!updated) {
        throw new AppError('NOT_FOUND', 'Güncellenen kupon doğrulanamadı.');
      }
      return updated;
    }

    const newId = await firestoreService.create(
      'coupons',
      {
        ...payload,
        currentUsage: 0,
      },
      { audit: true, orgId: input.orgId }
    );
    const created = await firestoreService.getById('coupons', newId);
    if (!created) {
      throw new AppError('NOT_FOUND', 'Oluşturulan kupon doğrulanamadı.');
    }
    return created;
  }

  async toggleStoreCouponActive(
    coupon: CouponDoc,
    isActive: boolean
  ): Promise<CouponDoc> {
    if (!coupon.orgId) {
      throw new AppError('PERMISSION_DENIED', 'Kurumsal kupon kimliği eksik.');
    }
    await firestoreService.update(
      'coupons',
      coupon.id,
      {
        orgId: coupon.orgId,
        code: coupon.code,
        discountValue: coupon.discountValue,
        isActive: Boolean(isActive),
      },
      { audit: true, orgId: coupon.orgId }
    );
    const updated = await firestoreService.getById('coupons', coupon.id);
    if (!updated) {
      throw new AppError('NOT_FOUND', 'Kupon durumu doğrulanamadı.');
    }
    return updated;
  }

  async listCriticalStockAlerts(orgId: string): Promise<RiskAlertDoc[]> {
    const res = await firestoreService.getPaginated('risk_alerts', {
      where: [{ field: 'orgId', op: '==', value: orgId }],
      orderBy: [{ field: 'detectedAt', direction: 'desc' }],
      limit: 50,
      enforceActiveOrg: false,
    });
    return res.items;
  }

  async resolveRiskAlert(alertId: string, orgId: string): Promise<void> {
    await firestoreService.update(
      'risk_alerts',
      alertId,
      { status: 'resolved' },
      { audit: true, orgId }
    );
  }

  async listStoreSubscriptions(orgId: string): Promise<SubscriptionDoc[]> {
    const res = await firestoreService.getPaginated('subscriptions', {
      where: [{ field: 'orgId', op: '==', value: orgId }],
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      limit: 10,
      enforceActiveOrg: false,
    });
    return res.items;
  }

  async listStorePayoutAccruals(orgId: string): Promise<PayoutAccrualDoc[]> {
    const res = await firestoreService.getPaginated('payout_accruals', {
      where: [{ field: 'payeeOrgId', op: '==', value: orgId }],
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      limit: 50,
      enforceActiveOrg: false,
    });
    return res.items;
  }

  async listVerifiedCatalogForPicker(): Promise<ResourceCatalogDoc[]> {
    const res = await resourcesCatalogService.listResourcesPaginated({
      verificationStatus: 'verified',
      limit: 80,
    });
    return res.items;
  }

  async listStoreCatalogProposals(orgId: string): Promise<ResourceCatalogDoc[]> {
    const res = await firestoreService.getPaginated('resources_catalog', {
      where: [{ field: 'publisherOrgId', op: '==', value: orgId }],
      orderBy: [{ field: 'updatedAt', direction: 'desc' }],
      limit: 50,
      enforceActiveOrg: false,
    });
    return res.items;
  }

  async submitStoreCatalogProposal(
    orgId: string,
    input: SubmitStoreCatalogProposalInput
  ): Promise<ResourceCatalogDoc> {
    const mappedType: ResourceType = Object.values(RESOURCE_TYPES).includes(
      input.resourceType
    )
      ? input.resourceType
      : RESOURCE_TYPES.QUESTION_BANK;

    return resourcesCatalogService.upsertResource({
      publisherOrgId: orgId,
      isbn: input.isbn ?? null,
      title: input.title,
      resourceType: mappedType,
      levelId: input.levelId ?? null,
      subjectId: input.subjectId ?? null,
      difficulty: input.difficulty ?? 'mixed',
      coveredTopicIds: input.coveredTopicIds,
      topicQuestionCounts: input.topicQuestionCounts,
      videos: [],
      digitalFileUrl: null,
      coverImageUrl: input.coverImageUrl ?? null,
      verificationStatus: 'pending',
      isDefault: false,
    });
  }

  async uploadStoreMedia(
    orgId: string,
    file: File,
    kind: 'product' | 'branding',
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
      folder: 'store',
      storagePrefix: `organizations/${orgId}/store`,
      allowedMimeTypes: LIBRARY_IMAGE_ALLOWED_MIMES,
      maxSizeBytes: LIBRARY_IMAGE_MAX_BYTES,
      orgId,
      onProgress,
    });
  }
}

export const storeAdminService = new StoreAdminService();
