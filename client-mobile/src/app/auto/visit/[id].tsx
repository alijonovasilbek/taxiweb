/**
 * Servis broni: holat, vaqt, joy (boks / usta), xizmatlar va narx. Servis boshqa vaqt taklif qilsa — rozi bo'lish yoki rad etish;
 * bekor qilish (1 soat qolguncha), yakunlangach baholash va "Yana bron qilish".
 */
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Pressable, RefreshControl, Text, View } from 'react-native';

import { ACTIVE_VISIT, ak, carText, useVisit, VISIT_TONE, visitPrice, when } from '../../../api/auto';
import { api, ApiError } from '../../../api/client';
import { Input } from '../../../components/form';
import { Thumb } from '../../../components/Thumb';
import { BackHeader, Badge, Button, Card, Empty, ErrorNote, Icon, money, Screen, T } from '../../../components/ui';
import { font, useTheme } from '../../../theme';

export default function AutoVisit() {
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const vid = Number(id);
  const q = useVisit(vid);
  const v = q.data;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [stars, setStars] = useState(0);
  const [review, setReview] = useState('');
  const back = () => (router.canGoBack() ? router.back() : router.replace('/auto/visits'));

  const act = async (path: string, body: unknown) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/auto/visits/${vid}/${path}`, { method: 'POST', body });
      setCancelOpen(false);
    } catch (e) {
      setError(e);
    }
    void qc.invalidateQueries({ queryKey: ak.visits });
    await q.refetch(); // xatoda ham: holat boshqa tomondan o'zgargan bo'lishi mumkin
    setBusy(false);
  };
  const refuse = () => Alert.alert('Taklif rad etilsinmi?', "Bron bekor bo'ladi.", [
    { text: 'Ortga', style: 'cancel' },
    { text: 'Rad etish', style: 'destructive', onPress: () => void act('cancel', { note: "Taklif qilingan vaqt to'g'ri kelmadi" }) },
  ]);

  if (!v) {
    const gone = q.error instanceof ApiError && q.error.status === 404;
    return (
      <Screen>
        <BackHeader title="Bron" onBack={back} />
        {gone ? <Empty icon="calendar" title="Bron topilmadi" /> : q.error ? (
          <>
            <ErrorNote error={q.error} />
            <Button title="Qayta yuklash" kind="secondary" onPress={() => void q.refetch()} />
          </>
        ) : <T kind="muted">Yuklanmoqda…</T>}
      </Screen>
    );
  }
  const closed = !ACTIVE_VISIT.includes(v.status);
  const again = v.items.map((i) => i.service_id).filter(Boolean).join(',');
  const accent = { borderLeftWidth: 4, borderLeftColor: t.primary };
  return (
    <Screen refresh={<RefreshControl refreshing={false} onRefresh={() => void q.refetch()} colors={[t.primary]} />}>
      <BackHeader title={`Bron #${v.id}`} onBack={back} />
      {v.status === 'proposed' ? (
        <Card style={accent}>
          <T style={{ fontFamily: font.bold }}>Servis boshqa vaqt taklif qildi</T>
          {v.orig_starts_at ? <T kind="small">Siz so'ragan vaqt: <Text style={{ textDecorationLine: 'line-through' }}>{when(v.orig_starts_at)}</Text></T> : null}
          <T kind="h2" style={{ fontSize: 22 }}>{when(v.starts_at)}</T>
          {v.merchant_note ? <T>{v.merchant_note}</T> : null}
          {v.respond_by ? <T kind="small">{when(v.respond_by)} gacha javob bering, aks holda bron bekor bo'ladi.</T> : null}
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
            <Button title="Rad etish" kind="danger" disabled={busy} style={{ flex: 1 }} onPress={refuse} />
            <Button title="Roziman" loading={busy} style={{ flex: 1 }} onPress={() => void act('accept', {})} />
          </View>
        </Card>
      ) : null}
      {v.status === 'pending' ? (
        <Card style={accent}>
          <T style={{ fontFamily: font.bold }}>Servis javobini kutyapmiz</T>
          <T kind="small">{v.respond_by ? `${when(v.respond_by)} gacha javob beradi. ` : ''}Javob haqida xabar keladi.</T>
        </Card>
      ) : null}

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Thumb url={v.logo_url} icon="services" size={48} />
          <View style={{ flex: 1, gap: 4 }}>
            <T style={{ fontFamily: font.heavy, fontSize: 16 }} numberOfLines={1}>{v.merchant_name}</T>
            <Badge text={v.status === 'no_show' ? 'Kelmagansiz' : v.status_name} tone={VISIT_TONE[v.status]} />
          </View>
        </View>
        <Line k="Vaqti" v={`${when(v.starts_at)} – ${v.ends_at.slice(11, 16)}`} />
        {/* O'zi tanlagan usta har doim; boshqa holda joy — servis tasdiqlagach */}
        {v.post_name && (v.post_chosen || ['confirmed', 'in_progress'].includes(v.status))
          ? <Line k={v.post_chosen ? 'Usta' : 'Joyi'} v={v.post_name} /> : null}
        {carText(v) ? <Line k="Mashina" v={carText(v)} /> : null}
        {v.comment ? <Line k="Izohingiz" v={v.comment} /> : null}
        <View style={{ height: 1, backgroundColor: t.line }} />
        {v.items.map((i) => (
          <Line key={i.id} k={i.name} v={i.price == null ? "Ko'rikdan keyin" : `${money(i.price)}${i.price_type === 'from' ? ' dan' : ''}`} />
        ))}
        <Line k={v.final_total != null ? 'Yakuniy summa' : 'Jami'} v={visitPrice(v)} bold />
        {!closed ? <T kind="small">To'lov joyida. Manzil: {v.merchant_address}</T> : null}
        {v.merchant_note && v.status !== 'proposed' ? <T><T style={{ fontFamily: font.bold }}>Servis: </T>{v.merchant_note}</T> : null}
        {v.cancel_reason && closed && v.status !== 'completed' ? <T color={t.redInk}>Sabab: {v.cancel_reason}</T> : null}
      </Card>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button title="Yo'l" icon="nav" kind="secondary" style={{ flex: 1 }}
          onPress={() => void Linking.openURL(`https://yandex.uz/maps/?rtext=~${v.lat},${v.lng}&rtt=auto`)} />
        {v.merchant_phone ? <Button title="Qo'ng'iroq" icon="call" kind="secondary" style={{ flex: 1 }} onPress={() => void Linking.openURL(`tel:${v.merchant_phone}`)} /> : null}
      </View>
      <ErrorNote error={error} />

      {v.status === 'completed' && !v.rating ? (
        <Card>
          <T kind="h2" style={{ textAlign: 'center' }}>Xizmat yoqdimi?</T>
          <View style={{ flexDirection: 'row', gap: 8, marginVertical: 8, justifyContent: 'center' }}>
            {[1, 2, 3, 4, 5].map((n) => (
              <Pressable key={n} onPress={() => setStars(n)} hitSlop={6} accessibilityLabel={`${n} yulduz`}>
                <Icon n="star" size={34} color={n <= stars ? t.orange : t.faint} filled={n <= stars} />
              </Pressable>
            ))}
          </View>
          <Input value={review} onChangeText={setReview} placeholder="Fikringiz (ixtiyoriy)" multiline maxLength={500} />
          <Button title="Baholash" disabled={!stars} loading={busy} onPress={() => void act('rate', { stars, comment: review.trim() || null })} />
        </Card>
      ) : null}
      {v.rating ? <Card><T>Bahoyingiz: {'★'.repeat(v.rating)}{v.review ? ` · ${v.review}` : ''}</T></Card> : null}

      {closed ? (
        <Button title="Yana bron qilish" icon="repeat" kind="secondary"
          onPress={() => router.push({ pathname: '/auto/[id]', params: { id: String(v.merchant_id), ...(again ? { services: again } : {}) } })} />
      ) : null}
      {v.can_cancel && v.status !== 'proposed' ? (
        cancelOpen ? (
          <Card>
            <T style={{ fontFamily: font.bold }}>Bekor qilish sababi</T>
            <T kind="small">Yozsangiz, servisga yetkazamiz (ixtiyoriy).</T>
            <Input value={reason} onChangeText={setReason} placeholder="Masalan: rejam o'zgardi" maxLength={300} />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
              <Button title="Ortga" kind="secondary" style={{ flex: 1 }} onPress={() => setCancelOpen(false)} />
              <Button title="Bekor qilish" kind="danger" loading={busy} style={{ flex: 1 }} onPress={() => void act('cancel', { note: reason.trim() || null })} />
            </View>
          </Card>
        ) : <Button title="Bronni bekor qilish" kind="danger" onPress={() => setCancelOpen(true)} />
      ) : null}
      {v.status === 'confirmed' && !v.can_cancel ? (
        <T kind="small" style={{ textAlign: 'center' }}>Bron vaqtiga 1 soatdan kam qoldi. Kela olmasangiz, servisga qo'ng'iroq qiling.</T>
      ) : null}
    </Screen>
  );
}

function Line({ k, v, bold }: { k: string; v: string; bold?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2, gap: 10 }}>
      <T kind="muted" style={{ flexShrink: 1 }}>{k}</T>
      <T style={{ fontFamily: bold ? font.heavy : font.semibold, flexShrink: 1, textAlign: 'right' }}>{v}</T>
    </View>
  );
}
