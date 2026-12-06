/** Chortoq Market — kuryer (ijrochi): do'kondan mijozga yetkazish. */
import { useQuery } from '@tanstack/react-query';

import { api } from './client';

export const dk = {
  available: ['deliveries-available'] as const,
  my: ['deliveries-my'] as const,
  history: ['deliveries-history'] as const,
  order: (id: number) => ['delivery', id] as const,
};

export type Delivery = {
  id: number; status: 'confirmed' | 'ready' | 'delivering' | 'completed' | 'cancelled'; status_name?: string;
  delivery_fee: string | number; items_total: string | number; total: string | number;
  address: string | null; lat: number | null; lng: number | null; distance_km: string | number | null; comment: string | null;
  created_at: string; courier_id: number | null; merchant_id: number; merchant_name: string; merchant_address: string;
  merchant_lat: number; merchant_lng: number; merchant_phone: string | null; items_count: number; to_shop_km?: number;
};

export type DeliveryDetail = {
  id: number; status: Delivery['status'] | 'pending' | 'changed'; status_name: string; delivery_type: string;
  items_total: string | number; delivery_fee: string | number; total: string | number;
  address: string | null; lat: number | null; lng: number | null; distance_km: string | number | null;
  comment: string | null; cancel_reason: string | null;
  items: { id: number; name: string; unit: string; qty: string | number; price: string | number; note: string | null }[];
  merchant: { id: number; name: string; phone: string | null; address: string; lat: number; lng: number };
  client: { id: number; first_name: string; last_name: string | null; phone: string | null };
  courier: { id: number } | null;
};

export function useAvailableDeliveries(here: { lat: number; lng: number } | null, enabled = true) {
  return useQuery({
    queryKey: [...dk.available, here?.lat, here?.lng],
    queryFn: () => api<{ items: Delivery[]; blockers: string[]; fee: number }>('/market/courier/available', { query: { lat: here?.lat, lng: here?.lng } }),
    refetchInterval: 30_000,
    enabled,
  });
}

export function useMyDeliveries(active = true) {
  return useQuery({
    queryKey: active ? dk.my : dk.history,
    queryFn: () => api<Delivery[]>('/market/courier/my', { query: { active } }),
  });
}

export function useDelivery(id: number) {
  return useQuery({ queryKey: dk.order(id), queryFn: () => api<DeliveryDetail>(`/market/orders/${id}`), refetchInterval: 20_000 });
}
