/** Market yetkazish chati: kuryer ↔ mijoz ↔ do'kon */
import { useLocalSearchParams, useRouter } from 'expo-router';

import { ChatView } from '../../components/Chat';

export default function MarketChat() {
  const router = useRouter();
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  return (
    <ChatView path={`/market/orders/${id}/chat`} thread={`market:${id}`} title={name || 'Mijoz'} subtitle={`Yetkazish #${id}`}
      onBack={() => router.back()} empty="Mijoz yoki do'konga xabar yozing"
      quick={["Do'kondaman", "Yo'ldaman", 'Yetib keldim']} />
  );
}
