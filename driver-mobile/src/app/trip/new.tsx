import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';

import { api } from '../../api/client';
import { qk, tripKeys, useMyVehicles } from '../../api/hooks';
import { Chips, Field, Input, Stepper } from '../../components/form';
import { PlacePicker, type Place } from '../../components/PlacePicker';
import { SeatLegend, SeatMap, layoutRows, type SeatLayout } from '../../components/SeatMap';
import { BackHeader, Button, Card, Empty, ErrorNote, LoadScreen, Screen, T, money } from '../../components/ui';
import { CARPOOL_CATEGORIES, CATEGORY_NAMES } from '../../lib/catalog';

const DAY_LABELS = ['Bugun', 'Ertaga', 'Indinga'];
/** 5 daqiqadan ko'proq o'tib ketgan vaqt */
const isPast = (d: Date) => d.getTime() < Date.now() - 5 * 60_000;

function dayOptions() {
  const out: { value: number; label: string }[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(Date.now() + i * 86_400_000);
    out.push({ value: i, label: DAY_LABELS[i] ?? `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}` });
  }
  return out;
}

const two = (n: number) => String(n).padStart(2, '0');
/** Bugun — hozirgi soatdan; boshqa kunlar — tongdan boshlab (tungi soatlar oxirida) */
function hourOptions(day: number) {
  const first = day === 0 ? new Date().getHours() : 5;
  const hours = Array.from({ length: 24 - first }, (_, i) => first + i);
  if (day > 0) hours.push(0, 1, 2, 3, 4);
  return hours.map((h) => ({ value: h, label: two(h) }));
}

/** Yangi po'puti qatnovi (backend POST /carpool/trips) */
export default function NewTrip() {
  const router = useRouter();
  const qc = useQueryClient();
  const vehicles = useMyVehicles();
  const usable = useMemo(
    () => (vehicles.data ?? []).filter((v) => v.status === 'approved' && CARPOOL_CATEGORIES.includes(v.category)),
    [vehicles.data],
  );
  const [vehicleId, setVehicleId] = useState<number | null>(null);
  const [from, setFrom] = useState<Place | null>(null);
  const [to, setTo] = useState<Place | null>(null);
  // Sukut: bugun keyingi butun soat; kech bo'lsa — ertaga 08:00
  const [day, setDay] = useState(() => (new Date().getHours() >= 22 ? 1 : 0));
  const [hour, setHour] = useState(() => (new Date().getHours() >= 22 ? 8 : new Date().getHours() + 1));
  const [minute, setMinute] = useState(0);
  const pickDay = (d: number) => {
    setDay(d);
    if (d === 0 && hour <= new Date().getHours()) setHour(Math.min(23, new Date().getHours() + 1));
    else if (d > 0 && day === 0) setHour(8);
  };
  const [seats, setSeats] = useState(3);
  const [price, setPrice] = useState('');
  const [suggested, setSuggested] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // O'rindiq sxemasi: undefined — transport turiga mos tavsiya
  const [layoutPick, setLayoutPick] = useState<string | undefined>(undefined);
  const [blocked, setBlocked] = useState<string[]>([]);
  const [frontPrice, setFrontPrice] = useState('');
  const layouts = useQuery({
    queryKey: ['seat-layouts'],
    queryFn: () => api<{ layouts: SeatLayout[]; default: Record<string, string> }>('/carpool/seat-layouts'),
    staleTime: 3_600_000,
  });

  const vehicle = usable.find((v) => v.id === (vehicleId ?? usable[0]?.id));
  const maxSeats = Math.max(1, vehicle?.seats ?? 8);
  const layoutCode = layoutPick ?? (vehicle ? layouts.data?.default[vehicle.category] : undefined) ?? '';
  const layout = layouts.data?.layouts.find((l) => l.code === layoutCode) ?? null;
  const openSeats = layout ? layout.seats - blocked.filter((c) => layout.rows.flat().includes(c)).length : seats;
  const toggleBlocked = (code: string) => setBlocked((b) => (b.includes(code) ? b.filter((x) => x !== code) : [...b, code]));

  // Marshrut tanlanganda tizim tavsiya qilgan narx
  useEffect(() => {
    if (!from || !to) return;
    let alive = true;
    api<{ suggested_price_per_seat: number }>('/carpool/suggest-price', {
      query: { from_lat: from.lat, from_lng: from.lng, to_lat: to.lat, to_lng: to.lng },
    })
      .then((r) => alive && setSuggested(Math.round(r.suggested_price_per_seat / 1000) * 1000))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [from, to]);

  const submit = async () => {
    setError(null);
    if (!vehicle) return setError('Tasdiqlangan transport tanlang');
    if (!from || !to) return setError("Qayerdan va qayerga tanlang");
    const p = Number(price.replace(/\s/g, '')) || suggested || 0;
    if (p <= 0) return setError("Bir o'rin narxini kiriting");
    const fp = Number(frontPrice.replace(/\s/g, '')) || null;
    if (layout && openSeats < 1) return setError("Kamida bitta o'rindiq ochiq bo'lsin");
    const dep = new Date();
    dep.setDate(dep.getDate() + day);
    dep.setHours(hour, minute, 0, 0);
    if (isPast(dep)) return setError("Jo'nash vaqti o'tib ketgan");
    setBusy(true);
    try {
      const trip = await api<{ id: number }>('/carpool/trips', {
        method: 'POST',
        body: {
          vehicle_id: vehicle.id, from, to, departure_at: dep.toISOString(), seats_total: layout ? openSeats : seats,
          price_per_seat: p, note: note.trim() || null,
          ...(layout ? { seat_layout: layout.code, blocked_seats: blocked.filter((c) => layout.rows.flat().includes(c)), front_seat_price: fp } : {}),
        },
      });
      void qc.invalidateQueries({ queryKey: tripKeys.my });
      void qc.invalidateQueries({ queryKey: qk.home });
      router.replace({ pathname: '/trip/[id]', params: { id: String(trip.id) } });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Xatolik');
    } finally {
      setBusy(false);
    }
  };

  if (!vehicles.data) return <LoadScreen title="Yangi qatnov" onBack={() => router.back()} error={vehicles.error} busy={vehicles.isFetching} onRetry={() => void vehicles.refetch()} />;
  if (!usable.length) {
    return (
      <Screen>
        <BackHeader title="Yangi qatnov" onBack={() => router.back()} />
        <Card>
          <Empty icon="vehicles" title="Mos transport yo'q" text="Qatnov uchun admin tasdiqlagan yengil avtomobil, miniven, avtobus yoki Damas kerak." />
          <Button title="Orqaga" kind="secondary" onPress={() => router.back()} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <BackHeader title="Yangi qatnov" onBack={() => router.back()} />
      {usable.length > 1 ? (
        <Field label="Transport">
          <Chips
            items={usable.map((v) => ({ value: v.id, label: `${v.model}${v.plate_number ? ` · ${v.plate_number}` : ''}` }))}
            value={vehicle?.id ?? null}
            onChange={setVehicleId}
          />
        </Field>
      ) : vehicle ? (
        <T kind="muted">{CATEGORY_NAMES[vehicle.category] ?? vehicle.category}: {vehicle.model} {vehicle.plate_number ?? ''}</T>
      ) : null}
      <PlacePicker label="Qayerdan" value={from} onChange={setFrom} />
      <PlacePicker label="Qayerga" value={to} onChange={setTo} />
      <Field label="Kun">
        <Chips items={dayOptions()} value={day} onChange={pickDay} />
      </Field>
      <Field label={`Jo'nash vaqti: ${two(hour)}:${two(minute)}`}>
        <Chips items={hourOptions(day)} value={hour} onChange={setHour} />
        <Chips items={[0, 10, 20, 30, 40, 50].map((m) => ({ value: m, label: `:${two(m)}` }))} value={minute} onChange={setMinute} />
      </Field>
      {layouts.data ? (
        <Field label="O'rindiqlar sxemasi" hint={layout ? "O'rindiqni bossangiz yopiladi (o'z odamingiz yoki yuk uchun)" : undefined}>
          <Chips
            items={layouts.data.layouts.map((l) => ({ value: l.code, label: l.name }))}
            value={layoutCode}
            onChange={(v) => { setLayoutPick(v); setBlocked([]); }}
          />
        </Field>
      ) : null}
      {layout ? (
        <Card>
          <SeatMap rows={layoutRows(layout, blocked)} mode="block" onToggle={toggleBlocked} maxWidth={260} />
          <SeatLegend mode="block" />
          <T kind="muted">Ochiq o'rinlar: {openSeats} ta</T>
        </Card>
      ) : (
        <Field label="O'rinlar soni">
          <Stepper value={seats} onChange={setSeats} max={maxSeats} />
        </Field>
      )}
      <Field label={layout ? "Orqa o'rindiq narxi (so'm)" : "Bir o'rin narxi (so'm)"} hint={suggested ? `Tavsiya: ${money(suggested)}` : undefined}>
        <Input value={price} onChangeText={(v) => setPrice(v.replace(/\D/g, ''))} keyboardType="number-pad" placeholder={suggested ? String(suggested) : '20000'} maxLength={9} />
      </Field>
      {layout ? (
        <Field label="Old o'rindiq narxi (ixtiyoriy)" hint="Bo'sh qoldirsangiz, old o'rindiq ham orqa narxida">
          <Input value={frontPrice} onChangeText={(v) => setFrontPrice(v.replace(/\D/g, ''))} keyboardType="number-pad" placeholder="Masalan 30000" maxLength={9} />
        </Field>
      ) : null}
      <Field label="Izoh (ixtiyoriy)">
        <Input value={note} onChangeText={setNote} placeholder="Masalan: yukxona bo'sh, konditsioner bor" multiline maxLength={500} />
      </Field>
      <ErrorNote error={error} />
      <Button title="Qatnovni ochish" icon="check" loading={busy} onPress={submit} />
    </Screen>
  );
}
