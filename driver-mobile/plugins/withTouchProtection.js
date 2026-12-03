/**
 * Ekran ustidagi begona oynalardan himoya (tapjacking): boshqa ilova ustiga shaffof oyna qo'yib, haydovchiga
 * bilmagan holda tugma bosdira olmasin (masalan "Qabul qilish" yoki "Yakunlash").
 *
 * MainActivity.onCreate'da butun oynaga filterTouchesWhenObscured yoqiladi: bosish nuqtasini boshqa ilova
 * oynasi to'sib turgan bo'lsa, bosish qabul qilinmaydi. Android 12+ buni ishonchsiz oynalar uchun o'zi qiladi —
 * bu eski Android versiyalarini ham qamraydi.
 */
const { withMainActivity } = require('expo/config-plugins');

const MARK = 'filterTouchesWhenObscured';

module.exports = function withTouchProtection(config) {
  return withMainActivity(config, (cfg) => {
    const src = cfg.modResults.contents;
    if (src.includes(MARK)) return cfg;
    if (cfg.modResults.language !== 'kt') {
      throw new Error('withTouchProtection: faqat Kotlin MainActivity qo\'llab-quvvatlanadi');
    }
    const re = /super\.onCreate\([^)]*\)/;
    if (!re.test(src)) throw new Error('withTouchProtection: MainActivity.onCreate topilmadi');
    cfg.modResults.contents = src.replace(re, (m) => `${m}\n    window.decorView.${MARK} = true`);
    return cfg;
  });
};
