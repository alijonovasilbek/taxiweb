/** Avtoservis bronlarim: faollari tepada, keyin tarix */
import { useRouter } from 'expo-router';
import { RefreshControl, View } from 'react-native';

import { carText, useVisits, VISIT_TONE, visitPrice, when } from '../../../api/auto';
import { Thumb } from '../../../components/Thumb';
import { Badge, Button, Card, Empty, ErrorNote, Screen, T } from '../../../components/ui';
import { font, useTheme } from '../../../theme';

export default function AutoVisits() {
  const t = useTheme();
  const router = useRouter();
  const q = useVisits();
  return (
    <Screen refresh={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} colors={[t.primary]} />}>
      <T kind="title">Bronlarim</T>
      {q.isLoading ? <T kind="muted">Yuklanmoqda…</T> : null}
      {q.error && !q.data ? <><ErrorNote error={q.error} /><Button title="Qayta yuklash" kind="secondary" onPress={() => void q.refetch()} /></> : null}
      {q.data?.length === 0 ? (
        <>
          <Empty icon="calendar" title="Hali bron yo'q" text="Servis tanlab, qulay vaqtga yoziling" />
          <Button title="Servis tanlash" onPress={() => router.navigate('/auto')} />
        </>
      ) : null}
      {(q.data ?? []).map((v) => (
        <Card key={v.id} onPress={() => router.push({ pathname: '/auto/visit/[id]', params: { id: String(v.id) } })}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Thumb url={v.logo_url} icon="wrench" size={52} />
            <View style={{ flex: 1, gap: 2 }}>
              <T style={{ fontFamily: font.bold }} numberOfLines={1}>{v.merchant_name}</T>
              <T kind="small" numberOfLines={1}>{v.services.join(', ')}</T>
              <T kind="small" numberOfLines={1}>{when(v.starts_at)} · {carText(v)}</T>
            </View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Badge text={v.status === 'completed' && !v.rated ? 'Baholang' : v.status === 'no_show' ? 'Kelmagansiz' : v.status_name} tone={VISIT_TONE[v.status]} />
            <T style={{ fontFamily: font.heavy }}>{visitPrice(v)}</T>
          </View>
        </Card>
      ))}
    </Screen>
  );
}
