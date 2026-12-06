/** Do'kon sahifasi: ma'lumot, bo'limlar, mahsulotlar va savatga qo'shish (soni +/−). */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { cartCount, cartTotal, num, step, useCart, useMerchant, type Product } from '../../../api/market';
import { Badge, Empty, Icon, money, T } from '../../../components/ui';
import { font, useTheme } from '../../../theme';
import { Thumb } from '../../../components/Thumb';

export default function ShopPage() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string; focus?: string }>();
  const shop = useMerchant(Number(id));
  const cart = useCart();
  const [section, setSection] = useState<string | null>(null);
  const m = shop.data;

  const products = useMemo(() => (m?.products ?? []).filter((p) => !section || p.section === section), [m, section]);
  const groups = useMemo(() => {
    const map = new Map<string, Product[]>();
    products.forEach((p) => { const k = p.section || 'Boshqa'; map.set(k, [...(map.get(k) ?? []), p]); });
    return [...map.entries()];
  }, [products]);

  const change = (p: Product, qty: number) => {
    if (!m) return;
    const apply = () => cart.set({ id: m.id, name: m.name }, p, Math.round(qty * 100) / 100);
    if (cart.merchant && cart.merchant.id !== m.id && qty > 0) {
      Alert.alert('Savatda boshqa do‘kon mahsulotlari bor', `«${cart.merchant.name}» savati tozalanib, yangi savat boshlansinmi? Bir bron — bitta do'kondan.`, [
        { text: 'Yo‘q', style: 'cancel' }, { text: 'Ha, tozalash', style: 'destructive', onPress: apply },
      ]);
      return;
    }
    apply();
  };
  const inCart = cart.merchant?.id === m?.id;

  if (shop.isLoading) return <View style={{ flex: 1, backgroundColor: t.bg }} />;
  if (!m) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top + 40 }}>
        <Empty icon="shop" title="Do'kon topilmadi" text="U yopilgan yoki vaqtincha ishlamayapti" />
      </View>
    );
  }
  const modes = [m.pickup && "O'zi olib ketish", (m.platform_delivery || m.own_delivery) && 'Yetkazib berish'].filter(Boolean).join(' · ');
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: 130, gap: 14 }}
        stickyHeaderIndices={m.sections.length > 1 ? [2] : undefined}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={[s.round, { backgroundColor: t.card, borderColor: t.line }]}>
          <Icon n="back" size={22} />
        </Pressable>
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            <Thumb url={m.logo_url} icon="shop" size={76} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={[s.name, { color: t.text }]}>{m.name}</Text>
              <T kind="small">{m.category || "Do'kon"}{m.distance_km != null ? ` · ${m.distance_km} km` : ''}</T>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                <Badge text={m.open_now ? `Ochiq · ${String(m.work_to).slice(0, 5)} gacha` : `Yopiq · ${String(m.work_from).slice(0, 5)} da ochiladi`} tone={m.open_now ? 'green' : 'neutral'} />
                {m.rating_count ? <Badge text={`★ ${Number(m.rating).toFixed(1)} (${m.rating_count})`} tone="orange" /> : null}
              </View>
            </View>
          </View>
          {m.description ? <T kind="muted">{m.description}</T> : null}
          <Pressable onPress={() => Linking.openURL(`https://yandex.uz/maps/?pt=${m.lng},${m.lat}&z=17&l=map`)} style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
            <Icon n="pin" size={16} color={t.primary} /><T kind="small" style={{ flex: 1 }} numberOfLines={2}>{m.address}</T>
          </Pressable>
          <T kind="small">{modes}{num(m.min_order) > 0 ? ` · minimal buyurtma ${money(m.min_order)}` : ''}</T>
        </View>
        {m.sections.length > 1 ? (
          <View style={{ backgroundColor: t.bg, paddingVertical: 6 }}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {[null, ...m.sections].map((sec) => {
                const on = section === sec;
                return (
                  <Pressable key={sec ?? 'all'} onPress={() => setSection(sec)} style={[s.chip, { backgroundColor: on ? t.ink : t.card, borderColor: on ? t.ink : t.line }]}>
                    <Text style={[s.chipText, { color: on ? t.onInk : t.text }]}>{sec ?? 'Hammasi'}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : <View />}
        {!m.products.length ? <Empty icon="package" title="Hali mahsulot qo'shilmagan" /> : null}
        {groups.map(([sec, list]) => (
          <View key={sec} style={{ gap: 10 }}>
            {m.sections.length ? <T kind="label">{sec}</T> : null}
            {list.map((p) => {
              const qty = inCart ? cart.lines[p.id]?.qty ?? 0 : 0;
              const st = step(p.unit);
              return (
                <View key={p.id} style={[s.prod, { backgroundColor: t.card, borderColor: qty ? t.primary : t.lineSoft, opacity: p.in_stock ? 1 : 0.5 }]}>
                  <Thumb url={p.image_url} icon="package" size={72} />
                  <View style={{ flex: 1, gap: 3 }}>
                    <T style={{ fontFamily: font.bold }} numberOfLines={2}>{p.name}</T>
                    {p.description ? <T kind="small" numberOfLines={2}>{p.description}</T> : null}
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
                      <T style={{ fontFamily: font.heavy, fontSize: 16 }}>{money(p.price)}</T>
                      <T kind="small">/ {p.unit}</T>
                      {num(p.old_price) > num(p.price) ? <T kind="small" style={{ textDecorationLine: 'line-through' }}>{money(p.old_price)}</T> : null}
                    </View>
                  </View>
                  {!p.in_stock ? <Badge text="Hozir yo'q" /> : qty ? (
                    <View style={[s.stepper, { backgroundColor: t.primarySoft }]}>
                      <Pressable onPress={() => change(p, qty - st)} hitSlop={6} style={s.stepBtn}><Icon n="minus" size={18} color={t.primary} /></Pressable>
                      <Text style={[s.qty, { color: t.primary }]}>{qty}</Text>
                      <Pressable onPress={() => change(p, qty + st)} hitSlop={6} style={s.stepBtn}><Icon n="plus" size={18} color={t.primary} /></Pressable>
                    </View>
                  ) : (
                    <Pressable onPress={() => change(p, st === 1 ? 1 : 1)} hitSlop={6} style={[s.add, { backgroundColor: t.primary }]} disabled={!m.open_now}>
                      <Icon n="plus" size={22} color={t.onPrimary} />
                    </Pressable>
                  )}
                </View>
              );
            })}
          </View>
        ))}
        {!m.open_now ? <T kind="muted" style={{ textAlign: 'center' }}>Do'kon hozir yopiq — ochilgach bron qilishingiz mumkin.</T> : null}
      </ScrollView>
      {inCart ? (
        <Pressable onPress={() => router.push('/market/cart')} style={[s.cartBar, { backgroundColor: t.primary, bottom: insets.bottom + 16 }]}>
          <Icon n="cart" size={22} color={t.onPrimary} />
          <Text style={[s.cartText, { color: t.onPrimary, flex: 1 }]}>Savat · {cartCount(cart.lines)} ta</Text>
          <Text style={[s.cartText, { color: t.onPrimary }]}>{money(cartTotal(cart.lines))}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  round: { width: 46, height: 46, borderRadius: 23, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  name: { fontFamily: font.heavy, fontSize: 24, letterSpacing: -0.4 },
  chip: { borderRadius: 18, borderWidth: 1, paddingHorizontal: 14, height: 36, justifyContent: 'center' },
  chipText: { fontFamily: font.semibold, fontSize: 14 },
  prod: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 20, borderWidth: 1.5, padding: 10 },
  add: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  stepper: { flexDirection: 'row', alignItems: 'center', borderRadius: 21, height: 42, paddingHorizontal: 4 },
  stepBtn: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  qty: { fontFamily: font.heavy, fontSize: 16, minWidth: 26, textAlign: 'center' },
  cartBar: { position: 'absolute', left: 16, right: 16, height: 58, borderRadius: 29, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, elevation: 6 },
  cartText: { fontFamily: font.heavy, fontSize: 15 },
});
