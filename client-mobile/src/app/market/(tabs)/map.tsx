/**
 * Market / Dorixonalar / Sanatoriyalar / Avtoservis xaritasi: yaqin do'konlar belgilari (yopiqlari kulrang). Belgi bosilsa — pastda do'kon kartasi,
 * kartani bosib do'konga o'tiladi. Kategoriya bo'yicha saralash va "mening joyim".
 */
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { openText, SECTIONS, useCategories, useMerchants, useSection, type Merchant } from '../../../api/market';
import { DEFAULT_CENTER } from '../../../config';
import { AutoBadges } from '../../../components/AutoBadges';
import { MapView, type MapHandle, type MapMarker } from '../../../components/MapView';
import { myLocation } from '../../../components/PlacePicker';
import { Thumb } from '../../../components/Thumb';
import { Badge, Icon, LoadState, money, T, TAB_SPACE } from '../../../components/ui';
import { font, useTheme } from '../../../theme';

export default function MarketMap() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const map = useRef<MapHandle>(null);
  const section = useSection();
  const S = SECTIONS[section];
  const [cat, setCat] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const here = useQuery({ queryKey: ['market-here'], queryFn: () => myLocation().catch(() => null), staleTime: 5 * 60_000 });
  const cats = useCategories(section);
  const shops = useMerchants(section, cat, '', here.data);
  const list = useMemo(() => shops.data ?? [], [shops.data]);
  const markers = useMemo<MapMarker[]>(() => [
    ...list.map((m) => ({ id: String(m.id), type: S.marker, lat: m.lat, lng: m.lng, title: m.name, on: section === 'resort' || m.open_now })),
    ...(here.data ? [{ id: 'me', type: 'pickup' as const, ...here.data }] : []),
  ], [list, here.data, S.marker, section]);
  const shop = list.find((m) => m.id === picked) ?? null;
  // Xarita tayyor bo'lgach VA ro'yxat kelgach — barcha belgilarni ko'rsatish (kategoriya almashganda ham).
  // Avval onReady paytida ro'yxat hali bo'sh bo'lgani uchun xarita joylashuvga qotib qolardi.
  const [ready, setReady] = useState(false);
  const fitKey = list.map((m) => m.id).join(',');
  useEffect(() => {
    if (!ready || !fitKey) return;
    const h = setTimeout(() => map.current?.fit(TAB_SPACE + 140), 250);
    return () => clearTimeout(h);
  }, [ready, fitKey]);

  const iconOf = (m: Merchant) => (section === 'auto' ? S.icon : m.category_icon || S.icon);
  const select = (m: Merchant) => {
    setPicked(m.id);
    map.current?.center({ lat: m.lat, lng: m.lng }, 16);
  };

  if (here.isLoading) return <View style={{ flex: 1, backgroundColor: t.bg, justifyContent: 'center' }}><LoadState /></View>;
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <MapView ref={map} initial={here.data ?? DEFAULT_CENTER} markers={markers}
        onReady={() => setReady(true)}
        onMarker={(id) => { const m = list.find((x) => String(x.id) === id); if (m) select(m); }} />

      <View style={[s.top, { paddingTop: insets.top + 10 }]} pointerEvents="box-none">
        <View style={[s.titleBox, { backgroundColor: t.card, borderColor: t.line }]}>
          <Icon n="map" size={18} color={t.primaryInk} />
          <Text style={[s.title, { color: t.text }]}>{S.mapTitle}</Text>
          <T kind="small">{list.length} ta</T>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
          {[{ id: null as number | null, name: 'Hammasi', shops: 1 }, ...(cats.data ?? [])].filter((c) => c.shops > 0).map((c) => {
            const on = cat === c.id;
            return (
              <Pressable key={c.id ?? 'all'} onPress={() => { setCat(c.id); setPicked(null); }}
                style={[s.chip, { backgroundColor: on ? t.primary : t.card, borderColor: on ? t.primary : t.line }]}>
                <Text style={[s.chipText, { color: on ? t.onPrimary : t.text }]}>{c.name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <View style={[s.bottom, { bottom: TAB_SPACE + Math.max(insets.bottom, 12) - 8 }]} pointerEvents="box-none">
        <Pressable onPress={() => { if (here.data) map.current?.center(here.data, 15); else void here.refetch(); }}
          style={[s.me, { backgroundColor: t.card, borderColor: t.line }]}>
          <Icon n="locate" size={22} color={t.primaryInk} />
        </Pressable>
        {shop ? (
          <Pressable onPress={() => router.push(section === 'resort'
            ? { pathname: '/resort/[id]', params: { id: String(shop.id) } }
            : section === 'auto' ? { pathname: '/auto/[id]', params: { id: String(shop.id) } }
            : { pathname: '/market/shop/[id]', params: { id: String(shop.id) } })}
            style={[s.card, { backgroundColor: t.card, borderColor: t.line }]}>
            <Thumb url={shop.logo_url || shop.cover_url || null} icon={iconOf(shop)} size={60} />
            <View style={{ flex: 1, gap: 3 }}>
              <T style={{ fontFamily: font.heavy, fontSize: 16 }} numberOfLines={1}>{shop.name}</T>
              <T kind="small" numberOfLines={1}>{shop.category || S.shop}{shop.distance_km != null ? ` · ${shop.distance_km} km` : ''} · {shop.address}</T>
              {section === 'resort' ? (
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {shop.min_price != null ? <Badge text={`${money(shop.min_price)} / kecha dan`} tone="brand" /> : null}
                  {shop.has_plan ? <Badge text="3D xarita" tone="green" /> : null}
                </View>
              ) : section === 'auto' ? <AutoBadges m={shop} /> : (
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Badge text={openText(shop)} tone={shop.open_now ? 'green' : 'neutral'} />
                  {shop.platform_delivery || shop.own_delivery ? <Badge text="Yetkazadi" tone="brand" /> : null}
                </View>
              )}
            </View>
            <View style={[s.go, { backgroundColor: t.primary }]}><Icon n="next" size={20} color={t.onPrimary} /></View>
          </Pressable>
        ) : list.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            {list.map((m) => (
              <Pressable key={m.id} onPress={() => select(m)} style={[s.mini, { backgroundColor: t.card, borderColor: t.line, opacity: m.open_now ? 1 : 0.7 }]}>
                <Thumb url={m.logo_url || m.cover_url || null} icon={iconOf(m)} size={40} />
                <View style={{ maxWidth: 150 }}>
                  <T style={{ fontFamily: font.bold }} numberOfLines={1}>{m.name}</T>
                  <T kind="small" numberOfLines={1}>{m.distance_km != null ? `${m.distance_km} km` : m.category || ''}</T>
                </View>
              </Pressable>
            ))}
          </ScrollView>
        ) : (
          <View style={[s.card, { backgroundColor: t.card, borderColor: t.line }]}>
            <T kind="muted" style={{ flex: 1 }}>{shops.isLoading ? 'Yuklanmoqda…' : shops.error ? 'Yuklab bo‘lmadi — internetni tekshiring' : S.empty}</T>
            {shops.error ? <Pressable onPress={() => void shops.refetch()} hitSlop={10} accessibilityLabel="Qayta urinish"><Icon n="refresh" size={22} color={t.primaryInk} /></Pressable> : null}
          </View>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  top: { position: 'absolute', left: 0, right: 0, top: 0, gap: 10 },
  titleBox: { marginHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 24, borderWidth: 1, paddingHorizontal: 16, height: 48, elevation: 4 },
  title: { flex: 1, fontFamily: font.heavy, fontSize: 17 },
  chip: { borderRadius: 18, borderWidth: 1, paddingHorizontal: 14, height: 36, justifyContent: 'center', elevation: 3 },
  chipText: { fontFamily: font.semibold, fontSize: 14 },
  bottom: { position: 'absolute', left: 16, right: 16, gap: 10 },
  me: { alignSelf: 'flex-end', width: 48, height: 48, borderRadius: 24, borderWidth: 1, alignItems: 'center', justifyContent: 'center', elevation: 4 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 22, borderWidth: 1, padding: 12, elevation: 6 },
  go: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  mini: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 18, borderWidth: 1, padding: 8, paddingRight: 14, elevation: 4 },
});
