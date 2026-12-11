/**
 * Brauzerning confirm/alert/prompt o'rniga — sahifa uslubidagi oyna (React'siz, istalgan joydan chaqiriladi).
 *   if (!(await ask("O'chirilsinmi?", { ok: "O'chirish", danger: true }))) return;
 *   const reason = await askText('Bloklash sababi', { value: 'Qoidabuzarlik' });  // null — bekor qilindi
 *   await say('Saqlandi');
 */
const CSS = `
.cdlg-back{position:fixed;inset:0;background:rgba(15,15,15,.42);display:flex;align-items:center;justify-content:center;
  z-index:10000;padding:16px;animation:cdlg-f .12s ease-out}
.cdlg{background:var(--card,#fff);color:var(--text,#141414);border-radius:16px;width:420px;max-width:100%;
  box-shadow:0 24px 60px rgba(0,0,0,.25);padding:22px 22px 18px;font:inherit;animation:cdlg-p .14s ease-out}
.cdlg-t{font-size:16px;font-weight:700;margin:0 0 6px}
.cdlg-m{font-size:14px;line-height:1.5;white-space:pre-line;color:var(--muted,#555);margin:0 0 16px}
.cdlg-in{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1.5px solid var(--line,#ddd);
  font:inherit;font-size:14px;margin:0 0 16px;background:var(--card,#fff);color:inherit;outline:none}
.cdlg-in:focus{border-color:var(--primary,#8c1c3a)}
.cdlg-b{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}
.cdlg-b button{border:0;border-radius:10px;padding:10px 16px;font:inherit;font-size:14px;font-weight:600;cursor:pointer}
.cdlg-no{background:var(--fill,rgba(0,0,0,.06));color:var(--text,#141414)}
.cdlg-ok{background:var(--primary,#8c1c3a);color:#fff}
.cdlg-ok.danger{background:var(--red,#e5484d)}
@keyframes cdlg-f{from{opacity:0}}@keyframes cdlg-p{from{transform:scale(.96);opacity:0}}`;

function mount() {
  if (!document.getElementById('cdlg-css')) {
    const st = document.createElement('style');
    st.id = 'cdlg-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }
}

function open({ title, text, input, ok = 'OK', cancel = 'Bekor qilish', danger = false }) {
  mount();
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'cdlg-back';
    const box = document.createElement('div');
    box.className = 'cdlg';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    if (title) { const h = document.createElement('div'); h.className = 'cdlg-t'; h.textContent = title; box.appendChild(h); }
    if (text) { const p = document.createElement('div'); p.className = 'cdlg-m'; p.textContent = text; box.appendChild(p); }
    let field = null;
    if (input) {
      field = document.createElement(input.multiline ? 'textarea' : 'input');
      field.className = 'cdlg-in';
      field.value = input.value || '';
      field.placeholder = input.placeholder || '';
      if (input.maxLength) field.maxLength = input.maxLength;
      if (input.multiline) field.rows = 3;
      box.appendChild(field);
    }
    const row = document.createElement('div');
    row.className = 'cdlg-b';
    const done = (v) => { document.removeEventListener('keydown', onKey, true); back.remove(); resolve(v); };
    const okVal = () => (field ? (field.value.trim() || (input.required === false ? '' : null)) : true);
    if (cancel !== null) {
      const no = document.createElement('button');
      no.type = 'button'; no.className = 'cdlg-no'; no.textContent = cancel;
      no.onclick = () => done(field ? null : false);
      row.appendChild(no);
    }
    const yes = document.createElement('button');
    yes.type = 'button'; yes.className = `cdlg-ok${danger ? ' danger' : ''}`; yes.textContent = ok;
    yes.onclick = () => { const v = okVal(); if (v === null) { field.focus(); return; } done(v); };
    row.appendChild(yes);
    box.appendChild(row);
    back.appendChild(box);
    back.addEventListener('mousedown', (e) => { if (e.target === back) done(field ? null : cancel === null ? true : false); });
    function onKey(e) {
      if (e.key === 'Escape') { e.stopPropagation(); done(field ? null : cancel === null ? true : false); }
      if (e.key === 'Enter' && !(field && input.multiline)) { e.preventDefault(); yes.click(); }
    }
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(back);
    (field || yes).focus();
  });
}

/** Tasdiqlash: true/false */
const askWeb = (text, opts = {}) => open({ title: opts.title || 'Tasdiqlang', text, ok: opts.ok || 'Ha', danger: opts.danger, cancel: opts.cancel });
/** Xabar: faqat OK */
const sayWeb = (text, opts = {}) => open({ title: opts.title || '', text, ok: 'OK', cancel: null });
/** Matn so'rash: string yoki null (bekor qilindi). required:false — bo'sh ham qabul */
export const askText = (title, opts = {}) => open({
  title, text: opts.text, ok: opts.ok || 'Tasdiqlash', danger: opts.danger, cancel: opts.cancel,
  input: { value: opts.value, placeholder: opts.placeholder, maxLength: opts.maxLength || 200, multiline: opts.multiline, required: opts.required },
});
export { askWeb, sayWeb };
