/** Avtoservis kartasi belgilari: ochiq/yopiq, hozir bo'sh joy, eng arzon narx */
import { View } from 'react-native';

import { num, openText, type Merchant } from '../api/market';
import { Badge, money } from './ui';

export function AutoBadges({ m }: { m: Merchant }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      <Badge text={openText(m)} tone={m.open_now ? 'green' : 'neutral'} />
      {m.open_now && num(m.free_posts) > 0 ? <Badge text="Hozir bo'sh" tone="brand" /> : null}
      {m.min_price != null ? <Badge text={`${money(m.min_price)} dan`} /> : null}
    </View>
  );
}
