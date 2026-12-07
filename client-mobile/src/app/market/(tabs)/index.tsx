/**
 * Market / Dorixonalar — bosh sahifa: mahsulot qidiruvi, kategoriyalar, yaqin do'konlar (ochiqlari oldin)
 * va faol bronlar. Bo'lim yo'ldan olinadi (/market yoki /pharmacy).
 */
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ACTIVE_MARKET, ofSection, SECTIONS, useCategories, useMarketOrders, useMerchants,
  useProductSearch, useSection, type Merchant,
} from '../../../api/market';
import { myLocation } from '../../../components/PlacePicker';
import { Cover, Thumb } from '../../../components/Thumb';
import { Badge, Empty, Icon, IconTile, money, T, TAB_SPACE } from '../../../components/ui';
import { font, radius, useTheme } from '../../../theme';

export default function MarketHome() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const section = useSection();
  const S = SECTIONS[section];
  const [cat, setCat] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const here = useQuery({ queryKey: ['market-here'], queryFn: () => myLocation().catch(() => null), staleTime: 5 * 60_000 });
  const cats = useCategories(section);
  const shops = useMerchants(section, cat, '', here.data);
  const found = useProductSearch(q.trim(), section);
  const orders = useMarketOrders();
  const active = ofSection(orders.data, section).filter((o) => ACTIVE_MARKET.includes(o.status));
  const searching = q.trim().length >= 2;

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: TAB_SPACE + 24, gap: 14 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={shops.isRefetching} colors={[t.primary]}
          onRefresh={() => { void shops.refetch(); void orders.refetch(); }} />}>
        <View style={s.head}>
          <Pressable onPress={() => router.back()} hitSlop={10} style={[s.round, { backgroundColor: t.card, borderColor: t.line }]}>
            <Icon n="back" size={22} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={[s.title, { color: t.text }]}>{S.title}</Text>
            <T kind="small">{S.sub}</T>
          </View>
        </View>

        <View style={[s.search, { backgroundColor: t.card, borderColor: t.line }]}>
          <Icon n="search" size={20} color={t.muted} />
          <TextInput value={q} onChangeText={setQ} placeholder={S.search} placeholderTextColor={t.faint}
            style={[s.searchInput, { color: t.text }]} returnKeyType="search" />
          {q ? <Pressable onPress={() => setQ('')} hitSlop={8}><Icon n="close" size={18} color={t.muted} /></Pressable> : null}
        </View>

        {active.map((o) => (
          <Pressable key={o.id} onPress={() => router.push({ pathname: '/market/order/[id]', params: { id: String(o.id) } })}
            style={[s.active, { backgroundColor: t.ink }]}>
            <IconTile n={section === 'pharmacy' ? 'medkit' : 'basket'} bg={t.primary} color="#fff" size={44} />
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
                <Thumb url={p.image_url} icon={S.item} size={52} />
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
                <CatChip key={c.id} label={c.name} icon={c.icon || S.icon} on={cat === c.id} onPress={() => setCat(cat === c.id ? null : c.id)} />
              ))}
            </ScrollView>
            <T kind="label">{S.shops}</T>
            {shops.isLoading ? <T kind="muted">Yuklanmoqda…</T> : null}
            {shops.data?.length === 0 ? (
              <Empty icon={S.icon} title={S.empty} text={S.emptyText} />
            ) : null}
            {(shops.data ?? []).map((m) => <ShopCard key={m.id} m={m} />)}
          </>
        )}
      </ScrollView>

    </View>
  );
}

function ShopCard({ m }: { m: Merchant }) {
  const t = useTheme();
  const router = useRouter();
  const S = SECTIONS[useSection()];
  const rating = Number(m.rating);
  return (
    <Pressable onPress={() => router.push({ pathname: '/market/shop/[id]', params: { id: String(m.id) } })}
      style={({ pressed }) => [s.shop, { backgroundColor: t.card, borderColor: t.lineSoft, opacity: m.open_now ? 1 : 0.65 }, pressed && { transform: [{ scale: 0.99 }] }]}>
      <Cover url={m.cover_url || m.logo_url} icon={m.category_icon || S.icon} height={140} />
      <View style={s.shopBody}>
        <View style={[s.logo, { borderColor: t.card, backgroundColor: t.card }]}>
          <Thumb url={m.logo_url} icon={m.category_icon || S.icon} size={52} />
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <T style={{ fontFamily: font.heavy, fontSize: 17 }} numberOfLines={1}>{m.name}</T>
          <T kind="small" numberOfLines={1}>
            {m.category || S.shop}{m.distance_km != null ? ` · ${m.distance_km} km` : ''}{m.rating_count ? ` · ★ ${rating.toFixed(1)}` : ''}
          </T>
          <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginTop: 2 }}>
            <Badge text={m.open_now ? `Ochiq · ${String(m.work_to).slice(0, 5)} gacha` : `Yopiq · ${String(m.work_from).slice(0, 5)} da ochiladi`} tone={m.open_now ? 'green' : 'neutral'} />
            {m.platform_delivery || m.own_delivery ? <Badge text="Yetkazadi" tone="brand" /> : null}
            {m.pickup ? <Badge text="Olib ketish" tone="neutral" /> : null}
          </View>
        </View>
      </View>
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
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: radius.md, borderWidth: 1, paddingHorizontal: 14, height: 50 },
  searchInput: { flex: 1, fontFamily: font.medium, fontSize: 15 },
  active: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 22, padding: 14 },
  activeTitle: { fontFamily: font.bold, fontSize: 16 },
  activeSub: { fontFamily: font.medium, fontSize: 13, opacity: 0.75 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 20, borderWidth: 1, paddingHorizontal: 14, height: 40 },
  chipText: { fontFamily: font.semibold, fontSize: 14 },
  shop: { borderRadius: 22, borderWidth: 1, overflow: 'hidden' },
  shopBody: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 12, paddingTop: 0 },
  logo: { marginTop: -26, borderWidth: 3, borderRadius: 16, overflow: 'hidden' },
  found: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18, borderWidth: 1, padding: 10 },
});
