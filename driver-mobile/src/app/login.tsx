import { Redirect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, KeyboardAvoidingView, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiError } from '../api/client';
import { BrandTile } from '../components/Brand';
import { Field, Input } from '../components/form';
import { Button, ErrorNote, T } from '../components/ui';
import { APP_NAME, BOT_NAME, BOT_URL, LOGIN_POLL_MS } from '../config';
import {
  loginMethods, passwordLogin, pollTelegramLogin, smsStart, smsVerify, startTelegramLogin, useAuth,
  type LoginTicket, type SmsTicket,
} from '../store/auth';
import { font, useTheme } from '../theme';

type Stage = 'idle' | 'starting' | 'waiting' | 'done' | 'password' | 'pwdone' | 'sms' | 'smscode';

export default function Login() {
  const t = useTheme();
  const router = useRouter();
  const status = useAuth((s) => s.status);
  const completeLogin = useAuth((s) => s.completeLogin);
  const [stage, setStage] = useState<Stage>('idle');
  const [error, setError] = useState<string | null>(null);
  const ticket = useRef<{ t: LoginTicket; until: number } | null>(null);
  const busy = useRef(false);
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [smsOn, setSmsOn] = useState(false);
  const [phone, setPhone] = useState('');
  const [sms, setSms] = useState<SmsTicket | null>(null);
  const [smsCode, setSmsCode] = useState('');
  const [name, setName] = useState('');
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(0); // sendSms paytida yangilanadi

  useEffect(() => {
    void loginMethods().then((m) => setSmsOn(m.sms));
  }, []);
  useEffect(() => {
    if (stage !== 'smscode') return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [stage]);

  const stop = useCallback((msg: string | null) => {
    ticket.current = null;
    setStage('idle');
    setError(msg);
  }, []);

  const poll = useCallback(async () => {
    const cur = ticket.current;
    if (!cur || busy.current) return;
    if (Date.now() > cur.until) return stop("Kutish vaqti tugadi. Qaytadan urinib ko'ring.");
    busy.current = true;
    try {
      const r = await pollTelegramLogin(cur.t.code);
      if (r !== 'pending' && ticket.current) {
        ticket.current = null;
        setStage('done');
        await completeLogin(r);
        router.replace('/');
      }
    } catch (e) {
      if (e instanceof ApiError && e.status !== 0 && e.status !== 429) stop(e.message);
      // tarmoq xatosi — keyingi urinishda davom etamiz
    } finally {
      busy.current = false;
    }
  }, [completeLogin, router, stop]);

  useEffect(() => {
    if (stage !== 'waiting') return;
    const id = setInterval(poll, LOGIN_POLL_MS);
    // Telegram'dan qaytganda kutmasdan darhol tekshiramiz
    const sub = AppState.addEventListener('change', (st) => st === 'active' && poll());
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, [stage, poll]);

  const start = async () => {
    setError(null);
    setStage('starting');
    try {
      const tk = await startTelegramLogin();
      ticket.current = { t: tk, until: Date.now() + tk.expires_in * 1000 };
      setStage('waiting');
      await Linking.openURL(tk.bot_url);
    } catch (e) {
      stop(e instanceof Error ? e.message : "Telegram'ni ochib bo'lmadi");
    }
  };

  const submitPassword = async () => {
    if (!login.trim() || !password) return setError('Login va parolni kiriting');
    setError(null);
    setPwBusy(true);
    try {
      const tokens = await passwordLogin(login, password);
      setStage('pwdone');
      await completeLogin(tokens);
      router.replace('/');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Kirib bo‘lmadi');
    } finally {
      setPwBusy(false);
    }
  };

  const sendSms = async () => {
    const digits = phone.replace(/\D/g, '');
    if (digits.length !== 9 && digits.length !== 12) return setError('Raqamni to‘liq kiriting: 90 123 45 67');
    setError(null);
    setPwBusy(true);
    try {
      const tk = await smsStart(digits);
      setSms(tk);
      setSmsCode('');
      setResendAt(Date.now() + tk.resend_after * 1000);
      setNow(Date.now());
      setStage('smscode');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'SMS yuborilmadi');
    } finally {
      setPwBusy(false);
    }
  };

  const submitSms = async () => {
    if (!sms) return;
    if (smsCode.length !== 5) return setError('SMS’dagi 5 xonali kodni kiriting');
    if (sms.new_user && name.trim().length < 2) return setError('Ismingizni kiriting');
    setError(null);
    setPwBusy(true);
    try {
      const tokens = await smsVerify(sms.phone, smsCode, sms.new_user ? name : undefined);
      setStage('pwdone');
      await completeLogin(tokens);
      router.replace('/');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Kirib bo‘lmadi');
    } finally {
      setPwBusy(false);
    }
  };

  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));

  if (status === 'signedIn' && stage !== 'done' && stage !== 'pwdone') return <Redirect href="/" />;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.hero }} edges={['top', 'bottom']}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled" bounces={false}>
      <View style={s.top}>
        <BrandTile size={88} wheel />
        <Text style={s.title}>{APP_NAME} <Text style={{ color: 'rgba(255,255,255,0.62)' }}>haydovchi</Text></Text>
        <Text style={s.subtitle}>Taksi, po'puti, yuk tashish va maxsus texnika ijrochilari uchun</Text>
      </View>
      <View style={[s.sheet, { backgroundColor: t.bg }]}>
        {stage === 'sms' ? (
          <View style={{ gap: 14 }}>
            <T kind="h2">Telefon raqam</T>
            <Field label="Raqamingiz" hint="Shu raqamga 5 xonali kod yuboriladi">
              <Input value={phone} onChangeText={setPhone} placeholder="+998 90 123 45 67" keyboardType="phone-pad" maxLength={20} />
            </Field>
            <ErrorNote error={error} />
            <Button title="Kod olish" icon="send" loading={pwBusy} onPress={sendSms} />
            <Button title="Orqaga" kind="ghost" onPress={() => { setError(null); setStage('idle'); }} />
          </View>
        ) : stage === 'smscode' && sms ? (
          <View style={{ gap: 14 }}>
            <T kind="h2">SMS kod</T>
            <T kind="muted">{sms.phone} raqamiga kod yuborildi.</T>
            <Field label="Kod">
              <Input value={smsCode} onChangeText={(v) => setSmsCode(v.replace(/\D/g, '').slice(0, 5))} placeholder="•••••" keyboardType="number-pad" maxLength={5} />
            </Field>
            {sms.new_user ? (
              <Field label="Ismingiz" hint="Bu raqam bilan akkaunt yo‘q — yangisi ochiladi">
                <Input value={name} onChangeText={setName} placeholder="Ism" maxLength={60} />
              </Field>
            ) : null}
            <ErrorNote error={error} />
            <Button title="Kirish" icon="check" loading={pwBusy} onPress={submitSms} />
            <Button title={wait > 0 ? `Qayta yuborish (${wait} s)` : 'Kodni qayta yuborish'} kind="secondary"
              disabled={wait > 0 || pwBusy} onPress={sendSms} />
            <Button title="Raqamni o‘zgartirish" kind="ghost" onPress={() => { setError(null); setStage('sms'); }} />
          </View>
        ) : stage === 'password' ? (
          <View style={{ gap: 14 }}>
            <T kind="h2">Login va parol</T>
            <Field label="Login" hint="Telefon raqamingiz (998901234567) yoki botdagi login">
              <Input value={login} onChangeText={setLogin} placeholder="998901234567" plain maxLength={40} />
            </Field>
            <Field label="Parol">
              <Input value={password} onChangeText={setPassword} placeholder="••••••••" secure maxLength={100} />
            </Field>
            <ErrorNote error={error} />
            <Button title="Kirish" icon="check" loading={pwBusy} onPress={submitPassword} />
            <T kind="small" style={{ textAlign: 'center' }}>
              Parolni bilmaysizmi? Botda /parol yozing — yangi parol keladi.
            </T>
            <Button title="Orqaga" kind="ghost" onPress={() => { setError(null); setStage('idle'); }} />
          </View>
        ) : stage === 'pwdone' ? (
          <View style={{ gap: 14, alignItems: 'center', paddingVertical: 24 }}>
            <ActivityIndicator size="large" color={t.primaryInk} />
            <T kind="h2">Kirilmoqda…</T>
          </View>
        ) : stage === 'waiting' || stage === 'done' ? (
          <View style={{ gap: 14, alignItems: 'center' }}>
            <ActivityIndicator size="large" color={t.primaryInk} />
            <T kind="h2" style={{ textAlign: 'center' }}>Telegram'da tasdiqlang</T>
            <T kind="muted" style={{ textAlign: 'center' }}>
              Botda «✅ Ha, kirish» tugmasini bosing va shu ilovaga qayting. Kirish avtomatik bo'ladi.
            </T>
            <Button
              title="Telegram'ni qayta ochish"
              kind="secondary"
              icon="send"
              style={{ alignSelf: 'stretch' }}
              onPress={() => ticket.current && Linking.openURL(ticket.current.t.bot_url)}
            />
            <Button title="Bekor qilish" kind="ghost" onPress={() => stop(null)} />
          </View>
        ) : (
          <View style={{ gap: 14 }}>
            <T kind="h2">Kirish</T>
            <T kind="muted">
              Akkauntingiz Chortoq Services Mini App'dagi bilan bir xil: transportlar, reyting va tarix saqlanadi. Birinchi
              kirishdan so'ng bot login va parol yuboradi.
            </T>
            <ErrorNote error={error} />
            <Button title="Telegram orqali kirish" icon="send" loading={stage === 'starting'} onPress={start} />
            {smsOn ? (
              <Button title="Telefon raqam (SMS) orqali" kind="secondary" icon="phone" onPress={() => { setError(null); setStage('sms'); }} />
            ) : null}
            <Button title="Login va parol bilan kirish" kind={smsOn ? 'ghost' : 'secondary'} icon="shield" onPress={() => { setError(null); setStage('password'); }} />
            <Pressable onPress={() => void Linking.openURL(BOT_URL)} hitSlop={10}><T kind="small" style={{ textAlign: 'center' }}>Telegram botimiz: {BOT_NAME}</T></Pressable>
          </View>
        )}
      </View>
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  top: { flexGrow: 1, paddingVertical: 24, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 12 },
  title: { color: '#fff', fontFamily: font.heavy, fontSize: 30 },
  subtitle: { color: 'rgba(255,255,255,0.78)', fontFamily: font.medium, fontSize: 15, textAlign: 'center', lineHeight: 21 },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, paddingBottom: 32 },
});
