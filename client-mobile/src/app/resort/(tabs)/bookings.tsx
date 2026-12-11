/** Sanatoriya bronlarim: faol va tarix */
import { useRouter } from 'expo-router';
import { RefreshControl } from 'react-native';

import { useBookings } from '../../../api/resort';
import { ResortRow } from '../../../components/OrderRows';
import { Button, Empty, LoadState, Screen, T } from '../../../components/ui';
import { useTheme } from '../../../theme';

export default function ResortBookings() {
  const t = useTheme();
  const router = useRouter();
  const q = useBookings();
  return (
    <Screen refresh={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} colors={[t.primary]} />}>
      <T kind="title">Bronlarim</T>
      {!q.data ? <LoadState error={q.error} busy={q.isFetching} onRetry={() => void q.refetch()} /> : null}
      {q.data?.length === 0 ? (
        <>
          <Empty icon="bed" title="Hali bron yo'q" text="Sanatoriyadan xona tanlab bron qiling" />
          <Button title="Sanatoriya tanlash" onPress={() => router.navigate('/resort')} />
        </>
      ) : null}
      {(q.data ?? []).map((b) => <ResortRow key={b.id} b={b} />)}
    </Screen>
  );
}
