/** Sanatoriyalar: xona turlari, bo'sh joy, bron (to'lov joyida), 3D hudud xaritasi. */
import { useQuery } from '@tanstack/react-query';
import { create } from 'zustand';

import { API_URL } from '../config';
import { api } from './client';

export type Room = {
  id: number; name: string; description: string | null; price: string | number; capacity: number; quantity: number;
  amenities: string[]; image_url: string | null; images: string[]; building: string | null;
  free?: number; nights?: number; total?: number; fits?: boolean;
};
export type BookingStatus = 'pending' | 'confirmed' | 'completed' | 'rejected' | 'cancelled';
export type Booking = {
  id: number; merchant_id: number; room_id: number; check_in: string; check_out: string; guests: number; rooms: number;
  nights: number; price: string | number; total: string | number; status: BookingStatus; status_name: string;
  phone: string | null; comment: string | null; merchant_note: string | null; cancel_reason: string | null;
  rating: number | null; review: string | null; created_at: string;
  room_name: string; room_image: string | null; capacity?: number; building?: string | null;
  merchant_name: string; merchant_phone?: string | null; merchant_address?: string; lat?: number; lng?: number;
  logo_url: string | null; check_in_time?: string; check_out_time?: string; rated?: boolean;
  units?: { id: number; number: string; floor: number; building: string | null }[]; unit_numbers?: string[] | null;
};

export const ACTIVE_BOOKING: BookingStatus[] = ['pending', 'confirmed'];
export const BOOKING_TONE: Record<BookingStatus, 'orange' | 'brand' | 'green' | 'red'> = {
  pending: 'orange', confirmed: 'brand', completed: 'green', rejected: 'red', cancelled: 'red',
};

export const rk = {
  rooms: (id: number, cin: string | null, cout: string | null, guests: number) => ['resort-rooms', id, cin, cout, guests] as const,
  bookings: ['resort-bookings'] as const,
  booking: (id: number) => ['resort-booking', id] as const,
};

/** 3D hudud xaritasi sahifasi (WebView) */
export const viewUrl = (id: number, dark: boolean, top = 0, cin?: string | null, cout?: string | null) =>
  `${API_URL}/api/resorts/${id}/view?top=${Math.round(top)}${dark ? '&dark=1' : ''}${cin && cout ? `&ci=${cin}&co=${cout}` : ''}`;

export function useRooms(id: number, cin: string | null, cout: string | null, guests: number) {
  return useQuery({
    queryKey: rk.rooms(id, cin, cout, guests),
    enabled: id > 0,
    queryFn: () => api<Room[]>(`/resorts/${id}/rooms`, { query: { check_in: cin, check_out: cout, guests } }),
  });
}
export function useBookings() {
  return useQuery({ queryKey: rk.bookings, queryFn: () => api<Booking[]>('/resorts/bookings/my') });
}
export function useBooking(id: number) {
  return useQuery({ queryKey: rk.booking(id), enabled: id > 0, queryFn: () => api<Booking>(`/resorts/bookings/${id}`) });
}

// ── Sanalar (mahalliy, "YYYY-MM-DD") ──
const pad = (n: number) => String(n).padStart(2, '0');
export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseISO = (s: string) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s: string, n: number) => { const d = parseISO(s); d.setDate(d.getDate() + n); return iso(d); };
export const nightsBetween = (a: string, b: string) => Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86400000);
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
export const MONTH_NAMES = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'];
export const dayText = (s: string) => { const d = parseISO(s); return `${d.getDate()}-${MONTHS[d.getMonth()]}`; };
export const nightsText = (n: number) => `${n} kecha`;

/** 3D xaritada bino bosilganda — sanatoriya sahifasi shu bino xonalarini ko'rsatadi (qaytilganda o'qiladi) */
/** 3D xaritada qavat sxemasidan tanlangan aniq xona */
export type UnitPick = { id: number; number: string; room_id: number; room_name: string; building: string };
export const useBuildingPick = create<{
  building: string | null; label: string | null; unit: UnitPick | null;
  set: (b: string | null, l?: string | null) => void; setUnit: (u: UnitPick | null) => void;
}>((set) => ({
  building: null, label: null, unit: null,
  set: (building, label = null) => set({ building, label }),
  setUnit: (unit) => set({ unit }),
}));
/** Bron xonalari matni: «302, 303-xona» */
export const unitsText = (b: Pick<Booking, 'units' | 'unit_numbers'>) => {
  const n = b.units?.map((u) => u.number) ?? b.unit_numbers ?? [];
  return n.length ? `${n.join(', ')}-xona` : '';
};
