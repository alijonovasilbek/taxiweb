/**
 * Yakunlangan ish yoki qatnovni baholash (POST /reviews): yulduzlar va izoh.
 * (client-mobile va driver-mobile'da bir xil fayl)
 */
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { api } from '../api/client';
import { useTheme } from '../theme';
import { Input } from './form';
import { Button, Card, ErrorNote, Icon, T } from './ui';

export function ReviewCard({ title, service, refId, onDone }: {
  title: string; service: 'cargo' | 'equipment' | 'carpool'; /** so'rov yoki bron id'si */ refId: number; onDone: () => unknown;
}) {
  const t = useTheme();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await api('/reviews', { method: 'POST', body: { service_type: service, ref_id: refId, rating, comment: comment.trim() || null } });
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Yuborilmadi');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={{ gap: 12 }}>
      <T kind="label">{title}</T>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 8 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable key={n} onPress={() => setRating(n)} hitSlop={6} accessibilityLabel={`${n} yulduz`}>
            <Icon n="star" size={36} filled={n <= rating} color={n <= rating ? '#f5a524' : t.faint} />
          </Pressable>
        ))}
      </View>
      {rating ? <Input value={comment} onChangeText={setComment} placeholder="Izoh (ixtiyoriy)" maxLength={300} /> : null}
      <ErrorNote error={error} />
      <Button title="Baholash" icon="star" loading={busy} disabled={!rating} onPress={send} />
    </Card>
  );
}
