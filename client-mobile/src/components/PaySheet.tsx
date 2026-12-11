/**
 * To'lov usulini tanlash varag'i: "Onlayn to'lov" (Click, Payme — karta ilova orqali) va "Boshqa usullar" (naqd).
 * Tanlov belgilanadi, "Tayyor" bosilganda qo'llanadi va keyingi buyurtmalar uchun eslab qolinadi.
 */
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAppVersion } from '../api/hooks';
import { getItem, KEYS, setItem } from '../lib/storage';
import { font, useTheme } from '../theme';
import { Grabber, Icon } from './ui';

export type Pay = 'cash' | 'payme' | 'click';

type Option = { id: Pay; title: string; sub: string; tile: string; tileText: string; mark: string; group: 'online' | 'other' };
export const PAY_OPTIONS: Option[] = [
  { id: 'click', title: 'Click', sub: 'Uzcard, Humo, Visa — Click ilovasi orqali', tile: '#0071e3', tileText: '#fff', mark: 'C', group: 'online' },
  { id: 'payme', title: 'Payme', sub: 'Uzcard, Humo — Payme ilovasi orqali', tile: '#00baba', tileText: '#fff', mark: 'P', group: 'online' },
  { id: 'cash', title: 'Naqd pul', sub: "Safar oxirida haydovchiga to'laysiz", tile: '#1a7f43', tileText: '#fff', mark: 'cash', group: 'other' },
];
export const payTitle = (p: Pay) => PAY_OPTIONS.find((o) => o.id === p)?.title ?? p;

/** Oxirgi tanlangan to'lov usuli (qurilmada) */
export async function loadPay(): Promise<Pay> {
  const v = await getItem(KEYS.payMethod);
  return v === 'click' || v === 'payme' || v === 'cash' ? v : 'cash';
}

/** Hozir ochiq usullar: server kalitlari sozlangan onlayn to'lovlar + naqd */
export const usePayMethods = (): Pay[] => useAppVersion().data?.pay_methods ?? ['cash'];

export function PayTile({ id, size = 36 }: { id: Pay; size?: number }) {
  const o = PAY_OPTIONS.find((x) => x.id === id) ?? PAY_OPTIONS[2];
  return (
    <View style={{ width: size * 1.4, height: size, borderRadius: size * 0.22, backgroundColor: o.tile, alignItems: 'center', justifyContent: 'center' }}>
      {o.mark.length > 1 ? <Icon n={o.mark} size={size * 0.6} color={o.tileText} /> : (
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
  // Tanlov "Tayyor" bosilgunicha vaqtinchalik; null — hozirgi qiymat
  const [draft, setDraft] = useState<Pay | null>(null);
  const methods = usePayMethods();
  const cur = draft ?? value;
  const close = () => {
    setDraft(null);
    onClose();
  };
  const done = () => {
    onPick(cur);
    void setItem(KEYS.payMethod, cur);
    close();
  };

  // Oddiy funksiya (komponent emas): har chizishda yangi komponent turi yaratilmasin
  const section = (title: string, group: Option['group']) => (PAY_OPTIONS.some((o) => o.group === group && methods.includes(o.id)) ? (
    <View key={group} style={{ gap: 6 }}>
      <Text style={[s.section, { color: t.text }]}>{title}</Text>
      <View style={[s.group, { backgroundColor: t.card, borderColor: t.line }]}>
        {PAY_OPTIONS.filter((o) => o.group === group && methods.includes(o.id)).map((o, i) => {
          const on = o.id === cur;
          return (
            <Pressable key={o.id} onPress={() => setDraft(o.id)} accessibilityState={{ selected: on }}
              style={({ pressed }) => [s.row, i > 0 && { borderTopWidth: 1, borderTopColor: t.lineSoft }, pressed && { backgroundColor: t.pressed }]}>
              <PayTile id={o.id} size={28} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[s.rowTitle, { color: t.text }]}>{o.title}</Text>
                <Text style={[s.rowSub, { color: t.muted }]} numberOfLines={1}>{o.sub}</Text>
              </View>
              <View style={[s.radio, on ? { backgroundColor: t.primary, borderColor: t.primary } : { borderColor: t.line, backgroundColor: t.fill }]}>
                {on ? <Icon n="check" size={16} color="#fff" /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  ) : null);

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={close}>
      <View style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} />
        <SafeAreaView edges={['bottom']} style={[s.sheet, { backgroundColor: t.bg, maxHeight: height * 0.75 }]}>
          <Grabber />
          <Text style={[s.title, { color: t.text }]}>To'lov usuli</Text>
          <ScrollView contentContainerStyle={{ gap: 18, paddingBottom: 8 }} showsVerticalScrollIndicator={false}>
            {section("Onlayn to'lov", 'online')}
            {section('Boshqa usullar', 'other')}
          </ScrollView>
          <Pressable onPress={done} style={({ pressed }) => [s.done, { backgroundColor: t.primary }, pressed && { opacity: 0.85 }]}>
            <Text style={[s.doneText, { color: t.onPrimary }]}>Tayyor</Text>
          </Pressable>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, gap: 14 },
  title: { fontFamily: font.bold, fontSize: 17, textAlign: 'center' },
  section: { fontFamily: font.heavy, fontSize: 20, paddingHorizontal: 4 },
  group: { borderRadius: 20, borderWidth: 1, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 14 },
  rowTitle: { fontFamily: font.bold, fontSize: 16 },
  rowSub: { fontFamily: font.medium, fontSize: 13 },
  radio: { width: 28, height: 28, borderRadius: 14, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  done: { height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  doneText: { fontFamily: font.heavy, fontSize: 17 },
});
