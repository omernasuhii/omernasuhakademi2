// FILE: src/pages/store/StoreInventoryView.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Package,
  Plus,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { useStoreContext } from '@/components/commerce/StoreContextGuard';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  DataTable,
  EmptyState,
  ErrorState,
  Input,
  Modal,
  Select,
  SkeletonLoader,
  Switch,
  Textarea,
  toast,
  type ColumnDef,
} from '@/components/ui';
import { storeAdminService } from '@/lib/services/store-admin.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  STORE_PRODUCT_CATEGORIES,
  type StoreProductCategory,
} from '@/lib/types/constants';
import type { StoreProductDoc } from '@/lib/types/domains/commerce';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';
import {
  calculateDiscountPercent,
  formatOrderCurrency,
  isCriticalStock,
} from '@/lib/utils/commerce-calc';

interface ProductFormState {
  id?: string;
  title: string;
  description: string;
  category: StoreProductCategory;
  sku: string;
  resourceId: string;
  price: string;
  compareAtPrice: string;
  stockQuantity: string;
  criticalStockThreshold: string;
  shipsNationwide: boolean;
  isCampaignFeatured: boolean;
  isActive: boolean;
  imageUrls: string[];
}

function createEmptyProductForm(defaultNationwide: boolean): ProductFormState {
  return {
    title: '',
    description: '',
    category: STORE_PRODUCT_CATEGORIES.BOOK,
    sku: '',
    resourceId: '',
    price: '',
    compareAtPrice: '',
    stockQuantity: '20',
    criticalStockThreshold: '5',
    shipsNationwide: defaultNationwide,
    isCampaignFeatured: false,
    isActive: true,
    imageUrls: [],
  };
}

export const StoreInventoryView: React.FC = () => {
  const { orgId, organization } = useStoreContext();
  const { t } = useI18nStore();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [products, setProducts] = useState<StoreProductDoc[]>([]);
  const [catalogOptions, setCatalogOptions] = useState<ResourceCatalogDoc[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<
    StoreProductCategory | 'all'
  >('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<ProductFormState>(() =>
    createEmptyProductForm(Boolean(organization.shipsNationwide))
  );
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<StoreProductDoc | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [prodList, catList] = await Promise.all([
        storeAdminService.listStoreProducts(orgId),
        storeAdminService.listVerifiedCatalogForPicker().catch(() => []),
      ]);
      setProducts(prodList);
      setCatalogOptions(catList);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('storeAdmin.inventory.loadError')
      );
    } finally {
      setLoading(false);
    }
  }, [orgId, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredProducts = useMemo(() => {
    const qLower = searchTerm.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) {
        return false;
      }
      if (!qLower) return true;
      return (
        p.title.toLowerCase().includes(qLower) ||
        (p.sku ?? '').toLowerCase().includes(qLower)
      );
    });
  }, [products, categoryFilter, searchTerm]);

  const openCreate = () => {
    setForm(createEmptyProductForm(Boolean(organization.shipsNationwide)));
    setModalOpen(true);
  };

  const openEdit = (p: StoreProductDoc) => {
    setForm({
      id: p.id,
      title: p.title,
      description: p.description ?? '',
      category: p.category,
      sku: p.sku ?? '',
      resourceId: p.resourceId ?? '',
      price: String(p.price),
      compareAtPrice:
        p.compareAtPrice !== null ? String(p.compareAtPrice) : '',
      stockQuantity: String(p.stockQuantity),
      criticalStockThreshold: String(p.criticalStockThreshold),
      shipsNationwide: p.shipsNationwide,
      isCampaignFeatured: p.isCampaignFeatured,
      isActive: p.isActive,
      imageUrls: p.imageUrls ?? [],
    });
    setModalOpen(true);
  };

  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    try {
      const res = await storeAdminService.uploadStoreMedia(
        orgId,
        file,
        'product'
      );
      setForm((prev) => ({
        ...prev,
        imageUrls: [res.publicUrl, ...prev.imageUrls].slice(0, 8),
      }));
      toast.success(t('storeAdmin.inventory.imageUploadedToast'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await storeAdminService.upsertStoreProduct({
        id: form.id,
        sellerOrgId: orgId,
        sellerCity: organization.city,
        sellerDistrict: organization.district,
        shipsNationwide: form.shipsNationwide,
        resourceId: form.resourceId || null,
        title: form.title,
        description: form.description || null,
        category: form.category,
        sku: form.sku || null,
        price: Number(form.price),
        compareAtPrice: form.compareAtPrice
          ? Number(form.compareAtPrice)
          : null,
        stockQuantity: Number(form.stockQuantity),
        criticalStockThreshold: Number(form.criticalStockThreshold),
        imageUrls: form.imageUrls,
        isCampaignFeatured: form.isCampaignFeatured,
        isActive: form.isActive,
      });
      toast.success(t('storeAdmin.inventory.savedToast'));
      setModalOpen(false);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await storeAdminService.softDeleteStoreProduct(deleteTarget.id, orgId);
      toast.success(t('storeAdmin.inventory.deletedToast'));
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return <SkeletonLoader variant="table" count={4} />;
  if (error) {
    return (
      <ErrorState
        error={error}
        title={t('storeAdmin.inventory.loadErrorTitle')}
        onRetry={() => void loadData()}
      />
    );
  }

  const maxProductsQuota = organization.license?.maxProducts ?? 250;
  const activeCount = products.filter((p) => p.isActive).length;
  const criticalCount = products.filter((p) =>
    isCriticalStock(p.stockQuantity, p.criticalStockThreshold)
  ).length;

  const columns: ColumnDef<StoreProductDoc>[] = [
    {
      key: 'title',
      label: t('storeAdmin.inventory.colProduct'),
      sortable: true,
      sortValue: (row) => row.title,
      render: (row) => (
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-10 w-10 shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] overflow-hidden flex items-center justify-center">
            {row.imageUrls[0] ? (
              <img
                src={row.imageUrls[0]}
                alt={row.title}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <BookOpen className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <div className="font-medium text-[var(--text-primary)] truncate">
              {row.title}
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              {t(`storeAdmin.category.${row.category}`)}
              {row.sku ? ` · SKU: ${row.sku}` : ''}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'price',
      label: t('storeAdmin.inventory.colPrice'),
      align: 'right',
      sortable: true,
      sortValue: (row) => row.price,
      render: (row) => {
        const pct = calculateDiscountPercent(row.price, row.compareAtPrice);
        return (
          <div className="text-right font-mono tabular-nums">
            <div className="font-semibold text-[var(--text-primary)]">
              {formatOrderCurrency(row.price)}
            </div>
            {pct > 0 && row.compareAtPrice && (
              <div className="text-xs text-[var(--text-muted)] line-through">
                {formatOrderCurrency(row.compareAtPrice)}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'stock',
      label: t('storeAdmin.inventory.colStock'),
      align: 'right',
      sortable: true,
      sortValue: (row) => row.stockQuantity,
      render: (row) => {
        const critical = isCriticalStock(
          row.stockQuantity,
          row.criticalStockThreshold
        );
        return (
          <Badge
            tone={
              row.stockQuantity === 0
                ? 'danger'
                : critical
                  ? 'warning'
                  : 'success'
            }
            size="sm"
          >
            <span className="font-mono tabular-nums">
              {row.stockQuantity} {t('storeAdmin.inventory.unitAdet')}
            </span>
          </Badge>
        );
      },
    },
    {
      key: 'status',
      label: t('storeAdmin.inventory.colStatus'),
      render: (row) => (
        <Badge tone={row.isActive ? 'success' : 'neutral'} size="sm">
          {row.isActive
            ? t('storeAdmin.inventory.statusActive')
            : t('storeAdmin.inventory.statusPassive')}
        </Badge>
      ),
    },
    {
      key: 'actions',
      label: t('storeAdmin.inventory.colActions'),
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => openEdit(row)}>
            {t('common.edit')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setDeleteTarget(row)}
            aria-label={t('common.delete')}
          >
            <Trash2 className="h-4 w-4 text-[var(--status-danger)]" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>{t('storeAdmin.inventory.kpiTotalProducts')}</span>
            <Package className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {products.length}{' '}
            <span className="text-sm font-normal text-[var(--text-muted)]">
              / {maxProductsQuota}
            </span>
          </div>
        </Card>
        <Card className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="text-xs text-[var(--text-muted)]">
            {t('storeAdmin.inventory.kpiActiveProducts')}
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {activeCount}
          </div>
        </Card>
        <Card className="p-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>{t('storeAdmin.inventory.kpiCriticalStock')}</span>
            <AlertTriangle className="h-4 w-4 text-[var(--status-warning)]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
            {criticalCount}
          </div>
        </Card>
      </div>

      <Card className="p-5 border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h3 className="text-base font-semibold text-[var(--text-primary)]">
              {t('storeAdmin.inventory.title')}
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              {t('storeAdmin.inventory.subtitle')}
            </p>
          </div>
          <Button
            variant="primary"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={openCreate}
          >
            {t('storeAdmin.inventory.addProductCta')}
          </Button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={t('storeAdmin.inventory.searchPlaceholder')}
          />
          <Select
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(e.target.value as StoreProductCategory | 'all')
            }
            options={[
              { value: 'all', label: t('storeAdmin.inventory.allCategories') },
              {
                value: STORE_PRODUCT_CATEGORIES.BOOK,
                label: t('storeAdmin.category.book'),
              },
              {
                value: STORE_PRODUCT_CATEGORIES.STATIONERY,
                label: t('storeAdmin.category.stationery'),
              },
              {
                value: STORE_PRODUCT_CATEGORIES.DIGITAL_PRODUCT,
                label: t('storeAdmin.category.digital_product'),
              },
              {
                value: STORE_PRODUCT_CATEGORIES.COACHING_PACKAGE,
                label: t('storeAdmin.category.coaching_package'),
              },
            ]}
          />
        </div>

        <div className="mt-5">
          {filteredProducts.length > 0 ? (
            <DataTable
              columns={columns}
              data={filteredProducts}
              getRowKey={(row) => row.id}
            />
          ) : (
            <EmptyState
              title={t('storeAdmin.inventory.emptyTitle')}
              description={t('storeAdmin.inventory.emptyDesc')}
              actionLabel={t('storeAdmin.inventory.addProductCta')}
              onAction={openCreate}
            />
          )}
        </div>
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={
          form.id
            ? t('storeAdmin.inventory.editModalTitle')
            : t('storeAdmin.inventory.createModalTitle')
        }
        size="lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              disabled={saving}
              onClick={() => setModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={saving}
              onClick={() => void handleSave()}
            >
              {t('common.save')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Input
            label={t('storeAdmin.inventory.productTitleLabel')}
            required
            value={form.title}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, title: e.target.value }))
            }
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label={t('storeAdmin.inventory.categoryLabel')}
              value={form.category}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  category: e.target.value as StoreProductCategory,
                }))
              }
              options={[
                {
                  value: STORE_PRODUCT_CATEGORIES.BOOK,
                  label: t('storeAdmin.category.book'),
                },
                {
                  value: STORE_PRODUCT_CATEGORIES.STATIONERY,
                  label: t('storeAdmin.category.stationery'),
                },
                {
                  value: STORE_PRODUCT_CATEGORIES.DIGITAL_PRODUCT,
                  label: t('storeAdmin.category.digital_product'),
                },
                {
                  value: STORE_PRODUCT_CATEGORIES.COACHING_PACKAGE,
                  label: t('storeAdmin.category.coaching_package'),
                },
              ]}
            />
            <Input
              label={t('storeAdmin.inventory.skuLabel')}
              value={form.sku}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, sku: e.target.value }))
              }
            />
          </div>

          <Select
            label={t('storeAdmin.inventory.catalogLinkLabel')}
            hint={t('storeAdmin.inventory.catalogLinkHint')}
            value={form.resourceId}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, resourceId: e.target.value }))
            }
            options={[
              { value: '', label: t('storeAdmin.inventory.noCatalogLink') },
              ...catalogOptions.map((c) => ({
                value: c.id,
                label: c.isbn ? `${c.title} (${c.isbn})` : c.title,
              })),
            ]}
          />

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Input
              label={t('storeAdmin.inventory.priceLabel')}
              type="number"
              min="0"
              step="0.01"
              required
              value={form.price}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, price: e.target.value }))
              }
            />
            <Input
              label={t('storeAdmin.inventory.comparePriceLabel')}
              type="number"
              min="0"
              step="0.01"
              value={form.compareAtPrice}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, compareAtPrice: e.target.value }))
              }
            />
            <Input
              label={t('storeAdmin.inventory.stockLabel')}
              type="number"
              min="0"
              step="1"
              required
              value={form.stockQuantity}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, stockQuantity: e.target.value }))
              }
            />
            <Input
              label={t('storeAdmin.inventory.thresholdLabel')}
              type="number"
              min="0"
              step="1"
              value={form.criticalStockThreshold}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  criticalStockThreshold: e.target.value,
                }))
              }
            />
          </div>

          <Textarea
            label={t('storeAdmin.inventory.descLabel')}
            rows={3}
            value={form.description}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, description: e.target.value }))
            }
          />

          <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-[var(--text-primary)]">
                {t('storeAdmin.inventory.imageLabel')}
              </div>
              <div className="text-xs text-[var(--text-muted)] truncate">
                {form.imageUrls[0] || t('storeAdmin.inventory.imageHint')}
              </div>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)]">
              <UploadCloud className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {uploadingImage
                  ? t('common.loading')
                  : t('storeAdmin.inventory.uploadImageCta')}
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                disabled={uploadingImage}
                onChange={(e) => void handleUploadImage(e)}
              />
            </label>
          </div>

          <div className="space-y-3 pt-1">
            <Switch
              label={t('storeAdmin.inventory.shipsNationwideLabel')}
              checked={form.shipsNationwide}
              onChange={(val) =>
                setForm((prev) => ({ ...prev, shipsNationwide: val }))
              }
            />
            <Switch
              label={t('storeAdmin.inventory.campaignFeaturedLabel')}
              checked={form.isCampaignFeatured}
              onChange={(val) =>
                setForm((prev) => ({ ...prev, isCampaignFeatured: val }))
              }
            />
            <Switch
              label={t('storeAdmin.inventory.isActiveLabel')}
              checked={form.isActive}
              onChange={(val) =>
                setForm((prev) => ({ ...prev, isActive: val }))
              }
            />
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
        isSubmitting={deleting}
        tone="danger"
        title={t('storeAdmin.inventory.deleteConfirmTitle')}
        description={t('storeAdmin.inventory.deleteConfirmDesc', {
          title: deleteTarget?.title ?? '',
        })}
      />
    </div>
  );
};
