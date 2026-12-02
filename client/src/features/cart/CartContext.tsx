import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { TrackingMode } from '../../contracts/types';

export const CART_STORAGE_KEY = 'axist_cart_v1';

export interface CartItem {
  productId: string;
  productName: string;
  sku: string;
  color: string;
  colorHex?: string;
  storageGb?: number;
  price: string; // integer VND string
  originalPrice?: string;
  image: string;
  warrantyMonths: number;
  trackingMode: TrackingMode;
  quantity: number;
  maxStock?: number;
}

export interface CartContextValue {
  items: CartItem[];
  addItem: (item: Omit<CartItem, 'quantity'>, quantity?: number) => void;
  removeItem: (sku: string) => void;
  updateQuantity: (sku: string, quantity: number) => void;
  clearCart: () => void;
  itemCount: number;
  subtotal: string;
}

const CartContext = createContext<CartContextValue | null>(null);

function readStoredCart(): CartItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (it): it is CartItem =>
        Boolean(it) &&
        typeof it.sku === 'string' &&
        typeof it.productId === 'string' &&
        typeof it.price === 'string' &&
        typeof it.quantity === 'number' &&
        it.quantity > 0,
    );
  } catch {
    return [];
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>(() => readStoredCart());

  useEffect(() => {
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Ignore quota errors in private browsing
    }
  }, [items]);

  const addItem = useCallback((item: Omit<CartItem, 'quantity'>, quantity = 1) => {
    const safeAdd = Math.max(1, Math.floor(quantity));
    setItems((prev) => {
      const existing = prev.find((it) => it.sku === item.sku);
      if (existing) {
        const cap = item.maxStock ?? existing.maxStock ?? 10;
        const nextQty = Math.min(cap, existing.quantity + safeAdd);
        return prev.map((it) =>
          it.sku === item.sku ? { ...it, ...item, quantity: nextQty } : it,
        );
      }
      const cap = item.maxStock ?? 10;
      return [...prev, { ...item, quantity: Math.min(cap, safeAdd) }];
    });
  }, []);

  const removeItem = useCallback((sku: string) => {
    setItems((prev) => prev.filter((it) => it.sku !== sku));
  }, []);

  const updateQuantity = useCallback((sku: string, quantity: number) => {
    const next = Math.floor(quantity);
    if (next <= 0) {
      setItems((prev) => prev.filter((it) => it.sku !== sku));
      return;
    }
    setItems((prev) =>
      prev.map((it) => {
        if (it.sku !== sku) return it;
        const cap = it.maxStock ?? 10;
        return { ...it, quantity: Math.min(cap, next) };
      }),
    );
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
  }, []);

  const { itemCount, subtotal } = useMemo(() => {
    let count = 0;
    let total = 0n;
    for (const item of items) {
      count += item.quantity;
      const cleanDigits = item.price.replace(/[^\d]/g, '') || '0';
      total += BigInt(cleanDigits) * BigInt(item.quantity);
    }
    return { itemCount: count, subtotal: total.toString() };
  }, [items]);

  const value = useMemo<CartContextValue>(
    () => ({
      items,
      addItem,
      removeItem,
      updateQuantity,
      clearCart,
      itemCount,
      subtotal,
    }),
    [items, addItem, removeItem, updateQuantity, clearCart, itemCount, subtotal],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return ctx;
}
