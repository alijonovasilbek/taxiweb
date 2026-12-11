import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, RefreshControl, View } from 'react-native';

import { api } from '../../api/client';
import { qk, reqKeys, useRequest, useRequestFeed } from '../../api/hooks';
import { Chips, Field, Input } from '../../components/form';
import { ReviewCard } from '../../components/ReviewCard';
import { BackHeader, Badge, Button, Card, ErrorNote, LoadScreen, Row, Screen, T, money } from '../../components/ui';
import { CATEGORY_NAMES, SERVICE_CATEGORIES, SERVICE_NAMES } from '../../lib/catalog';
import { OFFER_STATUS, REQUEST_STATUS, fmtDateTime } from '../../lib/format';
import { callPhone, openNavigator } from '../../lib/navigator';
import { useTheme } from '../../theme';

/** So'rov: tafsilot → taklif berish / yangilash / qaytarib olish; tanlangan bo'lsa — boshlash, yakunlash */
export default function RequestDetail() {
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  const { data: r, error, isFetching, isRefetching, refetch } = useRequest(id);
  const feed = useRequestFeed();
  const [price, setPrice] = useState('');
  const [message, setMessage] = useState('');
  const [vehicleId, setVehicleId] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const vehicles = useMemo(() => {
    if (!r) return [];
    const cats = r.vehicle_category ? [r.vehicle_category] : SERVICE_CATEGORIES[r.service_type] ?? [];
    return (feed.data?.vehicles ?? []).filter((v) => cats.includes(v.category));
  }, [r, feed.data]);
  const vehicle = vehicles.find((v) => v.id === (vehicleId ?? r?.my_offer?.vehicle_id ?? vehicles[0]?.id));

  const refreshAll = () => {
    void refetch();
    void qc.invalidateQueries({ queryKey: reqKeys.feed });
    void qc.invalidateQueries({ queryKey: reqKeys.jobs });
    void qc.invalidateQueries({ queryKey: qk.home });
  };

  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Xatolik');
    } finally {
      setBusy(null);
      refreshAll();
    }
  };

  const sendOffer = () => {
    const p = Number(price.replace(/\s/g, '')) || Number(r?.my_offer?.price ?? 0);
    if (!vehicle) return setErr('Mos tasdiqlangan transport yo‘q');
    if (p <= 0) return setErr('Narxni kiriting');
    void act('offer', () => api(`/requests/${id}/offers`, {
      method: 'POST', body: { vehicle_id: vehicle.id, price: p, message: message.trim() || null },
    }));
  };

  const withdraw = () =>
    Alert.alert('Taklifni qaytarib olish', '', [
      { text: 'Yo‘q', style: 'cancel' },
      { text: 'Ha', style: 'destructive', onPress: () => act('withdraw', () => api(`/offers/${r!.my_offer!.id}/withdraw`, { method: 'POST' })) },
    ]);

  const giveUp = () =>
    Alert.alert('Ishdan voz kechasizmi?', "So'rov yana ochiladi va mijoz boshqa ijrochini tanlaydi.", [
      { text: 'Yo‘q', style: 'cancel' },
      { text: 'Voz kechish', style: 'destructive', onPress: () => act('cancel', () => api(`/requests/${id}/cancel`, { method: 'POST', body: { reason: 'Ijrochi voz kechdi' } })) },
    ]);

  if (!r) return <LoadScreen title="So'rov" onBack={() => router.back()} error={error} busy={isFetching} onRetry={() => void refetch()} />;

  const st = REQUEST_STATUS[r.status];
  const offer = r.my_offer;
  const canOffer = r.status === 'open' && (!offer || offer.status === 'pending' || offer.status === 'withdrawn');

  return (
    <Screen refresh={<RefreshControl refreshing={isRefetching} onRefresh={() => { void refetch(); void feed.refetch(); }} tintColor={t.primary} />}>
      <BackHeader title={r ? SERVICE_NAMES[r.service_type] ?? "So'rov" : "So'rov"} onBack={() => router.back()} />
      <ErrorNote error={err} />
      {r ? (
        <>
          <Card>
            {st ? <Badge text={st.text} tone={st.tone} /> : null}
            {r.title ? <T kind="h2">{r.title}</T> : null}
            {r.vehicle_category ? <T kind="small">Transport: {CATEGORY_NAMES[r.vehicle_category] ?? r.vehicle_category}</T> : null}
            <T kind="muted">📍 {r.from_address}</T>
            {r.to_address ? <T kind="muted">🏁 {r.to_address}</T> : null}
            <T kind="small">
              {[r.scheduled_at ? fmtDateTime(r.scheduled_at) : 'Vaqti kelishiladi', r.weight_kg ? `${r.weight_kg} kg` : null,
                r.work_volume, r.budget ? `byudjet ${money(r.budget)}` : null].filter(Boolean).join(' · ')}
            </T>
            {r.description ? <T>{r.description}</T> : null}
            <T kind="small">Mijoz: {r.client_name}{r.client_rating ? ` · ★ ${Number(r.client_rating).toFixed(1)}` : ''}</T>
          </Card>

          {r.is_provider ? (
            <Card>
              <T kind="h2">{r.status === 'completed' ? 'Ish yakunlandi ✅' : 'Siz tanlandingiz ✅'}</T>
              {r.final_price ? <T kind="muted">Kelishilgan narx: {money(r.final_price)}</T> : null}
              {r.client_phone ? <Row icon="phone" title={r.client_phone} subtitle="Mijozga qo'ng'iroq" onPress={() => callPhone(r.client_phone!)} /> : null}
              {['assigned', 'in_progress'].includes(r.status) ? (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Button title={r.to_lat ? 'Yuklash' : 'Navigator'} kind="secondary" icon="nav" style={{ flex: 1 }}
                    onPress={() => openNavigator(Number(r.from_lat), Number(r.from_lng))} />
                  {r.to_lat && r.to_lng ? (
                    <Button title="Tushirish" kind="secondary" icon="nav" style={{ flex: 1 }}
                      onPress={() => openNavigator(Number(r.to_lat), Number(r.to_lng))} />
                  ) : null}
                </View>
              ) : null}
              {r.status === 'assigned' ? (
                <Button title="Ishni boshlash" icon="check" loading={busy === 'start'}
                  onPress={() => act('start', () => api(`/requests/${id}/start`, { method: 'POST' }))} />
              ) : null}
              {r.status === 'assigned' || r.status === 'in_progress' ? (
                <Button title="Ishni yakunlash" kind={r.status === 'in_progress' ? 'primary' : 'secondary'} icon="check" loading={busy === 'complete'}
                  onPress={() => Alert.alert('Ish yakunlandimi?', '', [
                    { text: 'Yo‘q', style: 'cancel' },
                    { text: 'Ha', onPress: () => act('complete', () => api(`/requests/${id}/complete`, { method: 'POST' })) },
                  ])} />
              ) : null}
              {r.status === 'assigned' ? <Button title="Voz kechish" kind="ghost" loading={busy === 'cancel'} onPress={giveUp} /> : null}
            </Card>
          ) : null}

          {r.is_provider && r.status === 'completed' && !r.reviewed ? (
            <ReviewCard title="Mijozni baholang" service={r.service_type} refId={r.id} onDone={() => refetch()} />
          ) : null}

          {offer && offer.status !== 'withdrawn' ? (
            <Card>
              <T kind="label">Taklifingiz</T>
              <Row title={money(offer.price)} subtitle={offer.message ?? undefined}
                right={<Badge text={OFFER_STATUS[offer.status]?.text ?? offer.status} tone={OFFER_STATUS[offer.status]?.tone ?? 'neutral'} />} />
              {offer.status === 'pending' ? <Button title="Qaytarib olish" kind="ghost" loading={busy === 'withdraw'} onPress={withdraw} /> : null}
            </Card>
          ) : null}

          {r.status === 'cancelled' && r.cancel_reason ? <Card><T color={t.redInk}>Bekor qilindi: {r.cancel_reason}</T></Card> : null}

          {canOffer ? (
            <Card>
              <T kind="h2">{offer?.status === 'pending' ? 'Taklifni yangilash' : 'Taklif berish'}</T>
              {vehicles.length > 1 ? (
                <Field label="Transport">
                  <Chips items={vehicles.map((v) => ({ value: v.id, label: `${v.model}${v.plate_number ? ` · ${v.plate_number}` : ''}` }))}
                    value={vehicle?.id ?? null} onChange={setVehicleId} />
                </Field>
              ) : vehicle ? (
                <T kind="muted">Transport: {vehicle.model} {vehicle.plate_number ?? ''}</T>
              ) : !feed.data ? (
                <T kind="muted">{feed.error ? 'Transportlaringizni yuklab bo‘lmadi — sahifani pastga torting' : 'Transportlaringiz yuklanmoqda…'}</T>
              ) : (
                <T color={t.redInk}>Bu so'rovga mos tasdiqlangan transportingiz yo'q</T>
              )}
              <Field label="Narx (so'm)" hint={r.estimated_price ? `Tizim bahosi: ${money(r.estimated_price)}` : undefined}>
                <Input value={price} onChangeText={(v) => setPrice(v.replace(/\D/g, ''))} keyboardType="number-pad" placeholder={offer ? String(Math.round(Number(offer.price))) : r.budget ? String(Math.round(Number(r.budget))) : '300000'} maxLength={10} />
              </Field>
              <Field label="Izoh (ixtiyoriy)">
                <Input value={message} onChangeText={setMessage} placeholder="Masalan: 30 daqiqada yetib boraman" multiline maxLength={500} />
              </Field>
              <Button title={offer?.status === 'pending' ? 'Yangilash' : 'Taklif yuborish'} icon="send" loading={busy === 'offer'} disabled={!vehicle} onPress={sendOffer} />
            </Card>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
