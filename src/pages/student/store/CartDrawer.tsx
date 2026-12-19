// FILE: src/pages/student/store/CartDrawer.tsx
import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  MapPin,
  Minus,
  Package,
  Plus,
  ShoppingBag,
  Tag,
  Trash2,
  Truck,
} from 'lucide-react';
import {
  Button,
  CitySelect,
  Drawer,
  Input,
  Select,
  Switch,
  toast,
} from '@/components/ui';
import {
  callCreateStoreOrder,
  type CreateStoreOrderResult,
  type StoreOfflinePaymentMethod,
} from '@/lib/services/functions-client.service';
import { studentStoreService } from '@/lib/services/student-store.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useCartStore } from '@/lib/stores/cartStore';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  ORDER_DELIVERY_METHODS,
  type OrderDeliveryMethod,
} from '@/lib/types/constants';
import type { CouponDoc } from '@/lib/types/domains/commerce';
import type { FamilyLinkDoc } from '@/lib/types/domains/identity';
import {
  calculateOrderPricing,
  formatOrderCurrency,
  normalizeTurkishText,
} from '@/lib/utils/commerce-calc';

export interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
  defaultCity: string;
  activeFamilyLinks: FamilyLinkDoc[];
  onOrderCreated: (result: CreateStoreOrderResult) => Promise<void> | void;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  open,
  onClose,
  defaultCity,
  activeFamilyLinks,
  onOrderCreated,
}) => {
  const { t } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const cart = useCartStore();

  const [couponInput, setCouponInput] = useState(cart.couponCode ?? '');
  const [appliedCoupon, setAppliedCoupon] = useState<CouponDoc | null>(null);
  const [couponChecking, setCouponChecking] = useState(false);

  const [recipientName, setRecipientName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState(defaultCity);
  const [district, setDistrict] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [notes, setNotes] = useState('');

  const [offlinePaymentMethod, setOfflinePaymentMethod] =
    useState<StoreOfflinePaymentMethod>(
      cart.deliveryMethod === ORDER_DELIVERY_METHODS.STORE_PICKUP
        ? 'pay_at_store'
        : 'pay_on_delivery'
    );
  const [submitting, setSubmitting] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setOfflinePaymentMethod(
      cart.deliveryMethod === ORDER_DELIVERY_METHODS.STORE_PICKUP
        ? 'pay_at_store'
        : 'pay_on_delivery'
    );
  }, [cart.deliveryMethod]);

  useEffect(() => {
    if (!open) return;
    const fullName = [profile?.firstName, profile?.lastName]
      .filter(Boolean)
      .join(' ')
      .trim();
    setRecipientName((prev) => prev || fullName);
    setPhone((prev) => prev || profile?.phone || '');
    setCity((prev) => prev || defaultCity || profile?.city || '');
    setDistrict((prev) => prev || profile?.district || '');
    setCouponInput(cart.couponCode ?? '');
  }, [
    open,
    profile?.firstName,
    profile?.lastName,
    profile?.phone,
    profile?.city,
    profile?.district,
    defaultCity,
    cart.couponCode,
  ]);

  useEffect(() => {
    if (!cart.couponCode) {
      setAppliedCoupon(null);
      return;
    }
    if (
      cart.sellerOrgId &&
      appliedCoupon &&
      appliedCoupon.code !== cart.couponCode
    ) {
      setAppliedCoupon(null);
    }
  }, [cart.couponCode, cart.sellerOrgId, appliedCoupon]);

  const allDigital = useMemo(
    () =>
      cart.items.length > 0 &&
      cart.items.every((item) => item.category === 'digital_product'),
    [cart.items]
  );

  const hasResourceBook = useMemo(
    () => cart.items.some((item) => Boolean(item.resourceId)),
    [cart.items]
  );

  const pricing = useMemo(
    () =>
      calculateOrderPricing({
        items: cart.items.map((item) => ({
          unitPrice: item.unitPrice,
          quantity: item.quantity,
        })),
        coupon: appliedCoupon,
        deliveryMethod: cart.deliveryMethod,
      }),
    [cart.items, appliedCoupon, cart.deliveryMethod]
  );

  const cityDeliveryConflict = useMemo(() => {
    if (
      cart.deliveryMethod !== ORDER_DELIVERY_METHODS.CARGO ||
      cart.sellerShipsNationwide ||
      allDigital
    ) {
      return false;
    }
    const cleanCity = normalizeTurkishText(city);
    const cleanSellerCity = normalizeTurkishText(cart.sellerCity);
    if (!cleanCity || !cleanSellerCity) return false;
    return cleanCity !== cleanSellerCity;
  }, [
    cart.deliveryMethod,
    cart.sellerShipsNationwide,
    cart.sellerCity,
    city,
    allDigital,
  ]);

  const handleApplyCoupon = async () => {
    const clean = couponInput.trim().toUpperCase();
    if (!clean) {
      setAppliedCoupon(null);
      cart.setCouponCode(null);
      return;
    }
    if (!cart.sellerOrgId) return;
    setCouponChecking(true);
    try {
      const coupon = await studentStoreService.validateCouponPreview(
        clean,
        cart.sellerOrgId
      );
      setAppliedCoupon(coupon);
      cart.setCouponCode(coupon?.code ?? clean);
      toast.success(t('studentStore.cart.couponAppliedToast'));
    } catch (err) {
      setAppliedCoupon(null);
      cart.setCouponCode(null);
      toast.error(
        err instanceof Error ? err.message : t('studentStore.cart.couponError')
      );
    } finally {
      setCouponChecking(false);
    }
  };

  const handleClearCoupon = () => {
    setCouponInput('');
    setAppliedCoupon(null);
    cart.setCouponCode(null);
  };

  const handleSubmitOrder = async () => {
    if (cart.items.length === 0 || !cart.sellerOrgId) return;

    if (cart.deliveryMethod === ORDER_DELIVERY_METHODS.CARGO) {
      if (
        recipientName.trim().length < 2 ||
        phone.trim().length < 7 ||
        city.trim().length < 2 ||
        district.trim().length < 2 ||
        addressLine.trim().length < 5
      ) {
        toast.error(t('studentStore.cart.addressRequiredError'));
        return;
      }
      if (cityDeliveryConflict) {
        toast.error(t('studentStore.cart.cityDeliveryConflictError'));
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await callCreateStoreOrder({
        sellerOrgId: cart.sellerOrgId,
        items: cart.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
        })),
        deliveryMethod: cart.deliveryMethod,
        offlinePaymentMethod,
        shippingAddress:
          cart.deliveryMethod === ORDER_DELIVERY_METHODS.CARGO
            ? {
                recipientName: recipientName.trim(),
                phone: phone.trim(),
                city: city.trim(),
                district: district.trim(),
                addressLine: addressLine.trim(),
                postalCode: postalCode.trim() || null,
                notes: notes.trim() || null,
              }
            : null,
        couponCode: cart.couponCode || null,
        beneficiaryStudentId:
          cart.beneficiaryStudentId || firebaseUser?.uid || null,
        autoSyncToStudentBooks: hasResourceBook
          ? cart.autoSyncToStudentBooks
          : false,
      });

      cart.clearCart();
      setAppliedCoupon(null);
      setCouponInput('');
      await onOrderCreated(res);
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('studentStore.cart.submitError')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const deliveryOptions: Array<{
    key: OrderDeliveryMethod;
    label: string;
    disabled: boolean;
    icon: React.ReactNode;
  }> = [
    {
      key: ORDER_DELIVERY_METHODS.CARGO,
      label: t('studentStore.delivery.cargo'),
      disabled: allDigital,
      icon: <Truck className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    {
      key: ORDER_DELIVERY_METHODS.STORE_PICKUP,
      label: t('studentStore.delivery.storePickup'),
      disabled: allDigital,
      icon: <MapPin className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    {
      key: ORDER_DELIVERY_METHODS.DIGITAL,
      label: t('studentStore.delivery.digital'),
      disabled: !allDigital,
      icon: <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />,
    },
  ];

  const selfUid = firebaseUser?.uid ?? profile?.uid ?? '';
  const beneficiaryOptions = [
    {
      value: selfUid,
      label: t('studentStore.cart.beneficiarySelf'),
    },
    ...activeFamilyLinks.map((link) => ({
      value: link.studentUserId,
      label: `${t('studentStore.cart.beneficiaryChildPrefix')} (${link.studentUserId.slice(0, 8)})`,
    })),
  ];

  return (
    <Drawer
      open={open}
      onClose={onClose}
      side="right"
      widthClassName="max-w-lg"
      title={t('studentStore.cart.drawerTitle')}
      description={
        cart.sellerOrgName
          ? `${cart.sellerOrgName}${cart.sellerCity ? ` · ${cart.sellerCity}` : ''}`
          : t('studentStore.cart.emptySubtitle')
      }
      footer={
        cart.items.length > 0 ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-sm">
              <span className="text-[var(--text-secondary)]">
                {t('studentStore.cart.estimatedTotalLabel')}
              </span>
              <span className="font-mono text-base font-bold tabular-nums text-[var(--text-primary)]">
                {formatOrderCurrency(pricing.totalAmount)}
              </span>
            </div>
            <div className="flex items-center justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={submitting}
                onClick={cart.clearCart}
              >
                {t('studentStore.cart.clearCta')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                isSubmitting={submitting}
                disabled={cityDeliveryConflict}
                onClick={() => void handleSubmitOrder()}
              >
                <ShoppingBag className="h-4 w-4 mr-1.5" aria-hidden="true" />
                {t('studentStore.cart.checkoutCta')}
              </Button>
            </div>
          </div>
        ) : undefined
      }
    >
      {cart.items.length === 0 ? (
        <div className="py-12 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--bg-surface-elevated)] text-[var(--text-muted)]">
            <ShoppingBag className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            {t('studentStore.cart.emptyTitle')}
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            {t('studentStore.cart.emptySubtitle')}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Ürün kalemleri */}
          <div className="space-y-2.5">
            {cart.items.map((item) => {
              const showImg =
                Boolean(item.imageUrl) && !failedImages[item.productId];
              return (
                <div
                  key={item.productId}
                  className="flex items-start gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
                >
                  {showImg ? (
                    <img
                      src={item.imageUrl ?? ''}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedImages((prev) => ({
                          ...prev,
                          [item.productId]: true,
                        }))
                      }
                      className="h-14 w-14 shrink-0 rounded-[var(--radius-sm)] object-cover border border-[var(--border-subtle)]"
                    />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--bg-surface-elevated)] text-[var(--text-muted)] border border-[var(--border-subtle)]">
                      <Package className="h-5 w-5" aria-hidden="true" />
                    </div>
                  )}

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-[var(--text-primary)] line-clamp-2">
                        {item.title}
                      </p>
                      <button
                        type="button"
                        onClick={() => cart.removeItem(item.productId)}
                        aria-label={t('common.delete')}
                        className="p-1 text-[var(--text-muted)] hover:text-[var(--status-danger)] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="inline-flex items-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)]">
                        <button
                          type="button"
                          onClick={() =>
                            cart.updateQty(item.productId, item.quantity - 1)
                          }
                          aria-label={t('studentStore.cart.decreaseQty')}
                          className="px-2 py-1 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                        >
                          <Minus className="h-3 w-3" aria-hidden="true" />
                        </button>
                        <span className="px-2.5 text-xs font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={item.quantity >= Math.min(50, item.maxStock)}
                          onClick={() =>
                            cart.updateQty(item.productId, item.quantity + 1)
                          }
                          aria-label={t('studentStore.cart.increaseQty')}
                          className="px-2 py-1 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-40 cursor-pointer"
                        >
                          <Plus className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>

                      <span className="font-mono text-xs font-bold tabular-nums text-[var(--text-primary)]">
                        {formatOrderCurrency(item.unitPrice * item.quantity)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Kupon kodu */}
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-2">
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Input
                  label={t('studentStore.cart.couponLabel')}
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  placeholder="ORNEK20"
                  leftAddon={<Tag className="h-3.5 w-3.5" aria-hidden="true" />}
                />
              </div>
              {appliedCoupon ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleClearCoupon}
                >
                  {t('common.delete')}
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  isSubmitting={couponChecking}
                  onClick={() => void handleApplyCoupon()}
                >
                  {t('studentStore.cart.applyCouponCta')}
                </Button>
              )}
            </div>
            {appliedCoupon && (
              <p className="flex items-center gap-1.5 text-xs text-[var(--status-success)]">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {appliedCoupon.code} — {appliedCoupon.name}
                </span>
              </p>
            )}
          </div>

          {/* Teslimat yöntemi */}
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              {t('studentStore.cart.deliveryMethodLabel')}
            </p>
            <div className="grid grid-cols-3 gap-2">
              {deliveryOptions.map((opt) => {
                const active = cart.deliveryMethod === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    disabled={opt.disabled}
                    onClick={() => cart.setDeliveryMethod(opt.key)}
                    className={`flex flex-col items-center justify-center gap-1 rounded-[var(--radius-md)] border px-2 py-2.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      active
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                    }`}
                  >
                    {opt.icon}
                    <span className="text-center leading-tight">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Kargo adresi formu */}
          {cart.deliveryMethod === ORDER_DELIVERY_METHODS.CARGO && (
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-3">
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                {t('studentStore.cart.shippingAddressTitle')}
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <Input
                  label={t('studentStore.cart.recipientName')}
                  required
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                />
                <Input
                  label={t('studentStore.cart.phone')}
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
                <CitySelect
                  label={t('studentStore.cart.city')}
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                />
                <Input
                  label={t('studentStore.cart.district')}
                  required
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                />
              </div>
              <Input
                label={t('studentStore.cart.addressLine')}
                required
                value={addressLine}
                onChange={(e) => setAddressLine(e.target.value)}
              />
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <Input
                  label={t('studentStore.cart.postalCode')}
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                />
                <Input
                  label={t('studentStore.cart.addressNotes')}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>

              {cityDeliveryConflict && (
                <div className="flex items-start gap-2 rounded-[var(--radius-sm)] bg-[var(--status-danger-soft)] p-2.5 text-xs text-[var(--status-danger)]">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    {t('studentStore.cart.cityConflictNotice', {
                      city: cart.sellerCity || '',
                    })}
                  </span>
                </div>
              )}
            </div>
          )}

          {cart.deliveryMethod === ORDER_DELIVERY_METHODS.STORE_PICKUP && (
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3 text-xs text-[var(--text-secondary)]">
              {t('studentStore.cart.pickupInfoNote', {
                store: cart.sellerOrgName || '',
                city: cart.sellerCity || '',
              })}
            </div>
          )}

          {/* Ödeme yöntemi — Dijital Vitrin (Kapıda / Mağazada Doğrudan Ödeme) */}
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              {t('studentStore.cart.offlinePaymentTitle')}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setOfflinePaymentMethod('pay_on_delivery')}
                className={`rounded-[var(--radius-sm)] border px-2.5 py-2 text-xs font-medium text-left transition-colors cursor-pointer ${
                  offlinePaymentMethod === 'pay_on_delivery'
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]'
                }`}
              >
                {t('studentStore.cart.payOnDeliveryOption')}
              </button>
              <button
                type="button"
                onClick={() => setOfflinePaymentMethod('pay_at_store')}
                className={`rounded-[var(--radius-sm)] border px-2.5 py-2 text-xs font-medium text-left transition-colors cursor-pointer ${
                  offlinePaymentMethod === 'pay_at_store'
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]'
                }`}
              >
                {t('studentStore.cart.payAtStoreOption')}
              </button>
            </div>
            <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
              {t('studentStore.cart.showcaseNoOnlinePaymentNote')}
            </p>
          </div>

          {/* Kitaplığım senkronizasyonu & Veli alıcı seçimi */}
          {(hasResourceBook || activeFamilyLinks.length > 0) && (
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-3">
              {hasResourceBook && (
                <Switch
                  checked={cart.autoSyncToStudentBooks}
                  onChange={(val) => cart.setAutoSyncToStudentBooks(val)}
                  label={t('studentStore.cart.autoSyncLabel')}
                  description={t('studentStore.cart.autoSyncDesc')}
                />
              )}

              {activeFamilyLinks.length > 0 && (
                <Select
                  label={t('studentStore.cart.beneficiaryLabel')}
                  value={cart.beneficiaryStudentId ?? selfUid}
                  onChange={(e) =>
                    cart.setBeneficiaryStudentId(e.target.value || null)
                  }
                  options={beneficiaryOptions}
                />
              )}
            </div>
          )}

          {/* Fiyat Özeti (Önizleme) */}
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3 space-y-1.5 text-xs">
            <div className="flex justify-between text-[var(--text-secondary)]">
              <span>{t('studentStore.cart.subtotalLabel')}</span>
              <span className="font-mono tabular-nums">
                {formatOrderCurrency(pricing.subtotalAmount)}
              </span>
            </div>
            {pricing.discountAmount > 0 && (
              <div className="flex justify-between text-[var(--status-success)]">
                <span>{t('studentStore.cart.discountLabel')}</span>
                <span className="font-mono tabular-nums">
                  -{formatOrderCurrency(pricing.discountAmount)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-[var(--text-secondary)]">
              <span>{t('studentStore.cart.shippingLabel')}</span>
              <span className="font-mono tabular-nums">
                {pricing.shippingAmount > 0
                  ? formatOrderCurrency(pricing.shippingAmount)
                  : t('studentStore.cart.freeShippingLabel')}
              </span>
            </div>
            {pricing.freeShippingRemaining > 0 && (
              <p className="text-[11px] text-[var(--accent-primary)]">
                {t('studentStore.cart.freeShippingRemainingHint', {
                  amount: formatOrderCurrency(pricing.freeShippingRemaining),
                })}
              </p>
            )}
            <div className="border-t border-[var(--border-subtle)] pt-1.5 flex justify-between font-semibold text-[var(--text-primary)]">
              <span>{t('studentStore.cart.estimatedTotalLabel')}</span>
              <span className="font-mono tabular-nums">
                {formatOrderCurrency(pricing.totalAmount)}
              </span>
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              {t('studentStore.cart.serverPricingNote')}
            </p>
          </div>
        </div>
      )}
    </Drawer>
  );
};
