/** Buyurtma chati: yo'lovchi ↔ haydovchi (safar davomida) */
import { useLocalSearchParams, useRouter } from 'expo-router';

import { ChatView } from '../../components/Chat';

export default function OrderChat() {
  const router = useRouter();
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  return (
    <ChatView path={`/chat/order/${id}`} thread={`order:${id}`} title={name || 'Haydovchi'} subtitle={`Buyurtma #${id}`}
      onBack={() => router.back()} empty="Haydovchiga xabar yozing: masalan, qayerda kutayotganingizni"
      quick={['Chiqyapman', 'Kirish oldida kutyapman', '5 daqiqada chiqaman']} />
  );
}
