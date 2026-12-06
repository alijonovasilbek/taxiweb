/** Market bron chati: mijoz ↔ do'kon ↔ kuryer */
import { useLocalSearchParams, useRouter } from 'expo-router';

import { ChatView } from '../../../components/Chat';

export default function MarketChat() {
  const router = useRouter();
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  return (
    <ChatView path={`/market/orders/${id}/chat`} thread={`market:${id}`} title={name || "Do'kon"} subtitle={`Market bron #${id}`}
      onBack={() => router.back()} empty="Do'kon yoki kuryerga savolingizni yozing"
      quick={['Qachon tayyor bo‘ladi?', 'Yo‘ldaman', 'Uydaman, kutyapman']} />
  );
}
