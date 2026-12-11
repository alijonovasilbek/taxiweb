/**
 * Sanatoriya sahifasi: muqova, ma'lumot va qulayliklar, 3D hudud xaritasi, sanalar va mehmonlar soni,
 * xona turlari (bo'sh joy va jami narx bilan) va bron qilish (to'lov joyida).
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Image, KeyboardAvoidingView, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '../../api/client';
import { useMe } from '../../api/hooks';
import { imageSrc, mk, num, setFavorite, useMerchant } from '../../api/market';
import { addDays, dayText, iso, MONTH_NAMES, nightsBetween, parseISO, rk, useBuildingPick, useRooms, type Booking, type Room, type UnitPick } from '../../api/resort';
import { Field, Input } from '../../components/form';
import { myLocation } from '../../components/PlacePicker';
import { Reviews } from '../../components/Reviews';
import { Cover } from '../../components/Thumb';
import { Badge, Button, Empty, ErrorNote, Icon, LoadScreen, LoadState, money, T } from '../../components/ui';
import { font, useTheme } from '../../theme';

export default function ResortScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const mid = Number(id);
  const qc = useQueryClient();
  const here = useQuery({ queryKey: ['market-here'], queryFn: () => myLocation().catch(() => null), staleTime: 5 * 60_000 });
  const shop = useMerchant(mid, here.data);
  const m = shop.data;
  const [fav, setFav] = useState<boolean | null>(null);
  const isFav = fav ?? !!m?.is_fav;
  const toggleFav = async () => {
    setFav(!isFav);
    try {
      await setFavorite(mid, !isFav);
      void qc.invalidateQueries({ queryKey: ['market-merchants'] });
      void qc.invalidateQueries({ queryKey: mk.merchant(mid) });
    } catch {
      setFav(isFav);
    }
  };
  const today = iso(new Date());
  const [cin, setCin] = useState(addDays(today, 1));
  const [cout, setCout] = useState(addDays(today, 3));
  const [guests, setGuests] = useState(2);
  const [calendar, setCalendar] = useState(false);
  const [pick, setPick] = useState<Room | null>(null);
  const [unit, setUnit] = useState<UnitPick | null>(null);
  const rooms = useRooms(mid, cin, cout, guests);
  const nights = nightsBetween(cin, cout);
  const [building, setBuilding] = useState<{ id: string; label: string | null } | null>(null);
  useFocusEffect(useCallback(() => {
    const cur = useBuildingPick.getState();
    if (cur.building) { setBuilding({ id: cur.building, label: cur.label }); cur.set(null); }
    if (cur.unit) { setUnit(cur.unit); cur.setUnit(null); }
  }, []));
  // 3D qavat sxemasidan xona tanlangan — xona turlari yuklangach bron oynasi shu tur bilan ochiladi
  const sheetRoom = pick ?? (unit ? rooms.data?.find((x) => x.id === unit.room_id) ?? null : null);
  const list = useMemo(() => (rooms.data ?? []).filter((r) => !building || r.building === building.id), [rooms.data, building]);

  if (!m) return <LoadScreen title="Sanatoriya" onBack={() => router.back()} error={shop.error} busy={shop.isFetching} onRetry={() => void shop.refetch()} />;
  const time = (v?: string | null) => String(v || '').slice(0, 5);
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 30 }}>
        <View>
          <Cover url={m.cover_url || m.logo_url} icon="leaf" height={230} />
          <Pressable onPress={() => router.back()} hitSlop={10}
            style={[s.round, { top: insets.top + 10, left: 16, backgroundColor: t.card, borderColor: t.line }]}>
            <Icon n="back" size={22} />
          </Pressable>
          <Pressable onPress={() => void toggleFav()} hitSlop={10} accessibilityLabel="Sevimlilarga qo'shish"
            style={[s.round, { top: insets.top + 10, right: 16, backgroundColor: t.card, borderColor: t.line }]}>
            <Icon n="heart" size={22} color={isFav ? t.primaryInk : t.text} filled={isFav} />
          </Pressable>
        </View>
        <View style={{ padding: 16, gap: 12 }}>
          <View style={{ gap: 4 }}>
            <Text style={[s.name, { color: t.text }]}>{m.name}</Text>
            <T kind="small">{m.category || 'Sanatoriya'}{m.distance_km != null ? ` · ${m.distance_km} km` : ''}</T>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {m.rating_count ? <Badge text={`★ ${num(m.rating).toFixed(1)} · ${m.rating_count} baho`} tone="orange" /> : null}
              <Badge text={`Kirish ${time(m.check_in_time) || '14:00'} · chiqish ${time(m.check_out_time) || '12:00'}`} />
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: 10 }}>
            {m.has_plan ? (
              <Pressable onPress={() => router.push({ pathname: '/resort/view/[id]', params: { id: String(m.id), name: m.name, ci: cin, co: cout } })}
                style={[s.action, { backgroundColor: t.ink, flex: 1.4 }]}>
                <Icon n="cube" size={20} color={t.onInk} />
                <Text style={[s.actionText, { color: t.onInk }]}>3D xarita</Text>
              </Pressable>
            ) : null}
            <Pressable onPress={() => void Linking.openURL(`https://yandex.uz/maps/?rtext=~${m.lat},${m.lng}&rtt=auto`)}
              style={[s.action, { backgroundColor: t.card, borderColor: t.line, borderWidth: 1 }]}>
              <Icon n="nav" size={18} color={t.primaryInk} />
              <Text style={[s.actionText, { color: t.text }]}>Yo'l</Text>
            </Pressable>
            {m.phone ? (
              <Pressable onPress={() => void Linking.openURL(`tel:${m.phone}`)}
                style={[s.action, { backgroundColor: t.card, borderColor: t.line, borderWidth: 1 }]}>
                <Icon n="call" size={18} color={t.primaryInk} />
                <Text style={[s.actionText, { color: t.text }]}>Qo'ng'iroq</Text>
              </Pressable>
            ) : null}
          </View>

          <T kind="small"><Icon n="pin" size={13} color={t.muted} /> {m.address}</T>
          {m.description ? <T kind="muted">{m.description}</T> : null}
          {m.amenities?.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {m.amenities.map((a) => (
                <View key={a} style={[s.tag, { backgroundColor: t.greenSoft }]}><Text style={[s.tagText, { color: t.greenInk }]}>{a}</Text></View>
              ))}
            </View>
          ) : null}

          {/* Sanalar va mehmonlar */}
          <View style={[s.box, { backgroundColor: t.card, borderColor: t.line }]}>
            <Pressable onPress={() => setCalendar(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
              <Icon n="calendar" size={22} color={t.primaryInk} />
              <View style={{ flex: 1 }}>
                <T style={{ fontFamily: font.bold }}>{dayText(cin)} – {dayText(cout)}</T>
                <T kind="small">{nights} kecha · o'zgartirish</T>
              </View>
            </Pressable>
            <View style={[s.sep, { backgroundColor: t.line }]} />
            <View style={{ alignItems: 'center', gap: 4 }}>
              <T kind="small">Mehmon</T>
              <Stepper value={guests} min={1} max={20} onChange={setGuests} />
            </View>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <T kind="h2" style={{ flex: 1 }}>Xona turlari</T>
            {building ? (
              <Pressable onPress={() => setBuilding(null)} style={[s.tag, { backgroundColor: t.primarySoft, flexDirection: 'row', alignItems: 'center', gap: 4 }]}>
                <Text style={[s.tagText, { color: t.primaryInk }]}>{building.label || building.id}</Text>
                <Icon n="close" size={14} color={t.primaryInk} />
              </Pressable>
            ) : null}
          </View>
          {!rooms.data ? <LoadState error={rooms.error} busy={rooms.isFetching} onRetry={() => void rooms.refetch()} /> : null}
          {rooms.data && list.length === 0 ? <Empty icon="bed" title="Xona topilmadi" text={building ? 'Bu binoda xona turi kiritilmagan' : "Sanatoriya hali xona turlarini qo'shmagan"} /> : null}
          {list.map((r) => <RoomCard key={r.id} r={r} guests={guests} onPick={() => { setUnit(null); setPick(r); }} />)}
          <Reviews id={mid} />
        </View>
      </ScrollView>

      <RangeCalendar visible={calendar} start={cin} end={cout} onClose={() => setCalendar(false)}
        onDone={(a, b) => { setCin(a); setCout(b); setCalendar(false); }} />
      {sheetRoom ? (
        <BookSheet room={sheetRoom} unit={unit} mid={mid} cin={cin} cout={cout} guests={guests} onClose={() => { setPick(null); setUnit(null); }}
          onBooked={(b) => { setPick(null); setUnit(null); router.push({ pathname: '/resort/booking/[id]', params: { id: String(b.id) } }); }} />
      ) : null}
    </View>
  );
}

function RoomCard({ r, guests, onPick }: { r: Room; guests: number; onPick: () => void }) {
  const t = useTheme();
  const [img, setImg] = useState(0);
  const images = [r.image_url, ...(r.images ?? [])].filter(Boolean) as string[];
  const free = r.free ?? r.quantity;
  const need = Math.ceil(guests / Math.max(1, r.capacity));
  const ok = free >= need && need > 0;
  return (
    <View style={[s.room, { backgroundColor: t.card, borderColor: t.lineSoft }]}>
      {images.length ? (
        <Pressable onPress={() => setImg((i) => (i + 1) % images.length)}>
          <Image source={imageSrc(images[img])} style={{ width: '100%', height: 170, backgroundColor: t.fill }} resizeMode="cover" />
          {images.length > 1 ? <View style={s.dots}>{images.map((u, i) => <View key={u} style={[s.dot, { opacity: i === img ? 1 : 0.45 }]} />)}</View> : null}
        </Pressable>
      ) : null}
      <View style={{ padding: 14, gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
          <T style={{ fontFamily: font.heavy, fontSize: 16, flex: 1 }}>{r.name}</T>
          <T style={{ fontFamily: font.heavy }}>{money(r.price)}<Text style={{ color: t.muted, fontFamily: font.medium, fontSize: 12 }}> / kecha</Text></T>
        </View>
        <T kind="small"><Icon n="people" size={13} color={t.muted} /> {r.capacity} kishigacha{need > 1 ? ` · ${guests} kishiga ${need} ta xona kerak` : ''}</T>
        {r.amenities?.length ? <T kind="small" numberOfLines={2}>{r.amenities.join(' · ')}</T> : null}
        {r.description ? <T kind="small" numberOfLines={3}>{r.description}</T> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 }}>
          <View style={{ flex: 1 }}>
            {r.total != null ? <T style={{ fontFamily: font.bold }}>{money(num(r.total) * need)} · {r.nights} kecha</T> : null}
            <T kind="small" color={ok ? t.greenInk : t.redInk}>{free > 0 ? `${free} ta xona bo'sh` : "Bu sanalarda bo'sh xona yo'q"}</T>
          </View>
          <Button title="Tanlash" onPress={onPick} disabled={!ok} style={{ paddingHorizontal: 22, height: 46 }} />
        </View>
      </View>
    </View>
  );
}

function Stepper({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (v: number) => void }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Pressable onPress={() => onChange(Math.max(min, value - 1))} hitSlop={8} style={[s.step, { backgroundColor: t.fill, opacity: value <= min ? 0.4 : 1 }]}>
        <Icon n="minus" size={18} />
      </Pressable>
      <T style={{ fontFamily: font.heavy, fontSize: 17, minWidth: 18, textAlign: 'center' }}>{value}</T>
      <Pressable onPress={() => onChange(Math.min(max, value + 1))} hitSlop={8} style={[s.step, { backgroundColor: t.fill, opacity: value >= max ? 0.4 : 1 }]}>
        <Icon n="plus" size={18} />
      </Pressable>
    </View>
  );
}

/** Oddiy oylik kalendar: birinchi bosish — kelish kuni, ikkinchisi — ketish kuni (60 kechagacha) */
function RangeCalendar({ visible, start, end, onClose, onDone }: {
  visible: boolean; start: string; end: string; onClose: () => void; onDone: (a: string, b: string) => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const today = iso(new Date());
  const [a, setA] = useState<string | null>(start);
  const [b, setB] = useState<string | null>(end);
  const [month, setMonth] = useState(() => { const d = parseISO(start); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const limit = addDays(today, 365);
  const tap = (d: string) => {
    if (!a || b || d <= a) { setA(d); setB(null); return; }
    if (nightsBetween(a, d) > 60) { setA(d); setB(null); return; }
    setB(d);
  };
  const first = (month.getDay() + 6) % 7; // dushanbadan
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: (string | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => iso(new Date(month.getFullYear(), month.getMonth(), i + 1)))];
  const shift = (n: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1));
  const canPrev = iso(new Date(month.getFullYear(), month.getMonth(), 0)) >= today;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.back} onPress={onClose} />
      <View style={[s.sheet, { backgroundColor: t.card, paddingBottom: insets.bottom + 16 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
          <Pressable onPress={() => canPrev && shift(-1)} hitSlop={10} style={{ opacity: canPrev ? 1 : 0.3, padding: 6 }}><Icon n="back" size={22} /></Pressable>
          <T kind="h2" style={{ flex: 1, textAlign: 'center' }}>{MONTH_NAMES[month.getMonth()]} {month.getFullYear()}</T>
          <Pressable onPress={() => shift(1)} hitSlop={10} style={{ padding: 6 }}><Icon n="next" size={22} /></Pressable>
        </View>
        <View style={s.grid}>
          {['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'].map((d) => <Text key={d} style={[s.wd, { color: t.muted }]}>{d}</Text>)}
          {cells.map((d, i) => {
            if (!d) return <View key={`e${i}`} style={s.cell} />;
            const off = d < today || d > limit;
            const edge = d === a || d === b;
            const mid = a && b && d > a && d < b;
            return (
              <Pressable key={d} disabled={off} onPress={() => tap(d)} style={s.cell}>
                <View style={[s.dayIn, mid && { backgroundColor: t.primarySoft, borderRadius: 8 }, edge && { backgroundColor: t.primary, borderRadius: 20 }]}>
                  <Text style={{ fontFamily: edge ? font.heavy : font.semibold, fontSize: 15, color: edge ? t.onPrimary : off ? t.faint : t.text }}>{Number(d.slice(8))}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
        <T kind="small" style={{ textAlign: 'center', marginVertical: 10 }}>
          {a && b ? `${dayText(a)} – ${dayText(b)} · ${nightsBetween(a, b)} kecha` : a ? 'Endi ketish kunini tanlang' : 'Kelish kunini tanlang'}
        </T>
        <Button title="Tayyor" disabled={!a || !b} onPress={() => a && b && onDone(a, b)} />
      </View>
    </Modal>
  );
}

function BookSheet({ room, unit, mid, cin, cout, guests, onClose, onBooked }: {
  room: Room; unit: UnitPick | null; mid: number; cin: string; cout: string; guests: number; onClose: () => void; onBooked: (b: Booking) => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const free = room.free ?? room.quantity;
  const need = Math.max(1, Math.ceil(guests / Math.max(1, room.capacity)));
  const [count, setCount] = useState(unit ? 1 : Math.min(need, Math.max(1, free)));
  const me = useMe();
  const [phoneInput, setPhone] = useState<string | null>(null);
  const phone = phoneInput ?? me.data?.phone ?? '';
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const nights = nightsBetween(cin, cout);
  const total = num(room.price) * nights * count;
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const b = await api<Booking>('/resorts/bookings', {
        method: 'POST',
        body: { room_id: room.id, check_in: cin, check_out: cout, guests, rooms: count, unit_ids: unit ? [unit.id] : [], phone: phone.trim() || null, comment: comment.trim() || null },
      });
      void qc.invalidateQueries({ queryKey: rk.bookings });
      void qc.invalidateQueries({ queryKey: ['resort-rooms', mid] });
      onBooked(b);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Pressable style={[s.back, { minHeight: 60 }]} onPress={onClose} />
      <View style={[s.sheet, { backgroundColor: t.card, paddingBottom: insets.bottom + 16, gap: 12, flexShrink: 1 }]}>
        <ScrollView style={{ flexShrink: 1, flexGrow: 0 }} contentContainerStyle={{ gap: 12 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <T kind="h2">{room.name}</T>
        <T kind="muted">{dayText(cin)} – {dayText(cout)} · {nights} kecha · {guests} kishi</T>
        {unit ? (
          <View style={[s.total, { backgroundColor: t.fill }]}>
            <Icon n="bed" size={20} />
            <T style={{ flex: 1, fontFamily: font.bold }}>{unit.number}-xona · {unit.building} korpus</T>
            {guests > room.capacity ? <T kind="small" style={{ color: t.redInk }}>{room.capacity} kishigacha</T> : null}
          </View>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <T style={{ flex: 1 }}>Xonalar soni</T>
            <Stepper value={count} min={need} max={Math.max(need, free)} onChange={setCount} />
          </View>
        )}
        <Field label="Telefon"><Input value={phone} onChangeText={setPhone} placeholder="+998 90 123 45 67" keyboardType="phone-pad" maxLength={20} /></Field>
        <Input value={comment} onChangeText={setComment} placeholder="Izoh: kelish vaqti, istaklar…" multiline maxLength={500} />
        <View style={[s.total, { backgroundColor: t.fill }]}>
          <T style={{ flex: 1 }}>Jami ({money(room.price)} × {nights} × {count})</T>
          <T style={{ fontFamily: font.heavy, fontSize: 17 }}>{money(total)}</T>
        </View>
        <T kind="small">To'lov sanatoriyaga joyida qilinadi. Sanatoriya bronni tasdiqlagach xabar olasiz.</T>
        </ScrollView>
        {error ? <ErrorNote error={error} /> : null}
        <Button title="Bron qilish" icon="check" loading={busy} onPress={submit} />
      </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  round: { position: 'absolute', width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  name: { fontFamily: font.heavy, fontSize: 24, letterSpacing: -0.4 },
  action: { flex: 1, height: 48, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  actionText: { fontFamily: font.bold, fontSize: 14 },
  tag: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5 },
  tagText: { fontFamily: font.semibold, fontSize: 12 },
  box: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18, borderWidth: 1, padding: 14 },
  sep: { width: 1, alignSelf: 'stretch' },
  step: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  room: { borderRadius: 20, borderWidth: 1, overflow: 'hidden' },
  dots: { position: 'absolute', bottom: 8, alignSelf: 'center', flexDirection: 'row', gap: 5 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#fff' },
  back: { flex: 1, backgroundColor: 'rgba(0,0,0,.4)' },
  sheet: { borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 18 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  wd: { width: '14.2857%', textAlign: 'center', fontFamily: font.bold, fontSize: 12, marginBottom: 6 },
  cell: { width: '14.2857%', height: 44, alignItems: 'center', justifyContent: 'center' },
  dayIn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  total: { flexDirection: 'row', alignItems: 'center', borderRadius: 14, padding: 12 },
});
