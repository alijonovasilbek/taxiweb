/**
 * Yetkazish (Chortoq Market): yaqin do'konlardan tasdiqlangan bronlarni mijozga olib borish.
 * Yangi — hali kuryer olmagan yetkazishlar (do'konga yaqinlari oldin), Mening — olinganlari va tarix.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, View } from 'react-native';

import { api } from '../../api/client';
import { dk, useAvailableDeliveries, useMyDeliveries, type Delivery } from '../../api/market';
import { Chips } from '../../components/form';
import { Badge, Button, Card, Empty, ErrorNote, LoadState, Screen, T, money } from '../../components/ui';
import { fmtDateTime } from '../../lib/format';
import { requestLocation } from '../../lib/permissions';
import { font, useTheme } from '../../theme';

type Tab = 'new' | 'my' | 'history';

async function here(): Promise<{ lat: number; lng: number } | null> {
  try {
    const perm = await Location.getForegroundPermissionsAsync();
    if (perm.status !== 'granted') return null;
    const p = await Location.getLastKnownPositionAsync() ?? await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return p ? { lat: p.coords.latitude, lng: p.coords.longitude } : null;
  } catch {
    return null;
  }
}

export default function Deliveries() {
  const t = useTheme();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('new');
  const pos = useQuery({ queryKey: ['courier-here'], queryFn: here, staleTime: 60_000 });
  const avail = useAvailableDeliveries(pos.data ?? null, !pos.isLoading);
  const mine = useMyDeliveries(true);
  const history = useMyDeliveries(false);
  const q = tab === 'new' ? avail : tab === 'my' ? mine : history;

  return (
    <Screen refresh={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={t.primary} />}>
      <T kind="title">Yetkazish</T>
      <T kind="muted">Do'kondan mahsulotni olib, mijozga yetkazing. Mijoz to'lovni sizga beradi: mahsulot narxi do'konga, yetkazish haqi — sizga.</T>
      <Chips
        items={[
          { value: 'new' as Tab, label: `Yangi${avail.data ? ` (${avail.data.items.length})` : ''}` },
          { value: 'my' as Tab, label: `Mening${mine.data?.length ? ` (${mine.data.length})` : ''}` },
          { value: 'history' as Tab, label: 'Tarix' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {!q.data ? <LoadState error={q.error} busy={q.isFetching} onRetry={() => void q.refetch()} /> : null}
      {tab === 'new' && pos.isFetched && !pos.data ? (
        <Card style={{ backgroundColor: t.orangeSoft }}>
          <T color={t.orangeInk}>Joylashuvga ruxsat bersangiz, yaqin do'konlar birinchi chiqadi va mijoz sizni xaritada ko'radi.</T>
          <Button title="Ruxsat berish" icon="locate" kind="secondary" onPress={async () => {
            if (await requestLocation() === 'granted') void pos.refetch();
            else router.push('/permissions');
          }} />
        </Card>
      ) : null}
      {tab === 'new' ? <Available data={avail.data} /> : null}
      {tab === 'my' ? (mine.data?.length ? mine.data.map((d) => <DeliveryCard key={d.id} d={d} />)
        : mine.data ? <Card><Empty icon="basket" title="Faol yetkazish yo'q" text="«Yangi» bo'limidan yetkazishni oling" /></Card> : null) : null}
      {tab === 'history' ? (history.data?.length ? history.data.map((d) => <DeliveryCard key={d.id} d={d} />)
        : history.data ? <Card><Empty icon="basket" title="Tarix bo'sh" /></Card> : null) : null}
    </Screen>
  );
}

function Available({ data }: { data?: { items: Delivery[]; blockers: string[]; fee: number } }) {
  const t = useTheme();
  if (!data) return null;
  return (
    <>
      {data.blockers.length ? (
        <Card style={{ backgroundColor: t.orangeSoft }}>
          <T style={{ fontFamily: font.bold }} color={t.orangeInk}>Yetkazish olish uchun:</T>
          {data.blockers.map((b) => <T key={b} color={t.orangeInk}>• {b}</T>)}
        </Card>
      ) : null}
      {!data.items.length ? <Card><Empty icon="basket" title="Hozircha yetkazish yo'q" text="Yaqin do'konda yangi buyurtma bo'lsa, bildirishnoma olasiz." /></Card> : null}
      {data.items.map((d) => <DeliveryCard key={d.id} d={d} canTake={!data.blockers.length} fee={data.fee} />)}
    </>
  );
}

function DeliveryCard({ d, canTake, fee }: { d: Delivery; canTake?: boolean; fee?: number }) {
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = () => router.push({ pathname: '/delivery/[id]', params: { id: String(d.id) } });
  const take = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/market/courier/orders/${d.id}/take`, { method: 'POST' });
      void qc.invalidateQueries({ queryKey: dk.available });
      void qc.invalidateQueries({ queryKey: dk.my });
      open();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Olib bo‘lmadi');
      void qc.invalidateQueries({ queryKey: dk.available });
    } finally {
      setBusy(false);
    }
  };
  const mine = !canTake && d.courier_id != null;
  return (
    <Card onPress={mine ? open : undefined}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Badge text={`#${d.id}`} tone="brand" />
        {d.status_name ? <Badge text={d.status_name} tone={d.status === 'completed' ? 'green' : d.status === 'cancelled' ? 'red' : 'orange'} /> : null}
        <View style={{ flex: 1 }} />
        <T style={{ fontFamily: font.heavy, fontSize: 18 }} color={t.primaryInk}>{money(d.delivery_fee)}</T>
      </View>
      <T style={{ fontFamily: font.bold }}>🏪 {d.merchant_name}</T>
      <T kind="small" numberOfLines={1}>{d.merchant_address}{d.to_shop_km != null ? ` · sizdan ${d.to_shop_km} km` : ''}</T>
      <T numberOfLines={2}>📍 {d.address}</T>
      <T kind="small">
        {[d.distance_km ? `${d.distance_km} km` : null, `${d.items_count} ta mahsulot`, `mahsulot ${money(d.items_total)}`,
          fmtDateTime(d.created_at)].filter(Boolean).join(' · ')}
      </T>
      {canTake ? (
        <>
          <ErrorNote error={error} />
          <Button title="Olaman" icon="check" loading={busy} onPress={take} />
          {fee ? <T kind="small" style={{ textAlign: 'center' }}>Yetkazgach balansdan xizmat haqi: {money(fee)}</T> : null}
        </>
      ) : null}
    </Card>
  );
}
