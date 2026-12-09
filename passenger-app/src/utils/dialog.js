/** Telegram ichida — Telegram'ning o'z oynalari; brauzerda — sahifa uslubidagi oyna (confirm/alert/prompt o'rniga). */
import { askText, askWeb, sayWeb } from './dialogWeb';

const tg = () => {
  const w = window.Telegram?.WebApp;
  return w?.initData && w.isVersionAtLeast?.('6.2') ? w : null;
};

export function ask(text, opts = {}) {
  const w = tg();
  if (w?.showConfirm) return new Promise((resolve) => w.showConfirm(text, (ok) => resolve(!!ok)));
  return askWeb(text, opts);
}

export function say(text) {
  const w = tg();
  if (w?.showAlert) return new Promise((resolve) => w.showAlert(text, () => resolve()));
  return sayWeb(text);
}

export { askText };
