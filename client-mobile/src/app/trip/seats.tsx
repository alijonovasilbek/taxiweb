/**
 * "Joyingizni tanlang" — po'puti qatnovida o'rindiq tanlash (tepadan ko'rinadigan mashina).
 * Pastda: tanlangan o'rindiqlar, mashina, jami narx va bron tugmasi. Sxema har 10 soniyada yangilanadi —
 * boshqa yo'lovchi band qilgan o'rindiq tanlovdan o'zi chiqadi.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api } from '../../api/client';
import { qk, type Trip } from '../../api/hooks';
import { SeatLegend, SeatMap } from '../../components/SeatMap';
import { Button, ErrorNote, Icon, money } from '../../components/ui';
import { fmtDateTime } from '../../lib/format';
import { haptic } from '../../lib/haptics';
import { font, useTheme } from '../../theme';

const short = (a: string) => (a || '').split(',')[0];

export default function ChooseSeats() {
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const { id, note } = useLocalSearchParams<{ id: string; note?: string }>();
  const tripId = Number(id);
  const q = useQuery({
    queryKey: qk.trip(tripId),
    queryFn: () => api<Trip>(`/carpool/trips/${tripId}`),
    refetchInterval: 10_000,
  });
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trip = q.data;
  const map = trip?.seat_map;
  const cells = map ? map.rows.flat().filter((c) => c && c.kind === 'seat') : [];
  const chosen = picked.filter((code) => cells.some((c) => c?.code === code && c.status === 'free'));
  const total = cells.filter((c) => c && chosen.includes(c.code)).reduce((n, c) => n + (c?.price ?? 0), 0);
  const toggle = (code: string) => setPicked((p) => (p.includes(code) ? p.filter((x) => x !== code) : [...p, code]));

  const book = async () => {
    if (!chosen.length) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/carpool/trips/${tripId}/book`, { method: 'POST', body: { seat_codes: chosen, pickup_note: note || null } });
      haptic.confirm();
      void qc.invalidateQueries({ queryKey: qk.trip(tripId) });
      void qc.invalidateQueries({ queryKey: qk.bookings });
      router.back();
    } catch (e) {
      haptic.reject();
      setError(e instanceof Error ? e.message : 'Xatolik');
      void q.refetch();
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={s.head}>
        <Pressable accessibilityRole="button" accessibilityLabel="Orqaga" onPress={() => router.back()} hitSlop={12} style={[s.backBtn, { backgroundColor: t.card, borderColor: t.line }]}>
          <Icon n="back" size={22} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={[s.title, { color: t.text }]}>Joyingizni tanlang</Text>
          {trip ? (
            <Text style={[s.sub, { color: t.muted }]} numberOfLines={1}>
              {short(trip.from_address)} → {short(trip.to_address)} · {fmtDateTime(trip.departure_at)}
            </Text>
          ) : null}
        </View>
      </View>

      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingVertical: 16, gap: 18, paddingHorizontal: 16 }} showsVerticalScrollIndicator={false}>
        {!trip ? (q.isError ? <ErrorNote error={q.error} /> : <ActivityIndicator color={t.primaryInk} style={{ marginTop: 40 }} />) : !map ? (
          <ErrorNote error="Bu qatnovda o'rindiq sxemasi yo'q" />
        ) : (
          <>
            <SeatMap rows={map.rows} mode="pick" selected={chosen} onToggle={toggle} maxWidth={320} />
            <SeatLegend mode="pick" front={map.front_price} base={Number(trip.price_per_seat)} />
          </>
        )}
      </ScrollView>

      <View style={[s.panel, { backgroundColor: t.card, borderColor: t.line }]}>
        <View style={s.panelRow}>
          <View style={[s.avatar, { backgroundColor: t.fill }]}><Icon n="profile" size={20} color={t.muted} /></View>
          <View style={{ flex: 1 }}>
            <Text style={[s.pTitle, { color: t.text }]} numberOfLines={1}>
              {chosen.length ? `${chosen.join(', ')}-o'rindiq` : "O'rindiq tanlanmagan"}
            </Text>
            <Text style={[s.pSub, { color: t.muted }]} numberOfLines={1}>
              {[trip?.vehicle_model, trip?.vehicle_color].filter(Boolean).join(' · ') || ' '}
            </Text>
          </View>
          <Text style={[s.price, { color: t.text }]}>{money(total)}</Text>
        </View>
        <ErrorNote error={error} />
        <Button title={chosen.length ? 'Bron qilish' : "O'rindiqni bosing"} icon={chosen.length ? 'check' : undefined}
          disabled={!chosen.length} loading={busy} onPress={book} />
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 8 },
  backBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: font.heavy, fontSize: 20 },
  sub: { fontFamily: font.medium, fontSize: 13 },
  panel: { margin: 12, marginTop: 0, padding: 14, borderRadius: 24, borderWidth: 1, gap: 12 },
  panelRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  pTitle: { fontFamily: font.bold, fontSize: 15 },
  pSub: { fontFamily: font.medium, fontSize: 12 },
  price: { fontFamily: font.heavy, fontSize: 20, fontVariant: ['tabular-nums'] },
});
