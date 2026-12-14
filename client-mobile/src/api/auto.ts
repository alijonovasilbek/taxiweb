/**
 * Xizmatlar (avtoservis, sartaroshxona, go'zallik saloni, klinika…): xizmat va soat tanlab bron, mijoz mashinalari.
 * Ro'yxat — market.ts (section=auto). Mashina (turi, raqami, turiga qarab narx) faqat `vehicle` servislarda so'raladi.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { money } from '../components/ui';
import { getItem, setItem } from '../lib/storage';
import { api } from './client';
import { num } from './market';
import { getSocket } from './socket';

export type CarClass = 'sedan' | 'suv' | 'minivan' | 'truck';
export const CLASSES: { value: CarClass; label: string }[] = [
  { value: 'sedan', label: 'Yengil' }, { value: 'suv', label: 'Krossover / jip' },
  { value: 'minivan', label: 'Mikroavtobus' }, { value: 'truck', label: 'Yuk mashinasi' },
];
export const className = (c: string) => CLASSES.find((x) => x.value === c)?.label ?? c;

export type Car = { id: number; model: string; plate: string | null; car_class: CarClass };
export type Service = {
  id: number; name: string; description: string | null; price_type: 'fixed' | 'from' | 'inspect'; price: string | number | null;
  prices: Partial<Record<CarClass, string | number>> | null; car_classes: CarClass[]; duration_min: number; bookable: boolean;
};
/** Usta (joy): service_ids bo'sh — hamma xizmatni qiladi */
export type Master = { id: number; name: string; about: string | null; photo_url: string | null; service_ids: number[] };
/** vehicle=false — mashinasiz xizmat (sartarosh, klinika…): mashina so'ralmaydi, narx bitta.
 *  masters — mijoz tanlashi mumkin bo'lgan ustalar (mashinasiz servisda 2 va undan ko'p bo'lsa; eski serverda yo'q) */
export type ShopServices = { services: Service[]; bookable: boolean; instant: boolean; vehicle?: boolean; masters?: Master[] };
/** Tanlangan xizmatlarning hammasini qila oladigan ustalar */
export const mastersFor = (list: Master[] | undefined, ids: number[]) =>
  (list ?? []).filter((m) => !m.service_ids.length || ids.every((i) => m.service_ids.includes(i)));
export type Slot = { starts_at: string; label: string; free: number };
export type VisitStatus = 'pending' | 'proposed' | 'confirmed' | 'in_progress' | 'completed' | 'rejected' | 'cancelled' | 'no_show';
type VisitBase = {
  id: number; merchant_id: number; merchant_name: string; logo_url: string | null; status: VisitStatus; status_name: string;
  starts_at: string; ends_at: string; total: string | number; final_total: string | number | null; price_fixed: boolean;
  car_class: CarClass | null; car_class_name: string | null; car_model: string | null; car_plate: string | null;
};
export type VisitShort = VisitBase & { services: string[]; rated: boolean };
export type Visit = VisitBase & {
  post_name: string; post_photo?: string | null; post_chosen?: boolean; merchant_phone: string | null; merchant_address: string; lat: number; lng: number;
  orig_starts_at: string | null; respond_by: string | null; comment: string | null; merchant_note: string | null; cancel_reason: string | null;
  rating: number | null; review: string | null; can_cancel: boolean;
  items: { id: number; service_id: number | null; name: string; price: string | number | null; price_type: Service['price_type'] }[];
};

export const ACTIVE_VISIT: VisitStatus[] = ['pending', 'proposed', 'confirmed', 'in_progress'];
export const VISIT_TONE: Record<VisitStatus, 'green' | 'red' | 'orange' | 'brand' | 'neutral'> = {
  pending: 'orange', proposed: 'orange', confirmed: 'green', in_progress: 'brand', completed: 'green',
  rejected: 'red', cancelled: 'red', no_show: 'red',
};

export const ak = {
  config: ['auto-config'] as const,
  cars: ['auto-cars'] as const,
  visits: ['auto-visits'] as const,
  visit: (id: number) => ['auto-visit', id] as const,
  services: (id: number) => ['auto-services', id] as const,
  slots: (id: number, day: string, ids: string, cls: string, post = 0) => ['auto-slots', id, day, ids, cls, post] as const,
};

// ── Vaqt: server Toshkent vaqtini beradi ("2026-12-12T10:15:00+05:00") — telefon mintaqasidan qat'i nazar shunday ko'rsatiladi ──
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const WD = ['Yak', 'Du', 'Se', 'Cho', 'Pay', 'Ju', 'Sha'];
/** Necha kun oldinga bron qilish mumkin (serverdagi HORIZON_DAYS) */
export const HORIZON = 30;
export const todayIso = () => new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
export const plusDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const weekday = (day: string) => WD[new Date(`${day}T00:00:00Z`).getUTCDay()];
export function dayName(day: string) {
  const today = todayIso();
  if (day === today) return 'Bugun';
  if (day === plusDays(today, 1)) return 'Ertaga';
  return `${Number(day.slice(8, 10))}-${MONTHS[Number(day.slice(5, 7)) - 1]}`;
}
export const when = (ts: string) => `${dayName(ts.slice(0, 10))}, ${ts.slice(11, 16)}`;
export const minutesText = (m: number) => (m < 60 ? `${m} daqiqa` : `${Math.floor(m / 60)} soat${m % 60 ? ` ${m % 60} daqiqa` : ''}`);

// ── Narx ──
const unitPrice = (s: Service, cls: CarClass | null) => (s.price_type === 'inspect' ? 0 : num((cls && s.prices?.[cls]) ?? s.price));
export const priceText = (s: Service, cls: CarClass | null) =>
  (s.price_type === 'inspect' ? "Ko'rikdan keyin" : `${money(unitPrice(s, cls))}${s.price_type === 'from' ? ' dan' : ''}`);
const totalText = (total: string | number, fixed: boolean) => (fixed ? money(total) : num(total) ? `${money(total)} dan` : "Ko'rikdan keyin");
export const visitPrice = (v: VisitBase) => (v.final_total != null ? money(v.final_total) : totalText(v.total, v.price_fixed));
export const carText = (v: VisitBase) => [v.car_model || v.car_class_name, v.car_plate].filter(Boolean).join(' · ');
/** Tanlangan xizmatlar: jami vaqt va narx */
export function summary(list: Service[], cls: CarClass | null) {
  const fixed = list.every((s) => s.price_type === 'fixed');
  return { minutes: list.reduce((a, s) => a + s.duration_min, 0), fixed, price: totalText(list.reduce((a, s) => a + unitPrice(s, cls), 0), fixed) };
}
export const parseIds = (v?: string) => (v ?? '').split(',').map(Number).filter(Boolean);

// ── So'rovlar ──
/** Admin bo'limni o'chirib qo'yishi mumkin: kartasi yashiriladi, mavjud bronlar saqlanadi */
export const useAutoConfig = () =>
  useQuery({ queryKey: ak.config, staleTime: 5 * 60_000, queryFn: () => api<{ enabled: boolean }>('/auto/config', { auth: false }) });
export const useCars = () => useQuery({ queryKey: ak.cars, queryFn: () => api<Car[]>('/auto/cars') });
export const useVisits = () => useQuery({ queryKey: ak.visits, queryFn: () => api<VisitShort[]>('/auto/visits/my') });
export const useVisit = (id: number) => useQuery({
  queryKey: ak.visit(id), enabled: id > 0, queryFn: () => api<Visit>(`/auto/visits/${id}`),
  refetchInterval: (q) => (q.state.data && ACTIVE_VISIT.includes(q.state.data.status) ? 30_000 : false), // socket uzilsa ham yangilanadi
});
export const useServices = (id: number) =>
  useQuery({ queryKey: ak.services(id), enabled: id > 0, queryFn: () => api<ShopServices>(`/auto/${id}/services`) });

export const fetchSlots = async (id: number, day: string, ids: string, cls: string, post = 0) =>
  (await api<{ slots: Slot[] }>(`/auto/${id}/slots`, {
    query: { day, service_ids: ids, ...(cls ? { car_class: cls } : {}), ...(post ? { post_id: String(post) } : {}) },
  })).slots;
/** Servis mashina bilan ishlaydimi (eski server maydonni bermasa — ha) */
export const isVehicle = (x?: { vehicle?: boolean } | null) => x?.vehicle !== false;

/** Bron holati o'zgarsa (tasdiq, taklif, yakun) yoki ilova qayta ochilsa — bronlar yangilanadi */
export function useVisitEvents() {
  const qc = useQueryClient();
  useEffect(() => {
    const refresh = () => {
      void qc.invalidateQueries({ queryKey: ak.visits });
      void qc.invalidateQueries({ queryKey: ['auto-visit'] });
    };
    const socket = getSocket();
    socket?.on('auto_visit', refresh);
    const app = AppState.addEventListener('change', (s) => { if (s === 'active') refresh(); });
    return () => { socket?.off('auto_visit', refresh); app.remove(); };
  }, [qc]);
}

// ── Oxirgi tanlangan mashina telefonda eslab qolinadi ──
const CAR_KEY = 'auto.car';
export const useCarPick = create<{ id: number | null; set: (id: number) => void }>((set) => ({
  id: null,
  set: (id) => { set({ id }); void setItem(CAR_KEY, String(id)); },
}));
void getItem(CAR_KEY).then((v) => { if (v && useCarPick.getState().id === null) useCarPick.setState({ id: Number(v) || null }); });

/** Mashinalar va tanlangani (tanlanmagan bo'lsa — eng oxirgi qo'shilgani) */
export function useMyCar() {
  const cars = useCars();
  const id = useCarPick((s) => s.id);
  return { cars, car: cars.data?.find((c) => c.id === id) ?? cars.data?.[0] ?? null };
}

/** Mashinani saqlash (yangi yoki tahrir) — ro'yxat darhol yangilanadi, yangi mashina tanlanadi */
export function useSaveCar() {
  const qc = useQueryClient();
  return async (body: { model: string; plate: string; car_class: CarClass }, id?: number) => {
    const c = await api<Car>(id ? `/auto/cars/${id}` : '/auto/cars', {
      method: id ? 'PUT' : 'POST', body: { model: body.model.trim(), plate: body.plate.trim() || null, car_class: body.car_class },
    });
    qc.setQueryData<Car[]>(ak.cars, (l) => (id ? (l ?? []).map((x) => (x.id === c.id ? c : x)) : [c, ...(l ?? [])]));
    if (!id) useCarPick.getState().set(c.id);
    return c;
  };
}
