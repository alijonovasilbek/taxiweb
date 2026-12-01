/**
 * To'lov usulini tanlash: ekranning yarmigacha ochiladigan varaq — naqd pul va kartalar (nomi bilan).
 * Tanlangan usul belgilanadi; bosilganda varaq yopiladi.
 */
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { font, useTheme } from '../theme';
import { Grabber, Icon } from './ui';

export type Pay = 'cash' | 'payme' | 'click';

type Option = { id: Pay; title: string; sub: string; tile: string; tileText: string; mark: string };
export const PAY_OPTIONS: Option[] = [
  { id: 'cash', title: 'Naqd pul', sub: "Safar oxirida haydovchiga to'laysiz", tile: '#1a7f43', tileText: '#fff', mark: 'cash' },
  { id: 'click', title: 'Click', sub: 'Uzcard / Humo karta · Click ilovasi orqali', tile: '#0071e3', tileText: '#fff', mark: 'C' },
  { id: 'payme', title: 'Payme', sub: 'Uzcard / Humo karta · Payme ilovasi orqali', tile: '#00baba', tileText: '#fff', mark: 'P' },
];
export const payTitle = (p: Pay) => PAY_OPTIONS.find((o) => o.id === p)?.title ?? p;

export function PayTile({ id, size = 36 }: { id: Pay; size?: number }) {
  const o = PAY_OPTIONS.find((x) => x.id === id) ?? PAY_OPTIONS[0];
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.3, backgroundColor: o.tile, alignItems: 'center', justifyContent: 'center' }}>
      {o.mark.length > 1 ? <Icon n={o.mark} size={size * 0.55} color={o.tileText} /> : (
        <Text style={{ fontFamily: font.heavy, fontSize: size * 0.5, color: o.tileText }}>{o.mark}</Text>
      )}
    </View>
  );
}

export function PaySheet({ visible, value, onPick, onClose }: {
  visible: boolean; value: Pay; onPick: (p: Pay) => void; onClose: () => void;
}) {
  const t = useTheme();
  const { height } = useWindowDimensions();
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <SafeAreaView edges={['bottom']} style={[s.sheet, { backgroundColor: t.sheet, maxHeight: height * 0.5 }]}>
          <Grabber />
          <Text style={[s.title, { color: t.text }]}>To'lov usuli</Text>
          <ScrollView contentContainerStyle={{ gap: 8, paddingBottom: 8 }} showsVerticalScrollIndicator={false}>
            {PAY_OPTIONS.map((o) => {
              const on = o.id === value;
              return (
                <Pressable key={o.id} onPress={() => { onPick(o.id); onClose(); }} accessibilityState={{ selected: on }}
                  style={({ pressed }) => [s.row, { borderColor: on ? t.primary : t.line, backgroundColor: on ? t.primarySoft : t.card },
                    pressed && { opacity: 0.75 }]}>
                  <PayTile id={o.id} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[s.rowTitle, { color: t.text }]}>{o.title}</Text>
                    <Text style={[s.rowSub, { color: t.muted }]} numberOfLines={1}>{o.sub}</Text>
                  </View>
                  <View style={[s.radio, { borderColor: on ? t.primary : t.line }]}>
                    {on ? <View style={[s.radioDot, { backgroundColor: t.primary }]} /> : null}
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12, gap: 14 },
  title: { fontFamily: font.heavy, fontSize: 22 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, borderWidth: 1.5 },
  rowTitle: { fontFamily: font.bold, fontSize: 16 },
  rowSub: { fontFamily: font.medium, fontSize: 13 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
});
