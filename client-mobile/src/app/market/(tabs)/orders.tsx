/** Bronlarim (shu bo'lim — Market yoki Dorixonalar): faol va tarix */
import { useRouter } from 'expo-router';
import { RefreshControl } from 'react-native';

import { ofSection, SECTIONS, useMarketOrders, useSection } from '../../../api/market';
import { MarketRow } from '../../../components/OrderRows';
import { Button, Empty, LoadState, Screen, T } from '../../../components/ui';
import { useTheme } from '../../../theme';

export default function MarketOrders() {
  const t = useTheme();
  const router = useRouter();
  const section = useSection();
  const S = SECTIONS[section];
  const q = useMarketOrders();
  const rows = ofSection(q.data, section);
  return (
    <Screen refresh={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} colors={[t.primary]} />}>
      <T kind="title">Bronlarim</T>
      {!q.data ? <LoadState error={q.error} busy={q.isFetching} onRetry={() => void q.refetch()} /> : null}
      {q.data && rows.length === 0 ? (
        <>
          <Empty icon={section === 'pharmacy' ? 'medkit' : 'basket'} title="Hali bron yo'q" text={S.ordersEmpty} />
          <Button title={`${S.shop} tanlash`} onPress={() => router.navigate(section === 'pharmacy' ? '/pharmacy' : '/market')} />
        </>
      ) : null}
      {rows.map((o) => <MarketRow key={o.id} o={o} />)}
    </Screen>
  );
}
