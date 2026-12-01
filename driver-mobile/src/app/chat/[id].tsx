/** Buyurtma chati: haydovchi ↔ yo'lovchi (safar davomida) */
import { useLocalSearchParams, useRouter } from 'expo-router';

import { ChatView } from '../../components/Chat';

export default function OrderChat() {
  const router = useRouter();
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  return (
    <ChatView path={`/chat/order/${id}`} thread={`order:${id}`} title={name || "Yo'lovchi"} subtitle={`Buyurtma #${id}`}
      onBack={() => router.back()} empty="Yo'lovchiga xabar yozing"
      quick={['Yetib keldim', '2 daqiqada yetaman', 'Tirbandlik, biroz kechikaman']} />
  );
}
