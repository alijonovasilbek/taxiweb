/**
 * Sanatoriyalar — ro'yxat: qidiruv, tur (sanatoriya / dam olish maskani / oromgoh), faol bronlar, kartalar
 * (muqova, eng arzon xona narxi, reyting, masofa, 3D xarita belgisi).
 */
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { num, SECTIONS, useCategories, useMerchants, type Merchant } from '../../../api/market';
import { ACTIVE_BOOKING, dayText, useBookings } from '../../../api/resort';
import { myLocation } from '../../../components/PlacePicker';
import { Cover } from '../../../components/Thumb';
import { Badge, Empty, Icon, IconTile, LoadState, money, T, TAB_SPACE } from '../../../components/ui';
import { font, useTheme } from '../../../theme';

const S = SECTIONS.resort;

export default function ResortHome() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [cat, setCat] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [term, setTerm] = useState(''); // yozish to'xtagach qidiriladi
  useEffect(() => {
    const id = setTimeout(() => setTerm(q.trim()), 350);
    return () => clearTimeout(id);
  }, [q]);
  const here = useQuery({ queryKey: ['market-here'], queryFn: () => myLocation().catch(() => null), staleTime: 5 * 60_000 });
  const cats = useCategories('resort');
  const list = useMerchants('resort', cat, term.length >= 2 ? term : '', here.data);
  const bookings = useBookings();
  const active = (bookings.data ?? []).filter((b) => ACTIVE_BOOKING.includes(b.status));

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: TAB_SPACE + 24, gap: 14 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={list.isRefetching} colors={[t.primary]}
          onRefresh={() => { void list.refetch(); void bookings.refetch(); }} />}>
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

        {active.map((b) => (
          <Pressable key={b.id} onPress={() => router.push({ pathname: '/resort/booking/[id]', params: { id: String(b.id) } })}
            style={[s.active, { backgroundColor: t.ink }]}>
            <IconTile n="bed" bg={t.primary} color="#fff" size={44} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[s.activeTitle, { color: t.onInk }]}>{b.status_name}</Text>
              <Text style={[s.activeSub, { color: t.onInk }]} numberOfLines={1}>{b.merchant_name} · {dayText(b.check_in)} – {dayText(b.check_out)}</Text>
            </View>
            <Icon n="next" size={18} color={t.onInk} />
          </Pressable>
        ))}

        {(cats.data?.length ?? 0) > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {[{ id: null as number | null, name: 'Hammasi' }, ...(cats.data ?? [])].map((c) => {
              const on = cat === c.id;
              return (
                <Pressable key={c.id ?? 'all'} onPress={() => setCat(c.id)}
                  style={[s.chip, { backgroundColor: on ? t.primary : t.card, borderColor: on ? t.primary : t.line }]}>
                  <Text style={[s.chipText, { color: on ? t.onPrimary : t.text }]}>{c.name}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {list.data && list.data.length === 0 ? <Empty icon="leaf" title={q ? 'Topilmadi' : S.empty} text={q ? undefined : S.emptyText} /> : null}
        {!list.data ? <LoadState error={list.error} busy={list.isFetching} onRetry={() => { void list.refetch(); void cats.refetch(); }} /> : null}
        {(list.data ?? []).map((m) => <ResortCard key={m.id} m={m} onPress={() => router.push({ pathname: '/resort/[id]', params: { id: String(m.id) } })} />)}
      </ScrollView>
    </View>
  );
}

function ResortCard({ m, onPress }: { m: Merchant; onPress: () => void }) {
  const t = useTheme();
  const rating = num(m.rating);
  return (
    <Pressable onPress={onPress}
      style={({ pressed }) => [s.card, { backgroundColor: t.card, borderColor: t.lineSoft }, pressed && { transform: [{ scale: 0.99 }] }]}>
      <View>
        <Cover url={m.cover_url || m.logo_url} icon={m.category_icon || 'leaf'} height={160} />
        {m.has_plan ? (
          <View style={[s.plan, { backgroundColor: 'rgba(0,0,0,.6)' }]}>
            <Icon n="cube" size={14} color="#fff" />
            <Text style={s.planText}>3D xarita</Text>
          </View>
        ) : null}
      </View>
      <View style={{ padding: 14, gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <T style={{ fontFamily: font.heavy, fontSize: 17, flex: 1 }} numberOfLines={1}>{m.name}</T>
          {m.rating_count ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
              <Icon n="star" size={14} color={t.orange} filled />
              <T style={{ fontFamily: font.bold }}>{rating.toFixed(1)}</T>
            </View>
          ) : null}
        </View>
        <T kind="small" numberOfLines={1}>{m.category || 'Sanatoriya'}{m.distance_km != null ? ` · ${m.distance_km} km` : ''} · {m.address}</T>
        {m.amenities?.length ? <T kind="small" numberOfLines={1} color={t.muted}>{m.amenities.slice(0, 4).join(' · ')}</T> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 }}>
          {m.min_price != null ? (
            <Text style={{ color: t.text, fontFamily: font.heavy, fontSize: 16 }}>
              {money(m.min_price)}<Text style={{ color: t.muted, fontFamily: font.medium, fontSize: 13 }}> / kecha dan</Text>
            </Text>
          ) : <T kind="small">Xonalar hali qo'shilmagan</T>}
          <Badge text="Bron qilish" tone="brand" />
        </View>
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  round: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: font.heavy, fontSize: 26, letterSpacing: -0.5 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, borderWidth: 1, paddingHorizontal: 14, height: 50 },
  searchInput: { flex: 1, fontFamily: font.medium, fontSize: 15 },
  active: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 20, padding: 12 },
  activeTitle: { fontFamily: font.heavy, fontSize: 15 },
  activeSub: { fontFamily: font.medium, fontSize: 13, opacity: 0.8 },
  chip: { borderRadius: 18, borderWidth: 1, paddingHorizontal: 14, height: 36, justifyContent: 'center' },
  chipText: { fontFamily: font.semibold, fontSize: 14 },
  card: { borderRadius: 22, borderWidth: 1, overflow: 'hidden' },
  plan: { position: 'absolute', left: 10, top: 10, flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 12, paddingHorizontal: 9, height: 26 },
  planText: { color: '#fff', fontFamily: font.bold, fontSize: 12 },
});
