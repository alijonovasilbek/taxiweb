/** Do'kon sahifasi: ma'lumot, bo'limlar, mahsulotlar va savatga qo'shish (soni +/−). */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { cartCount, cartTotal, num, SECTIONS, step, useCart, useMerchant, type Product } from '../../../api/market';
import { Badge, Empty, Icon, money, T } from '../../../components/ui';
import { font, useTheme } from '../../../theme';
import { Cover, Thumb } from '../../../components/Thumb';

export default function ShopPage() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string; focus?: string }>();
  const shop = useMerchant(Number(id));
  const cart = useCart();
  const [section, setSection] = useState<string | null>(null);
  const { width } = useWindowDimensions();
  const cardW = (Math.min(width, 520) - 16 * 2 - 10) / 2;
  const m = shop.data;

  const products = useMemo(() => (m?.products ?? []).filter((p) => !section || p.section === section), [m, section]);
  const groups = useMemo(() => {
    const map = new Map<string, Product[]>();
    products.forEach((p) => { const k = p.section || 'Boshqa'; map.set(k, [...(map.get(k) ?? []), p]); });
    return [...map.entries()];
  }, [products]);

  const change = (p: Product, qty: number) => {
    if (!m) return;
    const apply = () => cart.set({ id: m.id, name: m.name, section: m.section ?? 'market' }, p, Math.round(qty * 100) / 100);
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
  const S = SECTIONS[m.section ?? 'market'];
  const icon = m.category_icon || S.icon;
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 130 }} stickyHeaderIndices={m.sections.length > 1 ? [2] : undefined}>
        <View>
          <Cover url={m.cover_url || m.logo_url} icon={icon} height={210 + insets.top} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.18)' }]} pointerEvents="none" />
          <Pressable onPress={() => router.back()} hitSlop={10} style={[s.round, { top: insets.top + 10, backgroundColor: t.card, borderColor: t.line }]}>
            <Icon n="back" size={22} />
          </Pressable>
        </View>
        <View style={{ paddingHorizontal: 16, gap: 10 }}>
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-end', marginTop: -34 }}>
            <View style={[s.logo, { borderColor: t.bg, backgroundColor: t.card }]}><Thumb url={m.logo_url} icon={icon} size={76} /></View>
            <View style={{ flex: 1, gap: 4, paddingBottom: 2 }}>
              <Text style={[s.name, { color: t.text }]} numberOfLines={2}>{m.name}</Text>
              <T kind="small">{m.category || S.shop}{m.distance_km != null ? ` · ${m.distance_km} km` : ''}</T>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            <Badge text={m.open_now ? `Ochiq · ${String(m.work_to).slice(0, 5)} gacha` : `Yopiq · ${String(m.work_from).slice(0, 5)} da ochiladi`} tone={m.open_now ? 'green' : 'neutral'} />
            {m.rating_count ? <Badge text={`★ ${Number(m.rating).toFixed(1)} (${m.rating_count})`} tone="orange" /> : null}
            {m.orders_done ? <Badge text={`${m.orders_done} ta bron`} tone="neutral" /> : null}
          </View>
          {m.description ? <T kind="muted">{m.description}</T> : null}
          <Pressable onPress={() => Linking.openURL(`https://yandex.uz/maps/?pt=${m.lng},${m.lat}&z=17&l=map`)} style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
            <Icon n="pin" size={16} color={t.primary} /><T kind="small" style={{ flex: 1 }} numberOfLines={2}>{m.address}</T>
            {m.phone ? (
              <Pressable onPress={() => Linking.openURL(`tel:${m.phone}`)} hitSlop={8} style={[s.call, { backgroundColor: t.primarySoft }]}>
                <Icon n="call" size={18} color={t.primary} />
              </Pressable>
            ) : null}
          </Pressable>
          <T kind="small">{modes}{num(m.min_order) > 0 ? ` · minimal buyurtma ${money(m.min_order)}` : ''}</T>
        </View>
        {m.sections.length > 1 ? (
          <View style={{ backgroundColor: t.bg, paddingVertical: 8, paddingTop: insets.top > 0 ? 8 : 8 }}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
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
        <View style={{ paddingHorizontal: 16, gap: 12 }}>
          {!m.products.length ? <Empty icon="package" title="Hali mahsulot qo'shilmagan" /> : null}
          {groups.map(([sec, list]) => (
            <View key={sec} style={{ gap: 10 }}>
              {m.sections.length ? <T kind="label">{sec}</T> : null}
              <View style={s.grid}>
                {list.map((p) => {
                  const qty = inCart ? cart.lines[p.id]?.qty ?? 0 : 0;
                  const st = step(p.unit);
                  const sale = num(p.old_price) > num(p.price);
                  return (
                    <View key={p.id} style={[s.prod, { width: cardW, backgroundColor: t.card, borderColor: qty ? t.primary : t.lineSoft, opacity: p.in_stock ? 1 : 0.5 }]}>
                      <View>
                        <Cover url={p.image_url} icon={S.item} height={cardW * 0.85} />
                        {sale ? (
                          <View style={[s.sale, { backgroundColor: t.primary }]}>
                            <Text style={s.saleText}>−{Math.round((1 - num(p.price) / num(p.old_price)) * 100)}%</Text>
                          </View>
                        ) : null}
                      </View>
                      <View style={{ padding: 10, gap: 4, flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4, flexWrap: 'wrap' }}>
                          <T style={{ fontFamily: font.heavy, fontSize: 16 }}>{money(p.price)}</T>
                          {sale ? <T kind="small" style={{ textDecorationLine: 'line-through' }}>{money(p.old_price)}</T> : null}
                        </View>
                        <T style={{ fontFamily: font.semibold, fontSize: 14 }} numberOfLines={2}>{p.name}</T>
                        <T kind="small" numberOfLines={1}>{p.description || `1 ${p.unit}`}</T>
                        <View style={{ flex: 1 }} />
                        {!p.in_stock ? <Badge text="Hozir yo'q" /> : qty ? (
                          <View style={[s.stepper, { backgroundColor: t.primarySoft }]}>
                            <Pressable onPress={() => change(p, qty - st)} hitSlop={6} style={s.stepBtn}><Icon n={qty - st <= 0 ? 'trash' : 'minus'} size={18} color={t.primary} /></Pressable>
                            <Text style={[s.qty, { color: t.primary }]}>{qty} {p.unit === 'dona' ? '' : p.unit}</Text>
                            <Pressable onPress={() => change(p, qty + st)} hitSlop={6} style={s.stepBtn}><Icon n="plus" size={18} color={t.primary} /></Pressable>
                          </View>
                        ) : (
                          <Pressable onPress={() => change(p, 1)} disabled={!m.open_now}
                            style={[s.add, { backgroundColor: m.open_now ? t.primary : t.fill }]}>
                            <Icon n="plus" size={18} color={m.open_now ? t.onPrimary : t.muted} />
                            <Text style={[s.addText, { color: m.open_now ? t.onPrimary : t.muted }]}>Savatga</Text>
                          </Pressable>
                        )}
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>
          ))}
          {!m.open_now ? <T kind="muted" style={{ textAlign: 'center' }}>{S.shop} hozir yopiq — ochilgach bron qilishingiz mumkin.</T> : null}
        </View>
      </ScrollView>
      {inCart ? (
        <Pressable onPress={() => router.navigate(`${S.base}/cart` as '/market/cart')} style={[s.cartBar, { backgroundColor: t.primary, bottom: insets.bottom + 16 }]}>
          <Icon n="cart" size={22} color={t.onPrimary} />
          <Text style={[s.cartText, { color: t.onPrimary, flex: 1 }]}>Savat · {cartCount(cart.lines)} ta</Text>
          <Text style={[s.cartText, { color: t.onPrimary }]}>{money(cartTotal(cart.lines))}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  round: { position: 'absolute', left: 16, width: 46, height: 46, borderRadius: 23, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  logo: { borderWidth: 4, borderRadius: 22, overflow: 'hidden' },
  call: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  name: { fontFamily: font.heavy, fontSize: 24, letterSpacing: -0.4 },
  chip: { borderRadius: 18, borderWidth: 1, paddingHorizontal: 14, height: 36, justifyContent: 'center' },
  chipText: { fontFamily: font.semibold, fontSize: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  prod: { borderRadius: 18, borderWidth: 1.5, overflow: 'hidden' },
  sale: { position: 'absolute', top: 8, left: 8, borderRadius: 10, paddingHorizontal: 7, paddingVertical: 3 },
  saleText: { color: '#fff', fontFamily: font.heavy, fontSize: 12 },
  add: { flexDirection: 'row', gap: 4, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  addText: { fontFamily: font.bold, fontSize: 14 },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 19, height: 38, paddingHorizontal: 2, marginTop: 6 },
  stepBtn: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  qty: { fontFamily: font.heavy, fontSize: 15, textAlign: 'center' },
  cartBar: { position: 'absolute', left: 16, right: 16, height: 58, borderRadius: 29, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, elevation: 6 },
  cartText: { fontFamily: font.heavy, fontSize: 15 },
});
