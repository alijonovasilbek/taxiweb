/** Harakat fizikasi (prujina, impuls, chegara qarshiligi). (client-mobile va driver-mobile'da bir xil fayl) */

/** Prujina: `response` — nishonga yetish tezligi (soniya), `damping` — 1 sakrashsiz, < 1 biroz sakraydi */
export const spring = (response: number, damping: number) => ({
  mass: 1,
  stiffness: (2 * Math.PI / response) ** 2,
  damping: (4 * Math.PI * damping) / response,
  useNativeDriver: true,
});

/** Qo'yib yuborilgandan keyin yana qancha yo'l bosadi. velocity — PanResponder'dagi px/ms */
export const project = (velocity: number, rate = 0.99) => (velocity * rate) / (1 - rate);

/** Chegaradan o'tganda: qancha ko'p tortilsa, shuncha kam ergashadi */
export const rubberband = (over: number, size: number, c = 0.55) => (over * size * c) / (size + c * over);
