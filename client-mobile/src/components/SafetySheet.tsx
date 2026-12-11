/**
 * Xavfsizlik menyusi (safar davomida): safarni ulashish, Chortoq qo'llab-quvvatlash chati, favqulodda raqamlar.
 */
import { useRouter } from 'expo-router';
import { Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { font, useTheme } from '../theme';
import { Grabber, Icon, IconTile } from './ui';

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
  const go = (fn: () => void) => () => {
    onClose();
    setTimeout(fn, 250);
  };
  const rows: { icon: string; title: string; sub: string; tint?: 'red'; onPress: () => void }[] = [
    { icon: 'help', title: "Qo'llab-quvvatlash chati", sub: 'Chortoq administratorlariga yozing', onPress: go(() => router.push('/support')) },
    { icon: 'share', title: 'Safarni ulashish', sub: 'Yaqinlaringizga marshrut va haydovchi ma’lumoti', onPress: go(onShare) },
    { icon: 'shield', title: 'Politsiya — 102', sub: 'Favqulodda holatda', tint: 'red', onPress: go(() => void dial('102')) },
    { icon: 'medkit', title: 'Tez yordam — 103', sub: 'Tibbiy yordam kerak bo‘lsa', tint: 'red', onPress: go(() => void dial('103')) },
  ];
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <SafeAreaView edges={['bottom']} style={[s.sheet, { backgroundColor: t.sheet, maxHeight: height * 0.6 }]}>
          <Grabber />
          <Text style={[s.title, { color: t.text }]}>Xavfsizlik</Text>
          <ScrollView contentContainerStyle={{ gap: 8 }} showsVerticalScrollIndicator={false}>
            {rows.map((r) => (
              <Pressable key={r.title} onPress={r.onPress}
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
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16, gap: 14 },
  title: { fontFamily: font.heavy, fontSize: 22 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, borderWidth: 1 },
  rowTitle: { fontFamily: font.bold, fontSize: 16 },
  rowSub: { fontFamily: font.medium, fontSize: 13 },
});
