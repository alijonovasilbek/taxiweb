/**
 * Teginish tebranishlari — faqat ma'noli lahzalarda (tanlov, tasdiq, xato), ko'rinish o'zgargan kadrda.
 * Navigatsiya va oddiy ro'yxat bosishlarida ishlatilmaydi. (client-mobile va driver-mobile'da bir xil fayl)
 *
 * expo-haptics eski Android'da yangi turlar uchun xato tashlaydi (CONFIRM/REJECT — 11+,
 * TOGGLE/SEGMENT — 14+), shuning uchun har biriga eski telefonlar uchun zaxira tur bor.
 */
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

const H = Haptics.AndroidHaptics;

function fire(type: Haptics.AndroidHaptics, since: number, fallback: Haptics.AndroidHaptics) {
  if (Platform.OS !== 'android') return;
  void Haptics.performAndroidHapticsAsync(Number(Platform.Version) >= since ? type : fallback).catch(() => undefined);
}

export const haptic = {
  /** amal bajarildi: buyurtma, bron, qadam */
  confirm: () => fire(H.Confirm, 30, H.Virtual_Key),
  /** amal bajarilmadi */
  reject: () => fire(H.Reject, 30, H.Long_Press),
  /** tanlov almashdi: tarif, chip, segment, yulduz */
  tick: () => fire(H.Segment_Tick, 34, H.Clock_Tick),
  /** yoqildi / o'chirildi: o'rindiq, onlayn kaliti */
  toggle: (on: boolean) => fire(on ? H.Toggle_On : H.Toggle_Off, 34, H.Context_Click),
  /** bosib turish boshlandi: ovoz yozish */
  hold: () => fire(H.Long_Press, 0, H.Long_Press),
};
