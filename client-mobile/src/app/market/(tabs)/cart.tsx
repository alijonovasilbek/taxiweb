/** Savat va bron: mahsulotlar, topshirish usuli (o'zi olib ketish / yetkazish), manzil, izoh va jami summa. */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { api, upload } from '../../../api/client';
import { fileForm, pickPhoto } from '../../../lib/photo';
import { useMe } from '../../../api/hooks';
import {
  cartIn, maxQty, mk, num, openText, SECTIONS, step, useCart, useMerchant, useSection, type DeliveryType, type MarketOrder,
} from '../../../api/market';
import { Thumb } from '../../../components/Thumb';
import { Chips, Field, Input } from '../../../components/form';
import { PlacePicker, type Place } from '../../../components/PlacePicker';
import { Button, Card, Empty, ErrorNote, Icon, LoadState, money, Screen, T } from '../../../components/ui';
import { font, useTheme } from '../../../theme';

export default function Cart() {
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const me = useMe();
  const section = useSection();
  const S = SECTIONS[section];
  const cart = useCart();
  const mine = cartIn(cart.merchant, section);
  const shop = useMerchant(mine ? cart.merchant!.id : 0);
  const m = shop.data;
  const fresh = (pid: number) => m?.products.find((p) => p.id === pid);
  // Savat kunlab turishi mumkin: narx va mavjudlik do'konning hozirgi ma'lumotidan olinadi
  const lines = Object.values(cart.lines).map((l) => ({ ...l, product: fresh(l.product.id) ?? l.product }));
  const gone = (pid: number) => !!m && !fresh(pid)?.in_stock;
  const options: { value: DeliveryType; label: string }[] = m ? [
    m.pickup && { value: 'pickup' as const, label: "O'zim olib ketaman" },
    m.platform_delivery && { value: 'platform' as const, label: 'Kuryer yetkazsin' },
    m.own_delivery && { value: 'own' as const, label: `${S.shop} yetkazsin` },
  ].filter(Boolean) as { value: DeliveryType; label: string }[] : [];
  const [mode, setMode] = useState<DeliveryType | null>(null);
  const delivery = options.find((x) => x.value === mode)?.value ?? options[0]?.value ?? 'pickup';
  const [place, setPlace] = useState<Place | null>(null);
  const [comment, setComment] = useState('');
  const [phoneInput, setPhone] = useState<string | null>(null);
  const phone = phoneInput ?? me.data?.phone ?? '';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rx, setRx] = useState<{ uri: string; token: string } | null>(null);
  const [rxBusy, setRxBusy] = useState(false);
  const needsRx = lines.some((l) => l.product.rx_required);
  const pickRx = (source: 'camera' | 'library') => async () => {
    try {
      const f = await pickPhoto(source);
      if (!f) return;
      setRxBusy(true);
      const r = await upload<{ token: string }>('/market/prescriptions', fileForm({}, f));
      setRx({ uri: f.uri, token: r.token });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Retsept yuklanmadi');
    } finally {
      setRxBusy(false);
    }
  };

  const needsPlace = delivery !== 'pickup';
  const quote = useQuery({
    queryKey: ['market-quote', m?.id, delivery, place?.lat, place?.lng],
    enabled: !!m && needsPlace && !!place,
    queryFn: () => api<{ delivery_fee: number; distance_km: number | null }>('/market/quote', {
      method: 'POST', body: { merchant_id: m!.id, delivery_type: delivery, lat: place!.lat, lng: place!.lng },
    }),
  });
  const fee = needsPlace && place ? quote.data ?? null : null;

  if (!mine || !lines.length) {
    return (
      <Screen>
        <T kind="title">Savat</T>
        <Empty icon="cart" title="Savat bo'sh" text={S.pickHint} />
        <Button title={`${S.shops}ni ko'rish`} icon={S.icon} kind="secondary" onPress={() => router.navigate(S.base)} />
      </Screen>
    );
  }

  const items = lines.reduce((a, l) => a + (gone(l.product.id) ? 0 : num(l.product.price) * l.qty), 0);
  const missing = lines.some((l) => gone(l.product.id));
  const deliveryFee = needsPlace ? fee?.delivery_fee ?? 0 : 0;
  const minOrder = num(m?.min_order);

  const submit = async () => {
    if (!m) return;
    if (needsPlace && !place) return setError('Yetkazish manzilini tanlang');
    if (missing) return setError('Ba’zi mahsulotlar tugagan — ularni savatdan olib tashlang');
    if (needsPlace && !fee) return setError('Yetkazish narxi hali hisoblanmadi');
    if (needsRx && !rx) return setError('Retseptli dori bor — shifokor retseptining rasmini yuklang');
    setBusy(true);
    setError(null);
    try {
      const o = await api<MarketOrder>('/market/orders', {
        method: 'POST',
        body: {
          merchant_id: m.id, delivery_type: delivery,
          items: lines.map((l) => ({ product_id: l.product.id, qty: l.qty, note: l.note || null })),
          address: needsPlace ? place?.address : null, lat: needsPlace ? place?.lat : null, lng: needsPlace ? place?.lng : null,
          phone: phone || null, comment: comment.trim() || null, prescription: rx?.token ?? null,
        },
      });
      cart.clear();
      void qc.invalidateQueries({ queryKey: mk.orders });
      router.replace({ pathname: '/market/order/[id]', params: { id: String(o.id) } });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Bron yuborilmadi');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <T kind="title">Savat</T>
      <Pressable onPress={() => router.push({ pathname: '/market/shop/[id]', params: { id: String(cart.merchant!.id) } })}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon n={S.icon} size={18} color={t.primaryInk} />
        <T style={{ fontFamily: font.bold, flex: 1 }}>{cart.merchant!.name}</T>
        <T kind="small" color={t.primaryInk}>+ qo'shish</T>
      </Pressable>
      <Card style={{ gap: 12 }}>
        {lines.map((l) => {
          const st = step(l.product.unit);
          const cap = maxQty(l.product);
          const off = gone(l.product.id);
          const set = (q: number) => {
            if (q > cap) return Alert.alert('Qoldiq yetarli emas', `Faqat ${cap} ${l.product.unit} qolgan`);
            cart.set(cart.merchant!, l.product, Math.round(q * 100) / 100);
          };
          return (
            <View key={l.product.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, opacity: off ? 0.7 : 1 }}>
              <Thumb url={l.product.image_url} icon={S.item} size={48} />
              <View style={{ flex: 1 }}>
                <T style={{ fontFamily: font.semibold }} numberOfLines={2}>{l.product.name}</T>
                {off ? <T kind="small" color={t.redInk}>Tugagan — olib tashlang</T>
                  : <T kind="small">{money(num(l.product.price) * l.qty)}{l.product.rx_required ? ' · Rx retsept' : ''}</T>}
              </View>
              <View style={[s.stepper, { backgroundColor: t.fill }]}>
                <Pressable onPress={() => set(off ? 0 : l.qty - st)} hitSlop={6} style={s.stepBtn} accessibilityLabel="Kamaytirish"><Icon n={off || l.qty - st <= 0 ? 'trash' : 'minus'} size={17} /></Pressable>
                <Text style={[s.qty, { color: t.text }]}>{l.qty}</Text>
                {off ? null : <Pressable onPress={() => set(l.qty + st)} hitSlop={6} style={s.stepBtn} accessibilityLabel="Ko'paytirish"><Icon n="plus" size={17} /></Pressable>}
              </View>
            </View>
          );
        })}
      </Card>
      {!m ? <LoadState error={shop.error} busy={shop.isFetching} onRetry={() => void shop.refetch()} /> : null}
      {needsRx ? (
        <Card style={{ gap: 10, borderColor: rx ? t.green : t.orange, borderWidth: 1.5 }}>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <Icon n="doc" size={20} color={rx ? t.green : t.orangeInk} />
            <T style={{ fontFamily: font.bold, flex: 1 }}>{rx ? 'Retsept yuklandi' : 'Retsept kerak'}</T>
          </View>
          <T kind="small">Savatda retsept bilan beriladigan dori bor. Shifokor retseptini rasmga oling — uni faqat dorixona ko'radi.</T>
          {rx ? <Image source={{ uri: rx.uri }} style={{ width: '100%', height: 160, borderRadius: 12 }} resizeMode="cover" /> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title={rx ? 'Qayta olish' : 'Suratga olish'} icon="camera" kind="secondary" loading={rxBusy} onPress={pickRx('camera')} style={{ flex: 1 }} />
            <Button title="Galereya" icon="image" kind="secondary" disabled={rxBusy} onPress={pickRx('library')} style={{ flex: 1 }} />
          </View>
        </Card>
      ) : null}
      {options.length > 1 ? (
        <Field label="Qanday olasiz?"><Chips items={options} value={delivery} onChange={(v) => setMode(v)} /></Field>
      ) : <T kind="small">{options[0]?.label}</T>}
      {needsPlace ? <PlacePicker label="Yetkazish manzili" value={place} onChange={setPlace} /> : (
        m ? <Card><T kind="small">Olib ketish manzili</T><T>{m.address}</T></Card> : null
      )}
      <Field label="Izoh (ixtiyoriy)"><Input value={comment} onChangeText={setComment} multiline maxLength={500} placeholder={section === 'pharmacy' ? "Masalan: retseptim bor, analogi ham bo'ladi" : 'Masalan: nonni yangi uzilganidan'} /></Field>
      <Field label="Telefon"><Input value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+998 90 123 45 67" maxLength={20} /></Field>
      <Card style={{ gap: 6 }}>
        <View style={s.line}><T kind="muted">Mahsulotlar</T><T>{money(items)}</T></View>
        {needsPlace ? <View style={s.line}><T kind="muted">Yetkazish{fee?.distance_km ? ` · ${fee.distance_km} km` : ''}</T><T>{!place ? 'manzilni tanlang' : fee ? money(deliveryFee) : quote.error ? 'hisoblanmadi' : 'hisoblanmoqda…'}</T></View> : null}
        <View style={s.line}><T style={{ fontFamily: font.heavy, fontSize: 18 }}>Jami</T><T style={{ fontFamily: font.heavy, fontSize: 18 }}>{money(items + deliveryFee)}</T></View>
        <T kind="small">To'lov mahsulotni olganda — naqd yoki karta orqali. {S.shop} mavjudligini tasdiqlagach xabar olasiz.</T>
      </Card>
      {needsPlace && place && quote.error ? (
        <>
          <ErrorNote error={quote.error} />
          <Button title="Yetkazish narxini qayta hisoblash" kind="secondary" loading={quote.isFetching} onPress={() => void quote.refetch()} />
        </>
      ) : null}
      {m && items < minOrder ? <T kind="small" color={t.orangeInk} style={{ textAlign: 'center' }}>Minimal buyurtma {money(minOrder)} — yana {money(minOrder - items)} lik mahsulot qo'shing</T> : null}
      <ErrorNote error={error} />
      <Button title="Bron qilish" icon="check" loading={busy} onPress={submit} disabled={!m?.open_now || items < minOrder} />
      {m && !m.open_now ? <T kind="small" style={{ textAlign: 'center' }}>{S.shop} hozir yopiq. {openText(m)}</T> : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  stepper: { flexDirection: 'row', alignItems: 'center', borderRadius: 18, height: 36 },
  stepBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  qty: { fontFamily: font.heavy, fontSize: 15, minWidth: 24, textAlign: 'center' },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
