/**
 * Xavfsizlik menyusi (safar davomida): safarni ulashish, Chortoq qo'llab-quvvatlash chati, favqulodda raqamlar.
 */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { font, useTheme } from '../theme';
import { Icon, IconTile, Sheet } from './ui';

/** Qo'ng'iroq: telefon ilovasi bo'lmasa (planshet, emulyator) — raqam ko'rsatiladi */
export async function dial(phone: string) {
  try {
    await Linking.openURL(`tel:${phone.replace(/[^0-9+]/g, '')}`);
  } catch {
    Alert.alert("Qo'ng'iroq qilib bo'lmadi", `Raqam: ${phone}`);
  }
}

export function SafetySheet({ visible, onClose, onShare }: { visible: boolean; onClose: () => void; onShare: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const { height } = useWindowDimensions();
  // Tanlangan amal varaq to'liq yopilgach bajariladi (sun'iy kutishsiz)
  const [pending, setPending] = useState<(() => void) | null>(null);
  const go = (fn: () => void) => () => {
    setPending(() => fn);
    onClose();
  };
  const run = () => {
    setPending(null);
    if (pending) requestAnimationFrame(pending);
  };
  const rows: { icon: string; title: string; sub: string; tint?: 'red'; onPress: () => void }[] = [
    { icon: 'help', title: "Qo'llab-quvvatlash chati", sub: 'Chortoq administratorlariga yozing', onPress: go(() => router.push('/support')) },
    { icon: 'share', title: 'Safarni ulashish', sub: 'Yaqinlaringizga marshrut va haydovchi ma’lumoti', onPress: go(onShare) },
    { icon: 'shield', title: 'Politsiya — 102', sub: 'Favqulodda holatda', tint: 'red', onPress: go(() => void dial('102')) },
    { icon: 'medkit', title: 'Tez yordam — 103', sub: 'Tibbiy yordam kerak bo‘lsa', tint: 'red', onPress: go(() => void dial('103')) },
  ];
  return (
    <Sheet visible={visible} onClose={onClose} onClosed={run} style={[s.sheet, { backgroundColor: t.sheet, maxHeight: height * 0.6 }]}
      header={<Text accessibilityRole="header" style={[s.title, { color: t.text }]}>Xavfsizlik</Text>}>
          <ScrollView contentContainerStyle={{ gap: 8 }} showsVerticalScrollIndicator={false}>
            {rows.map((r) => (
              <Pressable key={r.title} accessibilityRole="button" onPress={r.onPress}
                style={({ pressed }) => [s.row, { borderColor: t.line, backgroundColor: t.card }, pressed && { opacity: 0.7 }]}>
                <IconTile n={r.icon} bg={r.tint ? t.redSoft : t.primarySoft} color={r.tint ? t.redInk : t.primaryInk} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[s.rowTitle, { color: r.tint ? t.redInk : t.text }]}>{r.title}</Text>
                  <Text style={[s.rowSub, { color: t.muted }]} numberOfLines={1}>{r.sub}</Text>
                </View>
                <Icon n="next" size={16} color={t.muted} />
              </Pressable>
            ))}
          </ScrollView>
    </Sheet>
  );
}

const s = StyleSheet.create({
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16, gap: 14 },
  title: { fontFamily: font.heavy, fontSize: 22 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, borderWidth: 1 },
  rowTitle: { fontFamily: font.bold, fontSize: 16 },
  rowSub: { fontFamily: font.medium, fontSize: 13 },
});
