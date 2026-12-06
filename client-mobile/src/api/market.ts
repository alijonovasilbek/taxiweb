/** Chortoq Market — do'konlar marketplace'i: katalog, savat (bitta do'kondan), bron va kuzatish. */
import { useQuery } from '@tanstack/react-query';
import { create } from 'zustand';

import { API_URL } from '../config';
import { api } from './client';

export const mk = {
  categories: ['market-categories'] as const,
  merchants: (cat: number | null, q: string, lat?: number, lng?: number) => ['market-merchants', cat, q, lat, lng] as const,
  merchant: (id: number) => ['market-merchant', id] as const,
  orders: ['market-orders'] as const,
  order: (id: number) => ['market-order', id] as const,
  search: (q: string) => ['market-search', q] as const,
};

export type Category = { id: number; name: string; icon: string | null; shops: number };
export type Merchant = {
  id: number; name: string; description: string | null; phone: string | null; address: string; lat: number; lng: number;
  logo_url: string | null; cover_url?: string | null; category: string | null; category_icon?: string | null; category_id: number | null; work_from: string; work_to: string;
  pickup: boolean; platform_delivery: boolean; own_delivery: boolean; own_delivery_fee: string | number;
  min_order: string | number; rating: string | number; rating_count: number; orders_done: number; open_now: boolean;
  distance_km?: number; products?: number;
};
export type Product = {
  id: number; section: string | null; name: string; description: string | null; price: string | number;
  old_price: string | number | null; unit: string; image_url: string | null; in_stock: boolean;
};
export type MerchantPage = Omit<Merchant, 'products'> & { products: Product[]; sections: string[] };
export type FoundProduct = Product & { merchant_id: number; merchant_name: string; open_now: boolean; distance_km?: number };

export type MarketStatus = 'pending' | 'changed' | 'confirmed' | 'ready' | 'delivering' | 'completed' | 'cancelled';
export type DeliveryType = 'pickup' | 'platform' | 'own';
export type OrderItem = {
  id: number; product_id: number | null; name: string; unit: string; image_url: string | null;
  price: string | number; qty: string | number; asked_price: string | number; asked_qty: string | number; note: string | null;
};
export type MarketOrder = {
  id: number; status: MarketStatus; status_name: string; delivery_type: DeliveryType; delivery_name: string;
  items_total: string | number; delivery_fee: string | number; total: string | number; address: string | null;
  lat: number | null; lng: number | null; distance_km: string | number | null; phone: string | null; comment: string | null;
  code?: string; merchant_note: string | null; cancel_reason: string | null; cancelled_by: string | null; created_at: string;
  items: OrderItem[]; events: { status: string; actor: string; note: string | null; created_at: string }[];
  merchant: Merchant; courier: null | { id: number; first_name: string; last_name: string | null; phone: string | null;
    rating: string | number | null; vehicle: string | null; plate: string | null; color: string | null; lat: number | null; lng: number | null };
  rating: null | { merchant_stars: number | null; courier_stars: number | null };
};
export type MarketOrderShort = {
  id: number; status: MarketStatus; status_name: string; delivery_type: DeliveryType; total: string | number;
  created_at: string; merchant_id: number; merchant_name: string; logo_url: string | null; items_count: number; rated: boolean;
};

export const ACTIVE_MARKET: MarketStatus[] = ['pending', 'changed', 'confirmed', 'ready', 'delivering'];
export const MARKET_TONE: Record<MarketStatus, 'green' | 'red' | 'orange' | 'brand' | 'neutral'> = {
  pending: 'orange', changed: 'orange', confirmed: 'brand', ready: 'brand', delivering: 'brand', completed: 'green', cancelled: 'red',
};

/** Server rasm yo'li → to'liq manzil (ngrok ogohlantirishisiz) */
export const imageSrc = (url: string | null | undefined) =>
  url ? { uri: url.startsWith('http') ? url : `${API_URL}${url}`, headers: { 'ngrok-skip-browser-warning': '1' } } : undefined;

export const num = (v: string | number | null | undefined) => Number(v ?? 0);
export const qtyText = (v: string | number) => String(Number(v));

export function useCategories() {
  return useQuery({ queryKey: mk.categories, queryFn: () => api<Category[]>('/market/categories'), staleTime: 5 * 60_000 });
}

export function useMerchants(cat: number | null, q: string, here?: { lat: number; lng: number } | null) {
  return useQuery({
    queryKey: mk.merchants(cat, q, here?.lat, here?.lng),
    queryFn: () => api<Merchant[]>('/market/merchants', { query: { category_id: cat, q: q || undefined, lat: here?.lat, lng: here?.lng } }),
  });
}

export function useMerchant(id: number, here?: { lat: number; lng: number } | null) {
  return useQuery({
    queryKey: mk.merchant(id),
    queryFn: () => api<MerchantPage>(`/market/merchants/${id}`, { query: { lat: here?.lat, lng: here?.lng } }),
  });
}

export function useProductSearch(q: string) {
  return useQuery({
    queryKey: mk.search(q),
    queryFn: () => api<FoundProduct[]>('/market/search', { query: { q } }),
    enabled: q.trim().length >= 2,
  });
}

export function useMarketOrders() {
  return useQuery({ queryKey: mk.orders, queryFn: () => api<MarketOrderShort[]>('/market/orders/my') });
}

export function useMarketOrder(id: number) {
  return useQuery({
    queryKey: mk.order(id),
    queryFn: () => api<MarketOrder>(`/market/orders/${id}`),
    refetchInterval: (q) => (q.state.data && ACTIVE_MARKET.includes(q.state.data.status) ? 15_000 : false),
  });
}

// ── Savat: faqat bitta do'kondan (TZ: bir buyurtma — bir do'kon) ─────────────
export type CartLine = { product: Product; qty: number; note?: string };
type CartState = {
  merchant: { id: number; name: string } | null;
  lines: Record<number, CartLine>;
  set: (merchant: { id: number; name: string }, product: Product, qty: number) => void;
  note: (productId: number, note: string) => void;
  clear: () => void;
};

export const useCart = create<CartState>((set) => ({
  merchant: null,
  lines: {},
  set: (merchant, product, qty) => set((s) => {
    const same = s.merchant?.id === merchant.id;
    const lines = same ? { ...s.lines } : {};
    if (qty <= 0) delete lines[product.id];
    else lines[product.id] = { ...(lines[product.id] ?? {}), product, qty };
    return { merchant: Object.keys(lines).length ? merchant : null, lines };
  }),
  note: (productId, note) => set((s) => (s.lines[productId]
    ? { lines: { ...s.lines, [productId]: { ...s.lines[productId], note } } } : s)),
  clear: () => set({ merchant: null, lines: {} }),
}));

export const cartTotal = (lines: Record<number, CartLine>) =>
  Object.values(lines).reduce((a, l) => a + num(l.product.price) * l.qty, 0);
export const cartCount = (lines: Record<number, CartLine>) => Object.values(lines).length;
/** Birlik bo'yicha qadam: kg/litr — 0.5, qolganlari — 1 */
export const step = (unit: string) => (['kg', 'litr', 'metr', 'm²'].includes(unit) ? 0.5 : 1);
