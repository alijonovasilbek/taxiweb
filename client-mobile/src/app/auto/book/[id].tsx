/**
 * Servis broni: usta (sartarosh, salon… 2+ usta bo'lsa), kun va soat, mashina (faqat avtoservisda), telefon, izoh.
 * Usta tanlansa — vaqtlar faqat shu ustaning bandligiga qarab chiqadi; "Farqi yo'q" — istalgan bo'sh usta.
 * Birinchi ochilishda bugun joy bo'lmasa — bir hafta ichidagi eng yaqin bo'sh kun ochiladi.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState, type ReactNode } from 'react';
import { Image, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Switch, Text, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  ak, className, dayName, fetchSlots, HORIZON, mastersFor, minutesText, parseIds, plusDays, priceText, summary, todayIso, useCars,
  useSaveCar, useServices, weekday, when, type Car, type CarClass, type Master, type Visit,
} from '../../../api/auto';
import { api, ApiError } from '../../../api/client';
import { useMe } from '../../../api/hooks';
import { imageSrc, useMerchant } from '../../../api/market';
import { CarFields, type CarDraft } from '../../../components/CarFields';
import { Field, Input } from '../../../components/form';
import { Avatar, BackHeader, Button, Card, ErrorNote, Icon, IconTile, T } from '../../../components/ui';
import { font, useTheme } from '../../../theme';

const PARTS: [string, number, number][] = [['Ertalab', 0, 12], ['Kunduzi', 12, 17], ['Kechqurun', 17, 24]];
const DAY_W = 92;

export default function AutoBook() {
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const p = useLocalSearchParams<{ id: string; services: string; cls: string; car?: string; instant?: string }>();
  const mid = Number(p.id);
  const ids = p.services;
  const cls = (p.cls || null) as CarClass | null; // bo'sh — mashinasiz xizmat
  const clsKey = cls ?? '';
  const shop = useMerchant(mid);
  const info = useServices(mid);
  const cars = useCars();
  const car = cars.data?.find((c) => c.id === Number(p.car)) ?? null;
  const services = (info.data?.services ?? []).filter((x) => parseIds(ids).includes(x.id));
  const sum = summary(services, cls);
  const masters = mastersFor(info.data?.masters, parseIds(ids));
  const [master, setMaster] = useState(0); // 0 — farqi yo'q
  const post = masters.some((m) => m.id === master) ? master : 0;

  const [today] = useState(todayIso);
  const days = Array.from({ length: HORIZON + 1 }, (_, i) => plusDays(today, i));
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const [starts, setStarts] = useState<string | null>(null);
  // Eng yaqin bo'sh kun (7 kun ichida topilmasa — bugun). Ko'rilgan kunlar keshga yoziladi, qayta so'ralmaydi.
  const first = useQuery({
    queryKey: ['auto-first-day', mid, ids, cls, post],
    gcTime: 0,
    staleTime: Infinity,
    queryFn: async () => {
      for (let i = 0; i <= 7; i += 1) {
        const d = plusDays(today, i);
        const list = await fetchSlots(mid, d, ids, clsKey, post);
        qc.setQueryData(ak.slots(mid, d, ids, clsKey, post), list);
        if (list.some((x) => x.free > 0)) return d;
      }
      return today;
    },
  });
  const day = pickedDay ?? first.data ?? null;
  const slots = useQuery({
    queryKey: ak.slots(mid, day ?? '', ids, clsKey, post),
    enabled: !!day,
    refetchInterval: 60_000,
    queryFn: () => fetchSlots(mid, day!, ids, clsKey, post),
  });
  const slot = slots.data?.find((x) => x.starts_at === starts && x.free > 0) ?? null;
  const anyFree = slots.data?.some((x) => x.free > 0);
  const loadError = day ? (slots.data ? null : slots.error) : first.error;
  const choose = (d: string) => { setPickedDay(d); setStarts(null); };
  // Usta almashsa: o'sha kun qoladi (tanlangan bo'lsa), vaqt qaytadan tanlanadi
  const pickMaster = (id: number) => { setMaster(id); setStarts(null); };

  const strip = useRef<ScrollViewInstance>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const formY = useRef(0);
  const pickSlot = (v: string) => {
    setStarts(v);
    // Vaqt tanlangach pastdagi ma'lumotlar va "Bron qilish" ko'rinsin
    setTimeout(() => scroll.current?.scrollTo({ y: Math.max(0, formY.current - 12), animated: true }), 120);
  };
  const done = (v: Visit) => {
    void qc.invalidateQueries({ queryKey: ak.visits });
    qc.removeQueries({ queryKey: ['auto-slots', mid] });
    qc.setQueryData(ak.visit(v.id), v);
    // Servis sahifasi ham yopiladi: "orqaga" bosilsa — ro'yxatga
    router.dismissTo('/auto');
    router.push({ pathname: '/auto/visit/[id]', params: { id: String(v.id) } });
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView ref={scroll} contentContainerStyle={{ padding: 16, paddingTop: 20, paddingBottom: 32, gap: 14 }} keyboardShouldPersistTaps="handled">
          <BackHeader title="Vaqt tanlang" onBack={() => router.back()} />
          <T kind="muted">{[shop.data?.name, services.map((x) => x.name).join(', '), sum.minutes ? minutesText(sum.minutes) : ''].filter(Boolean).join(' · ')}</T>
          {masters.length > 1 ? <MasterPicker list={masters} value={post} onChange={pickMaster} /> : null}

          {day ? (
            <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }}
              contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}
              onContentSizeChange={() => strip.current?.scrollTo({ x: Math.max(0, days.indexOf(day) - 1) * (DAY_W + 8), animated: false })}>
              {days.map((d) => {
                const on = d === day;
                return (
                  <Pressable key={d} onPress={() => choose(d)} accessibilityRole="button" accessibilityState={{ selected: on }}
                    style={[s.day, { backgroundColor: on ? t.primary : t.card, borderColor: on ? t.primary : t.line }]}>
                    <Text style={[s.wd, { color: on ? t.onPrimary : t.muted }]}>{weekday(d)}</Text>
                    <Text style={[s.dayText, { color: on ? t.onPrimary : t.text }]} numberOfLines={1}>{dayName(d)}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}

          {loadError ? (
            <>
              <ErrorNote error={loadError} />
              <Button title="Qayta urinish" kind="secondary" onPress={() => { if (day) void slots.refetch(); else void first.refetch(); }} />
            </>
          ) : !slots.data ? <T kind="muted">Bo'sh vaqtlar yuklanmoqda…</T> : null}
          {slots.data && !anyFree ? (
            <Card style={{ gap: 12 }}>
              <T style={{ fontFamily: font.bold, textAlign: 'center' }}>{post ? 'Bu kunda ustaning bo\'sh vaqti yo\'q' : "Bu kunda bo'sh vaqt yo'q"}</T>
              {post ? <Button title="Istalgan usta" kind="secondary" onPress={() => pickMaster(0)} /> : null}
              {day && day < days[days.length - 1] ? <Button title="Keyingi kun" kind="secondary" onPress={() => choose(plusDays(day, 1))} /> : null}
            </Card>
          ) : null}
          {anyFree ? PARTS.map(([label, a, b]) => {
            const list = (slots.data ?? []).filter((x) => { const h = Number(x.label.slice(0, 2)); return h >= a && h < b; });
            if (!list.length) return null;
            return (
              <View key={label} style={{ gap: 8 }}>
                <T kind="small">{label}</T>
                <View style={s.slots}>
                  {list.map((x) => {
                    const on = slot?.starts_at === x.starts_at;
                    return (
                      <Pressable key={x.starts_at} disabled={!x.free} onPress={() => pickSlot(x.starts_at)} accessibilityRole="button"
                        accessibilityState={{ selected: on, disabled: !x.free }}
                        style={[s.slot, { backgroundColor: on ? t.primary : x.free ? t.card : t.fill, borderColor: on ? t.primary : x.free ? t.line : t.fill }]}>
                        <Text style={[s.slotText, { color: on ? t.onPrimary : x.free ? t.text : t.faint }, !x.free && { textDecorationLine: 'line-through' }]}>{x.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            );
          }) : null}

          {starts && slots.data && !slot ? <ErrorNote error="Tanlangan vaqt band bo'ldi — boshqasini tanlang" /> : null}
          <View onLayout={(e) => { formY.current = e.nativeEvent.layout.y; }} style={slot ? undefined : { display: 'none' }}>
            <BookForm mid={mid} ids={parseIds(ids)} cls={cls} car={car} post={post} startsAt={slot?.starts_at ?? null} onTaken={() => void slots.refetch()} onDone={done}>
              <Card>
                {post ? (
                  <View style={s.line}><T kind="muted" style={{ flex: 1 }}>Usta</T><T style={{ fontFamily: font.bold }}>{masters.find((m) => m.id === post)?.name}</T></View>
                ) : null}
                {services.map((x) => (
                  <View key={x.id} style={s.line}><T kind="muted" style={{ flex: 1 }}>{x.name}</T><T>{priceText(x, cls)}</T></View>
                ))}
                <View style={s.line}>
                  <T style={{ fontFamily: font.heavy, flex: 1 }}>Jami · {minutesText(sum.minutes)}</T>
                  <T style={{ fontFamily: font.heavy }}>{sum.price}</T>
                </View>
                <T kind="small">
                  {p.instant ? 'Bron darhol tasdiqlanadi.' : 'Servis bronni tasdiqlashi kerak, javobi haqida xabar keladi.'} To'lov joyida.
                  {!sum.fixed ? " Yakuniy narx ko'rikdan keyin aytiladi." : ''}
                </T>
              </Card>
            </BookForm>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** Usta tanlash: "Farqi yo'q" (birinchi bo'sh usta) yoki aniq usta — rasmi, ismi va u haqida */
function MasterPicker({ list, value, onChange }: { list: Master[]; value: number; onChange: (id: number) => void }) {
  const t = useTheme();
  const items: (Master | null)[] = [null, ...list];
  return (
    <View style={{ gap: 8 }}>
      <T style={{ fontFamily: font.heavy, fontSize: 16 }}>Usta</T>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
        {items.map((m) => {
          const id = m?.id ?? 0;
          const on = id === value;
          return (
            <Pressable key={id} onPress={() => onChange(id)} accessibilityRole="button" accessibilityState={{ selected: on }}
              accessibilityLabel={m ? `Usta ${m.name}` : "Farqi yo'q"}
              style={[s.master, { backgroundColor: on ? t.primarySoft : t.card, borderColor: on ? t.primary : t.line }]}>
              {m ? (m.photo_url ? <Image source={imageSrc(m.photo_url)} style={s.photo} resizeMode="cover" /> : <Avatar name={m.name} size={48} />)
                : <View style={[s.photo, { backgroundColor: t.fill, alignItems: 'center', justifyContent: 'center' }]}><Icon n="people" size={22} color={t.muted} /></View>}
              <Text style={[s.masterName, { color: t.text }]} numberOfLines={1}>{m ? m.name : "Farqi yo'q"}</Text>
              <Text style={[s.masterAbout, { color: t.muted }]} numberOfLines={2}>{m ? m.about || ' ' : 'Birinchi bo\'sh usta'}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** Mashina, telefon, izoh. Kun almashsa ham yozilganlari saqlanadi (forma yashiriladi, o'chirilmaydi). */
function BookForm({ mid, ids, cls, car, post, startsAt, children, onTaken, onDone }: {
  mid: number; ids: number[]; cls: CarClass | null; car: Car | null; post: number; startsAt: string | null; children: ReactNode;
  onTaken: () => void; onDone: (v: Visit) => void;
}) {
  const t = useTheme();
  const me = useMe();
  const save = useSaveCar();
  const [draft, setDraft] = useState<CarDraft>({ model: '', plate: '', car_class: cls ?? 'sedan' });
  const [remember, setRemember] = useState(true);
  const [phone, setPhone] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const phoneValue = phone ?? me.data?.phone ?? '';

  const submit = async () => {
    if (cls && !car && draft.model.trim().length < 2) return setError('Mashina rusumini yozing. Masalan: Cobalt');
    setBusy(true);
    setError(null);
    try {
      const v = await api<Visit>('/auto/visits', {
        method: 'POST',
        body: {
          merchant_id: mid, service_ids: ids, starts_at: startsAt, phone: phoneValue.trim() || null, comment: comment.trim() || null,
          ...(post ? { post_id: post } : {}),
          ...(!cls ? {} : car ? { car_id: car.id } : { car_class: cls, car_model: draft.model.trim(), car_plate: draft.plate.trim() || null }),
        },
      });
      // Bron bo'lgach saqlanadi: saqlanmasa ham (masalan, 10 tadan ko'p) bronga ta'sir qilmaydi
      if (cls && !car && remember) await save(draft).catch(() => undefined);
      onDone(v);
    } catch (e) {
      setError(e);
      setBusy(false);
      if (e instanceof ApiError && e.status === 409) onTaken(); // vaqt band bo'lib qolgan bo'lishi mumkin
    }
  };

  return (
    <View style={{ gap: 14 }}>
      {!cls ? null : car ? (
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <IconTile n="car" size={40} />
          <View style={{ flex: 1 }}>
            <T style={{ fontFamily: font.bold }}>{car.model}</T>
            <T kind="small">{[car.plate, className(car.car_class)].filter(Boolean).join(' · ')}</T>
          </View>
        </Card>
      ) : (
        <Card style={{ gap: 12 }}>
          <CarFields value={draft} onChange={(d) => { setDraft(d); setError(null); }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <T style={{ flex: 1 }}>Keyingi safar uchun eslab qolish</T>
            <Switch value={remember} onValueChange={setRemember} trackColor={{ true: t.primary, false: t.line }} thumbColor="#fff" />
          </View>
        </Card>
      )}
      <Field label="Telefon"><Input value={phoneValue} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+998" maxLength={20} /></Field>
      <Field label="Izoh (ixtiyoriy)">
        <Input value={comment} onChangeText={setComment} multiline maxLength={500} placeholder={cls ? 'Nima bezovta qilyapti, istaklaringiz…' : 'Istaklaringiz…'} />
      </Field>
      {children}
      <ErrorNote error={error} />
      <Button title={startsAt ? `${when(startsAt)} ga bron qilish` : 'Bron qilish'} icon="check" loading={busy} disabled={!startsAt} onPress={submit} />
    </View>
  );
}

const s = StyleSheet.create({
  day: { width: DAY_W, height: 56, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 4 },
  wd: { fontFamily: font.medium, fontSize: 12 },
  dayText: { fontFamily: font.bold, fontSize: 13 },
  slots: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  slot: { width: 76, height: 44, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  slotText: { fontFamily: font.bold, fontSize: 15 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  master: { width: 112, borderRadius: 16, borderWidth: 1.5, padding: 10, alignItems: 'center', gap: 6 },
  photo: { width: 48, height: 48, borderRadius: 24 },
  masterName: { fontFamily: font.bold, fontSize: 14, textAlign: 'center' },
  masterAbout: { fontFamily: font.medium, fontSize: 11.5, textAlign: 'center', lineHeight: 15, minHeight: 30 },
});
