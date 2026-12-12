/** Barcha xizmatlardagi tugallanmagan buyurtmalar — bosh sahifa va "Buyurtmalar → Faol" uchun bitta ro'yxat */
import { useRouter, type Href } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useBookings, useMyRequests } from '../api/hooks';
import { ACTIVE_VISIT, useVisits, VISIT_TONE, when } from '../api/auto';
import { ACTIVE_MARKET, MARKET_TONE, SECTIONS, useMarketOrders } from '../api/market';
import { ACTIVE_BOOKING, BOOKING_TONE, dayText, useBookings as useResortBookings } from '../api/resort';
import { BOOKING_STATUS, fmtDateTime, REQUEST_STATUS } from '../lib/format';
import { font, useTheme } from '../theme';
import { Badge, Icon, IconTile } from './ui';

export type Running = { key: string; icon: string; title: string; sub: string; badge: string; tone: 'green' | 'red' | 'orange' | 'brand' | 'neutral'; href: Href };

export function useRunning(): Running[] {
  const requests = useMyRequests();
  const bookings = useBookings();
  const market = useMarketOrders();
  const resort = useResortBookings();
  const visits = useVisits();
  // Barcha xizmatlardagi tugallanmagan buyurtmalar — bitta ro'yxatda (taksi alohida, yuqorida)
  return [
    ...(market.data ?? []).filter((o) => ACTIVE_MARKET.includes(o.status)).map((o): Running => ({
      key: `m${o.id}`, icon: SECTIONS[o.section ?? 'market'].icon, title: o.merchant_name, sub: `${o.items_count} ta mahsulot`,
      badge: o.status_name, tone: MARKET_TONE[o.status], href: { pathname: '/market/order/[id]', params: { id: String(o.id) } },
    })),
    ...(visits.data ?? []).filter((v) => ACTIVE_VISIT.includes(v.status)).map((v): Running => ({
      key: `a${v.id}`, icon: 'services', title: v.merchant_name, sub: `${when(v.starts_at)} · ${v.services.join(', ')}`,
      badge: v.status_name, tone: VISIT_TONE[v.status], href: { pathname: '/auto/visit/[id]', params: { id: String(v.id) } },
    })),
    ...(requests.data ?? []).filter((r) => ['open', 'assigned', 'in_progress'].includes(r.status)).map((r): Running => ({
      key: `r${r.id}`, icon: r.service_type === 'cargo' ? 'truck' : 'equipment',
      title: r.title || (r.service_type === 'cargo' ? 'Yuk tashish' : 'Maxsus texnika'), sub: `${r.from_address}${r.to_address ? ` → ${r.to_address}` : ''}`,
      badge: r.status === 'open' && r.offers_count ? `${r.offers_count} ta taklif` : REQUEST_STATUS[r.status]?.text ?? r.status,
      tone: REQUEST_STATUS[r.status]?.tone ?? 'neutral', href: { pathname: '/request/[id]', params: { id: String(r.id) } },
    })),
    ...(bookings.data ?? []).filter((b) => ['pending', 'confirmed'].includes(b.status)).map((b): Running => ({
      key: `b${b.id}`, icon: 'carpool', title: `Po'puti · ${fmtDateTime(b.departure_at)}`, sub: `${b.from_address} → ${b.to_address}`,
      badge: BOOKING_STATUS[b.status]?.text ?? b.status, tone: BOOKING_STATUS[b.status]?.tone ?? 'neutral',
      href: { pathname: '/trip/[id]', params: { id: String(b.trip_id) } },
    })),
    ...(resort.data ?? []).filter((b) => ACTIVE_BOOKING.includes(b.status)).map((b): Running => ({
      key: `s${b.id}`, icon: 'bed', title: b.merchant_name, sub: `${dayText(b.check_in)} – ${dayText(b.check_out)} · ${b.room_name}`,
      badge: b.status_name, tone: BOOKING_TONE[b.status], href: { pathname: '/resort/booking/[id]', params: { id: String(b.id) } },
    })),
  ];
}

export function RunningCard({ items, max = items.length }: { items: Running[]; max?: number }) {
  const t = useTheme();
  const router = useRouter();
  return (
    <View style={[s.card, { backgroundColor: t.card, borderColor: t.lineSoft }]}>
      {items.slice(0, max).map((x, i) => (
        <Pressable key={x.key} onPress={() => router.push(x.href)}
          style={({ pressed }) => [s.row, i > 0 && { borderTopWidth: 1, borderTopColor: t.lineSoft }, pressed && { opacity: 0.6 }]}>
          <IconTile n={x.icon} size={40} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[s.title, { color: t.text }]} numberOfLines={1}>{x.title}</Text>
            <Text style={[s.sub, { color: t.muted }]} numberOfLines={1}>{x.sub}</Text>
            <View style={{ marginTop: 3 }}><Badge text={x.badge} tone={x.tone} /></View>
          </View>
          <Icon n="next" size={18} color={t.muted} />
        </Pressable>
      ))}
      {items.length > max ? (
        <Pressable onPress={() => router.navigate({ pathname: '/(tabs)/orders', params: { tab: 'active' } })}
          style={[s.row, { justifyContent: 'center', borderTopWidth: 1, borderTopColor: t.lineSoft }]}>
          <Text style={[s.title, { color: t.primaryInk }]}>Yana {items.length - max} ta — hammasini ko‘rish</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderRadius: 24, borderWidth: 1, paddingHorizontal: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  title: { fontFamily: font.bold, fontSize: 15 },
  sub: { fontFamily: font.medium, fontSize: 13, lineHeight: 17 },
});
