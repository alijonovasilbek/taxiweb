/** Sanatoriya bronlarim: faol va tarix */
import { useRouter } from 'expo-router';
import { RefreshControl, View } from 'react-native';

import { BOOKING_TONE, dayText, unitsText, useBookings } from '../../../api/resort';
import { Thumb } from '../../../components/Thumb';
import { Badge, Card, Empty, money, Screen, T } from '../../../components/ui';
import { font, useTheme } from '../../../theme';

export default function ResortBookings() {
  const t = useTheme();
  const router = useRouter();
  const q = useBookings();
  const rows = q.data ?? [];
  return (
    <Screen refresh={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} colors={[t.primary]} />}>
      <T kind="title">Bronlarim</T>
      {q.data && rows.length === 0 ? <Empty icon="bed" title="Hali bron yo'q" text="Sanatoriyadan xona tanlab bron qiling" /> : null}
      {rows.map((b) => (
        <Card key={b.id} onPress={() => router.push({ pathname: '/resort/booking/[id]', params: { id: String(b.id) } })}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Thumb url={b.room_image || b.logo_url} icon="bed" size={52} />
            <View style={{ flex: 1, gap: 2 }}>
              <T style={{ fontFamily: font.bold }} numberOfLines={1}>{b.merchant_name}</T>
              <T kind="small" numberOfLines={1}>{b.room_name}{unitsText(b) ? ` (${unitsText(b)})` : ''} · {dayText(b.check_in)} – {dayText(b.check_out)}</T>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              <T style={{ fontFamily: font.heavy }}>{money(b.total)}</T>
              <Badge text={b.status === 'completed' && !b.rated ? 'Baholang' : b.status_name} tone={BOOKING_TONE[b.status]} />
            </View>
          </View>
        </Card>
      ))}
    </Screen>
  );
}
