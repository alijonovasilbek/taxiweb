/**
 * Yetkazish jarayoni: 1) do'konga borish va mahsulotni olish → 2) mijozga yetkazish → 3) mijozdan 4 xonali kodni
 * olib topshirish. Ekran ochiq turganda joylashuv mijozga yuboriladi (xaritada kuryerni ko'radi).
 */
import { useQueryClient } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { api } from '../../api/client';
import { dk, useDelivery } from '../../api/market';
import { Field, Input } from '../../components/form';
import { BackHeader, Badge, Button, Card, Empty, ErrorNote, Icon, Screen, SwipeButton, T, money } from '../../components/ui';
import { callPhone, openNavigator } from '../../lib/navigator';
import { font, useTheme } from '../../theme';

const qty = (v: string | number) => String(Number(v));

export default function DeliveryScreen() {
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const oid = Number(id);
  const q = useDelivery(oid);
  const d = q.data;
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = !!d && ['confirmed', 'ready', 'delivering'].includes(d.status);

  // Faol yetkazishda joylashuv har 15 soniyada mijozga
  useEffect(() => {
    if (!active) return;
    let stop = false;
    const send = async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (perm.status !== 'granted' || stop) return;
        const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        if (!stop) await api('/market/courier/location', { method: 'POST', body: { lat: p.coords.latitude, lng: p.coords.longitude } });
      } catch {
        // keyingi urinishda
      }
    };
    void send();
    const timer = setInterval(send, 15_000);
    return () => { stop = true; clearInterval(timer); };
  }, [active]);

  const act = async (path: string, body: object = {}) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/market/courier/orders/${oid}/${path}`, { method: 'POST', body });
      await q.refetch();
      void qc.invalidateQueries({ queryKey: dk.my });
      void qc.invalidateQueries({ queryKey: dk.available });
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Xatolik');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const release = () => Alert.alert('Yetkazishdan voz kechasizmi?', 'Buyurtma boshqa kuryerlarga qaytadi.', [
    { text: 'Yo‘q', style: 'cancel' },
    { text: 'Voz kechish', style: 'destructive', onPress: async () => { if (await act('release', { reason: 'Kuryer voz kechdi' })) router.back(); } },
  ]);

  if (q.isLoading) return <Screen><BackHeader title={`Yetkazish #${id}`} onBack={() => router.back()} /></Screen>;
  if (!d) return <Screen><BackHeader title="Yetkazish" onBack={() => router.back()} /><Empty icon="basket" title="Topilmadi" /></Screen>;

  const picked = d.status === 'delivering';
  const clientName = `${d.client.first_name} ${d.client.last_name || ''}`.trim();
  return (
    <Screen>
      <BackHeader title={`Yetkazish #${d.id}`} onBack={() => router.back()} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Badge text={d.status_name} tone={d.status === 'completed' ? 'green' : d.status === 'cancelled' ? 'red' : 'orange'} />
        <View style={{ flex: 1 }} />
        <T style={{ fontFamily: font.heavy, fontSize: 20 }} color={t.primary}>{money(d.delivery_fee)}</T>
      </View>
      {d.status === 'cancelled' ? <Card style={{ backgroundColor: t.redSoft }}><T color={t.redInk}>Bekor qilindi{d.cancel_reason ? `: ${d.cancel_reason}` : ''}</T></Card> : null}

      <Card style={{ gap: 10, opacity: picked ? 0.6 : 1 }}>
        <T kind="label">1 · Do'kondan olish</T>
        <T style={{ fontFamily: font.bold, fontSize: 16 }}>🏪 {d.merchant.name}</T>
        <T kind="muted">{d.merchant.address}</T>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button title="Yo'l" icon="nav" kind="secondary" style={{ flex: 1 }} onPress={() => void openNavigator(d.merchant.lat, d.merchant.lng)} />
          {d.merchant.phone ? <Button title="Qo'ng'iroq" icon="call" kind="secondary" style={{ flex: 1 }} onPress={() => callPhone(d.merchant.phone!)} /> : null}
        </View>
        {d.status === 'confirmed' ? <T kind="small" color={t.orangeInk}>Do'kon mahsulotni tayyorlamoqda — «Tayyor» bo'lganda xabar keladi.</T> : null}
      </Card>

      <Card style={{ gap: 8 }}>
        <T kind="label">Mahsulotlar · {money(d.items_total)}</T>
        {d.items.filter((it) => Number(it.qty) > 0).map((it) => (
          <View key={it.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <T style={{ flex: 1 }} numberOfLines={2}>{it.name}{it.note ? ` (${it.note})` : ''}</T>
            <T style={{ fontFamily: font.bold }}>{qty(it.qty)} {it.unit}</T>
          </View>
        ))}
        <T kind="small">Mijozdan olinadi: {money(d.total)} (mahsulot {money(d.items_total)} + yetkazish {money(d.delivery_fee)})</T>
      </Card>

      {['confirmed', 'ready'].includes(d.status) ? (
        <>
          <SwipeButton title="Mahsulotni oldim" loading={busy} onSwipe={() => void act('picked')} />
          <Pressable onPress={release} style={{ alignSelf: 'center', padding: 8 }}><T kind="small" color={t.redInk}>Voz kechish</T></Pressable>
        </>
      ) : null}

      <Card style={{ gap: 10, opacity: picked || d.status === 'completed' ? 1 : 0.6 }}>
        <T kind="label">2 · Mijozga yetkazish</T>
        <T style={{ fontFamily: font.bold, fontSize: 16 }}>👤 {clientName}</T>
        <T kind="muted">📍 {d.address}{d.distance_km ? ` · ${d.distance_km} km` : ''}</T>
        {d.comment ? <T kind="small">💬 {d.comment}</T> : null}
        {active ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {d.lat != null && d.lng != null ? <Button title="Yo'l" icon="nav" kind="secondary" style={{ flex: 1 }} onPress={() => void openNavigator(d.lat!, d.lng!)} /> : null}
            {d.client.phone ? <Button title="Qo'ng'iroq" icon="call" kind="secondary" style={{ flex: 1 }} onPress={() => callPhone(d.client.phone!)} /> : null}
          </View>
        ) : null}
      </Card>

      {picked ? (
        <Card style={{ gap: 10 }}>
          <T kind="label">3 · Topshirish</T>
          <Field label="Mijozdan 4 xonali kodni so'rang">
            <Input value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 4))} keyboardType="numeric" maxLength={4} placeholder="0000" />
          </Field>
          <Button title="Topshirdim" icon="check" loading={busy} disabled={code.length !== 4} onPress={() => void act('deliver', { code })} />
        </Card>
      ) : null}

      <ErrorNote error={error} />
      {active ? (
        <Pressable onPress={() => router.push({ pathname: '/market-chat/[id]', params: { id: String(d.id), name: clientName } })}
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 12 }}>
          <Icon n="chat" size={20} color={t.primary} /><T color={t.primary} style={{ fontFamily: font.bold }}>Mijoz va do'kon bilan chat</T>
        </Pressable>
      ) : null}
    </Screen>
  );
}
