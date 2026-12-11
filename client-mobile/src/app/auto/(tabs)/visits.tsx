/** Avtoservis bronlarim: faollari tepada, keyin tarix */
import { useRouter } from 'expo-router';
import { RefreshControl } from 'react-native';

import { useVisits } from '../../../api/auto';
import { VisitRow } from '../../../components/OrderRows';
import { Button, Empty, LoadState, Screen, T } from '../../../components/ui';
import { useTheme } from '../../../theme';

export default function AutoVisits() {
  const t = useTheme();
  const router = useRouter();
  const q = useVisits();
  return (
    <Screen refresh={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} colors={[t.primary]} />}>
      <T kind="title">Bronlarim</T>
      {!q.data ? <LoadState error={q.error} busy={q.isFetching} onRetry={() => void q.refetch()} /> : null}
      {q.data?.length === 0 ? (
        <>
          <Empty icon="calendar" title="Hali bron yo'q" text="Servis tanlab, qulay vaqtga yoziling" />
          <Button title="Servis tanlash" onPress={() => router.navigate('/auto')} />
        </>
      ) : null}
      {(q.data ?? []).map((v) => <VisitRow key={v.id} v={v} />)}
    </Screen>
  );
}
