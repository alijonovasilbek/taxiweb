/** Telegram ichida — Telegram'ning o'z oynalari (brauzerning confirm/alert'i Mini App'da xunuk va ba'zan bloklanadi). */
const tg = () => {
  const w = window.Telegram?.WebApp;
  return w?.initData ? w : null;
};

export function ask(text) {
  const w = tg();
  if (w?.showConfirm) return new Promise((resolve) => w.showConfirm(text, (ok) => resolve(!!ok)));
  return Promise.resolve(window.confirm(text));
}

export function say(text) {
  const w = tg();
  if (w?.showAlert) return new Promise((resolve) => w.showAlert(text, () => resolve()));
  window.alert(text);
  return Promise.resolve();
}
