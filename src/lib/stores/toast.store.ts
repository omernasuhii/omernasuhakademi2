// FILE: src/lib/stores/toast.store.ts
import { useSyncExternalStore } from 'react';

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  tone: ToastTone;
  title?: string;
  message: string;
  durationMs: number;
  createdAt: number;
}

export interface ToastOptions {
  title?: string;
  durationMs?: number;
}

export interface ToastStoreState {
  items: ToastItem[];
}

const MAX_CONCURRENT_TOASTS = 4;
const DEFAULT_TOAST_DURATION_MS = 4_500;

let currentToastState: ToastStoreState = {
  items: [],
};

type ToastListener = (state: ToastStoreState) => void;
const listeners = new Set<ToastListener>();
const activeTimers = new Map<string, ReturnType<typeof setTimeout>>();
let toastCounter = 0;

function emitToastState(): void {
  for (const listener of listeners) {
    listener(currentToastState);
  }
}

function clearTimer(id: string): void {
  const timer = activeTimers.get(id);
  if (timer !== undefined) {
    clearTimeout(timer);
    activeTimers.delete(id);
  }
}

export function dismissToast(id: string): void {
  clearTimer(id);
  const nextItems = currentToastState.items.filter((item) => item.id !== id);
  if (nextItems.length === currentToastState.items.length) {
    return;
  }
  currentToastState = { items: nextItems };
  emitToastState();
}

export function clearAllToasts(): void {
  for (const timer of activeTimers.values()) {
    clearTimeout(timer);
  }
  activeTimers.clear();
  if (currentToastState.items.length === 0) {
    return;
  }
  currentToastState = { items: [] };
  emitToastState();
}

function pushToast(
  tone: ToastTone,
  message: string,
  options?: ToastOptions
): string {
  toastCounter += 1;
  const id = `toast_${Date.now()}_${toastCounter}`;
  const durationMs = options?.durationMs ?? DEFAULT_TOAST_DURATION_MS;

  const newToast: ToastItem = {
    id,
    tone,
    title: options?.title,
    message,
    durationMs,
    createdAt: Date.now(),
  };

  let existing = [...currentToastState.items];
  while (existing.length >= MAX_CONCURRENT_TOASTS) {
    const oldest = existing.shift();
    if (oldest) {
      clearTimer(oldest.id);
    }
  }

  currentToastState = {
    items: [...existing, newToast],
  };
  emitToastState();

  if (durationMs > 0) {
    const timer = setTimeout(() => {
      dismissToast(id);
    }, durationMs);
    activeTimers.set(id, timer);
  }

  return id;
}

export const toast = {
  getState(): ToastStoreState {
    return currentToastState;
  },

  subscribe(listener: ToastListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  success(message: string, options?: ToastOptions): string {
    return pushToast('success', message, options);
  },

  error(message: string, options?: ToastOptions): string {
    return pushToast('error', message, options);
  },

  warning(message: string, options?: ToastOptions): string {
    return pushToast('warning', message, options);
  },

  info(message: string, options?: ToastOptions): string {
    return pushToast('info', message, options);
  },

  dismiss: dismissToast,
  clearAll: clearAllToasts,
};

export const toastStore = toast;

export function useToastStore(): ToastStoreState & {
  dismiss: typeof dismissToast;
  clearAll: typeof clearAllToasts;
} {
  const state = useSyncExternalStore(
    toast.subscribe,
    toast.getState,
    toast.getState
  );
  return {
    ...state,
    dismiss: dismissToast,
    clearAll: clearAllToasts,
  };
}
