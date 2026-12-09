import React, { useEffect, useState } from 'react';
import api from '../../services/api';
import { Header, Card, Btn, Modal, Field, Input, ErrorBox, Switch, errText, toast } from '../../components/ui';
import { I } from '../../components/icons';
import { ask } from '../../components/dialog';

/** Taksi tarif sinflari: Ekonom, Komfort, Biznes, Miniven ... Har biri o'z narxi, o'rinlari va darajasi bilan. */
const NUM_FIELDS = [
  ['base_fare', "Boshlang'ich narx (so'm)"],
  ['per_km_price', "Har km uchun (so'm)"],
  ['per_min_price', "Har daqiqa uchun (so'm)"],
  ['min_fare', "Minimal narx (so'm)"],
  ['night_multiplier', 'Kechasi koeffitsient (22:00–06:00)'],
];
const EMPTY = { name: '', description: '', base_fare: 5000, per_km_price: 1500, per_min_price: 200, min_fare: 10000,
  night_multiplier: 1.5, seats: 4, level: 1, sort_order: 10, is_active: true };

const money = (v) => `${Math.round(Number(v || 0)).toLocaleString('ru-RU').replace(/,/g, ' ')} so'm`;
const example = (t) => Math.max(Math.round((+t.base_fare + +t.per_km_price * 5 + +t.per_min_price * 12) / 100) * 100, +t.min_fare);

function TariffModal({ tariff, onClose, onSaved }) {
  const [form, setForm] = useState(tariff ? { ...EMPTY, ...tariff, description: tariff.description || '' } : EMPTY);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = {
      name: form.name.trim(), description: form.description.trim() || null, is_active: !!form.is_active,
      ...Object.fromEntries([...NUM_FIELDS.map(([k]) => k), 'seats', 'level', 'sort_order'].map((k) => [k, Number(form[k])])),
    };
    try {
      if (tariff) await api.put(`/tariffs/${tariff.id}`, body);
      else await api.post('/tariffs', body);
      toast('Tarif saqlandi');
      onSaved();
      onClose();
    } catch (err) {
      setError(errText(err));
    }
    setBusy(false);
  };

  return (
    <Modal title={tariff ? `Tarif: ${tariff.name}` : 'Yangi tarif'} onClose={onClose} width={540}>
      <form onSubmit={save}>
        <Field label="Nomi"><Input value={form.name} onChange={(e) => set('name', e.target.value)} required placeholder="Komfort" /></Field>
        <Field label="Qisqa tavsif" hint="Mijoz ilovasida tarif nomi ostida ko'rinadi">
          <Input value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="Yangiroq va keng mashina" />
        </Field>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 12px' }}>
          {NUM_FIELDS.map(([k, label]) => (
            <Field key={k} label={label}>
              <Input type="number" step="any" min="0" value={form[k]} onChange={(e) => set(k, e.target.value)} required />
            </Field>
          ))}
          <Field label="O'rinlar soni"><Input type="number" min="1" max="20" value={form.seats} onChange={(e) => set('seats', e.target.value)} /></Field>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 12px' }}>
          <Field label="Sinf darajasi" hint="Yuqori darajali mashina pastki sinf buyurtmalarini ham oladi (Ekonom 1, Komfort 2, Biznes 3)">
            <Input type="number" min="1" max="10" value={form.level} onChange={(e) => set('level', e.target.value)} />
          </Field>
          <Field label="Tartib raqami" hint="Mijoz ilovasidagi ro'yxatda o'rni">
            <Input type="number" value={form.sort_order} onChange={(e) => set('sort_order', e.target.value)} />
          </Field>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '4px 0 14px', fontSize: 14 }}>
          <input type="checkbox" checked={!!form.is_active} onChange={(e) => set('is_active', e.target.checked)} />
          Faol (mijozlar tanlay oladi)
        </label>
        <div style={{ background: 'var(--primary-soft)', borderRadius: 10, padding: 12, marginBottom: 14, fontSize: 13, lineHeight: 1.6 }}>
          <b>Misol:</b> 5 km, 12 daqiqalik safar — <b>{money(example(form))}</b> (kunduzi)
        </div>
        <ErrorBox error={error} />
        <Btn type="submit" disabled={busy} style={{ width: '100%', padding: 11, fontSize: 15 }}>{busy ? 'Saqlanmoqda…' : 'Saqlash'}</Btn>
      </form>
    </Modal>
  );
}

/* Mijoz ilovasidagi tarif mashinalari (client-mobile/src/components/TariffCar.tsx bilan bir xil chizma) */
const PAINT = {
  ekonom: ['#ffffff', '#dcdad3', '#b9b6ad'], komfort: ['#9fb3cc', '#5f7896', '#4a6280'],
  biznes: ['#4a4a4a', '#111111', '#000000'], miniven: ['#d9dde2', '#9ea5ae', '#7f8791'],
};
const BODY = {
  sedan: 'M4 22.2C4 19.6 5.8 17.7 8.6 17.2L17 15.6L23.2 9.6C24.4 8.4 26 7.7 27.7 7.7H40C42 7.7 43.8 8.6 45 10.1L50.2 15.9L56 17.1C58.4 17.6 60 19.3 60 21.6V23C60 24.1 59.1 25 58 25H6C4.9 25 4 24.1 4 23Z',
  limo: 'M2 22.2C2 19.8 3.7 18 6.4 17.5L15.5 16L22.8 10.2C24 9.2 25.6 8.6 27.2 8.6H42.5C44.4 8.6 46.2 9.4 47.4 10.8L52.6 16.2L58.4 17.3C60.6 17.8 62 19.4 62 21.6V23C62 24.1 61.1 25 60 25H4C2.9 25 2 24.1 2 23Z',
  van: 'M4 22V17.6C4 16.4 4.6 15.4 5.6 14.8L11.8 8.4C13 7.2 14.6 6.5 16.3 6.5H46.2C48.4 6.5 50.4 7.7 51.4 9.6L54.8 16L57.6 16.8C59 17.2 60 18.5 60 20V23C60 24.1 59.1 25 58 25H6C4.9 25 4 24.1 4 23Z',
};
const kindOf = (t) => {
  const c = `${t.code || ''} ${t.name || ''}`.toLowerCase();
  if (c.includes('mini') || t.seats >= 6) return 'miniven';
  if (c.includes('biz') || t.level >= 3) return 'biznes';
  if (c.includes('kom') || t.level === 2) return 'komfort';
  return 'ekonom';
};
function CarArt({ kind, width = 96 }) {
  const [top, base, line] = PAINT[kind];
  const id = `tc-${kind}`;
  const g = `url(#${id}-g)`;
  const wheels = kind === 'biznes' ? [17, 48] : [16, 47];
  return (
    <svg width={width} height={width / 2} viewBox="0 0 64 32" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={top} /><stop offset="1" stopColor={base} /></linearGradient>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#8fa3bb" /><stop offset="1" stopColor={kind === 'biznes' ? '#2a3440' : '#3d4a5c'} /></linearGradient>
      </defs>
      <ellipse cx="32" cy="29" rx="27" ry="1.8" fill="#000" opacity=".14" />
      <path d={kind === 'miniven' ? BODY.van : kind === 'biznes' ? BODY.limo : BODY.sedan} fill={`url(#${id})`} stroke={line} strokeWidth=".6" />
      {kind === 'miniven' ? (<>
        <path d="M13.6 9.4C14.2 8.8 15 8.5 15.8 8.5H22.5V15H8.4Z" fill={g} />
        <rect x="24.2" y="8.5" width="10.6" height="6.5" rx="1" fill={g} />
        <rect x="36.5" y="8.5" width="9.6" height="6.5" rx="1" fill={g} />
        <path d="M47.8 8.5C48.6 8.5 49.3 9 49.7 9.7L52.5 15H47.8Z" fill={g} />
      </>) : kind === 'biznes' ? (<>
        <path d="M24.4 11.4C25.2 10.7 26.2 10.3 27.3 10.3H34.4V15.8H19Z" fill={g} />
        <path d="M36.2 10.3H42.4C43.7 10.3 44.9 10.8 45.8 11.8L49.6 15.8H36.2Z" fill={g} />
        <path d="M7 19.6H58" stroke="#c9ccd1" strokeWidth=".7" strokeLinecap="round" />
      </>) : (<>
        <path d="M24.8 10.7C25.6 9.9 26.6 9.5 27.7 9.5H33.2V15.7H19.8Z" fill={g} />
        <path d="M35 9.5H40C41.3 9.5 42.5 10.1 43.4 11.1L47.5 15.7H35Z" fill={g} />
      </>)}
      <path d={kind === 'miniven' ? 'M35.6 16.5V23.5' : 'M34.1 16.8V23.5'} stroke={line} strokeWidth=".6" opacity=".7" />
      <rect x={kind === 'biznes' ? 59 : 57.4} y="18.6" width="2.4" height="1.6" rx=".8" fill="#ffe7a3" />
      <rect x={kind === 'biznes' ? 2.4 : 4.2} y="18.8" width="2" height="1.6" rx=".8" fill="#e0453a" />
      {wheels.map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy="25" r="5.2" fill="#1b1b1b" />
          <circle cx={cx} cy="25" r="2.9" fill={kind === 'biznes' ? '#d7dade' : '#b9bdc3'} stroke="#8d9299" strokeWidth=".5" />
          <circle cx={cx} cy="25" r=".9" fill="#6b7078" />
        </g>
      ))}
    </svg>
  );
}

const body = (t, patch = {}) => ({
  name: t.name, description: t.description || null, is_active: !!t.is_active,
  ...Object.fromEntries([...NUM_FIELDS.map(([k]) => k), 'seats', 'level', 'sort_order'].map((k) => [k, Number(t[k])])),
  ...patch,
});

export default function Tariffs() {
  const [tariffs, setTariffs] = useState(null);
  const [edit, setEdit] = useState(undefined); // undefined — yopiq, null — yangi, obyekt — tahrirlash
  const [busy, setBusy] = useState(null);

  const load = () => api.get('/tariffs').then(({ data }) => setTariffs(data)).catch((e) => toast(errText(e), 'err'));
  useEffect(() => { load(); }, []);

  const toggle = async (t) => {
    setBusy(t.id);
    try {
      await api.put(`/tariffs/${t.id}`, body(t, { is_active: !t.is_active }));
      toast(t.is_active ? `${t.name} o'chirildi — mijozlarga ko'rinmaydi` : `${t.name} yoqildi`);
      await load();
    } catch (e) { toast(errText(e), 'err'); }
    setBusy(null);
  };
  const remove = async (t) => {
    if (!(await ask(`"${t.name}" tarifini butunlay o'chirasizmi?`, { danger: true }))) return;
    setBusy(t.id);
    try { await api.delete(`/tariffs/${t.id}`); toast("Tarif o'chirildi"); await load(); } catch (e) { toast(errText(e), 'err'); }
    setBusy(null);
  };

  return (
    <div>
      {edit !== undefined && <TariffModal tariff={edit} onClose={() => setEdit(undefined)} onSaved={load} />}
      <Header
        title="Tariflar"
        sub="Taksi sinflari: narx, o'rinlar va qaysi mashinalar xizmat qiladi"
        right={<Btn onClick={() => setEdit(null)}><I n="plus" size={15} /> Tarif qo'shish</Btn>}
      />
      {tariffs === null && <div className="loading">Yuklanmoqda…</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: 14 }}>
        {(tariffs || []).map((t) => (
          <Card key={t.id} style={{ padding: 0, overflow: 'hidden', opacity: t.is_active ? 1 : 0.7 }}>
            <div style={{ background: 'linear-gradient(180deg, var(--fill), var(--card))', padding: '16px 18px 6px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <CarArt kind={kindOf(t)} />
              <Switch on={t.is_active} disabled={busy === t.id} onChange={() => toggle(t)} title={t.is_active ? "O'chirish" : 'Yoqish'} />
            </div>
            <div style={{ padding: '8px 18px 18px' }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                <b style={{ fontSize: 18, letterSpacing: '-.02em' }}>{t.name}</b>
                <span className="faint" style={{ fontSize: 12 }}>{t.seats} o'rin · {t.level}-daraja</span>
              </div>
              <div className="muted" style={{ fontSize: 13, minHeight: 18, marginTop: 2 }}>{t.description || '—'}</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, margin: '14px 0' }}>
                {[["Boshlang'ich", t.base_fare], ['1 km', t.per_km_price], ['1 daqiqa', t.per_min_price], ['Minimal', t.min_fare]].map(([l, v]) => (
                  <div key={l} style={{ background: 'var(--fill)', borderRadius: 10, padding: '8px 10px' }}>
                    <div className="faint" style={{ fontSize: 11.5 }}>{l}</div>
                    <div className="num" style={{ fontWeight: 700 }}>{money(v)}</div>
                  </div>
                ))}
              </div>
              <div style={{ fontSize: 13, display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                <span className="muted">5 km / 12 daq ≈ <b style={{ color: 'var(--text)' }}>{money(example(t))}</b></span>
                <span className="muted"><I n="car" size={13} /> {t.drivers_count} haydovchi</span>
              </div>
              <div className="actions">
                <Btn kind="ghost" onClick={() => setEdit(t)} style={{ flex: 1 }}><I n="edit" size={14} /> Tahrirlash</Btn>
                <Btn kind="ghost" className="icon" disabled={busy === t.id} onClick={() => remove(t)} title="O'chirish"><I n="trash" size={15} /></Btn>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
