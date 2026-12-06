import React, { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../services/api';
import { I } from '../components/icons';
import { Btn, Card, Field, Header, Input, Modal, SearchInput, Switch, errText, fmtMoney, toast } from '../components/ui';

const EMPTY = { name: '', section: '', description: '', price: '', old_price: '', unit: 'dona', in_stock: true, is_active: true, sort_order: 0 };
const UNITS = ['dona', 'kg', 'gramm', 'litr', 'metr', 'm²', 'qop', 'quti', 'paket', 'to\'plam'];

export default function Products({ shop }) {
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null);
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
        right={<><SearchInput value={q} onChange={setQ} placeholder="Qidirish" /><Btn onClick={() => setEdit(EMPTY)}><I n="plus" /> Qo'shish</Btn></>} />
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
                <div className="faint" style={{ fontSize: 12 }}>{p.is_active ? '' : 'Yashirilgan · '}{p.description?.slice(0, 80)}</div>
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
      {edit && <ProductModal shop={shop} p={edit} sections={sections} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load(); }} />}
    </div>
  );
}

function ProductModal({ shop, p, sections, onClose, onDone }) {
  const [f, setF] = useState({ ...EMPTY, ...p, price: p.price ? String(Math.round(p.price)) : '', old_price: p.old_price ? String(Math.round(p.old_price)) : '', section: p.section || '', description: p.description || '' });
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
        is_active: f.is_active, sort_order: Number(f.sort_order) || 0 };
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
  const remove = async () => {
    if (!window.confirm(`«${p.name}» o'chirilsinmi?`)) return;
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
        <Field label="Rasm" hint="JPG, PNG yoki WEBP">
          <div className="row">
            {(file || p.image_url) && <img className="prod-thumb" src={file ? URL.createObjectURL(file) : p.image_url} alt="" />}
            <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </div>
        </Field>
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
