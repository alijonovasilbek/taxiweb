/** Mijozlar sharhlari (do'kon, dorixona, sanatoriya sahifalari): oxirgi 5 tasi */
import { View } from 'react-native';

import { useReviews } from '../api/market';
import { fmtDateTime } from '../lib/format';
import { font, useTheme } from '../theme';
import { Card, T } from './ui';

export function Reviews({ id }: { id: number }) {
  const t = useTheme();
  const list = (useReviews(id).data ?? []).slice(0, 5);
  if (!list.length) return null;
  return (
    <View style={{ gap: 10, marginTop: 8 }}>
      <T kind="label">Mijozlar sharhlari</T>
      {list.map((r, i) => (
        <Card key={i} style={{ padding: 12, gap: 4 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <T style={{ fontFamily: font.bold }}>{r.first_name || 'Mijoz'}</T>
            <T kind="small" color={t.orangeInk}>{'★'.repeat(r.stars)}{'☆'.repeat(5 - r.stars)}</T>
          </View>
          {r.comment ? <T>{r.comment}</T> : null}
          <T kind="small">{fmtDateTime(r.created_at)}</T>
        </Card>
      ))}
    </View>
  );
}
