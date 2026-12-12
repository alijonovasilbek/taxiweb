/**
 * Servis sahifasi: ma'lumot, mashina (yoki uning turi — faqat avtoservisda), xizmatlar mos narx bilan, sharhlar.
 * Xizmat tanlangach pastda "Vaqt tanlash". ?services=1,2 — "Yana bron qilish"dan tanlangan holda ochiladi.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  CLASSES, className, isVehicle, minutesText, parseIds, priceText, summary, useCarPick, useMyCar, useServices, type CarClass, type Service,
} from '../../api/auto';
import { ApiError } from '../../api/client';
import { mk, num, openText, scheduleText, setFavorite, useMerchant, useReviews } from '../../api/market';
import { Chips } from '../../components/form';
import { myLocation } from '../../components/PlacePicker';
import { Cover } from '../../components/Thumb';
import { BackHeader, Badge, Button, Card, Empty, ErrorNote, Icon, Screen, T } from '../../components/ui';
import { font, useTheme } from '../../theme';

export default function AutoShop() {
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const { id, services: want } = useLocalSearchParams<{ id: string; services?: string }>();
  const mid = Number(id);
  const here = useQuery({ queryKey: ['market-here'], queryFn: () => myLocation().catch(() => null), staleTime: 5 * 60_000 });
  const shop = useMerchant(mid, here.data);
  const info = useServices(mid);
  const reviews = useReviews(mid);
  const { cars, car } = useMyCar();
  const pickCar = useCarPick((x) => x.set);
  const [ownCls, setOwnCls] = useState<CarClass>('sedan');
  const [picked, setPicked] = useState<number[]>(() => parseIds(want));
  const [fav, setFav] = useState<boolean | null>(null);
  const m = shop.data;

  if (!m || !info.data || cars.isLoading) {
    const error = shop.error ?? info.error;
    const gone = error instanceof ApiError && error.status === 404;
    return (
      <Screen>
        <BackHeader title="Servis" onBack={() => router.back()} />
        {gone ? <Empty icon="services" title="Servis topilmadi" /> : error ? (
          <>
            <ErrorNote error={error} />
            <Button title="Qayta yuklash" kind="secondary" onPress={() => { void shop.refetch(); void info.refetch(); }} />
          </>
        ) : <T kind="muted">Yuklanmoqda…</T>}
      </Screen>
    );
  }
  const vehicle = isVehicle(info.data);
  const cls: CarClass | null = vehicle ? car?.car_class ?? ownCls : null;
  const { services, bookable, instant } = info.data;
  const fitsCar = (x: Service) => !cls || x.car_classes.includes(cls);
  const can = (x: Service) => bookable && x.bookable && fitsCar(x);
  const chosen = services.filter((x) => picked.includes(x.id) && can(x));
  const sum = summary(chosen, cls);
  const isFav = fav ?? !!m.is_fav;
  const toggleFav = async () => {
    setFav(!isFav);
    try {
      await setFavorite(m.id, !isFav);
      void qc.invalidateQueries({ queryKey: ['market-merchants'] });
      void qc.invalidateQueries({ queryKey: mk.merchant(m.id) });
    } catch {
      setFav(isFav);
    }
  };
  const toggle = (sid: number) => setPicked((l) => (l.includes(sid) ? l.filter((x) => x !== sid) : [...l, sid]));

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + (chosen.length ? 130 : 30) }}>
        <View>
          <Cover url={m.cover_url || m.logo_url} icon={m.category_icon || 'services'} height={220} />
          <Pressable onPress={() => router.back()} hitSlop={10} accessibilityLabel="Orqaga"
            style={[s.round, { top: insets.top + 10, left: 16, backgroundColor: t.card, borderColor: t.line }]}><Icon n="back" size={22} /></Pressable>
          <Pressable onPress={toggleFav} hitSlop={10} accessibilityLabel="Sevimli" accessibilityState={{ selected: isFav }}
            style={[s.round, { top: insets.top + 10, right: 16, backgroundColor: t.card, borderColor: t.line }]}>
            <Icon n="heart" size={22} color={isFav ? t.primaryInk : t.text} filled={isFav} />
          </Pressable>
        </View>
        <View style={{ padding: 16, gap: 12 }}>
          <View style={{ gap: 6 }}>
            <Text style={[s.name, { color: t.text }]}>{m.name}</Text>
            <T kind="small">{m.category || 'Servis'}{m.distance_km != null ? ` · ${m.distance_km} km` : ''}</T>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              <Badge text={openText(m)} tone={m.open_now ? 'green' : 'neutral'} />
              {m.rating_count ? <Badge text={`★ ${num(m.rating).toFixed(1)} · ${m.rating_count} baho`} tone="orange" /> : null}
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button title="Yo'l" icon="nav" kind="secondary" style={s.action}
              onPress={() => void Linking.openURL(`https://yandex.uz/maps/?rtext=~${m.lat},${m.lng}&rtt=auto`)} />
            {m.phone ? <Button title="Qo'ng'iroq" icon="call" kind="secondary" style={s.action} onPress={() => void Linking.openURL(`tel:${m.phone}`)} /> : null}
          </View>
          <View style={{ gap: 4 }}>
            <T kind="small"><Icon n="clock" size={13} color={t.muted} /> {scheduleText(m)}</T>
            <T kind="small"><Icon n="pin" size={13} color={t.muted} /> {m.address}</T>
          </View>
          {m.description ? <T kind="muted">{m.description}</T> : null}

          {vehicle ? <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <T style={{ fontFamily: font.heavy, fontSize: 16 }}>{car ? 'Mashinangiz' : 'Mashina turi'}</T>
              {(cars.data?.length ?? 0) < 10 ? (
                <Pressable onPress={() => router.push('/auto/car')} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Icon n="plus" size={16} />
                  <Text style={{ color: t.text, fontFamily: font.bold, fontSize: 14 }}>Mashina</Text>
                </Pressable>
              ) : null}
            </View>
            {car
              ? <Chips items={(cars.data ?? []).map((c) => ({ value: c.id, label: [c.model, c.plate].filter(Boolean).join(' · ') }))} value={car.id} onChange={pickCar} />
              : <Chips items={CLASSES} value={cls ?? 'sedan'} onChange={setOwnCls} />}
            <T kind="small">{car ? `${className(cls ?? 'sedan')}. Narxlar shu turga ko'ra ko'rsatilgan` : "Narx mashina turiga qarab o'zgaradi"}</T>
          </Card> : null}

          <T kind="h2" style={{ marginTop: 6 }}>Xizmatlar</T>
          {!services.length ? <Empty icon="services" title="Xizmatlar hali kiritilmagan" text="Narx va vaqtni telefon orqali so'rang" /> : null}
          {services.length && !bookable ? (
            <Card style={{ borderLeftWidth: 4, borderLeftColor: t.primary }}>
              <T kind="small">Servis hozir ilova orqali bron qabul qilmayapti. Qo'ng'iroq qilib yozilishingiz mumkin.</T>
            </Card>
          ) : null}
          {services.map((x) => {
            const fits = fitsCar(x);
            const ok = can(x);
            const on = ok && picked.includes(x.id);
            return (
              <Pressable key={x.id} disabled={!ok} onPress={() => toggle(x.id)} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: !ok }}
                style={[s.service, { backgroundColor: t.card, borderColor: on ? t.primary : t.lineSoft, opacity: fits ? 1 : 0.5 }]}>
                <View style={{ flex: 1, gap: 3 }}>
                  <T style={{ fontFamily: font.bold }}>{x.name}</T>
                  {x.description ? <T kind="small">{x.description}</T> : null}
                  <T kind="small">
                    {minutesText(x.duration_min)}
                    {!fits ? " · bu turdagi mashinaga ko'rsatilmaydi" : !x.bookable && bookable ? ' · faqat telefon orqali' : ''}
                  </T>
                </View>
                <T style={{ fontFamily: font.heavy, textAlign: 'right', maxWidth: 130 }}>{priceText(x, cls)}</T>
                {ok ? (
                  <View style={[s.check, { borderColor: on ? t.primary : t.grabber, backgroundColor: on ? t.primary : 'transparent' }]}>
                    {on ? <Icon n="check" size={15} color={t.onPrimary} /> : null}
                  </View>
                ) : null}
              </Pressable>
            );
          })}

          {reviews.data?.length ? <T kind="h2" style={{ marginTop: 6 }}>Sharhlar</T> : null}
          {(reviews.data ?? []).slice(0, 10).map((r, i) => (
            <Card key={`${r.created_at}${i}`}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <T style={{ fontFamily: font.bold }}>{r.first_name || 'Mijoz'}</T>
                <T color={t.orange}>{'★'.repeat(num(r.stars))}</T>
              </View>
              {r.comment ? <T>{r.comment}</T> : null}
            </Card>
          ))}
        </View>
      </ScrollView>

      {chosen.length ? (
        <View style={[s.bar, { backgroundColor: t.card, borderColor: t.line, paddingBottom: insets.bottom + 12 }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <T kind="small">{chosen.length} ta xizmat · {minutesText(sum.minutes)}</T>
            <T style={{ fontFamily: font.heavy, fontSize: 17 }}>{sum.price}</T>
          </View>
          <Button title="Vaqt tanlash" icon="calendar" onPress={() => router.push({
            pathname: '/auto/book/[id]',
            params: {
              id: String(m.id), services: chosen.map((x) => x.id).join(','), cls: cls ?? '',
              ...(car && vehicle ? { car: String(car.id) } : {}), ...(instant ? { instant: '1' } : {}),
            },
          })} />
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  round: { position: 'absolute', width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  name: { fontFamily: font.heavy, fontSize: 24, letterSpacing: -0.4 },
  action: { flex: 1, height: 48 },
  service: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18, borderWidth: 2, padding: 14 },
  check: { width: 24, height: 24, borderRadius: 8, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopWidth: 1, paddingHorizontal: 16, paddingTop: 12, gap: 10 },
});
