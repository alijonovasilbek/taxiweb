import React, { useCallback, useEffect, useMemo, useState } from 'react';
import readXlsxFile from 'read-excel-file';
import api from '../services/api';
import { I } from '../components/icons';
import { Btn, Card, Field, Header, Input, Modal, SearchInput, Switch, errText, fmtMoney, toast } from '../components/ui';
import { ask } from '../components/dialog';

const EMPTY = { name: '', section: '', description: '', price: '', old_price: '', unit: 'dona', in_stock: true, is_active: true, sort_order: 0, stock_qty: '', rx_required: false };
const UNITS = ['dona', 'kg', 'gramm', 'litr', 'metr', 'm²', 'qop', 'quti', 'paket', 'to\'plam'];

export default function Products({ shop }) {
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null);
  const [importing, setImporting] = useState(false);
  const pharmacy = shop.section === 'pharmacy';
  const load = useCallback(() => api.get(`/market/shops/${shop.id}/products`).then(({ data }) => setRows(data))
    .catch((e) => toast(errText(e), 'err')), [shop.id]);
  useEffect(() => { load(); }, [load]);

  const groups = useMemo(() => {
    const list = (rows || []).filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()));
    const map = new Map();
    list.forEach((p) => { const k = p.section || 'Boshqa'; map.set(k, [...(map.get(k) || []), p]); });
    return [...map.entries()];
  }, [rows, q]);
  const sections = useMemo(() => [...new Set((rows || []).map((p) => p.section).filter(Boolean))], [rows]);

  const stock = async (p) => {
    try { await api.patch(`/market/shops/${shop.id}/products/${p.id}/stock`, { is_open: !p.in_stock }); load(); } catch (e) { toast(errText(e), 'err'); }
  };

  return (
    <div>
      <Header title="Mahsulotlar" sub={rows ? `${rows.length} ta mahsulot` : ''}
        right={<><SearchInput value={q} onChange={setQ} placeholder="Qidirish" />
          <Btn kind="ghost" onClick={() => setImporting(true)}><I n="download" /> Excel'dan yuklash</Btn>
          <Btn onClick={() => setEdit(EMPTY)}><I n="plus" /> Qo'shish</Btn></>} />
      {rows?.length === 0 && (
        <Card style={{ padding: 30, textAlign: 'center' }}>
          <div className="muted" style={{ marginBottom: 12 }}>Hali mahsulot yo'q. Mijozlar faqat qo'shilgan mahsulotlarni bron qila oladi.</div>
          <Btn onClick={() => setEdit(EMPTY)}><I n="plus" /> Birinchi mahsulotni qo'shish</Btn>
        </Card>
      )}
      {groups.map(([section, list]) => (
        <Card key={section} style={{ padding: '8px 18px', marginBottom: 14 }}>
          <h3 style={{ margin: '10px 0' }}>{section} <span className="faint">({list.length})</span></h3>
          {list.map((p) => (
            <div key={p.id} className="kv-row" style={{ alignItems: 'center', gap: 12, opacity: p.is_active ? 1 : 0.5 }}>
              {p.image_url ? <img className="prod-thumb" src={p.image_url} alt="" /> : <span className="prod-thumb"><I n="image" /></span>}
              <span className="k" style={{ flex: 1, cursor: 'pointer' }} onClick={() => setEdit(p)}>
                <b>{p.name}</b>
                {p.rx_required && <span className="badge red" style={{ marginLeft: 6 }}>Retsept</span>}
                <div className="faint" style={{ fontSize: 12 }}>
                  {p.is_active ? '' : 'Yashirilgan · '}
                  {p.stock_qty != null ? <span style={{ color: Number(p.stock_qty) <= 3 ? 'var(--red)' : undefined }}>Qoldiq: {Number(p.stock_qty)} {p.unit} · </span> : ''}
                  {p.description?.slice(0, 80)}
                </div>
              </span>
              <span className="v" style={{ textAlign: 'right' }}>
                <b>{fmtMoney(p.price)}</b> <span className="faint">/ {p.unit}</span>
                {p.old_price > 0 && <div className="faint" style={{ textDecoration: 'line-through', fontSize: 12 }}>{fmtMoney(p.old_price)}</div>}
              </span>
              <div style={{ textAlign: 'center', width: 64 }}>
                <Switch on={p.in_stock} onChange={() => stock(p)} title={p.in_stock ? 'Bor' : "Yo'q"} />
                <div className="faint" style={{ fontSize: 11 }}>{p.in_stock ? 'Bor' : "Yo'q"}</div>
              </div>
            </div>
          ))}
        </Card>
      ))}
      {edit && <ProductModal shop={shop} p={edit} sections={sections} pharmacy={pharmacy} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load(); }} onImages={load} />}
      {importing && <ImportModal shop={shop} pharmacy={pharmacy} onClose={() => setImporting(false)} onDone={() => { setImporting(false); load(); }} />}
    </div>
  );
}

function ProductModal({ shop, p, sections, pharmacy, onClose, onDone, onImages }) {
  const [f, setF] = useState({ ...EMPTY, ...p, price: p.price ? String(Math.round(p.price)) : '', old_price: p.old_price ? String(Math.round(p.old_price)) : '', section: p.section || '', description: p.description || '', stock_qty: p.stock_qty != null ? String(Number(p.stock_qty)) : '' });
  const [images, setImages] = useState(p.images || []);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault();
    if (!f.name.trim() || f.price === '') return toast('Nomi va narxini kiriting', 'err');
    setBusy(true);
    try {
      const body = { name: f.name.trim(), section: f.section.trim() || null, description: f.description.trim() || null,
        price: Number(f.price), old_price: f.old_price ? Number(f.old_price) : null, unit: f.unit, in_stock: f.in_stock,
        is_active: f.is_active, sort_order: Number(f.sort_order) || 0,
        stock_qty: f.stock_qty === '' ? null : Number(f.stock_qty), rx_required: !!f.rx_required };
      const { data } = p.id ? await api.put(`/market/shops/${shop.id}/products/${p.id}`, body)
        : await api.post(`/market/shops/${shop.id}/products`, body);
      if (file) {
        const fd = new FormData();
        fd.append('file', file);
        await api.post(`/market/shops/${shop.id}/products/${data.id}/image`, fd);
      }
      toast('Saqlandi');
      onDone();
    } catch (err) { toast(errText(err), 'err'); } finally { setBusy(false); }
  };
  const addImage = async (file) => {
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    try { const { data } = await api.post(`/market/shops/${shop.id}/products/${p.id}/images`, fd); setImages(data.images); onImages(); } catch (err) { toast(errText(err), 'err'); }
  };
  const delImage = async (url) => {
    try { const { data } = await api.delete(`/market/shops/${shop.id}/products/${p.id}/images`, { params: { url } }); setImages(data.images); onImages(); } catch (err) { toast(errText(err), 'err'); }
  };
  const remove = async () => {
    if (!(await ask(`«${p.name}» o'chirilsinmi?`, { danger: true }))) return;
    try { await api.delete(`/market/shops/${shop.id}/products/${p.id}`); onDone(); } catch (err) { toast(errText(err), 'err'); }
  };
  return (
    <Modal title={p.id ? 'Mahsulotni tahrirlash' : 'Yangi mahsulot'} onClose={onClose} width={520}>
      <form onSubmit={save}>
        <Field label="Nomi *"><Input value={f.name} onChange={set('name')} autoFocus maxLength={150} /></Field>
        <Field label="Bo'lim" hint="Masalan: Sut mahsulotlari. Mijoz do'kon sahifasida bo'limlar bo'yicha ko'radi">
          <Input value={f.section} onChange={set('section')} list="sections" maxLength={60} />
          <datalist id="sections">{sections.map((s) => <option key={s} value={s} />)}</datalist>
        </Field>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <div style={{ flex: 1 }}><Field label="Narxi, so'm *"><Input value={f.price} inputMode="numeric" onChange={(e) => setF({ ...f, price: e.target.value.replace(/\D/g, '') })} /></Field></div>
          <div style={{ flex: 1 }}><Field label="Eski narx (chegirma)"><Input value={f.old_price} inputMode="numeric" onChange={(e) => setF({ ...f, old_price: e.target.value.replace(/\D/g, '') })} /></Field></div>
          <div style={{ width: 110 }}>
            <Field label="Birligi">
              <select className="field" value={f.unit} onChange={set('unit')}>{[...new Set([f.unit, ...UNITS])].map((u) => <option key={u}>{u}</option>)}</select>
            </Field>
          </div>
        </div>
        <Field label="Tavsif"><textarea className="field" rows={3} value={f.description} onChange={set('description')} maxLength={1000} /></Field>
        <Field label="Asosiy rasm" hint="JPG, PNG yoki WEBP">
          <div className="row">
            {(file || p.image_url) && <img className="prod-thumb" src={file ? URL.createObjectURL(file) : p.image_url} alt="" />}
            <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </div>
        </Field>
        {p.id ? (
          <Field label="Qo'shimcha rasmlar" hint="5 tagacha — mijoz mahsulotni ochganda varaqlab ko'radi">
            <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
              {images.map((u) => (
                <span key={u} style={{ position: 'relative' }}>
                  <img className="prod-thumb" src={u} alt="" />
                  <button type="button" className="btn plain" style={{ position: 'absolute', top: -8, right: -8, padding: 2 }} onClick={() => delImage(u)} title="O'chirish"><I n="close" /></button>
                </span>
              ))}
              {images.length < 5 && <input type="file" accept="image/*" onChange={(e) => { addImage(e.target.files?.[0]); e.target.value = ''; }} />}
            </div>
          </Field>
        ) : <div className="faint" style={{ fontSize: 12, marginBottom: 10 }}>Qo'shimcha rasmlarni mahsulot saqlangandan keyin qo'shasiz.</div>}
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <div style={{ flex: 1 }}>
            <Field label="Qoldiq (ixtiyoriy)" hint="Kiritsangiz — mijoz undan ko'p bron qila olmaydi, sotilganda kamayadi">
              <Input value={f.stock_qty} inputMode="decimal" placeholder="Cheklanmagan" onChange={(e) => setF({ ...f, stock_qty: e.target.value.replace(/[^\d.]/g, '') })} />
            </Field>
          </div>
          {pharmacy && (
            <div style={{ flex: 1, paddingTop: 28 }}>
              <label className="row"><Switch on={f.rx_required} onChange={() => setF({ ...f, rx_required: !f.rx_required })} /> Retsept bilan beriladi</label>
              <div className="faint" style={{ fontSize: 12, marginTop: 4 }}>Mijoz bron qilishda retsept rasmini yuklaydi</div>
            </div>
          )}
        </div>
        <div className="row" style={{ gap: 24, margin: '6px 0 18px' }}>
          <label className="row"><Switch on={f.in_stock} onChange={() => setF({ ...f, in_stock: !f.in_stock })} /> Hozir bor</label>
          <label className="row"><Switch on={f.is_active} onChange={() => setF({ ...f, is_active: !f.is_active })} /> Mijozlarga ko'rinadi</label>
        </div>
        <div className="between">
          <Btn disabled={busy}><I n="check" /> Saqlash</Btn>
          {p.id && <Btn type="button" kind="ghost" onClick={remove}><I n="trash" /> O'chirish</Btn>}
        </div>
      </form>
    </Modal>
  );
}

// ── Excel / CSV'dan ommaviy yuklash ─────────────────────────────────────────
const COLS = {
  name: ['nomi', 'nom', 'name', 'mahsulot', 'наименование', 'название'],
  price: ['narxi', 'narx', 'price', 'цена'],
  old_price: ['eski narx', 'eski narxi', 'old price', 'old_price', 'старая цена'],
  section: ["bo'lim", 'bolim', 'section', 'kategoriya', 'раздел'],
  unit: ['birligi', 'birlik', 'unit', 'ед'],
  description: ['tavsif', 'description', 'описание'],
  stock_qty: ['qoldiq', 'soni', 'stock', 'остаток', 'количество'],
  rx_required: ['retsept', 'rx', 'рецепт'],
};
const norm = (v) => String(v ?? '').trim().toLowerCase().replace(/[‘’ʻʼ`]/g, "'");
const num = (v) => { const n = Number(String(v ?? '').replace(/[\s,]/g, '').replace(/[^\d.]/g, '')); return Number.isFinite(n) ? n : NaN; };
const yes = (v) => ['ha', 'yes', '1', 'true', 'да', '+'].includes(norm(v));

function parseCsv(text) {
  const sep = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  return text.split(/\r?\n/).filter((l) => l.trim()).map((line) => {
    const out = []; let cur = ''; let q = false;
    for (const ch of line) {
      if (ch === '"') q = !q; else if (ch === sep && !q) { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur);
    return out;
  });
}

function toItems(rows) {
  const head = rows[0].map(norm);
  const idx = Object.fromEntries(Object.entries(COLS).map(([k, names]) => [k, head.findIndex((h) => names.includes(h))]));
  if (idx.name < 0 || idx.price < 0) throw new Error("Birinchi qatorda kamida «Nomi» va «Narxi» ustunlari bo'lsin");
  const items = []; const bad = [];
  rows.slice(1).forEach((r, i) => {
    const get = (k) => (idx[k] >= 0 ? r[idx[k]] : '');
    const name = String(get('name') ?? '').trim();
    const price = num(get('price'));
    if (!name && !String(get('price') ?? '').trim()) return;
    if (!name || !(price >= 0)) { bad.push(i + 2); return; }
    const old = num(get('old_price')); const st = String(get('stock_qty') ?? '').trim();
    items.push({ name: name.slice(0, 150), price, old_price: old > 0 ? old : null, section: String(get('section') ?? '').trim().slice(0, 60) || null,
      unit: String(get('unit') ?? '').trim().slice(0, 12) || 'dona', description: String(get('description') ?? '').trim().slice(0, 1000) || null,
      stock_qty: st === '' ? null : Math.max(0, num(st) || 0), rx_required: yes(get('rx_required')), in_stock: true, is_active: true });
  });
  return { items, bad };
}

function ImportModal({ shop, pharmacy, onClose, onDone }) {
  const [parsed, setParsed] = useState(null);
  const [update, setUpdate] = useState(true);
  const [busy, setBusy] = useState(false);
  const pick = async (file) => {
    if (!file) return;
    try {
      const rows = /\.csv$/i.test(file.name) ? parseCsv(await file.text()) : await readXlsxFile(file);
      if (rows.length < 2) throw new Error("Faylda mahsulot qatorlari yo'q");
      setParsed(toItems(rows));
    } catch (e) { toast(e.message || "Faylni o'qib bo'lmadi", 'err'); setParsed(null); }
  };
  const template = () => {
    const head = ['Nomi', 'Narxi', 'Eski narx', "Bo'lim", 'Birligi', 'Qoldiq', 'Tavsif', ...(pharmacy ? ['Retsept'] : [])];
    const ex = pharmacy ? ['Paratsetamol 500 mg', '6000', '', "Og'riq qoldiruvchi", 'dona', '50', '20 tabletka', "yo'q"]
      : ['Non', '4000', '', 'Non mahsulotlari', 'dona', '', 'Yangi uzilgan', ''];
    const csv = '\ufeff' + [head, ex].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'mahsulotlar-namuna.csv';
    a.click();
  };
  const send = async () => {
    setBusy(true);
    try {
      let added = 0; let updated = 0; let skipped = 0;
      for (let i = 0; i < parsed.items.length; i += 500) {
        const { data } = await api.post(`/market/shops/${shop.id}/products/bulk`, { items: parsed.items.slice(i, i + 500), update_existing: update });
        added += data.added; updated += data.updated; skipped += data.skipped;
      }
      toast(`Qo'shildi: ${added}, yangilandi: ${updated}${skipped ? `, o'tkazib yuborildi: ${skipped}` : ''}`);
      onDone();
    } catch (e) { toast(errText(e), 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title="Excel yoki CSV'dan yuklash" onClose={onClose} width={560}>
      <p className="muted" style={{ marginTop: 0 }}>
        Birinchi qatorda ustun nomlari: <b>Nomi</b>, <b>Narxi</b> (majburiy), Eski narx, Bo'lim, Birligi, Qoldiq, Tavsif{pharmacy ? ', Retsept (ha/yo\'q)' : ''}.
        Nomi bir xil mahsulot bo'lsa — narxi va qoldig'i yangilanadi. Rasmlarni keyin alohida qo'shasiz.
      </p>
      <div className="row" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
        <input type="file" accept=".xlsx,.csv" onChange={(e) => pick(e.target.files?.[0])} />
        <Btn type="button" kind="ghost" onClick={template}><I n="download" /> Namuna fayl</Btn>
      </div>
      {parsed && (
        <Card style={{ padding: 14, marginBottom: 14 }}>
          <div><b>{parsed.items.length}</b> ta mahsulot o'qildi{parsed.bad.length ? <span style={{ color: 'var(--red)' }}> · xato qatorlar: {parsed.bad.slice(0, 10).join(', ')}{parsed.bad.length > 10 ? '…' : ''}</span> : ''}</div>
          {parsed.items.slice(0, 5).map((it) => <div key={it.name} className="faint" style={{ fontSize: 13 }}>{it.name} — {fmtMoney(it.price)}{it.stock_qty != null ? ` · qoldiq ${it.stock_qty}` : ''}</div>)}
          {parsed.items.length > 5 && <div className="faint" style={{ fontSize: 13 }}>… va yana {parsed.items.length - 5} ta</div>}
        </Card>
      )}
      <label className="row" style={{ marginBottom: 16 }}><Switch on={update} onChange={() => setUpdate(!update)} /> Bor mahsulotlarni yangilash</label>
      <Btn disabled={busy || !parsed?.items.length} onClick={send}><I n="check" /> {busy ? 'Yuklanmoqda…' : 'Yuklash'}</Btn>
    </Modal>
  );
}
