/** Market bo'limi: o'z pastki menyusi bilan (tabs) va ustiga ochiladigan sahifalar (do'kon, bron, chat) */
import { Stack } from 'expo-router';

import { useTheme } from '../../theme';

export default function MarketLayout() {
  const t = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }} />;
}
