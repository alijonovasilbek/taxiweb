/**
 * Chortoq Market — bosh sahifa: mahsulot qidiruvi, kategoriyalar, yaqin do'konlar (ochiqlari oldin),
 * faol bronlar va savat.
 */
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ACTIVE_MARKET, cartCount, cartTotal, useCart, useCategories, useMarketOrders, useMerchants,
  useProductSearch, type Merchant,
} from '../../api/market';
import { myLocation } from '../../components/PlacePicker';
import { Thumb } from '../../components/Thumb';
import { Badge, Empty, Icon, IconTile, money, T } from '../../components/ui';
import { font, radius, useTheme } from '../../theme';

export default function MarketHome() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [cat, setCat] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const here = useQuery({ queryKey: ['market-here'], queryFn: () => myLocation().catch(() => null), staleTime: 5 * 60_000 });
  const cats = useCategories();
  const shops = useMerchants(cat, '', here.data);
  const found = useProductSearch(q.trim());
  const orders = useMarketOrders();
  const cart = useCart();
  const active = (orders.data ?? []).filter((o) => ACTIVE_MARKET.includes(o.status));
  const searching = q.trim().length >= 2;

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: 120, gap: 14 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={shops.isRefetching} colors={[t.primary]}
          onRefresh={() => { void shops.refetch(); void orders.refetch(); }} />}>
        <View style={s.head}>
          <Pressable onPress={() => router.back()} hitSlop={10} style={[s.round, { backgroundColor: t.card, borderColor: t.line }]}>
            <Icon n="back" size={22} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={[s.title, { color: t.text }]}>Market</Text>
            <T kind="small">Yaqin do'konlardan bron qiling</T>
          </View>
          <Pressable onPress={() => router.push('/market/orders')} hitSlop={6} style={[s.round, { backgroundColor: t.card, borderColor: t.line }]}>
            <Icon n="orders" size={21} />
            {active.length ? <View style={[s.dot, { backgroundColor: t.primary, borderColor: t.bg }]}><Text style={s.dotText}>{active.length}</Text></View> : null}
          </Pressable>
        </View>

        <View style={[s.search, { backgroundColor: t.card, borderColor: t.line }]}>
          <Icon n="search" size={20} color={t.muted} />
          <TextInput value={q} onChangeText={setQ} placeholder="Mahsulot yoki do'kon qidirish" placeholderTextColor={t.faint}
            style={[s.searchInput, { color: t.text }]} returnKeyType="search" />
          {q ? <Pressable onPress={() => setQ('')} hitSlop={8}><Icon n="close" size={18} color={t.muted} /></Pressable> : null}
        </View>

        {active.map((o) => (
          <Pressable key={o.id} onPress={() => router.push({ pathname: '/market/order/[id]', params: { id: String(o.id) } })}
            style={[s.active, { backgroundColor: t.ink }]}>
            <IconTile n="basket" bg={t.primary} color="#fff" size={44} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[s.activeTitle, { color: t.onInk }]}>{o.status_name}</Text>
              <Text style={[s.activeSub, { color: t.onInk }]} numberOfLines={1}>{o.merchant_name} · {money(o.total)}</Text>
            </View>
            <Icon n="next" size={18} color={t.onInk} />
          </Pressable>
        ))}

        {searching ? (
          <>
            <T kind="label">Mahsulotlar</T>
            {found.data?.length === 0 ? <Empty icon="search" title="Hech narsa topilmadi" text="Boshqa so'z bilan qidirib ko'ring" /> : null}
            {(found.data ?? []).map((p) => (
              <Pressable key={p.id} onPress={() => router.push({ pathname: '/market/shop/[id]', params: { id: String(p.merchant_id), focus: String(p.id) } })}
                style={[s.found, { backgroundColor: t.card, borderColor: t.lineSoft }]}>
                <Thumb url={p.image_url} icon="package" size={52} />
                <View style={{ flex: 1, gap: 2 }}>
                  <T style={{ fontFamily: font.bold }} numberOfLines={1}>{p.name}</T>
                  <T kind="small" numberOfLines={1}>{p.merchant_name}{p.distance_km != null ? ` · ${p.distance_km} km` : ''}{p.open_now ? '' : ' · yopiq'}</T>
                </View>
                <T style={{ fontFamily: font.heavy }}>{money(p.price)}</T>
              </Pressable>
            ))}
          </>
        ) : (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }}
              contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
              <CatChip label="Hammasi" icon="grid" on={cat === null} onPress={() => setCat(null)} />
              {(cats.data ?? []).filter((c) => c.shops > 0).map((c) => (
                <CatChip key={c.id} label={c.name} icon={c.icon || 'shop'} on={cat === c.id} onPress={() => setCat(cat === c.id ? null : c.id)} />
              ))}
            </ScrollView>
            <T kind="label">Do'konlar</T>
            {shops.isLoading ? <T kind="muted">Yuklanmoqda…</T> : null}
            {shops.data?.length === 0 ? (
              <Empty icon="shop" title="Yaqin atrofda do'kon yo'q" text="Do'konlar ulanishi bilan shu yerda paydo bo'ladi" />
            ) : null}
            {(shops.data ?? []).map((m) => <ShopCard key={m.id} m={m} />)}
          </>
        )}
      </ScrollView>

      {cart.merchant ? (
        <Pressable onPress={() => router.push('/market/cart')} style={[s.cartBar, { backgroundColor: t.primary, bottom: insets.bottom + 16 }]}>
          <Icon n="cart" size={22} color={t.onPrimary} />
          <Text style={[s.cartText, { color: t.onPrimary }]} numberOfLines={1}>Savat · {cart.merchant.name}</Text>
          <Text style={[s.cartText, { color: t.onPrimary }]}>{cartCount(cart.lines)} · {money(cartTotal(cart.lines))}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function ShopCard({ m }: { m: Merchant }) {
  const t = useTheme();
  const router = useRouter();
  const rating = Number(m.rating);
  return (
    <Pressable onPress={() => router.push({ pathname: '/market/shop/[id]', params: { id: String(m.id) } })}
      style={({ pressed }) => [s.shop, { backgroundColor: t.card, borderColor: t.lineSoft, opacity: m.open_now ? 1 : 0.6 }, pressed && { transform: [{ scale: 0.99 }] }]}>
      <Thumb url={m.logo_url} icon="shop" size={64} />
      <View style={{ flex: 1, gap: 3 }}>
        <T style={{ fontFamily: font.heavy, fontSize: 16 }} numberOfLines={1}>{m.name}</T>
        <T kind="small" numberOfLines={1}>{m.category || "Do'kon"}{m.distance_km != null ? ` · ${m.distance_km} km` : ''}</T>
        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          {m.rating_count ? <T kind="small" color={t.text}>★ {rating.toFixed(1)}</T> : null}
          <Badge text={m.open_now ? 'Ochiq' : `Yopiq · ${String(m.work_from).slice(0, 5)} da ochiladi`} tone={m.open_now ? 'green' : 'neutral'} />
          {m.platform_delivery || m.own_delivery ? <Badge text="Yetkazadi" tone="brand" /> : null}
        </View>
      </View>
      <Icon n="next" size={18} color={t.muted} />
    </Pressable>
  );
}

function CatChip({ label, icon, on, onPress }: { label: string; icon: string; on: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} style={[s.chip, { backgroundColor: on ? t.primary : t.card, borderColor: on ? t.primary : t.line }]}>
      <Icon n={icon} size={17} color={on ? t.onPrimary : t.text} />
      <Text style={[s.chipText, { color: on ? t.onPrimary : t.text }]}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontFamily: font.heavy, fontSize: 28, letterSpacing: -0.6 },
  round: { width: 46, height: 46, borderRadius: 23, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', top: -2, right: -2, minWidth: 18, height: 18, borderRadius: 9, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  dotText: { color: '#fff', fontFamily: font.bold, fontSize: 10 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: radius.md, borderWidth: 1, paddingHorizontal: 14, height: 50 },
  searchInput: { flex: 1, fontFamily: font.medium, fontSize: 15 },
  active: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 22, padding: 14 },
  activeTitle: { fontFamily: font.bold, fontSize: 16 },
  activeSub: { fontFamily: font.medium, fontSize: 13, opacity: 0.75 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 20, borderWidth: 1, paddingHorizontal: 14, height: 40 },
  chipText: { fontFamily: font.semibold, fontSize: 14 },
  shop: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 22, borderWidth: 1, padding: 12 },
  found: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18, borderWidth: 1, padding: 10 },
  cartBar: { position: 'absolute', left: 16, right: 16, height: 58, borderRadius: 29, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, elevation: 6 },
  cartText: { fontFamily: font.heavy, fontSize: 15, flexShrink: 1 },
});
