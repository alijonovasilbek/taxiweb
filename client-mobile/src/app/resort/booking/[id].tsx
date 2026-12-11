/**
 * Sanatoriya broni: holat, sanalar, xona, jami narx (joyida to'lanadi), sanatoriya bilan bog'lanish,
 * bekor qilish (kelish kunigacha) va yakunlangach baholash.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Pressable, RefreshControl, View } from 'react-native';

import { api } from '../../../api/client';
import { getSocket } from '../../../api/socket';
import { BOOKING_TONE, dayText, iso, rk, unitsText, useBooking } from '../../../api/resort';
import { Thumb } from '../../../components/Thumb';
import { Input } from '../../../components/form';
import { BackHeader, Badge, Button, Card, ErrorNote, Icon, LoadScreen, money, Screen, T } from '../../../components/ui';
import { fmtDateTime } from '../../../lib/format';
import { font, useTheme } from '../../../theme';

const STEPS = ['pending', 'confirmed', 'completed'];
const STEP_NAME: Record<string, string> = { pending: 'Sanatoriya tasdiqlashi', confirmed: 'Tasdiqlandi — kutishmoqda', completed: 'Dam olindi' };

export default function ResortBookingScreen() {
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const bid = Number(id);
  const q = useBooking(bid);
  const b = q.data;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [stars, setStars] = useState(0);
  const [review, setReview] = useState('');

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const refresh = (d: { id?: number }) => { if (d?.id === bid) { void q.refetch(); void qc.invalidateQueries({ queryKey: rk.bookings }); } };
    socket.on('resort_booking', refresh);
    return () => { socket.off('resort_booking', refresh); };
  }, [bid, q, qc]);

  const act = async (path: string, body: unknown) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/resorts/bookings/${bid}/${path}`, { method: 'POST', body });
      await q.refetch();
      void qc.invalidateQueries({ queryKey: rk.bookings });
      setCancelOpen(false);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  if (!b) return <LoadScreen title={`Bron #${id}`} onBack={() => router.back()} error={q.error} busy={q.isFetching} onRetry={() => void q.refetch()} />;
  const step = STEPS.indexOf(b.status);
  const started = b.check_in.slice(0, 10) <= iso(new Date());
  const canCancel = b.status === 'pending' || (b.status === 'confirmed' && !started);
  const time = (v?: string) => String(v || '').slice(0, 5);
  return (
    <Screen refresh={<RefreshControl refreshing={q.isRefetching && !busy} onRefresh={() => void q.refetch()} colors={[t.primary]} />}>
      <BackHeader title={`Bron #${b.id}`} onBack={() => router.back()} />
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Thumb url={b.room_image || b.logo_url} icon="bed" size={56} />
          <View style={{ flex: 1, gap: 2 }}>
            <T style={{ fontFamily: font.heavy, fontSize: 16 }} numberOfLines={1}>{b.merchant_name}</T>
            <T kind="small">{b.room_name} × {b.rooms}{unitsText(b) ? ` · ${unitsText(b)}` : ''}</T>
            <View style={{ marginTop: 4 }}><Badge text={b.status_name} tone={BOOKING_TONE[b.status]} /></View>
          </View>
        </View>
        {step >= 0 ? (
          <View style={{ gap: 8, marginTop: 14 }}>
            {STEPS.map((st, i) => (
              <View key={st} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={{ width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: i <= step ? t.primary : t.fill }}>
                  {i <= step ? <Icon n="check" size={14} color={t.onPrimary} /> : null}
                </View>
                <T style={{ fontFamily: i === step ? font.bold : font.medium, color: i <= step ? t.text : t.muted }}>{STEP_NAME[st]}</T>
              </View>
            ))}
          </View>
        ) : null}
      </Card>

      <Card>
        <Line k="Kelish" v={`${dayText(b.check_in)}, ${time(b.check_in_time) || '14:00'} dan`} />
        <Line k="Ketish" v={`${dayText(b.check_out)}, ${time(b.check_out_time) || '12:00'} gacha`} />
        <Line k="Mehmonlar" v={`${b.guests} kishi · ${b.nights} kecha`} />
        <Line k="Narx" v={`${money(b.price)} / kecha`} />
        <Line k="Jami" v={money(b.total)} bold />
        <T kind="small" style={{ marginTop: 6 }}>To'lov sanatoriyaga joyida qilinadi.</T>
        {b.merchant_note ? <T style={{ marginTop: 8 }}><T style={{ fontFamily: font.bold }}>Sanatoriya: </T>{b.merchant_note}</T> : null}
        {b.cancel_reason ? <T style={{ marginTop: 8 }} color={t.redInk}>Sabab: {b.cancel_reason}</T> : null}
        {b.comment ? <T kind="small" style={{ marginTop: 6 }}>Izohingiz: {b.comment}</T> : null}
        <T kind="small" style={{ marginTop: 6 }}>Yaratilgan: {fmtDateTime(b.created_at)}</T>
      </Card>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        {b.merchant_phone ? <Button title="Qo'ng'iroq" icon="call" kind="secondary" style={{ flex: 1 }} onPress={() => void Linking.openURL(`tel:${b.merchant_phone}`)} /> : null}
        {b.lat != null ? <Button title="Yo'l" icon="nav" kind="secondary" style={{ flex: 1 }}
          onPress={() => void Linking.openURL(`https://yandex.uz/maps/?rtext=~${b.lat},${b.lng}&rtt=auto`)} /> : null}
      </View>
      <Button title="Sanatoriya sahifasi" kind="ghost" onPress={() => router.push({ pathname: '/resort/[id]', params: { id: String(b.merchant_id) } })} />

      {error ? <ErrorNote error={error} /> : null}

      {b.status === 'completed' && !b.rating ? (
        <Card>
          <T kind="h2">Dam olish qanday o'tdi?</T>
          <View style={{ flexDirection: 'row', gap: 8, marginVertical: 10, justifyContent: 'center' }}>
            {[1, 2, 3, 4, 5].map((n) => (
              <Pressable key={n} onPress={() => setStars(n)} hitSlop={6}>
                <Icon n="star" size={34} color={n <= stars ? t.orange : t.faint} filled={n <= stars} />
              </Pressable>
            ))}
          </View>
          <Input value={review} onChangeText={setReview} placeholder="Fikringiz (ixtiyoriy)" multiline maxLength={500} />
          <Button title="Baholash" disabled={!stars} loading={busy} style={{ marginTop: 10 }}
            onPress={() => void act('rate', { stars, comment: review.trim() || null })} />
        </Card>
      ) : null}
      {b.rating ? <Card><T>Bahongiz: {'★'.repeat(b.rating)}{b.review ? ` — ${b.review}` : ''}</T></Card> : null}

      {canCancel ? (
        cancelOpen ? (
          <Card>
            <T style={{ fontFamily: font.bold, marginBottom: 8 }}>Bekor qilish sababi</T>
            <Input value={reason} onChangeText={setReason} placeholder="Masalan: rejalar o'zgardi" maxLength={500} />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
              <Button title="Ortga" kind="secondary" style={{ flex: 1 }} onPress={() => setCancelOpen(false)} />
              <Button title="Bekor qilish" kind="danger" loading={busy} style={{ flex: 1 }} onPress={() => void act('cancel', { note: reason.trim() || null })} />
            </View>
          </Card>
        ) : <Button title="Bronni bekor qilish" kind="danger" onPress={() => setCancelOpen(true)} />
      ) : null}
    </Screen>
  );
}

function Line({ k, v, bold }: { k: string; v: string; bold?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5, gap: 10 }}>
      <T kind="muted">{k}</T>
      <T style={{ fontFamily: bold ? font.heavy : font.semibold, flexShrink: 1, textAlign: 'right' }}>{v}</T>
    </View>
  );
}
