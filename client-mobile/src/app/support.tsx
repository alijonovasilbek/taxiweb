/** Qo'llab-quvvatlash chati: foydalanuvchi ↔ Chortoq administratorlari (admin panelda javob beriladi) */
import { useRouter } from 'expo-router';

import { ChatView } from '../components/Chat';

export default function Support() {
  const router = useRouter();
  return (
    <ChatView path="/chat/support" thread="support:" title="Qo'llab-quvvatlash" subtitle="Chortoq administratorlari"
      onBack={() => router.back()} empty="Savolingiz yoki muammoingizni yozing — administrator tez orada javob beradi"
      quick={['Buyurtma yoki bron bo‘yicha', 'Haydovchi bilan muammo', "To'lov bo'yicha savol", 'Ilova ishlamayapti']} />
  );
}
