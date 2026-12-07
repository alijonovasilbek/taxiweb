/** Bronlarim (shu bo'lim — Market yoki Dorixonalar): faol va tarix */
import { useRouter } from 'expo-router';
import { RefreshControl, View } from 'react-native';

import { MARKET_TONE, ofSection, SECTIONS, useMarketOrders, useSection } from '../../../api/market';
import { Thumb } from '../../../components/Thumb';
import { Badge, Card, Empty, money, Screen, T } from '../../../components/ui';
import { fmtDateTime } from '../../../lib/format';
import { font, useTheme } from '../../../theme';

export default function MarketOrders() {
  const t = useTheme();
  const router = useRouter();
  const section = useSection();
  const S = SECTIONS[section];
  const q = useMarketOrders();
  const rows = ofSection(q.data, section);
  return (
    <Screen refresh={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} colors={[t.primary]} />}>
      <T kind="title">Bronlarim</T>
      {q.data && rows.length === 0 ? <Empty icon={section === 'pharmacy' ? 'medkit' : 'basket'} title="Hali bron yo'q" text={S.ordersEmpty} /> : null}
      {rows.map((o) => (
        <Card key={o.id} onPress={() => router.push({ pathname: '/market/order/[id]', params: { id: String(o.id) } })}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Thumb url={o.logo_url} icon={S.icon} size={48} />
            <View style={{ flex: 1, gap: 2 }}>
              <T style={{ fontFamily: font.bold }} numberOfLines={1}>{o.merchant_name}</T>
              <T kind="small">#{o.id} · {o.items_count} ta mahsulot · {fmtDateTime(o.created_at)}</T>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              <T style={{ fontFamily: font.heavy }}>{money(o.total)}</T>
              <Badge text={o.status === 'completed' && !o.rated ? 'Baholang' : o.status_name} tone={MARKET_TONE[o.status]} />
            </View>
          </View>
        </Card>
      ))}
    </Screen>
  );
}
