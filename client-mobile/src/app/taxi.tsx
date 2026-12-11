/**
 * Taksi chaqirish — dizayndagi "Bosh ekran" va "Tarif":
 * xarita markazida olib ketish pini (yaqin mashinalar bilan), pastda "Qayerga boramiz?" + Uy/Ish + oxirgi manzillar;
 * manzil tanlangach — yo'nalish, tariflar ro'yxati (har biri o'z narxi bilan), to'lov va "Buyurtma berish".
 * Backend: /maps/reverse-geocode, /drivers/nearby, /maps/estimate (tariflar bilan), POST /orders (tariff_id).
 */
import { useQueryClient } from '@tanstack/react-query';
import * as Location from 'expo-location';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, KeyboardAvoidingView, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, ApiError } from '../api/client';
import { qk, recentPlaces, useMe, useRides, type NearbyCars, type TaxiOrder } from '../api/hooks';
import { MapView, type LatLng, type MapHandle, type MapMarker } from '../components/MapView';
import { loadPay, PaySheet, PayTile, payTitle, usePayMethods, type Pay } from '../components/PaySheet';
import { PlaceSearch, type Place } from '../components/PlacePicker';
import { carKind, TariffCar } from '../components/TariffCar';
import { ErrorNote, Grabber, Icon, IconTile, MapFab, money, PointMark, RouteCard } from '../components/ui';
import { greeting } from '../lib/format';
import { font, useTheme } from '../theme';

type Stage = 'pickup' | 'dropoff' | 'confirm';
type Tariff = { id: number; code?: string | null; name: string; seats: number; level?: number; description?: string | null; price: number };
type Est = {
  distance_km: number; duration_min: number; price: number | null; tariffs?: Tariff[];
  polyline?: { lat: number; lng: number }[]; approx?: boolean;
};

const km = (a: LatLng, b: LatLng) => {
  const r = Math.PI / 180;
  const x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r);
  const y = (b.lat - a.lat) * r;
  return Math.sqrt(x * x + y * y) * 6371;
};
const fmtKm = (v: number) => `${v.toFixed(1).replace('.', ',')} km`;

export default function TaxiBook() {
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    to_lat?: string; to_lng?: string; to_address?: string; from_lat?: string; from_lng?: string; from_address?: string;
  }>();
  const me = useMe();
  const rides = useRides();
  const map = useRef<MapHandle>(null);

  const preset = params.to_lat && params.to_lng
    ? { lat: Number(params.to_lat), lng: Number(params.to_lng), address: params.to_address || 'Manzil' } : null;
  const [stage, setStage] = useState<Stage>('pickup');
  const [pickup, setPickup] = useState<Place | null>(null);
  const [dropoff, setDropoff] = useState<Place | null>(preset);
  const [pin, setPin] = useState<{ p: LatLng; address: string | null; busy: boolean } | null>(null);
  const [moving, setMoving] = useState(false);
  const [search, setSearch] = useState<'pickup' | 'dropoff' | null>(null);
  const [cars, setCars] = useState<NearbyCars | null>(null);
  const [est, setEst] = useState<Est | null>(null);
  const [estBusy, setEstBusy] = useState(false);
  const [tariffId, setTariffId] = useState<number | null>(null);
  const [payPick, setPay] = useState<Pay>('cash');
  const payMethods = usePayMethods();
  const pay = payMethods.includes(payPick) ? payPick : 'cash'; // eslab qolingan usul hozir yopiq bo'lishi mumkin
  const [payOpen, setPayOpen] = useState(false);
  const [comment, setComment] = useState('');
  // Oxirgi tanlangan to'lov usuli
  useEffect(() => {
    void loadPay().then(setPay);
  }, []);
  const { height: winH } = useWindowDimensions();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [here, setHere] = useState<LatLng | null>(null);
  const [sheetH, setSheetH] = useState(0);
  const geoSeq = useRef(0);
  const lastCenter = useRef<LatLng | null>(null);
  const lastMargin = useRef(0);
  const estSeq = useRef(0);

  const saved = me.data?.saved_places ?? {};
  const recent = recentPlaces(rides.data, 15);

  // Joriy joylashuv: avval oxirgi ma'lum (tez), keyin aniq
  useEffect(() => {
    (async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (perm.status !== 'granted') return;
        const last = await Location.getLastKnownPositionAsync();
        if (last) {
          const p = { lat: last.coords.latitude, lng: last.coords.longitude };
          setHere(p);
          map.current?.center(p, 17, false);
        }
        const cur = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        const p = { lat: cur.coords.latitude, lng: cur.coords.longitude };
        setHere(p);
        if (!last) map.current?.center(p, 17);
      } catch {
        // GPS o'chiq — xaritani surib yoki qidirib tanlanadi
      }
    })();
  }, []);

  /** "Meni top": joylashuv noma'lum bo'lsa ruxsat qayta so'raladi, rad etilgan bo'lsa — sozlamalarga yo'llaymiz */
  const locate = async () => {
    if (here) return map.current?.center(here, 17);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        return Alert.alert('Joylashuvga ruxsat yo‘q', 'Turgan joyingizni topish uchun ruxsat bering. Ruxsatsiz ham manzilni qidirib yoki xaritani surib tanlash mumkin.', [
          { text: 'Yopish', style: 'cancel' }, { text: 'Sozlamalar', onPress: () => void Linking.openSettings() },
        ]);
      }
      const cur = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise<null>((r) => { setTimeout(() => r(null), 8000); }),
      ]);
      if (!cur) throw new Error('vaqt tugadi');
      const p = { lat: cur.coords.latitude, lng: cur.coords.longitude };
      setHere(p);
      map.current?.center(p, 17);
    } catch {
      Alert.alert('Joylashuv aniqlanmadi', 'Telefonda GPS (Joylashuv) yoqilganini tekshiring.');
    }
  };

  const loadCars = useCallback(async (p: LatLng) => {
    try {
      setCars(await api<NearbyCars>('/drivers/nearby', { query: p }));
    } catch {
      setCars(null);
    }
  }, []);

  const onCenter = useCallback(async (p: LatLng) => {
    setMoving(false);
    if (stage === 'confirm') return;
    const prev = lastCenter.current;
    // ~5 metrdan kam siljish — o'sha joy, manzil qayta so'ralmaydi
    if (prev && Math.abs(prev.lat - p.lat) < 0.00005 && Math.abs(prev.lng - p.lng) < 0.00005) return;
    lastCenter.current = p;
    const my = ++geoSeq.current;
    setPin({ p, address: null, busy: true });
    if (stage === 'pickup') void loadCars(p);
    try {
      const r = await api<{ address?: string | null; title?: string | null }>('/maps/reverse-geocode', { query: p });
      if (my === geoSeq.current) setPin({ p, address: r.title || r.address || null, busy: false });
    } catch {
      if (my === geoSeq.current) setPin({ p, address: null, busy: false });
    }
  }, [stage, loadCars]);

  // Qidiruvdan tanlangan joy ustida turgan bo'lsak — o'sha nom qoladi (xarita bergan uy raqamiga almashmaydi)
  const picked = stage === 'pickup' && pickup && pin && km(pickup, pin.p) < 0.03 ? pickup : null;
  const pinAddress = picked?.address || pin?.address || (pin ? `${pin.p.lat.toFixed(5)}, ${pin.p.lng.toFixed(5)}` : '');
  // Manzil nomi hali yuklanayotgan bo'lsa ham pin turgan nuqta olinadi — eski nuqta emas
  const currentPickup = (): Place | null => picked ?? (pin ? { ...pin.p, address: pinAddress } : pickup);

  const estimate = async (a: Place, b: Place) => {
    const my = ++estSeq.current;
    setEst(null);
    setEstBusy(true);
    setError(null);
    setTimeout(() => map.current?.fit(Math.round(winH * 0.6)), 350);
    try {
      const r = await api<Est>('/maps/estimate', {
        method: 'POST', body: { from_lat: a.lat, from_lng: a.lng, to_lat: b.lat, to_lng: b.lng },
      });
      if (my === estSeq.current) {
        setEst(r);
        // Oldin tanlangan tarif hali bo'lsa — saqlanadi, aks holda birinchisi (Ekonom)
        setTariffId((cur) => (r.tariffs?.some((x) => x.id === cur) ? cur : r.tariffs?.[0]?.id ?? null));
      }
    } catch (e) {
      if (my === estSeq.current) setError(e instanceof Error ? e.message : 'Narxni hisoblab bo‘lmadi');
    } finally {
      if (my === estSeq.current) setEstBusy(false);
    }
  };

  /** Manzil tanlandi: olib ketish joyi — xarita markazidagi pin (yoki qidiruvdan tanlangan) */
  const goConfirm = (to: Place, from?: Place | null) => {
    const a = from ?? currentPickup();
    if (!a) return setError("Olib ketish joyini tanlang: xaritani suring yoki qidiring");
    // ~50 metrdan yaqin — bir xil joy (pin surilmasdan "Shu yerga" bosilgan)
    if (Math.abs(a.lat - to.lat) < 0.0005 && Math.abs(a.lng - to.lng) < 0.0005) {
      return setError("Borish joyi olib ketish joyi bilan bir xil. Xaritani surib boshqa joyni tanlang.");
    }
    setPickup(a);
    setDropoff(to);
    setStage('confirm');
    void estimate(a, to);
  };

  const markers = useMemo<MapMarker[]>(() => {
    const m: MapMarker[] = [];
    if (stage !== 'pickup') {
      if (pickup) m.push({ id: 'pickup', type: 'pickup', ...pickup });
      if (dropoff && stage === 'confirm') m.push({ id: 'dropoff', type: 'dropoff', ...dropoff });
    } else {
      (cars?.cars ?? []).slice(0, 8).forEach((c, i) => m.push({ id: `car${i}`, type: 'car', lat: c.lat, lng: c.lng }));
    }
    return m;
  }, [pickup, dropoff, stage, cars]);

  const route = useMemo<[number, number][] | null>(() => {
    // Faqat ko'chalar bo'ylab haqiqiy marshrut chiziladi. Yuklanayotganda yoki server taxminiy (to'g'ri chiziq)
    // qaytarsa — chiziq yo'q, faqat ikki nuqta: "uylar ustidan" o'tgan chiziq chalg'itadi
    if (stage !== 'confirm' || !est?.polyline || est.approx || est.polyline.length <= 2) return null;
    return est.polyline.map((x) => [x.lat, x.lng]);
  }, [stage, est]);

  const back = () => {
    setError(null);
    if (stage === 'confirm' || stage === 'dropoff') {
      setStage('pickup');
      setEst(null);
      if (pickup) map.current?.center(pickup, 17);
    } else router.back();
  };

  useEffect(() => {
    lastCenter.current = null;
  }, [stage]);

  // "Takrorlash" / "Orqaga qaytish" (Buyurtmalarim): ikkala manzil ma'lum — darhol tarif tanlashga
  const presetDone = useRef(false);
  useEffect(() => {
    if (presetDone.current || !preset || !params.from_lat || !params.from_lng) return;
    presetDone.current = true;
    const from = { lat: Number(params.from_lat), lng: Number(params.from_lng), address: params.from_address || 'Olib ketish joyi' };
    setTimeout(() => goConfirm(preset, from), 600);
  });

  // Pin va xarita "markazi" — pastki varaq ustidagi ko'rinadigan qismning o'rtasi.
  // Bir necha piksellik o'zgarishlar (yuklanish belgisi ↔ matn) e'tiborsiz qoldiriladi
  useEffect(() => {
    if (!sheetH || Math.abs(sheetH - lastMargin.current) < 24) return;
    lastMargin.current = sheetH;
    map.current?.margin(Math.max(0, sheetH - 24));
  }, [sheetH]);

  // Android "orqaga" tugmasi: avval bosqichma-bosqich (tasdiqlash → manzil → ekrandan chiqish)
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (search) return false;
      if (stage === 'pickup') return false;
      back();
      return true;
    });
    return () => sub.remove();
  });

  /** "Xaritadan tanlash": borish joyini shu ekrandagi pin bilan belgilash */
  const pickDropoffOnMap = () => {
    const a = stage === 'confirm' ? pickup : currentPickup();
    if (a) setPickup(a);
    setSearch(null);
    setEst(null);
    setStage('dropoff');
    if (dropoff) map.current?.center(dropoff, 17);
  };

  const tariffs = est?.tariffs ?? [];
  const chosen = tariffs.find((x) => x.id === tariffId) ?? tariffs[0];
  const price = chosen?.price ?? est?.price ?? null;

  const submit = async () => {
    if (!pickup || !dropoff) return;
    setSending(true);
    setError(null);
    try {
      const o = await api<TaxiOrder>('/orders', {
        method: 'POST',
        body: {
          pickup, dropoff, payment_method: pay, tariff_id: chosen?.id ?? null,
          road_distance_km: est?.distance_km ?? null, road_duration_min: est?.duration_min ?? null,
          comment: comment.trim() || null,
        },
      });
      void qc.invalidateQueries({ queryKey: qk.activeOrder });
      router.replace({ pathname: '/ride/[id]', params: { id: String(o.id) } });
    } catch (e) {
      // Faol buyurtma bor (masalan, Telegram'dan berilgan) — o'shani ochamiz
      const active = e instanceof ApiError && e.status === 409 ? await api<TaxiOrder | null>('/orders/active').catch(() => null) : null;
      if (active) {
        void qc.invalidateQueries({ queryKey: qk.activeOrder });
        Alert.alert('Faol buyurtmangiz bor', 'Avval shu safarni yakunlang yoki bekor qiling.');
        return router.replace({ pathname: '/ride/[id]', params: { id: String(active.id) } });
      }
      setError(e instanceof Error ? e.message : 'Buyurtma yuborilmadi');
    } finally {
      setSending(false);
    }
  };

  const pinMode = stage === 'pickup' || stage === 'dropoff';
  const pinColor = stage === 'pickup' ? t.green : t.primary;
  const eta = cars?.eta_min;
  const nCars = cars?.cars.length ?? 0;
  const bubble = stage === 'pickup'
    ? (moving ? null : eta ? `${eta} daq` : null)
    : stage === 'dropoff' && !moving ? 'Shu yerga' : null;
  const from = here ?? pin?.p ?? null;

  return (
    <View style={{ flex: 1, backgroundColor: t.map }}>
      <MapView ref={map} initial={here} markers={markers} route={route} onCenter={onCenter} onMoveStart={() => setMoving(true)} />

      {pinMode ? (
        <View pointerEvents="none" style={[s.pinWrap, { bottom: Math.max(0, sheetH - 24) }]}>
          <View style={{ alignItems: 'center', transform: [{ translateY: moving ? -34 : -26 }] }}>
            {bubble ? (
              <View style={[s.bubble, { backgroundColor: t.ink }]}>
                <Text style={[s.bubbleText, { color: t.onInk }]}>{bubble}</Text>
              </View>
            ) : null}
            <View style={[s.pinHead, { borderColor: pinColor, backgroundColor: t.card }]}><View style={[s.pinDot, { backgroundColor: pinColor }]} /></View>
            <View style={[s.pinLeg, { backgroundColor: pinColor }]} />
          </View>
          <View style={[s.pinShadow, moving && { opacity: 0.25, transform: [{ scale: 0.7 }] }]} />
        </View>
      ) : null}

      <SafeAreaView edges={['top']} style={s.topBar} pointerEvents="box-none">
        <MapFab icon="back" onPress={back} />
        <View style={{ flex: 1, alignItems: 'center' }} pointerEvents="none">
          {stage === 'pickup' && nCars ? (
            <View style={[s.topPill, { backgroundColor: t.card }]}>
              <View style={[s.liveDot, { backgroundColor: t.green }]} />
              <Text style={[s.topPillText, { color: t.text }]}>Yaqinda {nCars} ta taksi</Text>
            </View>
          ) : null}
          {stage === 'confirm' && est ? (
            <View style={[s.topPill, { backgroundColor: t.ink }]}>
              <Text style={[s.topPillText, { color: t.onInk }]}>{est.duration_min} daq · {fmtKm(Number(est.distance_km))}</Text>
            </View>
          ) : null}
        </View>
        <View style={{ width: 48 }} />
      </SafeAreaView>

      {pinMode ? (
        <MapFab icon="locate" onPress={() => void locate()}
          style={[s.locate, { bottom: sheetH + 12 }]} />
      ) : null}

      {/* Klaviatura ochilsa varaq ustiga ko'tariladi */}
      <KeyboardAvoidingView behavior="padding" style={[StyleSheet.absoluteFill, { justifyContent: 'flex-end' }]} pointerEvents="box-none">
      <View onLayout={(e) => setSheetH(Math.round(e.nativeEvent.layout.height))}
        style={[s.sheet, { backgroundColor: t.sheet, paddingBottom: 20 + insets.bottom, maxHeight: Math.round(winH * (stage === 'confirm' ? 0.62 : 0.54)) }]}>
        <Grabber />

        {stage === 'pickup' ? (
          <View style={{ gap: 16, flexShrink: 1 }}>
            <View style={{ gap: 4 }}>
              <Text style={[s.hello, { color: t.muted }]}>{greeting()}</Text>
              <Text style={[s.h1, { color: t.text }]}>Qayerga boramiz?</Text>
              <Pressable onPress={() => setSearch('pickup')} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                <PointMark kind="from" size={18} />
                <View style={s.addrRow}>
                  {pin?.busy || moving ? <ActivityIndicator size="small" color={t.muted} /> : (
                    <Text numberOfLines={1} style={[s.fromText, { color: t.muted }]}>{pinAddress || 'Olib ketish joyi'}</Text>
                  )}
                </View>
                <Icon n="chevDown" size={14} color={t.muted} />
              </Pressable>
            </View>

            {dropoff ? (
              <>
                <RouteCard from={pinAddress || 'Olib ketish joyi'} to={dropoff.address}
                  right={<Pressable onPress={() => setSearch('dropoff')} style={[s.roundBtn, { backgroundColor: t.card }]}><Icon n="search" size={18} /></Pressable>} />
                <BigButton title="Davom etish" disabled={!pin || moving} onPress={() => goConfirm(dropoff)} />
              </>
            ) : (
              <>
                <Pressable onPress={() => setSearch('dropoff')} style={[s.where, { backgroundColor: t.fill }]}>
                  <Icon n="search" size={22} color={t.text} />
                  <Text style={[s.whereText, { color: t.text }]}>Manzilni kiriting</Text>
                </Pressable>

                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <SavedCard icon="home" title="Uy" sub={saved.home?.address ?? "Qo'shish"} accent
                    onPress={() => (saved.home ? goConfirm(saved.home) : router.push('/places'))} />
                  <SavedCard icon="briefcase" title="Ish" sub={saved.work?.address ?? "Qo'shish"}
                    onPress={() => (saved.work ? goConfirm(saved.work) : router.push('/places'))} />
                </View>

                {/* Varaq ekranning yarmidan oshmaydi: qolgan manzillar shu ro'yxatda suriladi */}
                <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                  {recent.map((p, i) => (
                    <PlaceRow key={p.address} icon="clock" title={p.address} last={false}
                      right={from ? fmtKm(km(from, p)) : undefined} onPress={() => goConfirm(p)} first={i === 0} />
                  ))}
                  <PlaceRow icon="map" title="Xaritadan tanlash" subtitle="Borish joyini pin bilan belgilang" onPress={pickDropoffOnMap} last />
                </ScrollView>
              </>
            )}
            <ErrorNote error={error} />
          </View>
        ) : null}

        {stage === 'dropoff' ? (
          <View style={{ gap: 14 }}>
            <Text style={[s.h1, { color: t.text }]}>Qayerga?</Text>
            <Pressable onPress={() => setSearch('dropoff')} style={[s.where, { backgroundColor: t.fill }]}>
              <PointMark kind="to" size={22} />
              <View style={[s.addrRow, { flex: 1 }]}>
                {pin?.busy || moving ? <ActivityIndicator size="small" color={t.primaryInk} /> : (
                  <Text numberOfLines={1} style={[s.whereText, { color: t.text }]}>{pinAddress || 'Xaritani suring'}</Text>
                )}
              </View>
              <Icon n="search" size={20} color={t.muted} />
            </Pressable>
            <ErrorNote error={error} />
            <BigButton title="Shu yerga" disabled={!pin || pin.busy || moving}
              onPress={() => pin && goConfirm({ ...pin.p, address: pinAddress }, pickup)} />
          </View>
        ) : null}

        {stage === 'confirm' && pickup && dropoff ? (
          <View style={{ gap: 14, flexShrink: 1 }}>
            {/* Kichik ekranda tarkib suriladi, "Buyurtma berish" doim ko'rinadi */}
            <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: 14 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <RouteCard from={pickup.address} to={dropoff.address}
              right={<Pressable onPress={() => setSearch('dropoff')} style={[s.roundBtn, { backgroundColor: t.card }]}><Icon n="search" size={18} /></Pressable>} />

            {estBusy && !tariffs.length ? <ActivityIndicator color={t.primaryInk} style={{ marginVertical: 24 }} /> : null}
            {/* Tariflar yonma-yon: chapga-o'ngga suriladi */}
            <ScrollView horizontal contentContainerStyle={{ gap: 8, paddingRight: 4 }} showsHorizontalScrollIndicator={false}
              style={{ marginHorizontal: -20, flexGrow: 0 }}>
              <View style={{ width: 12 }} />
              {tariffs.map((x) => {
                const on = x.id === chosen?.id;
                return (
                  <Pressable key={x.id} onPress={() => setTariffId(x.id)} accessibilityState={{ selected: on }}
                    style={[s.tariff, { borderColor: on ? t.primary : t.line, backgroundColor: on ? t.primarySoft : t.card }]}>
                    <TariffCar kind={carKind(x)} />
                    <Text style={[s.tariffName, { color: t.text }]} numberOfLines={1}>{x.name}</Text>
                    <Text style={[s.tariffPrice, { color: t.text }]}>{money(x.price)}</Text>
                    <Text style={[s.tariffMeta, { color: t.muted }]} numberOfLines={1}>
                      {eta ? `${eta} daq · ` : ''}{x.seats} o‘rin
                    </Text>
                  </Pressable>
                );
              })}
              <View style={{ width: 12 }} />
            </ScrollView>
            {chosen?.description ? <Text style={[s.tariffMeta, { color: t.muted, marginTop: -6 }]} numberOfLines={1}>{chosen.name}: {chosen.description}</Text> : null}

            <Pressable onPress={payMethods.length > 1 ? () => setPayOpen(true) : undefined}
              style={[s.payRow, { borderColor: t.line, backgroundColor: t.card }]}>
              <PayTile id={pay} size={28} />
              <Text style={[s.payText, { color: t.text }]}>{payTitle(pay)}</Text>
              <Text style={[s.payHint, { color: t.muted }]}>{payMethods.length > 1 ? 'o‘zgartirish' : 'safar oxirida'}</Text>
              {payMethods.length > 1 ? <Icon n="next" size={16} color={t.muted} /> : null}
            </Pressable>
            <View style={[s.payRow, { borderColor: t.line, backgroundColor: t.card }]}>
              <Icon n="chat" size={18} color={t.muted} />
              <TextInput value={comment} onChangeText={setComment} maxLength={200}
                placeholder="Haydovchiga izoh (ixtiyoriy)" placeholderTextColor={t.faint}
                style={[s.payText, { color: t.text, fontFamily: font.medium, paddingVertical: 0 }]} />
            </View>
            </ScrollView>
            <ErrorNote error={error} />
            {!est && !estBusy ? (
              <BigButton title="Narxni qayta hisoblash" onPress={() => void estimate(pickup, dropoff)} />
            ) : <BigButton title={price ? `Buyurtma berish · ${money(price)}` : 'Buyurtma berish'} loading={sending}
              disabled={estBusy || !price} onPress={submit} />}
          </View>
        ) : null}
      </View>
      </KeyboardAvoidingView>

      <PaySheet visible={payOpen} value={pay} onPick={setPay} onClose={() => setPayOpen(false)} />

      {search ? (
        <PlaceSearch
          title={search === 'pickup' ? 'Qayerdan' : 'Qayerga'}
          initial={search === 'dropoff' ? dropoff ?? pin?.p ?? here : pin?.p ?? here}
          onClose={() => setSearch(null)}
          onMap={search === 'dropoff' ? pickDropoffOnMap : () => { setSearch(null); setStage('pickup'); }}
          onPick={(p) => {
            setSearch(null);
            if (search === 'pickup') {
              setPickup(p);
              map.current?.center(p, 17);
              if (dropoff && stage === 'confirm') goConfirm(dropoff, p);
            } else goConfirm(p, stage === 'pickup' ? null : pickup);
          }}
        />
      ) : null}
    </View>
  );
}

function SavedCard({ icon, title, sub, accent, onPress }: { icon: string; title: string; sub: string; accent?: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.saved, { borderColor: t.line }, pressed && { opacity: 0.7 }]}>
      <IconTile n={icon} bg={accent ? t.primary : t.fill} color={accent ? t.onPrimary : t.text} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[s.savedTitle, { color: t.text }]}>{title}</Text>
        <Text style={[s.savedSub, { color: t.muted }]} numberOfLines={1}>{sub}</Text>
      </View>
    </Pressable>
  );
}

function PlaceRow({ icon, title, subtitle, right, onPress, last }: {
  icon: string; title: string; subtitle?: string; right?: string; onPress: () => void; last?: boolean; first?: boolean;
}) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.row, !last && { borderBottomWidth: 1, borderBottomColor: t.lineSoft }, pressed && { opacity: 0.6 }]}>
      <Icon n={icon} size={22} color={t.muted} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text numberOfLines={1} style={[s.rowTitle, { color: t.text }]}>{title}</Text>
        {subtitle ? <Text numberOfLines={1} style={[s.rowSub, { color: t.muted }]}>{subtitle}</Text> : null}
      </View>
      {right ? <Text style={[s.rowSub, { color: t.muted }]}>{right}</Text> : null}
    </Pressable>
  );
}

function BigButton({ title, onPress, disabled, loading }: { title: string; onPress: () => void; disabled?: boolean; loading?: boolean }) {
  const t = useTheme();
  const off = disabled || loading;
  return (
    <Pressable onPress={off ? undefined : onPress}
      style={({ pressed }) => [s.big, { backgroundColor: off ? t.fill : t.primary }, pressed && !off && { opacity: 0.85 }]}>
      {loading ? <ActivityIndicator color="#fff" /> : (
        <Text style={[s.bigText, { color: off ? t.faint : t.onPrimary }]}>{title}</Text>
      )}
    </Pressable>
  );
}

const s = StyleSheet.create({
  addrRow: { height: 24, justifyContent: 'center', flexShrink: 1 },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 16 },
  topPill: { height: 40, paddingHorizontal: 16, borderRadius: 20, flexDirection: 'row', alignItems: 'center', gap: 8, elevation: 4,
    shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 10 },
  topPillText: { fontFamily: font.semibold, fontSize: 14 },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  locate: { position: 'absolute', right: 16 },
  pinWrap: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  bubble: { borderRadius: 16, paddingHorizontal: 12, height: 32, justifyContent: 'center', marginBottom: 6 },
  bubbleText: { fontFamily: font.semibold, fontSize: 13 },
  pinHead: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 4 },
  pinDot: { width: 8, height: 8, borderRadius: 4 },
  pinLeg: { width: 3, height: 14, borderBottomLeftRadius: 2, borderBottomRightRadius: 2 },
  pinShadow: { width: 10, height: 4, borderRadius: 3, backgroundColor: 'rgba(0,0,0,0.3)', marginTop: -24 },
  sheet: {
    flexShrink: 1, borderTopLeftRadius: 28, borderTopRightRadius: 28,
    paddingHorizontal: 20, paddingTop: 12, elevation: 16, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 24,
  },
  hello: { fontFamily: font.medium, fontSize: 14 },
  h1: { fontFamily: font.heavy, fontSize: 26, letterSpacing: -0.5 },
  fromDot: { width: 10, height: 10, borderRadius: 5, borderWidth: 3 },
  fromText: { fontFamily: font.semibold, fontSize: 13, flexShrink: 1 },
  toDot: { width: 10, height: 10, borderRadius: 2 },
  where: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, paddingLeft: 16, paddingRight: 8, height: 56 },
  whereText: { flex: 1, fontFamily: font.semibold, fontSize: 17 },
  saved: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderWidth: 1, borderRadius: 16 },
  savedTitle: { fontFamily: font.bold, fontSize: 15 },
  savedSub: { fontFamily: font.medium, fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 },
  rowTitle: { fontFamily: font.semibold, fontSize: 15 },
  rowSub: { fontFamily: font.medium, fontSize: 13 },
  roundBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  tariff: { width: 124, paddingHorizontal: 10, paddingTop: 8, paddingBottom: 10, borderRadius: 18, borderWidth: 2, gap: 1 },
  tariffName: { fontFamily: font.bold, fontSize: 16 },
  tariffMeta: { fontFamily: font.medium, fontSize: 13 },
  tariffPrice: { fontFamily: font.bold, fontSize: 16 },
  payRow: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 48, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1 },
  payText: { flex: 1, fontFamily: font.semibold, fontSize: 15 },
  payHint: { fontFamily: font.medium, fontSize: 13 },
  big: { height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  bigText: { fontFamily: font.heavy, fontSize: 17 },
});
