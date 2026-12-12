/** Chortoq Market — do'konlar marketplace'i: katalog, savat (bitta do'kondan), bron va kuzatish. */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { usePathname } from 'expo-router';
import { create } from 'zustand';

import { API_URL } from '../config';
import { getItem, setItem } from '../lib/storage';
import { api } from './client';

/** Bo'limlar: Market (do'konlar) va Dorixonalar — bitta tizim, kategoriya bo'limi bo'yicha ajratiladi */
export type Section = 'market' | 'pharmacy' | 'resort' | 'auto';
export const SECTIONS = {
  market: {
    base: '/market', title: 'Market', sub: "Yaqin do'konlardan bron qiling", shops: "Do'konlar", shop: "Do'kon",
    icon: 'shop', marker: 'shop', item: 'package', search: "Mahsulot yoki do'kon qidirish", mapTitle: "Do'konlar xaritasi",
    empty: "Yaqin atrofda do'kon yo'q", emptyText: "Do'konlar ulanishi bilan shu yerda paydo bo'ladi",
    ordersEmpty: "Do'kondan mahsulot tanlab bron qiling", pickHint: "Do'kondan mahsulot tanlang",
  },
  pharmacy: {
    base: '/pharmacy', title: 'Dorixonalar', sub: 'Yaqin dorixonalardan dori bron qiling', shops: 'Dorixonalar', shop: 'Dorixona',
    icon: 'medkit', marker: 'pharmacy', item: 'medkit', search: 'Dori yoki dorixona qidirish', mapTitle: 'Dorixonalar xaritasi',
    empty: "Yaqin atrofda dorixona yo'q", emptyText: "Dorixonalar ulanishi bilan shu yerda paydo bo'ladi",
    ordersEmpty: 'Dorixonadan dori tanlab bron qiling', pickHint: 'Dorixonadan dori tanlang',
  },
  resort: {
    base: '/resort', title: 'Sanatoriyalar', sub: "Sanatoriya va dam olish maskanlarida xona bron qiling", shops: 'Sanatoriyalar', shop: 'Sanatoriya',
    icon: 'leaf', marker: 'resort', item: 'bed', search: 'Sanatoriya yoki dam olish maskani', mapTitle: 'Sanatoriyalar xaritasi',
    empty: "Hozircha sanatoriya yo'q", emptyText: "Sanatoriyalar ulanishi bilan shu yerda paydo bo'ladi",
    ordersEmpty: 'Sanatoriyadan xona tanlab bron qiling', pickHint: 'Xona turini tanlang',
  },
  auto: {
    base: '/auto', title: 'Xizmatlar', sub: "Avtoservis, sartarosh, go'zallik saloni, klinika — qulay soatga navbatsiz yoziling",
    shops: 'Servislar', shop: 'Servis',
    icon: 'services', marker: 'auto', item: 'services', search: "Soch olish, moyka, stomatolog…", mapTitle: 'Servislar xaritasi',
    empty: "Yaqin atrofda servis yo'q", emptyText: "Servislar ulanishi bilan shu yerda paydo bo'ladi",
    ordersEmpty: 'Servis tanlab, qulay vaqtga yoziling', pickHint: 'Xizmatni tanlang',
  },
} as const;

/** Joriy bo'lim — yo'ldan (/pharmacy/... → dorixonalar) */
export function useSection(): Section {
  const path = usePathname();
  return path.startsWith('/pharmacy') ? 'pharmacy' : path.startsWith('/resort') ? 'resort' : path.startsWith('/auto') ? 'auto' : 'market';
}

export const mk = {
  categories: (section: Section) => ['market-categories', section] as const,
  merchants: (section: Section, cat: number | null, q: string, lat?: number, lng?: number, filter?: ShopFilter) =>
    ['market-merchants', section, cat, q, lat, lng, filter ?? null] as const,
  banners: (section: Section) => ['market-banners', section] as const,
  deals: (section: Section) => ['market-deals', section] as const,
  reviews: (id: number) => ['market-reviews', id] as const,
  merchant: (id: number) => ['market-merchant', id] as const,
  orders: ['market-orders'] as const,
  order: (id: number) => ['market-order', id] as const,
  search: (q: string, section: Section) => ['market-search', section, q] as const,
};

export type Category = { id: number; name: string; icon: string | null; shops: number };
export type Merchant = {
  id: number; name: string; description: string | null; phone: string | null; address: string; lat: number; lng: number;
  logo_url: string | null; cover_url?: string | null; category: string | null; category_icon?: string | null; category_id: number | null; vehicle?: boolean; work_from: string; work_to: string;
  pickup: boolean; platform_delivery: boolean; own_delivery: boolean; own_delivery_fee: string | number;
  min_order: string | number; rating: string | number; rating_count: number; orders_done: number; open_now: boolean;
  distance_km?: number; products?: number; section?: Section; is_fav?: boolean; always_open?: boolean;
  work_days?: number[]; break_from?: string | null; break_to?: string | null; license_no?: string | null;
  /** sanatoriya */ amenities?: string[] | null; check_in_time?: string | null; check_out_time?: string | null;
  has_plan?: boolean; min_price?: string | number | null;
  /** avtoservis: hozir bo'sh bokslar */ free_posts?: number | null;
};
/** Ro'yxat filtri: hozir ochiq · 24/7 · sevimlilar · hozir bo'sh (avtoservis) */
export type ShopFilter = 'open' | 'always' | 'fav' | 'free' | null;
export type Banner = { id: number; title: string; subtitle: string | null; image_url: string | null; merchant_id: number | null };
export type Review = { stars: number; comment: string | null; first_name: string | null; created_at: string };
export type Product = {
  id: number; section: string | null; name: string; description: string | null; price: string | number;
  old_price: string | number | null; unit: string; image_url: string | null; in_stock: boolean;
  images?: string[]; rx_required?: boolean; stock_qty?: string | number | null;
};
export type MerchantPage = Omit<Merchant, 'products'> & { products: Product[]; sections: string[] };
export type FoundProduct = Product & { merchant_id: number; merchant_name: string; open_now: boolean; distance_km?: number; cheapest?: boolean };
export type Deal = Product & { merchant_id: number; merchant_name: string; distance_km?: number };

export type MarketStatus = 'pending' | 'changed' | 'confirmed' | 'ready' | 'delivering' | 'completed' | 'cancelled';
export type DeliveryType = 'pickup' | 'platform' | 'own';
export type OrderItem = {
  id: number; product_id: number | null; name: string; unit: string; image_url: string | null;
  price: string | number; qty: string | number; asked_price: string | number; asked_qty: string | number; note: string | null;
  substitute?: string | null;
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
  has_prescription?: boolean; prescription_url?: string | null;
};
export type MarketOrderShort = {
  id: number; status: MarketStatus; status_name: string; delivery_type: DeliveryType; total: string | number;
  created_at: string; merchant_id: number; merchant_name: string; logo_url: string | null; items_count: number; rated: boolean;
  section?: Section;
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

export function useCategories(section: Section) {
  return useQuery({
    queryKey: mk.categories(section), staleTime: 5 * 60_000,
    queryFn: () => api<Category[]>('/market/categories', { query: { section } }),
  });
}

export function useMerchants(section: Section, cat: number | null, q: string, here?: { lat: number; lng: number } | null,
  filter: ShopFilter = null) {
  return useQuery({
    queryKey: mk.merchants(section, cat, q, here?.lat, here?.lng, filter),
    queryFn: () => api<Merchant[]>('/market/merchants', {
      query: {
        section, category_id: cat, q: q || undefined, lat: here?.lat, lng: here?.lng,
        open_now: filter === 'open' || undefined, always_open: filter === 'always' || undefined, favorites: filter === 'fav' || undefined,
        free_now: filter === 'free' || undefined,
      },
    }),
  });
}

export function useBanners(section: Section) {
  return useQuery({ queryKey: mk.banners(section), queryFn: () => api<Banner[]>('/market/banners', { query: { section } }), staleTime: 10 * 60_000 });
}

export function useDeals(section: Section, here?: { lat: number; lng: number } | null) {
  return useQuery({
    queryKey: [...mk.deals(section), here?.lat, here?.lng],
    queryFn: () => api<Deal[]>('/market/deals', { query: { section, lat: here?.lat, lng: here?.lng } }),
  });
}

export function useReviews(id: number) {
  return useQuery({ queryKey: mk.reviews(id), queryFn: () => api<Review[]>(`/market/merchants/${id}/reviews`), enabled: id > 0 });
}

export const setFavorite = (id: number, on: boolean) =>
  api<{ is_fav: boolean }>(`/market/merchants/${id}/favorite`, { method: on ? 'POST' : 'DELETE' });

const DAY = ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'];
const hm = (v?: string | null) => String(v ?? '').slice(0, 5);
/** "Du–Ju · 09:00–21:00 · tanaffus 13:00–14:00" yoki "Kecha-kunduz" */
export function scheduleText(m: Pick<Merchant, 'work_from' | 'work_to' | 'work_days' | 'break_from' | 'break_to' | 'always_open'>) {
  if (m.always_open) return 'Kecha-kunduz, har kuni';
  const days = m.work_days ?? [1, 2, 3, 4, 5, 6, 7];
  const contiguous = days.every((d, i) => i === 0 || d === days[i - 1] + 1);
  const dayText = days.length === 7 ? 'Har kuni' : contiguous && days.length > 2
    ? `${DAY[days[0] - 1]}–${DAY[days[days.length - 1] - 1]}` : days.map((d) => DAY[d - 1]).join(', ');
  return `${dayText} · ${hm(m.work_from)}–${hm(m.work_to)}${m.break_from ? ` · tanaffus ${hm(m.break_from)}–${hm(m.break_to)}` : ''}`;
}

/** Bugun ish kunimi (Toshkent vaqti) */
export function worksToday(m: Pick<Merchant, 'work_days'>) {
  const d = new Date(Date.now() + 5 * 3600_000).getUTCDay();
  return (m.work_days ?? [1, 2, 3, 4, 5, 6, 7]).includes(d === 0 ? 7 : d);
}

/** Hozir tushlik tanaffusimi (Toshkent vaqti) */
const onBreak = (m: Pick<Merchant, 'break_from' | 'break_to'>) => {
  const now = new Date(Date.now() + 5 * 3600_000).toISOString().slice(11, 16);
  return !!m.break_from && now >= hm(m.break_from) && now < hm(m.break_to);
};
/** "Ochiq · 21:00 gacha" / "Tanaffus · 14:00 gacha" / "Yopiq · 09:00 da ochiladi" */
export const openText = (m: Merchant | MerchantPage) =>
  (m.open_now ? (m.always_open ? 'Ochiq · 24/7' : `Ochiq · ${hm(m.work_to)} gacha`)
    : !worksToday(m) ? 'Bugun dam olish' : onBreak(m) ? `Tanaffus · ${hm(m.break_to)} gacha` : `Yopiq · ${hm(m.work_from)} da ochiladi`);

/** Qoldiq kuzatilsa — eng ko'p bron qilish mumkin bo'lgan son */
export const maxQty = (p: Product) => (p.stock_qty == null ? Infinity : Number(p.stock_qty));

export function useMerchant(id: number, here?: { lat: number; lng: number } | null) {
  return useQuery({
    queryKey: [...mk.merchant(id), here?.lat ?? null, here?.lng ?? null],
    enabled: id > 0,
    placeholderData: keepPreviousData, // joylashuv kelganda sahifa qayta "yuklanmoqda"ga o'tmaydi
    queryFn: () => api<MerchantPage>(`/market/merchants/${id}`, { query: { lat: here?.lat, lng: here?.lng } }),
  });
}

export function useProductSearch(q: string, section: Section, here?: { lat: number; lng: number } | null) {
  return useQuery({
    queryKey: [...mk.search(q, section), here?.lat, here?.lng],
    queryFn: () => api<FoundProduct[]>('/market/search', { query: { q, section, lat: here?.lat, lng: here?.lng } }),
    enabled: q.trim().length >= 2,
  });
}

export function useMarketOrders() {
  return useQuery({ queryKey: mk.orders, queryFn: () => api<MarketOrderShort[]>('/market/orders/my') });
}

/** Faqat shu bo'lim bronlari (eski server javobida section bo'lmasa — market) */
export const ofSection = <T extends { section?: Section }>(rows: T[] | undefined, section: Section) =>
  (rows ?? []).filter((o) => (o.section ?? 'market') === section);

export function useMarketOrder(id: number) {
  return useQuery({
    queryKey: mk.order(id),
    queryFn: () => api<MarketOrder>(`/market/orders/${id}`),
    refetchInterval: (q) => (q.state.data && ACTIVE_MARKET.includes(q.state.data.status) ? 15_000 : false),
  });
}

// ── Savat: faqat bitta do'kondan (TZ: bir buyurtma — bir do'kon) ─────────────
export type CartLine = { product: Product; qty: number; note?: string };
export type CartMerchant = { id: number; name: string; section?: Section };
type CartState = {
  merchant: CartMerchant | null;
  lines: Record<number, CartLine>;
  set: (merchant: CartMerchant, product: Product, qty: number) => void;
  note: (productId: number, note: string) => void;
  clear: () => void;
};

const CART_KEY = 'market.cart';
const CHUNK = 1800;
/** Savat telefonda saqlanadi: ilova yopilsa ham yo'qolmaydi (SecureStore — bo'laklab, 2 KB cheklovi uchun) */
async function saveCart(state: Pick<CartState, 'merchant' | 'lines'>) {
  const lines = Object.fromEntries(Object.entries(state.lines).map(([k, l]) => [k, {
    q: l.qty, n: l.note, p: { id: l.product.id, name: l.product.name, price: l.product.price, unit: l.product.unit,
      image_url: l.product.image_url, rx_required: l.product.rx_required, stock_qty: l.product.stock_qty },
  }]));
  const raw = state.merchant ? JSON.stringify({ m: state.merchant, l: lines }) : '';
  const parts = raw ? raw.match(new RegExp(`[\\s\\S]{1,${CHUNK}}`, 'g')) ?? [] : [];
  const old = Number(await getItem(`${CART_KEY}.n`)) || 0;
  await Promise.all(parts.map((x, i) => setItem(`${CART_KEY}.${i}`, x)));
  for (let i = parts.length; i < old; i++) await setItem(`${CART_KEY}.${i}`, null);
  await setItem(`${CART_KEY}.n`, String(parts.length));
}

async function loadCart(): Promise<Pick<CartState, 'merchant' | 'lines'> | null> {
  const n = Number(await getItem(`${CART_KEY}.n`)) || 0;
  if (!n) return null;
  try {
    const raw = (await Promise.all([...Array(n).keys()].map((i) => getItem(`${CART_KEY}.${i}`)))).join('');
    const d = JSON.parse(raw) as { m: CartMerchant; l: Record<string, { q: number; n?: string; p: Product }> };
    const lines: Record<number, CartLine> = {};
    Object.values(d.l).forEach((x) => {
      lines[x.p.id] = { qty: x.q, note: x.n, product: { ...({ section: null, description: null, old_price: null, in_stock: true } as Partial<Product>), ...x.p } as Product };
    });
    return Object.keys(lines).length ? { merchant: d.m, lines } : null;
  } catch {
    return null;
  }
}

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
/** Savat shu bo'limga tegishlimi (savat bitta — oxirgi tanlangan do'kon/dorixona) */
export const cartIn = (merchant: CartMerchant | null, section: Section) => !!merchant && (merchant.section ?? 'market') === section;
export const cartCount = (lines: Record<number, CartLine>) => Object.values(lines).length;
/** Birlik bo'yicha qadam: kg/litr — 0.5, qolganlari — 1 */
export const step = (unit: string) => (['kg', 'litr', 'metr', 'm²'].includes(unit) ? 0.5 : 1);

// Ilova ochilganda savat tiklanadi, o'zgarganda saqlanadi
let cartReady = false;
void loadCart().then((saved) => {
  if (saved && !useCart.getState().merchant) useCart.setState(saved);
  cartReady = true;
});
let saveTimer: ReturnType<typeof setTimeout> | null = null;
useCart.subscribe((st) => {
  if (!cartReady) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { void saveCart(st); }, 400);
});
