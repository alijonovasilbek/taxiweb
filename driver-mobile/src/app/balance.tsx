/**
 * Balans: har bir bajarilgan buyurtma uchun xizmat haqi shu yerdan yechiladi.
 * To'ldirish: kartaga pul o'tkazish → chek rasmini ilovadan yoki botdan yuborish → admin tasdiqlaydi.
 */
import { useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { api, upload } from '../api/client';
import { getSocket } from '../api/socket';
import { Input } from '../components/form';
import { BackHeader, Badge, Button, Card, ErrorNote, Icon, LoadState, money, Screen, T } from '../components/ui';
import { balanceKey, useBalance, type Plan } from '../lib/balance';
import { fileForm, pickPhoto } from '../lib/photo';
import { font, useTheme } from '../theme';

const KIND: Record<string, string> = { topup: "To'ldirish", fee: 'Xizmat haqi', adjust: 'Admin tuzatishi', refund: 'Qaytarildi', package: 'Paket' };
const TOPUP: Record<string, { text: string; tone: 'orange' | 'green' | 'red' }> = {
  pending: { text: 'Tekshirilmoqda', tone: 'orange' },
  approved: { text: 'Tasdiqlandi', tone: 'green' },
  rejected: { text: 'Rad etildi', tone: 'red' },
};
const date = (iso: string | null) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)} ${iso.slice(11, 16)}` : '');
const pad = (n: number) => String(n).padStart(2, '0');
/** Mahalliy vaqtda: 12.12.2026 18:30 */
const localDate = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
/** Qolgan muddat: "10 kun" yoki bir kundan kam bo'lsa "5 soat" */
const timeLeft = (iso: string | null, now: number) => {
  const ms = iso ? Math.max(0, new Date(iso).getTime() - now) : 0;
  const days = Math.floor(ms / 86_400_000);
  return days >= 1 ? `${days} kun` : `${Math.max(1, Math.floor(ms / 3_600_000))} soat`;
};
const nowMs = () => Date.now();

export default function Balance() {
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const { data, error, isFetching, isRefetching, refetch } = useBalance();
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [buying, setBuying] = useState<number | null>(null);
  const [planErr, setPlanErr] = useState<string | null>(null);

  useEffect(() => {
    const socket = getSocket();
    const on = () => void qc.invalidateQueries({ queryKey: balanceKey });
    socket?.on('balance_changed', on);
    return () => {
      socket?.off('balance_changed', on);
    };
  }, [qc]);

  const send = (src: 'camera' | 'library') => async () => {
    setErr(null);
    const sum = Number(amount.replace(/\D/g, ''));
    if (!sum || sum < 1000) return setErr("Summani kiriting (kamida 1 000 so'm)");
    try {
      const file = await pickPhoto(src);
      if (!file) return;
      setBusy(true);
      await upload('/balance/topups', fileForm({ amount: String(sum) }, file));
      setAmount('');
      setSent(true);
      void refetch();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Yuborilmadi');
    } finally {
      setBusy(false);
    }
  };

  const [copied, setCopied] = useState(false);
  const copyCard = async () => {
    await Clipboard.setStringAsync(data!.card_number.replace(/\s/g, ''));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const ask = () => Alert.alert('Chek rasmi', "To'lov cheki (skrinshot) aniq ko'rinsin.", [
    { text: 'Bekor', style: 'cancel' },
    { text: 'Galereya', onPress: () => void send('library')() },
    { text: 'Kamera', onPress: () => void send('camera')() },
  ]);

  const buy = (p: Plan) => {
    setPlanErr(null);
    const extend = data?.mode === 'package';
    Alert.alert(`${p.days} kunlik paket`,
      `${money(p.price)} balansdan yechiladi.${extend ? ' Faol paketingiz tugagach boshlanadi (muddat uzayadi).' : ''} ` +
      'Paket davomida taksi buyurtmalari uchun xizmat haqi olinmaydi.', [
        { text: 'Bekor', style: 'cancel' },
        {
          text: 'Sotib olish',
          onPress: async () => {
            setBuying(p.id);
            try {
              await api(`/balance/packages/${p.id}/buy`, { method: 'POST' });
              void refetch();
            } catch (e) {
              setPlanErr(e instanceof Error ? e.message : 'Xatolik');
            } finally {
              setBuying(null);
            }
          },
        },
      ]);
  };

  const low = data && data.blockers.length > 0;
  const taxiFee = data?.fees.find((f) => f.code === 'taxi')?.amount;

  return (
    <Screen refresh={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} />}>
      <BackHeader title="Balans" onBack={() => router.back()} />
      {!data && error ? <LoadState error={error} busy={isFetching} onRetry={() => void refetch()} /> : null}

      <View style={[s.hero, { backgroundColor: t.hero }]}>
        <Text style={s.heroLabel}>Joriy balans</Text>
        <Text style={s.heroValue}>{data ? money(data.balance) : '…'}</Text>
        {data?.package ? (
          <Text style={s.heroSub}>Paket faol: {localDate(data.package.ends_at)} gacha — taksi uchun haq yechilmaydi</Text>
        ) : taxiFee !== undefined ? <Text style={s.heroSub}>Har bir taksi buyurtmasi uchun {money(taxiFee)} yechiladi</Text> : null}
      </View>

      {data?.plans.length ? (
        <Card>
          <T kind="title">To'lov turi</T>
          <T kind="muted">O'zingizga qulayini tanlang: har buyurtma uchun to'lash yoki muddatli paket.</T>
          <View style={[s.mode, { borderColor: data.mode === 'per_order' ? t.primary : t.line, backgroundColor: t.fill }]}>
            <Icon n="receipt" size={22} color={data.mode === 'per_order' ? t.primaryInk : t.muted} />
            <View style={{ flex: 1 }}>
              <Text style={[s.lineTitle, { color: t.text }]}>Har buyurtma uchun</Text>
              <Text style={[s.p, { color: t.muted }]}>
                {taxiFee !== undefined ? `${money(taxiFee)} har bir bajarilgan safar uchun` : 'Har bir bajarilgan safar uchun'}
              </Text>
            </View>
            {data.mode === 'per_order' ? <Badge text="Hozir" tone="green" /> : null}
          </View>
          {data.package ? (
            <View style={[s.mode, { borderColor: t.primary, backgroundColor: t.fill }]}>
              <Icon n="calendar" size={22} color={t.primaryInk} />
              <View style={{ flex: 1 }}>
                <Text style={[s.lineTitle, { color: t.text }]}>Paket faol</Text>
                <Text style={[s.p, { color: t.muted }]}>
                  {localDate(data.package.ends_at)} gacha · {timeLeft(data.package.ends_at, nowMs())} qoldi
                </Text>
              </View>
              <Badge text="Hozir" tone="green" />
            </View>
          ) : null}
          <View style={s.plans}>
            {data.plans.map((p) => (
              <View key={p.id} style={[s.plan, { borderColor: t.line, backgroundColor: t.card }]}>
                <Text style={[s.planDays, { color: t.text }]}>{p.days} kun</Text>
                <Text style={[s.planPrice, { color: t.text }]}>{money(p.price)}</Text>
                <Text style={[s.p, { color: t.muted }]}>kuniga {money(p.per_day)}</Text>
                <Button title="Olish" kind="secondary" loading={buying === p.id}
                  disabled={buying !== null} onPress={() => buy(p)} />
              </View>
            ))}
          </View>
          <ErrorNote error={planErr} />
          <T kind="muted">
            Paket balansdan to'lanadi. Faol paket ustiga olingan paket muddatni uzaytiradi. Paket tugagach, avtomatik
            ravishda har buyurtma uchun to'lovga qaytasiz.
          </T>
        </Card>
      ) : null}

      {low ? (
        <Card style={{ backgroundColor: t.orangeSoft, borderColor: t.orangeSoft }}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Icon n="alert" size={22} color={t.orangeInk} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={[s.h, { color: t.orangeInk }]}>Buyurtma ololmaysiz</Text>
              {data!.blockers.map((b) => <Text key={b} style={[s.p, { color: t.orangeInk }]}>• {b}</Text>)}
            </View>
          </View>
        </Card>
      ) : null}

      <Card>
        <T kind="title">Balansni to'ldirish</T>
        {data?.card_number ? (
          <Pressable onPress={() => void copyCard()} accessibilityLabel="Karta raqamidan nusxa olish" style={[s.cardBox, { backgroundColor: t.fill }]}>
            <Icon n="card" size={24} color={t.primaryInk} />
            <View style={{ flex: 1 }}>
              <Text style={[s.cardNum, { color: t.text }]}>{data.card_number}</Text>
              {data.card_owner ? <Text style={[s.p, { color: t.muted }]}>{data.card_owner}</Text> : null}
              <Text style={[s.p, { color: copied ? t.greenInk : t.primaryInk }]}>{copied ? 'Nusxa olindi ✓' : 'Nusxa olish uchun bosing'}</Text>
            </View>
          </Pressable>
        ) : !data ? null : <T kind="muted">Karta raqamini administrator hali kiritmagan — botdagi /balans buyrug'ini yuboring.</T>}
        {data?.note ? <T kind="muted">{data.note}</T> : null}
        <T kind="muted">1. Kartaga pul o'tkazing. 2. Summani yozing va chek rasmini yuboring. 3. Admin tekshirib balansni to'ldiradi.</T>
        <Input value={amount} onChangeText={setAmount} placeholder="Summa, so'm (masalan 50000)" keyboardType="number-pad" maxLength={10} />
        <ErrorNote error={err} />
        {sent ? <T color={t.greenInk}>✅ Chek yuborildi. Admin tasdiqlagach, balans to'ldiriladi.</T> : null}
        <Button title="Chek rasmini yuborish" icon="image" loading={busy} onPress={ask} />
        <Button title="Bot orqali yuborish" kind="secondary" icon="send" onPress={() => data && Linking.openURL(data.bot_url)} />
      </Card>

      {data?.topups.length ? (
        <Card>
          <T kind="title">Cheklarim</T>
          {data.topups.map((x) => (
            <View key={x.id} style={[s.line, { borderBottomColor: t.lineSoft }]}>
              <View style={{ flex: 1 }}>
                <Text style={[s.lineTitle, { color: t.text }]}>{money(x.approved_amount ?? x.amount ?? 0)}</Text>
                <Text style={[s.p, { color: t.muted }]}>{date(x.created_at)} · {x.source === 'bot' ? 'bot' : 'ilova'}{x.reject_reason ? ` · ${x.reject_reason}` : ''}</Text>
              </View>
              <Badge text={TOPUP[x.status]?.text ?? x.status} tone={TOPUP[x.status]?.tone ?? 'neutral'} />
            </View>
          ))}
        </Card>
      ) : null}

      <Card>
        <T kind="title">Harakatlar</T>
        {data && !data.transactions.length ? <T kind="muted">Hozircha harakat yo'q</T> : null}
        {data?.transactions.map((x) => (
          <View key={x.id} style={[s.line, { borderBottomColor: t.lineSoft }]}>
            <View style={{ flex: 1 }}>
              <Text style={[s.lineTitle, { color: t.text }]} numberOfLines={1}>{x.note || KIND[x.kind] || x.kind}</Text>
              <Text style={[s.p, { color: t.muted }]}>{date(x.created_at)} · {KIND[x.kind] ?? x.kind}</Text>
            </View>
            <Text style={[s.amount, { color: x.amount < 0 ? t.redInk : t.greenInk }]}>{x.amount < 0 ? '−' : '+'}{money(Math.abs(x.amount))}</Text>
          </View>
        ))}
      </Card>

      {data?.fees.length ? (
        <Card>
          <T kind="title">Xizmat haqlari</T>
          <T kind="muted">Har bir bajarilgan buyurtma uchun transport turiga qarab yechiladi</T>
          {data.fees.map((f) => (
            <View key={f.code} style={[s.line, { borderBottomColor: t.lineSoft }]}>
              <Text style={[s.lineTitle, { color: t.text, flex: 1 }]}>{f.name}</Text>
              <Text style={[s.lineTitle, { color: t.text }]}>{money(f.amount)}</Text>
            </View>
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  hero: { borderRadius: 24, padding: 20, gap: 4 },
  heroLabel: { fontFamily: font.semibold, fontSize: 14, color: 'rgba(255,255,255,0.75)' },
  heroValue: { fontFamily: font.heavy, fontSize: 34, color: '#fff', letterSpacing: -1 },
  heroSub: { fontFamily: font.medium, fontSize: 13, color: 'rgba(255,255,255,0.75)' },
  h: { fontFamily: font.bold, fontSize: 15 },
  p: { fontFamily: font.medium, fontSize: 13 },
  cardBox: { flexDirection: 'row', alignItems: 'center', borderRadius: 14, padding: 14, gap: 10 },
  cardNum: { fontFamily: font.heavy, fontSize: 19, letterSpacing: 1 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1 },
  lineTitle: { fontFamily: font.semibold, fontSize: 15 },
  amount: { fontFamily: font.bold, fontSize: 15 },
  mode: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, borderWidth: 1.5, padding: 14 },
  plans: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  plan: { flexGrow: 1, flexBasis: 130, borderRadius: 16, borderWidth: 1, padding: 10, gap: 4, alignItems: 'center' },
  planDays: { fontFamily: font.heavy, fontSize: 18 },
  planPrice: { fontFamily: font.bold, fontSize: 14 },
});
