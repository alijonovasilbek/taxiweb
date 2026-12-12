/**
 * Xizmatlar — ro'yxat: qidiruv (xizmat nomi bo'yicha ham), filtrlar (ochiq / bo'sh / sevimli), reyting bo'yicha saralash,
 * turlar (sartaroshxona, moyka, stomatologiya…), faol bronlar va servis kartalari.
 */
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ACTIVE_VISIT, useAutoConfig, useVisits, when } from '../../../api/auto';
import { num, SECTIONS, useCategories, useMerchants, type Merchant, type ShopFilter } from '../../../api/market';
import { AutoBadges } from '../../../components/AutoBadges';
import { myLocation } from '../../../components/PlacePicker';
import { Cover } from '../../../components/Thumb';
import { Button, Card, Empty, ErrorNote, Icon, IconTile, T, TAB_SPACE } from '../../../components/ui';
import { font, useTheme } from '../../../theme';

const S = SECTIONS.auto;
const FILTERS: { value: ShopFilter; label: string; icon: string }[] = [
  { value: 'open', label: 'Hozir ochiq', icon: 'clock' },
  { value: 'free', label: "Hozir bo'sh", icon: 'check' },
  { value: 'fav', label: 'Sevimlilar', icon: 'heart' },
];

export default function AutoHome() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [cat, setCat] = useState<number | null>(null);
  const [filter, setFilter] = useState<ShopFilter>(null);
  const [byRating, setByRating] = useState(false);
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const h = setTimeout(() => setQ(text.trim().length >= 2 ? text.trim() : ''), 300);
    return () => clearTimeout(h);
  }, [text]);
  const here = useQuery({ queryKey: ['market-here'], queryFn: () => myLocation().catch(() => null), staleTime: 5 * 60_000 });
  const config = useAutoConfig();
  const cats = useCategories('auto');
  const list = useMerchants('auto', cat, q, here.data, filter);
  const visits = useVisits();
  const active = (visits.data ?? []).filter((v) => ACTIVE_VISIT.includes(v.status));
  const rows = useMemo(() => {
    const l = list.data ?? [];
    return byRating
      ? [...l].sort((a, b) => Number(b.rating_count > 0) - Number(a.rating_count > 0) || num(b.rating) - num(a.rating) || b.rating_count - a.rating_count)
      : l;
  }, [list.data, byRating]);
  const empty = filter === 'fav' ? { icon: 'heart', title: "Sevimlilar yo'q", text: 'Servis sahifasida yurakchani bosing' }
    : q || filter || cat ? { icon: 'search', title: 'Mos servis topilmadi', text: "Qidiruv yoki filtrni o'zgartirib ko'ring" }
      : { icon: S.icon, title: S.empty, text: S.emptyText };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: TAB_SPACE + 24, gap: 14 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={list.isRefetching} colors={[t.primary]}
          onRefresh={() => { void list.refetch(); void visits.refetch(); void cats.refetch(); void config.refetch(); }} />}>
        <View style={s.head}>
          <Pressable onPress={() => router.back()} hitSlop={10} accessibilityLabel="Orqaga" style={[s.round, { backgroundColor: t.card, borderColor: t.line }]}>
            <Icon n="back" size={22} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={[s.title, { color: t.text }]}>{S.title}</Text>
            <T kind="small">{S.sub}</T>
          </View>
        </View>

        {config.data?.enabled === false ? (
          <Card style={{ borderLeftWidth: 4, borderLeftColor: t.primary }}>
            <T style={{ fontFamily: font.bold }}>Bo'lim vaqtincha to'xtatilgan</T>
            <T kind="small">Yangi bron qabul qilinmaydi, avvalgi bronlaringiz saqlanadi.</T>
          </Card>
        ) : null}

        <View style={[s.search, { backgroundColor: t.card, borderColor: t.line }]}>
          <Icon n="search" size={20} color={t.muted} />
          <TextInput value={text} onChangeText={setText} placeholder={S.search} placeholderTextColor={t.faint}
            style={[s.searchInput, { color: t.text }]} returnKeyType="search" />
          {text ? <Pressable onPress={() => setText('')} hitSlop={8} accessibilityLabel="Tozalash"><Icon n="close" size={18} color={t.muted} /></Pressable> : null}
        </View>

        {active.map((v) => (
          <Pressable key={v.id} onPress={() => router.push({ pathname: '/auto/visit/[id]', params: { id: String(v.id) } })}
            style={[s.active, { backgroundColor: t.ink }]}>
            <IconTile n={S.icon} bg={t.primary} color="#fff" size={44} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[s.activeTitle, { color: t.onInk }]}>{v.status_name}</Text>
              <Text style={[s.activeSub, { color: t.onInk }]} numberOfLines={1}>{v.merchant_name} · {when(v.starts_at)}</Text>
            </View>
            <Icon n="next" size={18} color={t.onInk} />
          </Pressable>
        ))}

        <View style={{ gap: 8 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.strip} contentContainerStyle={s.stripIn}>
            {FILTERS.map((f) => (
              <Chip key={f.label} label={f.label} icon={f.icon} on={filter === f.value} onPress={() => setFilter(filter === f.value ? null : f.value)} />
            ))}
            <Chip label="Reyting bo'yicha" icon="star" on={byRating} onPress={() => setByRating(!byRating)} />
          </ScrollView>
          {(cats.data ?? []).some((c) => c.shops > 0) ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.strip} contentContainerStyle={s.stripIn}>
              <Chip label="Hammasi" on={!cat} onPress={() => setCat(null)} />
              {(cats.data ?? []).filter((c) => c.shops > 0).map((c) => (
                <Chip key={c.id} label={c.name} icon={c.icon || undefined} on={cat === c.id} onPress={() => setCat(cat === c.id ? null : c.id)} />
              ))}
            </ScrollView>
          ) : null}
        </View>

        {list.isLoading ? <T kind="muted">Yuklanmoqda…</T> : null}
        {list.error && !list.data ? (
          <>
            <ErrorNote error={list.error} />
            <Button title="Qayta yuklash" kind="secondary" onPress={() => void list.refetch()} />
          </>
        ) : null}
        {list.data?.length === 0 ? <Empty {...empty} /> : null}
        {rows.map((m) => <AutoCard key={m.id} m={m} onPress={() => router.push({ pathname: '/auto/[id]', params: { id: String(m.id) } })} />)}
      </ScrollView>
    </View>
  );
}

function Chip({ label, icon, on, onPress }: { label: string; icon?: string; on: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
      style={[s.chip, { backgroundColor: on ? t.primary : t.card, borderColor: on ? t.primary : t.line }]}>
      {icon ? <Icon n={icon} size={15} color={on ? t.onPrimary : t.muted} filled={on} /> : null}
      <Text style={[s.chipText, { color: on ? t.onPrimary : t.text }]}>{label}</Text>
    </Pressable>
  );
}

function AutoCard({ m, onPress }: { m: Merchant; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress}
      style={({ pressed }) => [s.card, { backgroundColor: t.card, borderColor: t.lineSoft, opacity: m.open_now ? 1 : 0.75 }, pressed && { transform: [{ scale: 0.99 }] }]}>
      <Cover url={m.cover_url || m.logo_url} icon={m.category_icon || S.icon} height={140} />
      <View style={{ padding: 14, gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {m.is_fav ? <Icon n="heart" size={16} color={t.primaryInk} filled /> : null}
          <T style={{ fontFamily: font.heavy, fontSize: 17, flex: 1 }} numberOfLines={1}>{m.name}</T>
          {m.rating_count ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
              <Icon n="star" size={14} color={t.orange} filled />
              <T style={{ fontFamily: font.bold }}>{num(m.rating).toFixed(1)}</T>
            </View>
          ) : null}
        </View>
        <T kind="small" numberOfLines={1}>{m.category || S.shop}{m.distance_km != null ? ` · ${m.distance_km} km` : ''} · {m.address}</T>
        <AutoBadges m={m} />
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
  strip: { marginHorizontal: -16 },
  stripIn: { gap: 8, paddingHorizontal: 16 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 18, borderWidth: 1, paddingHorizontal: 14, height: 36 },
  chipText: { fontFamily: font.semibold, fontSize: 14 },
  card: { borderRadius: 22, borderWidth: 1, overflow: 'hidden' },
});
