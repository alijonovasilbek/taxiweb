// Telegram HapticFeedback — Telegram'dan tashqarida yoki eski versiyada jim ishlaydi
const run = (fn) => {
  try {
    const tg = window.Telegram?.WebApp;
    if (!tg?.HapticFeedback || (tg.isVersionAtLeast && !tg.isVersionAtLeast('6.1'))) return;
    fn(tg.HapticFeedback);
  } catch {}
};

export const selectionChanged = () => run((h) => h.selectionChanged?.());
export const impactOccurred = (style = 'light') => run((h) => h.impactOccurred?.(style));
export const notificationOccurred = (type) => run((h) => h.notificationOccurred?.(type));
