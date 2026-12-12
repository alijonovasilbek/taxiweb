/** Bron kartalari: bo'lim ro'yxatlari, "Buyurtmalar" sahifasi — hammasida bir xil ko'rinish */
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { carText, VISIT_TONE, visitPrice, when, type VisitShort } from '../api/auto';
import { MARKET_TONE, SECTIONS, type MarketOrderShort } from '../api/market';
import { BOOKING_TONE, dayText, unitsText, type Booking } from '../api/resort';
import { fmtDateTime } from '../lib/format';
import { font } from '../theme';
import { Thumb } from './Thumb';
import { Badge, Card, money, T } from './ui';

function OrderRow({ url, icon, title, lines, price, badge, onPress }: {
  url: string | null; icon: string; title: string; lines: string[]; price: string; badge: ReactNode; onPress: () => void;
}) {
  return (
    <Card onPress={onPress}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Thumb url={url} icon={icon} size={52} />
        <View style={{ flex: 1, gap: 2 }}>
          <T style={{ fontFamily: font.bold }} numberOfLines={1}>{title}</T>
          {lines.map((x) => <T key={x} kind="small" numberOfLines={1}>{x}</T>)}
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        {badge}
        <T style={{ fontFamily: font.heavy }}>{price}</T>
      </View>
    </Card>
  );
}

export function MarketRow({ o }: { o: MarketOrderShort }) {
  const router = useRouter();
  return (
    <OrderRow url={o.logo_url} icon={SECTIONS[o.section ?? 'market'].icon} title={o.merchant_name} price={money(o.total)}
      lines={[`#${o.id} · ${o.items_count} ta mahsulot · ${fmtDateTime(o.created_at)}`]}
      badge={<Badge text={o.status === 'completed' && !o.rated ? 'Baholang' : o.status_name} tone={MARKET_TONE[o.status]} />}
      onPress={() => router.push({ pathname: '/market/order/[id]', params: { id: String(o.id) } })} />
  );
}

export function ResortRow({ b }: { b: Booking }) {
  const router = useRouter();
  return (
    <OrderRow url={b.room_image || b.logo_url} icon="bed" title={b.merchant_name} price={money(b.total)}
      lines={[`${b.room_name}${unitsText(b) ? ` (${unitsText(b)})` : ''}`, `${dayText(b.check_in)} – ${dayText(b.check_out)}`]}
      badge={<Badge text={b.status === 'completed' && !b.rated ? 'Baholang' : b.status_name} tone={BOOKING_TONE[b.status]} />}
      onPress={() => router.push({ pathname: '/resort/booking/[id]', params: { id: String(b.id) } })} />
  );
}

export function VisitRow({ v }: { v: VisitShort }) {
  const router = useRouter();
  return (
    <OrderRow url={v.logo_url} icon="services" title={v.merchant_name} price={visitPrice(v)}
      lines={[v.services.join(', '), [when(v.starts_at), carText(v)].filter(Boolean).join(' · ')]}
      badge={<Badge text={v.status === 'completed' && !v.rated ? 'Baholang' : v.status === 'no_show' ? 'Kelmagansiz' : v.status_name} tone={VISIT_TONE[v.status]} />}
      onPress={() => router.push({ pathname: '/auto/visit/[id]', params: { id: String(v.id) } })} />
  );
}
