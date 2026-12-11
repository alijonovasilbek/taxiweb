/**
 * Bronni kuzatish: holat bosqichlari, olish kodi (do'kon yoki kuryerga aytiladi), do'kon o'zgartirgan bo'lsa —
 * rozilik, kuryer xaritada, chat, bekor qilish va yakunda baholash.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Image, Linking, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { api } from '../../../api/client';
import { getSocket } from '../../../api/socket';
import { ACTIVE_MARKET, imageSrc, MARKET_TONE, mk, num, qtyText, SECTIONS, useCart, useMarketOrder, type MarketOrder, type Merchant, type Product } from '../../../api/market';
import { MapView, type MapHandle, type MapMarker } from '../../../components/MapView';
import { Thumb } from '../../../components/Thumb';
import { Input } from '../../../components/form';
import { BackHeader, Badge, Button, Card, ErrorNote, Icon, LoadScreen, money, Screen, T } from '../../../components/ui';
import { fmtDateTime } from '../../../lib/format';
import { font, useTheme } from '../../../theme';

const STEPS: Record<string, string[]> = {
  pickup: ['pending', 'confirmed', 'ready', 'completed'],
  platform: ['pending', 'confirmed', 'ready', 'delivering', 'completed'],
  own: ['pending', 'confirmed', 'ready', 'delivering', 'completed'],
};
const STEP_NAME: Record<string, string> = {
  pending: 'tasdiqlashi', confirmed: 'Tayyorlanmoqda', ready: 'Tayyor', delivering: "Yo'lda", completed: 'Topshirildi',
};

export default function MarketOrderScreen() {
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const oid = Number(id);
  const q = useMarketOrder(oid);
  const o = q.data;
  const S = SECTIONS[o?.merchant.section ?? 'market'];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cart = useCart();
  /** Qayta buyurtma: do'konning hozirgi narxlari bilan savatga solib, savatga o'tadi */
  const reorder = async () => {
    if (!o) return;
    setBusy(true);
    setError(null);
    try {
      const shop = await api<Merchant & { products: Product[] }>(`/market/merchants/${o.merchant.id}`);
      const byId = new Map(shop.products.map((p) => [p.id, p]));
      const avail = o.items.filter((it) => num(it.asked_qty) > 0 && it.product_id && byId.get(it.product_id)?.in_stock);
      if (!avail.length) throw new Error('Bu mahsulotlar hozir mavjud emas');
      const missing = o.items.length - avail.length;
      const go = () => {
        cart.clear();
        avail.forEach((it) => cart.set({ id: shop.id, name: shop.name, section: shop.section ?? 'market' }, byId.get(it.product_id!)!, num(it.asked_qty)));
        if (missing > 0) Alert.alert('Diqqat', `${missing} ta mahsulot hozir mavjud emas — savatga qo'shilmadi`);
        router.navigate(`${S.base}/cart` as '/market/cart');
      };
      if (cart.merchant && Object.keys(cart.lines).length) {
        Alert.alert('Savat almashtirilsinmi?', "Hozirgi savatdagi mahsulotlar o'chiriladi.", [
          { text: "Yo'q", style: 'cancel' }, { text: 'Ha', onPress: go },
        ]);
      } else go();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Savatga solib bo'lmadi");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const refresh = (d: { id?: number }) => { if (d?.id === oid) void q.refetch(); };
    const courier = (d: { id: number; lat: number; lng: number }) => {
      if (d?.id !== oid) return;
      qc.setQueryData<MarketOrder>(mk.order(oid), (cur) => (cur?.courier ? { ...cur, courier: { ...cur.courier, lat: d.lat, lng: d.lng } } : cur));
    };
    socket.on('market_order', refresh);
    socket.on('market_courier', courier);
    return () => { socket.off('market_order', refresh); socket.off('market_courier', courier); };
  }, [oid, q, qc]);

  const act = async (path: string, body: object = {}) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<MarketOrder>(`/market/orders/${oid}/${path}`, { method: 'POST', body });
      qc.setQueryData(mk.order(oid), r);
      void qc.invalidateQueries({ queryKey: mk.orders });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Xatolik');
    } finally {
      setBusy(false);
    }
  };
  const cancel = () => Alert.alert('Bronni bekor qilasizmi?', undefined, [
    { text: 'Yo‘q', style: 'cancel' }, { text: 'Bekor qilish', style: 'destructive', onPress: () => void act('cancel', { reason: 'Mijoz bekor qildi' }) },
  ]);

  if (!o) return <LoadScreen title={`Bron #${id}`} onBack={() => router.back()} error={q.error} busy={q.isFetching} onRetry={() => void q.refetch()} />;

  const active = ACTIVE_MARKET.includes(o.status);
  const steps = STEPS[o.delivery_type];
  const cur = o.status === 'changed' ? 0 : steps.indexOf(o.status);
  const showCode = ['confirmed', 'ready', 'delivering'].includes(o.status);
  const changed = o.items.some((it) => num(it.qty) !== num(it.asked_qty) || num(it.price) !== num(it.asked_price));

  return (
    <Screen refresh={<RefreshControl refreshing={q.isRefetching && !busy} onRefresh={() => void q.refetch()} colors={[t.primary]} />}>
      <BackHeader title={`Bron #${o.id}`} onBack={() => router.back()} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Badge text={o.status_name} tone={MARKET_TONE[o.status]} />
        <T kind="small">{o.delivery_name} · {fmtDateTime(o.created_at)}</T>
      </View>

      {o.status !== 'cancelled' ? (
        <Card style={{ gap: 10 }}>
          {steps.map((st, i) => {
            const done = i < cur || o.status === 'completed';
            const now = i === cur && o.status !== 'completed';
            return (
              <View key={st} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={[s.dot, { backgroundColor: done ? t.green : now ? t.primary : t.fill }]}>
                  {done ? <Icon n="check" size={14} color="#fff" /> : null}
                </View>
                <T style={{ fontFamily: now ? font.bold : font.medium }} color={done || now ? t.text : t.faint}>{st === 'pending' ? `${S.shop} ${STEP_NAME[st]}` : STEP_NAME[st]}</T>
              </View>
            );
          })}
        </Card>
      ) : (
        <Card style={{ backgroundColor: t.redSoft }}>
          <T color={t.redInk} style={{ fontFamily: font.bold }}>Bron bekor qilindi</T>
          {o.cancel_reason ? <T color={t.redInk}>{o.cancel_reason}</T> : null}
        </Card>
      )}

      {o.status === 'changed' ? (
        <Card style={{ backgroundColor: t.orangeSoft, gap: 10 }}>
          <T style={{ fontFamily: font.bold }} color={t.orangeInk}>{S.shop} bronni o'zgartirdi</T>
          {o.merchant_note ? <T color={t.orangeInk}>{o.merchant_note}</T> : null}
          <T color={t.orangeInk}>Yangi summa: {money(o.total)}. Rozimisiz?</T>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button title="Rad etish" kind="secondary" disabled={busy} onPress={cancel} style={{ flex: 1 }} />
            <Button title="Roziman" icon="check" loading={busy} onPress={() => void act('accept')} style={{ flex: 1.4 }} />
          </View>
        </Card>
      ) : null}

      {showCode && o.code ? (
        <Card style={{ alignItems: 'center', backgroundColor: t.ink, gap: 4 }}>
          <T color={t.onInk} kind="small">{o.delivery_type === 'pickup' ? `${S.shop}da sotuvchiga ayting` : 'Kuryer kelganda ayting'}</T>
          <Text style={[s.code, { color: t.onInk }]}>{o.code}</Text>
          <T color={t.onInk} kind="small">Mahsulotni olmaguningizcha kodni hech kimga bermang</T>
        </Card>
      ) : null}

      {o.delivery_type === 'platform' && active && o.status !== 'pending' && o.status !== 'changed' ? (
        o.courier ? <CourierCard o={o} /> : <Card><T kind="muted">Kuryer qidirilmoqda…</T></Card>
      ) : null}

      <Card style={{ gap: 10 }}>
        <Pressable onPress={() => router.push({ pathname: '/market/shop/[id]', params: { id: String(o.merchant.id) } })}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Thumb url={o.merchant.logo_url} icon="shop" size={44} />
          <View style={{ flex: 1 }}>
            <T style={{ fontFamily: font.bold }}>{o.merchant.name}</T>
            <T kind="small" numberOfLines={2}>{o.merchant.address}</T>
          </View>
          {o.merchant.phone ? (
            <Pressable onPress={() => Linking.openURL(`tel:${o.merchant.phone}`)} hitSlop={8} style={[s.call, { backgroundColor: t.greenSoft }]}>
              <Icon n="call" size={20} color={t.greenInk} />
            </Pressable>
          ) : null}
        </Pressable>
        {o.delivery_type === 'pickup' && active ? (
          <Button title={`${S.shop}ga yo'l`} icon="nav" kind="secondary"
            onPress={() => Linking.openURL(`https://yandex.uz/maps/?rtext=~${o.merchant.lat},${o.merchant.lng}&rtt=auto`)} />
        ) : null}
      </Card>

      <Card style={{ gap: 10 }}>
        {o.items.map((it) => {
          const diff = num(it.qty) !== num(it.asked_qty) || num(it.price) !== num(it.asked_price);
          return (
            <View key={it.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, opacity: num(it.qty) === 0 ? 0.5 : 1 }}>
              <Thumb url={it.image_url} icon="package" size={40} />
              <View style={{ flex: 1 }}>
                <T numberOfLines={2}>{it.name}</T>
                <T kind="small">{qtyText(it.qty)} {it.unit} × {money(it.price)}</T>
                {diff ? <T kind="small" color={t.orangeInk}>So'ragansiz: {qtyText(it.asked_qty)} × {money(it.asked_price)}</T> : null}
                {it.substitute ? <T kind="small" color={t.orangeInk} style={{ fontFamily: font.bold }}>↔ O'rniga: {it.substitute}</T> : null}
              </View>
              <T style={{ fontFamily: font.bold }}>{money(num(it.qty) * num(it.price))}</T>
            </View>
          );
        })}
        <View style={s.line}><T kind="muted">Mahsulotlar</T><T>{money(o.items_total)}</T></View>
        {num(o.delivery_fee) > 0 ? <View style={s.line}><T kind="muted">Yetkazish</T><T>{money(o.delivery_fee)}</T></View> : null}
        <View style={s.line}><T style={{ fontFamily: font.heavy, fontSize: 18 }}>Jami</T><T style={{ fontFamily: font.heavy, fontSize: 18 }}>{money(o.total)}</T></View>
        {changed && o.status !== 'changed' ? <T kind="small">{S.shop} ba'zi mahsulotlarni o'zgartirgan</T> : null}
        {o.address ? <T kind="small">📍 {o.address}</T> : null}
      </Card>

      {o.prescription_url ? (
        <Card style={{ gap: 8 }}>
          <T style={{ fontFamily: font.bold }}>Retsept</T>
          <Image source={imageSrc(o.prescription_url)} style={{ width: '100%', height: 180, borderRadius: 12 }} resizeMode="contain" />
        </Card>
      ) : null}

      {active ? (
        <Button title="Chat" icon="chat" kind="secondary"
          onPress={() => router.push({ pathname: '/market/chat/[id]', params: { id: String(o.id), name: o.merchant.name } })} />
      ) : null}
      {o.status === 'completed' && !o.rating ? <RateCard o={o} onDone={() => void q.refetch()} /> : null}
      {o.rating ? <T kind="small" style={{ textAlign: 'center' }}>Baholaganingiz uchun rahmat!</T> : null}
      {['completed', 'cancelled'].includes(o.status) ? (
        <Button title="Qayta buyurtma" icon="cart" kind="secondary" loading={busy} onPress={() => void reorder()} />
      ) : null}
      <ErrorNote error={error} />
      {['pending', 'confirmed'].includes(o.status) ? (
        <Button title="Bronni bekor qilish" kind="danger" loading={busy} onPress={cancel} />
      ) : null}
    </Screen>
  );
}

function CourierCard({ o }: { o: MarketOrder }) {
  const t = useTheme();
  const map = useRef<MapHandle>(null);
  const c = o.courier!;
  const markers: MapMarker[] = [
    { id: 'shop', type: 'pickup', lat: o.merchant.lat, lng: o.merchant.lng },
    ...(o.lat != null && o.lng != null ? [{ id: 'home', type: 'dropoff' as const, lat: o.lat, lng: o.lng }] : []),
    ...(c.lat != null && c.lng != null ? [{ id: 'courier', type: 'driver' as const, lat: c.lat, lng: c.lng }] : []),
  ];
  useEffect(() => { map.current?.fit(); }, [c.lat, c.lng]);
  return (
    <Card style={{ gap: 10, padding: 0, overflow: 'hidden' }}>
      <View style={{ height: 200 }}>
        <MapView ref={map} initial={{ lat: o.merchant.lat, lng: o.merchant.lng }} markers={markers} onReady={() => map.current?.fit()} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, paddingTop: 4 }}>
        <View style={{ flex: 1 }}>
          <T style={{ fontFamily: font.bold }}>{c.first_name} · kuryer</T>
          <T kind="small">{[c.vehicle, c.color, c.plate].filter(Boolean).join(' · ')}{c.rating ? ` · ★ ${Number(c.rating).toFixed(1)}` : ''}</T>
        </View>
        {c.phone ? (
          <Pressable onPress={() => Linking.openURL(`tel:${c.phone}`)} hitSlop={8} style={[s.call, { backgroundColor: t.greenSoft }]}>
            <Icon n="call" size={20} color={t.greenInk} />
          </Pressable>
        ) : null}
      </View>
    </Card>
  );
}

function Stars({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable key={n} onPress={() => onChange(n)} hitSlop={4}><Icon n="star" size={32} filled={n <= value} color={n <= value ? '#f5a524' : t.faint} /></Pressable>
      ))}
    </View>
  );
}

function RateCard({ o, onDone }: { o: MarketOrder; onDone: () => void }) {
  const [shop, setShop] = useState(0);
  const [courier, setCourier] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const withCourier = o.delivery_type === 'platform' && !!o.courier;
  const send = async () => {
    setBusy(true);
    try {
      await api(`/market/orders/${o.id}/rate`, { method: 'POST', body: { merchant_stars: shop || null, courier_stars: courier || null, comment: comment.trim() || null } });
      onDone();
    } catch (e) { setError(e instanceof Error ? e.message : 'Xatolik'); } finally { setBusy(false); }
  };
  return (
    <Card style={{ gap: 10 }}>
      <T kind="h2">Baholang</T>
      <T kind="small">{SECTIONS[o.merchant.section ?? 'market'].shop}</T>
      <Stars value={shop} onChange={setShop} />
      {withCourier ? <><T kind="small">Kuryer</T><Stars value={courier} onChange={setCourier} /></> : null}
      <Input value={comment} onChangeText={setComment} placeholder="Izoh (ixtiyoriy)" maxLength={500} />
      <ErrorNote error={error} />
      <Button title="Yuborish" icon="send" loading={busy} disabled={!shop && !courier} onPress={send} />
    </Card>
  );
}

const s = StyleSheet.create({
  dot: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  code: { fontFamily: font.heavy, fontSize: 44, letterSpacing: 12 },
  call: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
