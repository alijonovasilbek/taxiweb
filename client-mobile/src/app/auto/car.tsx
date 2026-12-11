/** Mashina qo'shish yoki tahrirlash (?id=…). Saqlangach orqaga qaytadi, yangi mashina tanlangan bo'ladi. */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';

import { useCars, useSaveCar, type Car } from '../../api/auto';
import { CarFields, type CarDraft } from '../../components/CarFields';
import { BackHeader, Button, ErrorNote, Screen, T } from '../../components/ui';

export default function CarScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const cars = useCars();
  const car = id ? cars.data?.find((c) => c.id === Number(id)) : undefined;
  return (
    <Screen>
      <BackHeader title={id ? 'Mashinani tahrirlash' : "Mashina qo'shish"} onBack={() => router.back()} />
      {id && !car ? (cars.isLoading ? <T kind="muted">Yuklanmoqda…</T> : <ErrorNote error={cars.error ?? 'Mashina topilmadi'} />) : <CarForm key={car?.id} car={car} />}
    </Screen>
  );
}

function CarForm({ car }: { car?: Car }) {
  const router = useRouter();
  const save = useSaveCar();
  const [draft, setDraft] = useState<CarDraft>({ model: car?.model ?? '', plate: car?.plate ?? '', car_class: car?.car_class ?? 'sedan' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await save(draft, car?.id);
      router.back();
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  return (
    <>
      <CarFields value={draft} onChange={setDraft} withClass />
      <ErrorNote error={error} />
      <Button title="Saqlash" icon="check" loading={busy} disabled={draft.model.trim().length < 2} onPress={submit} />
    </>
  );
}
