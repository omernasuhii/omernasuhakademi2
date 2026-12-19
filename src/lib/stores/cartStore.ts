// FILE: src/lib/stores/cartStore.ts
import { useSyncExternalStore } from 'react';
import {
  ORDER_DELIVERY_METHODS,
  type OrderDeliveryMethod,
  type StoreProductCategory,
} from '@/lib/types/constants';
import { authStore } from './auth.store';

const STORAGE_KEY = 'focuson_student_store_cart_v1';

export interface CartItem {
  productId: string;
  sellerOrgId: string;
  sellerOrgName: string;
  sellerCity: string;
  shipsNationwide: boolean;
  resourceId: string | null;
  title: string;
  category: StoreProductCategory;
  sku: string | null;
  unitPrice: number;
  imageUrl: string | null;
  maxStock: number;
  quantity: number;
}

export interface CartStoreState {
  ownerUid: string | null;
  sellerOrgId: string | null;
  sellerOrgName: string | null;
  sellerCity: string | null;
  sellerShipsNationwide: boolean;
  items: CartItem[];
  beneficiaryStudentId: string | null;
  autoSyncToStudentBooks: boolean;
  deliveryMethod: OrderDeliveryMethod;
  couponCode: string | null;
}

export type AddCartItemResult =
  | { ok: true }
  | {
      ok: false;
      reason: 'seller_mismatch' | 'out_of_stock' | 'max_qty';
      currentSellerName?: string | null;
    };

type Listener = () => void;

const EMPTY_STATE: CartStoreState = {
  ownerUid: null,
  sellerOrgId: null,
  sellerOrgName: null,
  sellerCity: null,
  sellerShipsNationwide: false,
  items: [],
  beneficiaryStudentId: null,
  autoSyncToStudentBooks: true,
  deliveryMethod: ORDER_DELIVERY_METHODS.CARGO,
  couponCode: null,
};

function readPersistedCart(): CartStoreState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...EMPTY_STATE };
    const parsed = JSON.parse(raw) as Partial<CartStoreState> | null;
    if (!parsed || typeof parsed !== 'object') return { ...EMPTY_STATE };
    const items = Array.isArray(parsed.items)
      ? parsed.items.filter(
          (it): it is CartItem =>
            Boolean(it) &&
            typeof it.productId === 'string' &&
            typeof it.sellerOrgId === 'string' &&
            typeof it.quantity === 'number' &&
            it.quantity > 0
        )
      : [];
    const deliveryMethod =
      parsed.deliveryMethod === ORDER_DELIVERY_METHODS.STORE_PICKUP ||
      parsed.deliveryMethod === ORDER_DELIVERY_METHODS.DIGITAL ||
      parsed.deliveryMethod === ORDER_DELIVERY_METHODS.CARGO
        ? parsed.deliveryMethod
        : ORDER_DELIVERY_METHODS.CARGO;

    return {
      ownerUid: typeof parsed.ownerUid === 'string' ? parsed.ownerUid : null,
      sellerOrgId:
        items.length > 0 && typeof parsed.sellerOrgId === 'string'
          ? parsed.sellerOrgId
          : null,
      sellerOrgName:
        items.length > 0 && typeof parsed.sellerOrgName === 'string'
          ? parsed.sellerOrgName
          : null,
      sellerCity:
        items.length > 0 && typeof parsed.sellerCity === 'string'
          ? parsed.sellerCity
          : null,
      sellerShipsNationwide:
        items.length > 0 ? Boolean(parsed.sellerShipsNationwide) : false,
      items,
      beneficiaryStudentId:
        typeof parsed.beneficiaryStudentId === 'string'
          ? parsed.beneficiaryStudentId
          : null,
      autoSyncToStudentBooks:
        typeof parsed.autoSyncToStudentBooks === 'boolean'
          ? parsed.autoSyncToStudentBooks
          : true,
      deliveryMethod,
      couponCode:
        typeof parsed.couponCode === 'string' && parsed.couponCode.trim()
          ? parsed.couponCode.trim().toUpperCase()
          : null,
    };
  } catch {
    return { ...EMPTY_STATE };
  }
}

function persistCart(state: CartStoreState): void {
  try {
    if (state.items.length === 0 && !state.couponCode) {
      window.localStorage.removeItem(STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // localStorage erişim hatası sessizce yoksayılır
  }
}

class CartStore {
  private state: CartStoreState = readPersistedCart();
  private listeners = new Set<Listener>();
  private authSubscribed = false;

  constructor() {
    this.ensureAuthSubscription();
  }

  private ensureAuthSubscription(): void {
    if (this.authSubscribed) return;
    this.authSubscribed = true;
    authStore.subscribe(() => {
      const uid = authStore.getState().firebaseUser?.uid ?? null;
      if (!uid && this.state.items.length > 0) {
        this.clearCart();
      } else if (
        uid &&
        this.state.ownerUid &&
        this.state.ownerUid !== uid
      ) {
        this.clearCart();
      }
    });
  }

  getState = (): CartStoreState => this.state;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private commit(next: CartStoreState): void {
    const cleanItems = next.items.filter((i) => i.quantity > 0);
    const hasItems = cleanItems.length > 0;
    const allDigital =
      hasItems && cleanItems.every((i) => i.category === 'digital_product');

    const normalized: CartStoreState = {
      ...next,
      ownerUid:
        next.ownerUid ?? authStore.getState().firebaseUser?.uid ?? null,
      sellerOrgId: hasItems ? next.sellerOrgId : null,
      sellerOrgName: hasItems ? next.sellerOrgName : null,
      sellerCity: hasItems ? next.sellerCity : null,
      sellerShipsNationwide: hasItems ? next.sellerShipsNationwide : false,
      items: cleanItems,
      deliveryMethod: allDigital
        ? ORDER_DELIVERY_METHODS.DIGITAL
        : next.deliveryMethod === ORDER_DELIVERY_METHODS.DIGITAL && !allDigital
          ? ORDER_DELIVERY_METHODS.CARGO
          : next.deliveryMethod,
    };

    this.state = normalized;
    persistCart(normalized);
    this.listeners.forEach((listener) => listener());
  }

  addItem(
    item: Omit<CartItem, 'quantity'>,
    quantity = 1
  ): AddCartItemResult {
    const safeQty = Math.max(1, Math.round(quantity));
    if (item.maxStock <= 0) {
      return { ok: false, reason: 'out_of_stock' };
    }

    if (
      this.state.sellerOrgId &&
      this.state.sellerOrgId !== item.sellerOrgId &&
      this.state.items.length > 0
    ) {
      return {
        ok: false,
        reason: 'seller_mismatch',
        currentSellerName: this.state.sellerOrgName,
      };
    }

    const existing = this.state.items.find(
      (i) => i.productId === item.productId
    );
    const currentQty = existing?.quantity ?? 0;
    const cap = Math.min(50, item.maxStock);
    if (currentQty + safeQty > cap) {
      return { ok: false, reason: 'max_qty' };
    }

    const nextItems = existing
      ? this.state.items.map((i) =>
          i.productId === item.productId
            ? {
                ...i,
                unitPrice: item.unitPrice,
                maxStock: item.maxStock,
                quantity: i.quantity + safeQty,
              }
            : i
        )
      : [...this.state.items, { ...item, quantity: safeQty }];

    this.commit({
      ...this.state,
      sellerOrgId: item.sellerOrgId,
      sellerOrgName: item.sellerOrgName,
      sellerCity: item.sellerCity,
      sellerShipsNationwide: item.shipsNationwide,
      items: nextItems,
    });
    return { ok: true };
  }

  replaceCartWithItem(item: Omit<CartItem, 'quantity'>, quantity = 1): void {
    const safeQty = Math.max(1, Math.min(50, item.maxStock, Math.round(quantity)));
    if (safeQty <= 0) return;
    this.commit({
      ...EMPTY_STATE,
      ownerUid: authStore.getState().firebaseUser?.uid ?? null,
      sellerOrgId: item.sellerOrgId,
      sellerOrgName: item.sellerOrgName,
      sellerCity: item.sellerCity,
      sellerShipsNationwide: item.shipsNationwide,
      items: [{ ...item, quantity: safeQty }],
      beneficiaryStudentId: this.state.beneficiaryStudentId,
      autoSyncToStudentBooks: this.state.autoSyncToStudentBooks,
    });
  }

  updateQty(productId: string, quantity: number): void {
    const rounded = Math.round(quantity);
    if (rounded <= 0) {
      this.removeItem(productId);
      return;
    }
    const nextItems = this.state.items.map((i) => {
      if (i.productId !== productId) return i;
      const cap = Math.min(50, Math.max(1, i.maxStock));
      return { ...i, quantity: Math.min(cap, rounded) };
    });
    this.commit({ ...this.state, items: nextItems });
  }

  removeItem(productId: string): void {
    const nextItems = this.state.items.filter((i) => i.productId !== productId);
    this.commit({ ...this.state, items: nextItems });
  }

  setDeliveryMethod(deliveryMethod: OrderDeliveryMethod): void {
    this.commit({ ...this.state, deliveryMethod });
  }

  setAutoSyncToStudentBooks(enabled: boolean): void {
    this.commit({ ...this.state, autoSyncToStudentBooks: enabled });
  }

  setBeneficiaryStudentId(studentId: string | null): void {
    this.commit({ ...this.state, beneficiaryStudentId: studentId });
  }

  setCouponCode(code: string | null): void {
    const clean = code?.trim().toUpperCase() || null;
    this.commit({ ...this.state, couponCode: clean });
  }

  clearCart(): void {
    this.state = {
      ...EMPTY_STATE,
      ownerUid: authStore.getState().firebaseUser?.uid ?? null,
    };
    persistCart(this.state);
    this.listeners.forEach((listener) => listener());
  }
}

export const cartStore = new CartStore();

export function useCartStore() {
  const snapshot = useSyncExternalStore(
    cartStore.subscribe,
    cartStore.getState,
    cartStore.getState
  );

  const itemCount = snapshot.items.reduce((sum, i) => sum + i.quantity, 0);

  return {
    ...snapshot,
    itemCount,
    addItem: (item: Omit<CartItem, 'quantity'>, qty?: number) =>
      cartStore.addItem(item, qty),
    replaceCartWithItem: (item: Omit<CartItem, 'quantity'>, qty?: number) =>
      cartStore.replaceCartWithItem(item, qty),
    updateQty: (productId: string, qty: number) =>
      cartStore.updateQty(productId, qty),
    removeItem: (productId: string) => cartStore.removeItem(productId),
    setDeliveryMethod: (method: OrderDeliveryMethod) =>
      cartStore.setDeliveryMethod(method),
    setAutoSyncToStudentBooks: (enabled: boolean) =>
      cartStore.setAutoSyncToStudentBooks(enabled),
    setBeneficiaryStudentId: (studentId: string | null) =>
      cartStore.setBeneficiaryStudentId(studentId),
    setCouponCode: (code: string | null) => cartStore.setCouponCode(code),
    clearCart: () => cartStore.clearCart(),
  };
}
