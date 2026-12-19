// FILE: src/pages/student/StudentStorePage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Eye,
  MapPin,
  Package,
  Search,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CitySelect,
  ConfirmModal,
  DataStateBoundary,
  DataTable,
  Input,
  Switch,
  Tabs,
  toast,
  type ColumnDef,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import type { CreateStoreOrderResult } from '@/lib/services/functions-client.service';
import {
  studentStoreService,
  type StorefrontCatalogPayload,
  type StudentStoreContextPayload,
} from '@/lib/services/student-store.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useCartStore, type CartItem } from '@/lib/stores/cartStore';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  STORE_PRODUCT_CATEGORIES,
  type StoreProductCategory,
} from '@/lib/types/constants';
import type {
  OrderReturnDoc,
  StoreOrderDoc,
  StoreProductDoc,
} from '@/lib/types/domains/commerce';
import {
  calculateDiscountPercent,
  canDeliverToCity,
  formatOrderCurrency,
} from '@/lib/utils/commerce-calc';
import { CartDrawer } from './store/CartDrawer';
import { StudentOrderDetailDrawer } from './store/StudentOrderDetailDrawer';

type StoreTabKey = 'storefront' | 'orders';
type CategoryFilter = 'all' | StoreProductCategory;

const ORDER_STATUS_TONES: Record<
  string,
  'neutral' | 'info' | 'warning' | 'success' | 'danger'
> = {
  confirmed: 'info',
  pending_payment: 'warning',
  paid: 'info',
  preparing: 'info',
  ready_for_pickup: 'success',
  shipped: 'info',
  delivered: 'success',
  cancelled: 'danger',
};

const RETURN_STATUS_TONES: Record<
  string,
  'neutral' | 'info' | 'warning' | 'success' | 'danger'
> = {
  requested: 'warning',
  approved: 'info',
  refunded: 'success',
  rejected: 'danger',
};

export function StudentStorePage({ page }: PageComponentProps) {
  const { t, formatDate, formatNumber } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const cart = useCartStore();

  const studentUid = firebaseUser?.uid ?? profile?.uid ?? '';

  const [activeTab, setActiveTab] = useState<StoreTabKey>('storefront');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [catalog, setCatalog] = useState<StorefrontCatalogPayload>({
    products: [],
    storesById: {},
    resourcesById: {},
  });
  const [storeContext, setStoreContext] = useState<StudentStoreContextPayload>({
    buyerCity: profile?.city ?? '',
    assignedResourceIds: [],
    activeFamilyLinks: [],
  });
  const [orders, setOrders] = useState<StoreOrderDoc[]>([]);
  const [returns, setReturns] = useState<OrderReturnDoc[]>([]);

  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [onlyMyCity, setOnlyMyCity] = useState(false);
  const [onlyCoachRecommended, setOnlyCoachRecommended] = useState(false);
  const [cityInput, setCityInput] = useState(profile?.city ?? '');

  const [cartOpen, setCartOpen] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<StoreOrderDoc | null>(null);
  const [pendingSwitchItem, setPendingSwitchItem] = useState<{
    item: Omit<CartItem, 'quantity'>;
    currentSellerName: string;
  } | null>(null);
  const [lastOrderReceipt, setLastOrderReceipt] =
    useState<CreateStoreOrderResult | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const [cityTouched, setCityTouched] = useState(false);

  useEffect(() => {
    if (profile?.city && !cityTouched && !cityInput) {
      setCityInput(profile.city);
    }
  }, [profile?.city, cityTouched, cityInput]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [catData, ctxData, orderList, returnList] = await Promise.all([
        studentStoreService.loadStorefrontCatalog(),
        studentUid
          ? studentStoreService.loadStudentStoreContext(studentUid, profile?.city)
          : Promise.resolve<StudentStoreContextPayload>({
              buyerCity: profile?.city ?? '',
              assignedResourceIds: [],
              activeFamilyLinks: [],
            }),
        studentUid
          ? studentStoreService.listStudentOrders(studentUid)
          : Promise.resolve([]),
        studentUid
          ? studentStoreService.listStudentReturns(studentUid)
          : Promise.resolve([]),
      ]);
      setCatalog(catData);
      setStoreContext(ctxData);
      setOrders(orderList);
      setReturns(returnList);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [studentUid, profile?.city]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const assignedSet = useMemo(
    () => new Set(storeContext.assignedResourceIds),
    [storeContext.assignedResourceIds]
  );

  const effectiveCity = cityInput.trim() || storeContext.buyerCity;

  const filteredProducts = useMemo(() => {
    const qLower = searchTerm.trim().toLowerCase();
    return catalog.products.filter((product) => {
      if (categoryFilter !== 'all' && product.category !== categoryFilter) {
        return false;
      }
      if (
        onlyCoachRecommended &&
        (!product.resourceId || !assignedSet.has(product.resourceId))
      ) {
        return false;
      }
      const sellerOrg = catalog.storesById[product.sellerOrgId];
      if (
        onlyMyCity &&
        effectiveCity &&
        !canDeliverToCity(product, sellerOrg, effectiveCity)
      ) {
        return false;
      }
      if (!qLower) return true;
      const storeName = sellerOrg?.name ?? '';
      const linkedResource = product.resourceId
        ? catalog.resourcesById[product.resourceId]?.title ?? ''
        : '';
      return (
        product.title.toLowerCase().includes(qLower) ||
        (product.description ?? '').toLowerCase().includes(qLower) ||
        storeName.toLowerCase().includes(qLower) ||
        linkedResource.toLowerCase().includes(qLower)
      );
    });
  }, [
    catalog.products,
    catalog.storesById,
    catalog.resourcesById,
    categoryFilter,
    onlyCoachRecommended,
    onlyMyCity,
    effectiveCity,
    assignedSet,
    searchTerm,
  ]);

  const handleAddToCart = (product: StoreProductDoc) => {
    const sellerOrg = catalog.storesById[product.sellerOrgId];
    const cartPayload: Omit<CartItem, 'quantity'> = {
      productId: product.id,
      sellerOrgId: product.sellerOrgId,
      sellerOrgName: sellerOrg?.name ?? t('studentStore.storeFallbackName'),
      sellerCity: product.sellerCity || sellerOrg?.city || '',
      shipsNationwide: Boolean(
        product.shipsNationwide || sellerOrg?.shipsNationwide
      ),
      resourceId: product.resourceId ?? null,
      title: product.title,
      category: product.category,
      sku: product.sku ?? null,
      unitPrice: product.price,
      imageUrl: product.imageUrls[0] ?? null,
      maxStock: product.stockQuantity,
    };

    const result = cart.addItem(cartPayload, 1);
    if (result.ok) {
      toast.success(
        t('studentStore.addedToCartToast', { title: product.title })
      );
      return;
    }

    if (result.reason === 'seller_mismatch') {
      setPendingSwitchItem({
        item: cartPayload,
        currentSellerName:
          result.currentSellerName ?? t('studentStore.storeFallbackName'),
      });
      return;
    }

    if (result.reason === 'out_of_stock') {
      toast.error(t('studentStore.outOfStockToast'));
      return;
    }

    toast.error(t('studentStore.maxQtyToast'));
  };

  const handleConfirmSwitchSeller = () => {
    if (!pendingSwitchItem) return;
    cart.replaceCartWithItem(pendingSwitchItem.item, 1);
    toast.success(
      t('studentStore.addedToCartToast', {
        title: pendingSwitchItem.item.title,
      })
    );
    setPendingSwitchItem(null);
  };

  const orderColumns: ColumnDef<StoreOrderDoc>[] = [
    {
      key: 'orderNumber',
      label: t('studentStore.orders.colOrderNumber'),
      render: (row) => (
        <div className="space-y-0.5">
          <p className="font-mono text-xs font-bold text-[var(--text-primary)]">
            {row.orderNumber}
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            {catalog.storesById[row.sellerOrgId]?.name ?? row.sellerOrgId}
          </p>
        </div>
      ),
    },
    {
      key: 'delivery',
      label: t('studentStore.orders.colDelivery'),
      render: (row) => (
        <div className="space-y-0.5 text-xs">
          <p className="text-[var(--text-primary)]">
            {t(`storeAdmin.delivery.${row.deliveryMethod}`)}
          </p>
          {row.cargoTrackingCode && (
            <p className="font-mono text-[11px] text-[var(--accent-primary)]">
              {row.cargoTrackingCode}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'totalAmount',
      label: t('studentStore.orders.colTotal'),
      render: (row) => (
        <span className="font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
          {formatOrderCurrency(row.totalAmount)}
        </span>
      ),
    },
    {
      key: 'orderStatus',
      label: t('studentStore.orders.colStatus'),
      render: (row) => (
        <Badge tone={ORDER_STATUS_TONES[row.orderStatus] ?? 'neutral'}>
          {t(`storeAdmin.orderStatus.${row.orderStatus}`)}
        </Badge>
      ),
    },
    {
      key: 'createdAt',
      label: t('studentStore.orders.colDate'),
      render: (row) => (
        <span className="text-xs text-[var(--text-muted)] tabular-nums">
          {formatDate(row.createdAt)}
        </span>
      ),
    },
    {
      key: 'actions',
      label: '',
      render: (row) => (
        <div className="flex justify-end gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              setSelectedOrder(row);
            }}
          >
            <Eye className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
            {t('studentStore.orders.inspectCta')}
          </Button>
        </div>
      ),
    },
  ];

  const categoryButtons: Array<{ key: CategoryFilter; label: string }> = [
    { key: 'all', label: t('common.all') },
    {
      key: STORE_PRODUCT_CATEGORIES.BOOK,
      label: t('storeAdmin.category.book'),
    },
    {
      key: STORE_PRODUCT_CATEGORIES.STATIONERY,
      label: t('storeAdmin.category.stationery'),
    },
    {
      key: STORE_PRODUCT_CATEGORIES.DIGITAL_PRODUCT,
      label: t('storeAdmin.category.digital_product'),
    },
    {
      key: STORE_PRODUCT_CATEGORIES.COACHING_PACKAGE,
      label: t('storeAdmin.category.coaching_package'),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Başlık & Sepet CTA */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
            <ShoppingBag className="h-5 w-5 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>{t(page.titleKey)}</span>
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            {t('studentStore.subtitle')}
          </p>
        </div>

        <div className="flex items-center gap-3">
          {effectiveCity && (
            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <MapPin className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
              <span>{effectiveCity}</span>
            </span>
          )}
          <Button
            variant="primary"
            size="sm"
            onClick={() => setCartOpen(true)}
          >
            <ShoppingCart className="h-4 w-4 mr-1.5" aria-hidden="true" />
            <span>{t('studentStore.cartButtonLabel')}</span>
            {cart.itemCount > 0 && (
              <span className="ml-2 rounded-full bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[var(--text-primary)]">
                {formatNumber(cart.itemCount)}
              </span>
            )}
          </Button>
        </div>
      </header>

      {/* Son sipariş başarı özeti */}
      {lastOrderReceipt && (
        <Card className="p-4 border border-[var(--status-success)] bg-[var(--status-success-soft)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2
              className="h-5 w-5 text-[var(--status-success)] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-0.5 text-xs">
              <p className="font-bold text-[var(--text-primary)]">
                {t('studentStore.orderSuccessBannerTitle', {
                  orderNumber: lastOrderReceipt.orderNumber,
                })}
              </p>
              <p className="text-[var(--text-secondary)]">
                {lastOrderReceipt.pickupCode
                  ? t('studentStore.orderSuccessPickupNote', {
                      pickupCode: lastOrderReceipt.pickupCode,
                    })
                  : t('studentStore.orderSuccessGeneralNote')}
              </p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setLastOrderReceipt(null)}
          >
            {t('common.close')}
          </Button>
        </Card>
      )}

      <Tabs
        activeKey={activeTab}
        onChange={(k) => setActiveTab(k as StoreTabKey)}
        items={[
          {
            key: 'storefront',
            label: `${t('studentStore.tabStorefront')} (${formatNumber(catalog.products.length)})`,
          },
          {
            key: 'orders',
            label: `${t('studentStore.tabOrders')} (${formatNumber(orders.length)})`,
          },
        ]}
      />

      {activeTab === 'storefront' && (
        <div className="space-y-4">
          {/* Arama & Filtre Çubuğu */}
          <Card className="p-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="md:col-span-2">
                <Input
                  label={t('studentStore.searchLabel')}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={t('studentStore.searchPlaceholder')}
                  leftAddon={<Search className="h-4 w-4" aria-hidden="true" />}
                />
              </div>
              <CitySelect
                filterMode
                label={t('studentStore.cityFilterInputLabel')}
                value={cityInput}
                onChange={(e) => {
                  setCityTouched(true);
                  setCityInput(e.target.value);
                }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {categoryButtons.map((btn) => {
                  const active = categoryFilter === btn.key;
                  return (
                    <button
                      key={btn.key}
                      type="button"
                      onClick={() => setCategoryFilter(btn.key)}
                      className={`rounded-[var(--radius-md)] border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                      }`}
                    >
                      {btn.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <Switch
                  checked={onlyMyCity}
                  onChange={setOnlyMyCity}
                  label={t('studentStore.onlyMyCityToggle')}
                />
                {storeContext.assignedResourceIds.length > 0 && (
                  <Switch
                    checked={onlyCoachRecommended}
                    onChange={setOnlyCoachRecommended}
                    label={t('studentStore.onlyCoachRecommendedToggle')}
                  />
                )}
              </div>
            </div>
          </Card>

          <DataStateBoundary
            loading={loading}
            error={error}
            isEmpty={filteredProducts.length === 0}
            emptyTitle={t('studentStore.emptyProductsTitle')}
            emptyDescription={t('studentStore.emptyProductsDesc')}
            onRetry={() => void loadAll()}
          >
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filteredProducts.map((product) => {
                const sellerOrg = catalog.storesById[product.sellerOrgId];
                const discountPct = calculateDiscountPercent(
                  product.price,
                  product.compareAtPrice
                );
                const isCoachRec = Boolean(
                  product.resourceId && assignedSet.has(product.resourceId)
                );
                const canShipToMe = effectiveCity
                  ? canDeliverToCity(product, sellerOrg, effectiveCity)
                  : true;
                const firstImg = product.imageUrls[0];
                const showImg = Boolean(firstImg) && !failedImages[product.id];
                const outOfStock = product.stockQuantity <= 0;

                return (
                  <Card
                    key={product.id}
                    className="overflow-hidden flex flex-col justify-between transition-colors hover:border-[var(--border-strong)]"
                  >
                    <div>
                      <div className="relative aspect-[4/3] w-full overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]">
                        {showImg ? (
                          <img
                            src={firstImg}
                            alt={product.title}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedImages((prev) => ({
                                ...prev,
                                [product.id]: true,
                              }))
                            }
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-[var(--bg-surface-elevated)] to-[var(--bg-surface)] text-[var(--text-muted)]">
                            <BookOpen className="h-9 w-9 text-[var(--accent-primary)]" aria-hidden="true" />
                            <span className="text-[11px] font-medium">
                              {t(`storeAdmin.category.${product.category}`)}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="p-4 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                          <span className="truncate">
                            {t(`storeAdmin.category.${product.category}`)} ·{' '}
                            {sellerOrg?.name ??
                              t('studentStore.storeFallbackName')}
                            {product.sellerCity ? ` · ${product.sellerCity}` : ''}
                          </span>
                          {discountPct > 0 ? (
                            <span className="shrink-0 font-mono font-bold text-[var(--status-danger)] tabular-nums">
                              -%{discountPct}
                            </span>
                          ) : isCoachRec ? (
                            <span className="shrink-0 inline-flex items-center gap-1 font-semibold text-[var(--accent-primary)]">
                              <Sparkles className="h-3 w-3" aria-hidden="true" />
                              {t('studentStore.coachRecShort')}
                            </span>
                          ) : null}
                        </div>

                        <h3 className="text-sm font-bold text-[var(--text-primary)] line-clamp-2">
                          {product.title}
                        </h3>

                        {product.description && (
                          <p className="text-xs text-[var(--text-secondary)] line-clamp-2">
                            {product.description}
                          </p>
                        )}

                        <div className="flex items-baseline justify-between gap-2 pt-1">
                          <div className="flex items-baseline gap-2">
                            <span className="font-mono text-base font-bold tabular-nums text-[var(--text-primary)]">
                              {formatOrderCurrency(product.price)}
                            </span>
                            {typeof product.compareAtPrice === 'number' &&
                              product.compareAtPrice > product.price && (
                                <span className="font-mono text-xs line-through tabular-nums text-[var(--text-muted)]">
                                  {formatOrderCurrency(product.compareAtPrice)}
                                </span>
                              )}
                          </div>

                          <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                            {outOfStock
                              ? t('studentStore.outOfStockShort')
                              : t('studentStore.stockCountLabel', {
                                  count: product.stockQuantity,
                                })}
                          </span>
                        </div>

                        {!canShipToMe && (
                          <p className="text-[11px] text-[var(--status-warning)]">
                            {t('studentStore.cityPickupOnlyNote', {
                              city: product.sellerCity,
                            })}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="px-4 pb-4 pt-1">
                      <Button
                        variant={outOfStock ? 'outline' : 'primary'}
                        size="sm"
                        className="w-full"
                        disabled={outOfStock}
                        onClick={() => handleAddToCart(product)}
                      >
                        <Package className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                        {outOfStock
                          ? t('studentStore.outOfStockShort')
                          : t('studentStore.addToCartCta')}
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          </DataStateBoundary>
        </div>
      )}

      {activeTab === 'orders' && (
        <div className="space-y-6">
          <DataStateBoundary
            loading={loading}
            error={error}
            isEmpty={orders.length === 0}
            emptyTitle={t('studentStore.orders.emptyTitle')}
            emptyDescription={t('studentStore.orders.emptyDesc')}
            onRetry={() => void loadAll()}
          >
            <DataTable
              columns={orderColumns}
              data={orders}
              getRowKey={(r) => r.id}
              onRowClick={(r) => setSelectedOrder(r)}
            />
          </DataStateBoundary>

          {returns.length > 0 && (
            <Card className="p-4 space-y-3">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                {t('studentStore.orders.returnsSectionTitle')}
              </h2>
              <div className="space-y-2">
                {returns.map((ret) => (
                  <div
                    key={ret.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-medium text-[var(--text-primary)]">
                        {ret.returnType === 'exchange'
                          ? t('studentStore.orders.returnTypeExchange')
                          : t('studentStore.orders.returnTypeRefund')}{' '}
                        · {ret.reason}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                        {formatDate(ret.createdAt)}
                        {ret.refundAmount > 0
                          ? ` · ${formatOrderCurrency(ret.refundAmount)}`
                          : ''}
                      </p>
                    </div>
                    <Badge tone={RETURN_STATUS_TONES[ret.status] ?? 'neutral'}>
                      {t(`storeAdmin.returnStatus.${ret.status}`)}
                    </Badge>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        defaultCity={effectiveCity}
        activeFamilyLinks={storeContext.activeFamilyLinks}
        onOrderCreated={async (res) => {
          setLastOrderReceipt(res);
          toast.success(
            t('studentStore.orderCreatedToast', {
              orderNumber: res.orderNumber,
            })
          );
          setActiveTab('orders');
          await loadAll();
        }}
      />

      <StudentOrderDetailDrawer
        order={selectedOrder}
        storeName={
          selectedOrder
            ? catalog.storesById[selectedOrder.sellerOrgId]?.name
            : undefined
        }
        existingReturns={returns}
        onClose={() => setSelectedOrder(null)}
        onUpdated={loadAll}
      />

      <ConfirmModal
        open={Boolean(pendingSwitchItem)}
        onClose={() => setPendingSwitchItem(null)}
        onConfirm={handleConfirmSwitchSeller}
        tone="primary"
        title={t('studentStore.switchSellerModalTitle')}
        description={t('studentStore.switchSellerModalDesc', {
          currentStore: pendingSwitchItem?.currentSellerName ?? '',
          nextStore: pendingSwitchItem?.item.sellerOrgName ?? '',
        })}
        confirmLabel={t('studentStore.switchSellerConfirmCta')}
      />
    </div>
  );
}

export default StudentStorePage;
