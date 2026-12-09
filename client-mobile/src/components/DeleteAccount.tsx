import { useState } from 'react';
import { ActivityIndicator, Alert } from 'react-native';

import { api } from '../api/client';
import { useAuth } from '../store/auth';
import { useTheme } from '../theme';
import { Row } from './ui';

type Check = { blockers: string[]; balance: number };

/**
 * Akkauntni o'chirish (Google Play talabi). Avval server tekshiradi: faol buyurtma/bron bo'lsa — nima to'sqinlik
 * qilayotgani ko'rsatiladi. Ikki marta tasdiqlanadi, keyin lokal sessiya tozalanadi.
 */
export function DeleteAccountRow() {
  const t = useTheme();
  const logout = useAuth((s) => s.logout);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    setBusy(true);
    try {
      await api('/users/me', { method: 'DELETE' });
      await logout(false);
      Alert.alert("Akkaunt o'chirildi", "Ma'lumotlaringiz o'chirildi. Qaytadan foydalanish uchun yangidan ro'yxatdan o'ting.");
    } catch (e) {
      Alert.alert("O'chirib bo'lmadi", e instanceof Error ? e.message : 'Xatolik');
    } finally {
      setBusy(false);
    }
  };

  const start = async () => {
    setBusy(true);
    let c: Check;
    try {
      c = await api<Check>('/users/me/delete-check');
    } catch (e) {
      setBusy(false);
      Alert.alert('Xatolik', e instanceof Error ? e.message : 'Qayta urinib ko‘ring');
      return;
    }
    setBusy(false);
    if (c.blockers.length) {
      Alert.alert("Hozir o'chirib bo'lmaydi", `Avval yakunlang yoki bekor qiling:\n\n• ${c.blockers.join('\n• ')}`);
      return;
    }
    const money = c.balance > 0 ? `\n\nBalansingizdagi ${Math.round(c.balance).toLocaleString('ru-RU')} so'm qaytarilmaydi.` : '';
    Alert.alert(
      "Akkauntni o'chirish",
      "Ism, telefon, Telegram, login, saqlangan manzillar, hujjatlar va transport ma'lumotlari o'chiriladi. " +
        `Buni qaytarib bo'lmaydi.${money}`,
      [
        { text: 'Bekor qilish', style: 'cancel' },
        {
          text: "O'chirish",
          style: 'destructive',
          onPress: () =>
            Alert.alert('Ishonchingiz komilmi?', "Akkaunt butunlay o'chiriladi.", [
              { text: "Yo'q", style: 'cancel' },
              { text: "Ha, o'chirilsin", style: 'destructive', onPress: () => void remove() },
            ]),
        },
      ],
    );
  };

  return (
    <Row icon="close" title="Akkauntni o'chirish" subtitle="Barcha shaxsiy ma'lumotlar o'chiriladi" tint={t.red}
      onPress={busy ? undefined : () => void start()} right={busy ? <ActivityIndicator color={t.red} /> : undefined} />
  );
}
