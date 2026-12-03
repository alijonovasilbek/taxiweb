/**
 * Buyurtmalarim — barcha xizmatlar (Web App'da berilganlari ham, bitta akkaunt).
 * Taksi: yuqorida statistika (jami, bajarilgan, bekor qilingan), har bir safar kartasi — sana, marshrut
 * (olib ketish / borish belgilari), narx va to'lov usuli, holat; pastda "Orqaga qaytish" va "Takrorlash".
 */
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, View } from 'react-native';

import { useBookings, useMyRequests, useRides, type TaxiOrder } from '../../api/hooks';
import { PayTile, type Pay } from '../../components/PaySheet';
import { Badge, Empty, Icon, money, PointMark, Screen, T } from '../../components/ui';
import { BOOKING_STATUS, fmtDateTime, ORDER_STATUS, REQUEST_STATUS } from '../../lib/format';
import { haptic } from '../../lib/haptics';
import { font, useTheme } from '../../theme';

type Tab = 'taxi' | 'requests' | 'carpool';

const TABS: [Tab, string][] = [['taxi', 'Taksi'], ['requests', 'Yuk / texnika'], ['carpool', "Po'puti"]];
const FINAL_TONE: Record<string, 'green' | 'red' | 'orange' | 'brand' | 'neutral'> = { completed: 'green', cancelled: 'red', no_drivers: 'red' };

export default function Orders() {
  const t = useTheme();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('taxi');
  const rides = useRides();
  const requests = useMyRequests();
  const bookings = useBookings();
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([rides.refetch(), requests.refetch(), bookings.refetch()]);
    setRefreshing(false);
  };

  const rideList = rides.data ?? [];
  const reqList = requests.data ?? [];
  const bookList = bookings.data ?? [];
  const done = rideList.filter((o) => o.status === 'completed').length;
  const cancelled = rideList.filter((o) => o.status === 'cancelled' || o.status === 'no_drivers').length;

  /** Takrorlash — o'sha yo'nalish; orqaga qaytish — borish joyidan olib ketish joyiga */
  const rebook = (o: TaxiOrder, back: boolean) => {
    const a = { lat: String(o.pickup_lat), lng: String(o.pickup_lng), address: o.pickup_address };
    const b = { lat: String(o.dropoff_lat), lng: String(o.dropoff_lng), address: o.dropoff_address };
    const [from, to] = back ? [b, a] : [a, b];
    router.push({
      pathname: '/taxi',
      params: { from_lat: from.lat, from_lng: from.lng, from_address: from.address, to_lat: to.lat, to_lng: to.lng, to_address: to.address },
    });
  };

  const more = (o: TaxiOrder) => Alert.alert(fmtDateTime(o.created_at), `${o.pickup_address} → ${o.dropoff_address}`, [
    { text: 'Batafsil', onPress: () => router.push({ pathname: '/ride/[id]', params: { id: String(o.id) } }) },
    { text: 'Ulashish', onPress: () => void Share.share({ message: `Chortoq taksi: ${o.pickup_address} → ${o.dropoff_address}, ${money(o.final_price || o.estimated_price)}` }) },
    { text: 'Yopish', style: 'cancel' },
  ]);

  return (
    <Screen refresh={<RefreshControl refreshing={refreshing} onRefresh={refresh} colors={[t.primary]} />}>
      <T kind="title">Buyurtmalarim</T>
      <View style={{ flexDirection: 'row', backgroundColor: t.fill, borderRadius: 12, padding: 3 }}>
        {TABS.map(([k, label]) => (
          <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: tab === k }}
            onPress={() => { if (tab !== k) haptic.tick(); setTab(k); }}
            style={{ flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: 'center', backgroundColor: tab === k ? t.card : 'transparent' }}>
            <T style={{ fontFamily: tab === k ? font.bold : font.medium }}>{label}</T>
          </Pressable>
        ))}
      </View>

      {tab === 'taxi' && rideList.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }} style={{ marginHorizontal: -16 }}>
          <View style={{ width: 6 }} />
          <Stat label="Jami safarlar" value={rideList.length} icon="taxi" color={t.blueInk} />
          <Stat label="Bajarilganlari" value={done} icon="check" color={t.greenInk} />
          <Stat label="Bekor qilingan" value={cancelled} icon="close" color={t.redInk} />
          <View style={{ width: 6 }} />
        </ScrollView>
      ) : null}

      {tab === 'taxi' && (rideList.length ? rideList.map((o) => {
        const st = ORDER_STATUS[o.status];
        const finished = ['completed', 'cancelled', 'no_drivers'].includes(o.status);
        return (
          <OrderCard key={o.id} title={fmtDateTime(o.created_at)} onPress={() => router.push({ pathname: '/ride/[id]', params: { id: String(o.id) } })}
            onMore={() => more(o)} from={o.pickup_address} to={o.dropoff_address}
            price={money(o.final_price || o.estimated_price)} pay={(o.payment_method || 'cash') as Pay}
            badge={<Badge text={(st?.text ?? o.status).toUpperCase()} tone={FINAL_TONE[o.status] ?? st?.tone ?? 'neutral'} />}
            actions={finished ? [['Orqaga qaytish', () => rebook(o, true)], ['Takrorlash', () => rebook(o, false)]] : [['Kuzatish', () => router.push({ pathname: '/ride/[id]', params: { id: String(o.id) } })]]} />
        );
      }) : <Empty icon="taxi" title="Taksi buyurtmalari yo'q" text="Asosiy sahifadan taksi chaqiring" />)}

      {tab === 'requests' && (reqList.length ? reqList.map((r) => (
        <OrderCard key={r.id} title={r.title || (r.service_type === 'cargo' ? 'Yuk tashish' : 'Maxsus texnika')}
          subtitle={`${fmtDateTime(r.created_at)}${r.status === 'open' ? ` · ${r.offers_count || 0} ta taklif` : ''}`}
          onPress={() => router.push({ pathname: '/request/[id]', params: { id: String(r.id) } })}
          from={r.from_address} to={r.to_address}
          badge={<Badge text={(REQUEST_STATUS[r.status]?.text ?? r.status).toUpperCase()} tone={REQUEST_STATUS[r.status]?.tone ?? 'neutral'} />} />
      )) : <Empty icon="truck" title="So'rovlar yo'q" text="Yuk tashish yoki maxsus texnika uchun so'rov yarating" />)}

      {tab === 'carpool' && (bookList.length ? bookList.map((b) => (
        <OrderCard key={b.id} title={fmtDateTime(b.departure_at)} subtitle={`${b.driver_name} · ${b.seats} o'rin`}
          onPress={() => router.push({ pathname: '/trip/[id]', params: { id: String(b.trip_id) } })}
          from={b.from_address} to={b.to_address} price={money(Number(b.price_per_seat) * b.seats)}
          badge={<Badge text={(BOOKING_STATUS[b.status]?.text ?? b.status).toUpperCase()} tone={BOOKING_STATUS[b.status]?.tone ?? 'neutral'} />} />
      )) : <Empty icon="carpool" title="Bronlar yo'q" text="Po'puti bo'limida qatnov qidiring" />)}
    </Screen>
  );
}

function Stat({ label, value, icon, color }: { label: string; value: number; icon: string; color: string }) {
  const t = useTheme();
  return (
    <View style={[s.stat, { backgroundColor: t.card, borderColor: t.line }]}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <Text style={[s.statLabel, { color: t.muted }]}>{label}</Text>
        <Icon n={icon} filled size={20} color={color} />
      </View>
      <Text style={[s.statValue, { color: t.text }]}>{value}</Text>
    </View>
  );
}

function OrderCard({ title, subtitle, from, to, price, pay, badge, actions, onPress, onMore }: {
  title: string; subtitle?: string; from: string; to?: string | null; price?: string; pay?: Pay; badge: ReactNode;
  actions?: [string, () => void][]; onPress: () => void; onMore?: () => void;
}) {
  const t = useTheme();
  return (
    <View style={[s.card, { backgroundColor: t.card, borderColor: t.line }]}>
      <Pressable onPress={onPress} style={({ pressed }) => [s.body, pressed && { opacity: 0.75 }]}>
        <View style={s.head}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[s.title, { color: t.text }]} numberOfLines={1}>{title}</Text>
            {subtitle ? <Text style={[s.sub, { color: t.muted }]} numberOfLines={1}>{subtitle}</Text> : null}
          </View>
          {onMore ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Boshqa amallar" onPress={onMore} hitSlop={8} style={[s.more, { backgroundColor: t.fill }]}><Icon n="dots" size={18} color={t.text} /></Pressable>
          ) : null}
        </View>

        <View style={s.route}>
          <View style={{ alignItems: 'center', gap: 3 }}>
            <PointMark kind="from" size={20} />
            {to ? <View style={{ width: 2, flex: 1, minHeight: 10, backgroundColor: t.grabber }} /> : null}
            {to ? <PointMark kind="to" size={20} /> : null}
          </View>
          <View style={{ flex: 1, gap: 14 }}>
            <Text style={[s.addr, { color: t.text }]} numberOfLines={2}>{from}</Text>
            {to ? <Text style={[s.addr, { color: t.text }]} numberOfLines={2}>{to}</Text> : null}
          </View>
        </View>

        <View style={s.foot}>
          {price ? <Text style={[s.price, { color: t.text }]}>{price}</Text> : null}
          {pay ? <PayTile id={pay} size={24} /> : null}
          <View style={{ flex: 1 }} />
          {badge}
        </View>
      </Pressable>

      {actions?.length ? (
        <View style={[s.actions, { borderTopColor: t.line }]}>
          {actions.map(([label, fn], i) => (
            <Pressable key={label} onPress={fn} style={({ pressed }) => [s.action, i > 0 && { borderLeftWidth: 1, borderLeftColor: t.line }, pressed && { backgroundColor: t.pressed }]}>
              <Text style={[s.actionText, { color: t.text }]}>{label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  stat: { width: 150, borderRadius: 16, borderWidth: 1, padding: 14, gap: 6 },
  statLabel: { fontFamily: font.medium, fontSize: 13 },
  statValue: { fontFamily: font.heavy, fontSize: 26, letterSpacing: -0.5 },
  card: { borderRadius: 20, borderWidth: 1, overflow: 'hidden' },
  body: { padding: 16, gap: 14 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontFamily: font.heavy, fontSize: 18 },
  sub: { fontFamily: font.medium, fontSize: 13 },
  more: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  route: { flexDirection: 'row', gap: 12 },
  addr: { fontFamily: font.medium, fontSize: 15, lineHeight: 20 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  price: { fontFamily: font.heavy, fontSize: 22, letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', borderTopWidth: 1 },
  action: { flex: 1, height: 50, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontFamily: font.bold, fontSize: 15 },
});
