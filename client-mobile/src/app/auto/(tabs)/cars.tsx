/** Mening mashinalarim: bir marta saqlanadi — narx turiga ko'ra chiqadi, bronda qayta yozilmaydi */
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Alert, Pressable, RefreshControl, View } from 'react-native';

import { ak, className, useCars, type Car } from '../../../api/auto';
import { api } from '../../../api/client';
import { Button, Card, Empty, ErrorNote, Icon, IconTile, Screen, T } from '../../../components/ui';
import { font, useTheme } from '../../../theme';

export default function AutoCars() {
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const q = useCars();
  const remove = async (c: Car) => {
    try {
      await api(`/auto/cars/${c.id}`, { method: 'DELETE' });
      qc.setQueryData<Car[]>(ak.cars, (l) => (l ?? []).filter((x) => x.id !== c.id));
    } catch (e) {
      Alert.alert("O'chirilmadi", e instanceof Error ? e.message : 'Xatolik');
    }
  };
  const confirm = (c: Car) => Alert.alert(`${c.model} o'chirilsinmi?`, "Bronlaringizga ta'sir qilmaydi.", [
    { text: "Yo'q", style: 'cancel' },
    { text: "O'chirish", style: 'destructive', onPress: () => void remove(c) },
  ]);
  return (
    <Screen refresh={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} colors={[t.primary]} />}>
      <T kind="title">Mening mashinam</T>
      {q.isLoading ? <T kind="muted">Yuklanmoqda…</T> : null}
      {q.error && !q.data ? <><ErrorNote error={q.error} /><Button title="Qayta yuklash" kind="secondary" onPress={() => void q.refetch()} /></> : null}
      {q.data?.length === 0 ? (
        <Empty icon="car" title="Mashina qo'shilmagan" text="Bir marta saqlang: narxlar mashinangiz turiga ko'ra chiqadi, bronda qayta yozmaysiz" />
      ) : null}
      {(q.data ?? []).map((c) => (
        <Card key={c.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <IconTile n={c.car_class === 'truck' ? 'truck' : 'car'} size={44} />
          <View style={{ flex: 1, gap: 2 }}>
            <T style={{ fontFamily: font.bold }} numberOfLines={1}>{c.model}</T>
            <T kind="small" numberOfLines={1}>{[c.plate, className(c.car_class)].filter(Boolean).join(' · ')}</T>
          </View>
          <Pressable hitSlop={8} accessibilityLabel={`${c.model} — tahrirlash`} style={{ padding: 6 }}
            onPress={() => router.push({ pathname: '/auto/car', params: { id: String(c.id) } })}><Icon n="edit" size={21} color={t.muted} /></Pressable>
          <Pressable hitSlop={8} accessibilityLabel={`${c.model} — o'chirish`} style={{ padding: 6 }} onPress={() => confirm(c)}>
            <Icon n="trash" size={21} color={t.redInk} />
          </Pressable>
        </Card>
      ))}
      {q.data && q.data.length < 10 ? <Button title="Mashina qo'shish" icon="plus" kind="secondary" onPress={() => router.push('/auto/car')} /> : null}
    </Screen>
  );
}
