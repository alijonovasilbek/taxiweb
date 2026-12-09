import React, { useEffect, useState } from 'react';
import api from '../../services/api';
import {
  Header, Table, Pager, Badge, Btn, Drawer, Modal, Field, Input, ErrorBox, KV, Person, Plate, SearchInput, Tabs,
  errText, fmtMoney, fmtDate, toast, useList, Rating, loadErr } from '../../components/ui';
import { I } from '../../components/icons';
import { ask } from '../../components/dialog';

export const ORDER_STATUS = {
  searching: ['Qidirilmoqda', 'orange'], accepted: ['Qabul qilindi', 'blue'], driver_arrived: ['Haydovchi keldi', 'teal'],
  in_progress: ["Yo'lda", 'brand'], completed: ['Yakunlandi', 'green'], cancelled: ['Bekor qilindi', 'red'],
  no_drivers: ['Haydovchi topilmadi', 'gray'],
};
const PAY = { cash: 'Naqd', payme: 'Payme', click: 'Click', telegram: 'Telegram' };
const PAY_STATUS = { pending: ['Kutilmoqda', 'orange'], paid: ["To'langan", 'green'], refunded: ['Qaytarilgan', 'gray'], failed: ['Xato', 'red'] };
const BY = { passenger: "Yo'lovchi", driver: 'Haydovchi', admin: 'Admin', system: 'Tizim' };
const ACTIVE = ['searching', 'accepted', 'driver_arrived', 'in_progress'];
const ON_RIDE = ['accepted', 'driver_arrived', 'in_progress'];

export function OrderStatus({ status, short = false }) {
  const [l, c] = ORDER_STATUS[status] || [status, 'gray'];
  return <Badge color={c}>{short && status === 'no_drivers' ? 'Topilmadi' : l}</Badge>;
}

function Route({ from, to }) {
  return (
    <div className="route">
      <div title={from}><i /><span>{from}</span></div>
      <div title={to}><i /><span>{to}</span></div>
    </div>
  );
}

const price = (o) => fmtMoney(o.final_price ?? o.estimated_price);

/* ---------------- CSV ---------------- */
async function exportCsv(params) {
  const rows = [];
  for (let page = 1; page <= 50; page += 1) {
    const { data } = await api.get('/orders', { params: { ...params, page, limit: 100 } });
    rows.push(...data.orders);
    if (rows.length >= data.total || !data.orders.length) break;
  }
  const head = ['ID', 'Sana', 'Holat', 'Chiqish', 'Borish', 'Masofa km', 'Narx', 'To\'lov', 'To\'lov holati', 'Tarif',
    'Yo\'lovchi', 'Yo\'lovchi tel', 'Haydovchi', 'Mashina', 'Raqam', 'Bekor sababi'];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = rows.map((o) => [o.id, fmtDate(o.created_at), (ORDER_STATUS[o.status] || [o.status])[0], o.pickup_address, o.dropoff_address,
    o.distance_km, Math.round(o.final_price ?? o.estimated_price), PAY[o.payment_method] || o.payment_method, o.payment_status,
    o.tariff_name, o.passenger_name, o.passenger_phone, o.driver_name, o.car_model, o.car_number, o.cancel_reason].map(esc).join(';'));
  const blob = new Blob([`﻿${head.map(esc).join(';')}\n${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `buyurtmalar-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  return rows.length;
}

/* ---------------- Tahrirlash ---------------- */
function EditOrder({ order, tariffs, onClose, onSaved }) {
  const init = {
    pickup_address: order.pickup_address, dropoff_address: order.dropoff_address,
    estimated_price: Math.round(order.estimated_price), final_price: order.final_price == null ? '' : Math.round(order.final_price),
    payment_method: order.payment_method || 'cash', payment_status: order.payment_status || 'pending',
    tariff_id: order.tariff_id ?? '', distance_km: order.distance_km ?? '', duration_min: order.duration_min ?? '',
  };
  const [f, setF] = useState(init);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const save = async (e) => {
    e.preventDefault();
    const num = (v) => (v === '' ? null : Number(v));
    const conv = { ...f, estimated_price: Number(f.estimated_price), final_price: num(f.final_price), tariff_id: num(f.tariff_id),
      distance_km: num(f.distance_km), duration_min: num(f.duration_min) };
    const body = Object.fromEntries(Object.entries(conv).filter(([k, v]) => String(v ?? '') !== String(init[k] ?? '')));
    if (!Object.keys(body).length) { onClose(); return; }
    setBusy(true);
    setError(null);
    try {
      await api.put(`/orders/${order.id}`, body);
      toast('Buyurtma saqlandi');
      onSaved();
      onClose();
    } catch (err) { setError(errText(err)); }
    setBusy(false);
  };

  return (
    <Modal title={`Buyurtma #${order.id} — tahrirlash`} onClose={onClose} width={560}>
      <form onSubmit={save}>
        <Field label="Qayerdan"><Input value={f.pickup_address} onChange={set('pickup_address')} required style={{ width: '100%' }} /></Field>
        <Field label="Qayerga"><Input value={f.dropoff_address} onChange={set('dropoff_address')} required style={{ width: '100%' }} /></Field>
        <div className="grid2">
          <Field label="Taxminiy narx (so'm)"><Input type="number" min="0" value={f.estimated_price} onChange={set('estimated_price')} required style={{ width: '100%' }} /></Field>
          <Field label="Yakuniy narx (so'm)" hint="Bo'sh — hali hisoblanmagan"><Input type="number" min="0" value={f.final_price} onChange={set('final_price')} style={{ width: '100%' }} /></Field>
          <Field label="To'lov usuli">
            <select className="field" value={f.payment_method} onChange={set('payment_method')} style={{ width: '100%' }}>
              {Object.entries(PAY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="To'lov holati">
            <select className="field" value={f.payment_status} onChange={set('payment_status')} style={{ width: '100%' }}>
              {Object.entries(PAY_STATUS).map(([k, [v]]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Tarif">
            <select className="field" value={f.tariff_id} onChange={set('tariff_id')} style={{ width: '100%' }}>
              <option value="">Ko'rsatilmagan</option>
              {tariffs.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
          <div className="grid2" style={{ gap: '0 8px' }}>
            <Field label="Masofa, km"><Input type="number" step="0.1" min="0" value={f.distance_km} onChange={set('distance_km')} style={{ width: '100%' }} /></Field>
            <Field label="Vaqt, daq"><Input type="number" min="0" value={f.duration_min} onChange={set('duration_min')} style={{ width: '100%' }} /></Field>
          </div>
        </div>
        <ErrorBox error={error} />
        <div className="actions" style={{ justifyContent: 'flex-end', marginTop: 6 }}>
          <Btn type="button" kind="ghost" onClick={onClose}>Bekor</Btn>
          <Btn type="submit" disabled={busy}>{busy ? 'Saqlanmoqda…' : 'Saqlash'}</Btn>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------- Haydovchi biriktirish ---------------- */
function AssignDriver({ order, onClose, onSaved }) {
  const [list, setList] = useState(null);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => { api.get(`/orders/${order.id}/candidates`).then(({ data }) => setList(data)).catch((e) => setError(errText(e))); }, [order.id]);
  const shown = (list || []).filter((d) => !q || `${d.name} ${d.phone} ${d.car_number} ${d.car_model}`.toLowerCase().includes(q.toLowerCase()));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/orders/${order.id}/assign`, { driver_id: pick });
      toast('Haydovchi biriktirildi — unga va yo\'lovchiga xabar yuborildi');
      onSaved();
      onClose();
    } catch (err) { setError(errText(err)); }
    setBusy(false);
  };

  return (
    <Modal title="Haydovchi biriktirish" onClose={onClose} width={560}>
      <p className="muted" style={{ fontSize: 13, marginBottom: 12 }}>Bo'sh va tasdiqlangan haydovchilar: avval liniyadagilar, keyin olib ketish joyiga yaqinlari.</p>
      <SearchInput value={q} onChange={setQ} placeholder="Ism, telefon yoki davlat raqami" />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, margin: '12px 0', maxHeight: 380, overflowY: 'auto' }}>
        {list === null && !error && <div className="loading" style={{ padding: 24 }}>Yuklanmoqda…</div>}
        {list && shown.length === 0 && <div className="faint" style={{ padding: 20, textAlign: 'center' }}>Bo'sh haydovchi topilmadi</div>}
        {shown.map((d) => (
          <button key={d.id} type="button" className={`pick${pick === d.id ? ' on' : ''}`} onClick={() => setPick(d.id)}>
            <span className={`dot ${d.is_online ? 'on' : 'off'}`} title={d.is_online ? 'Liniyada' : 'Oflayn'} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>{d.name}</div>
              <div className="muted" style={{ fontSize: 12 }}>{d.car_color} {d.car_model} · {d.tariff_name || 'Ekonom'} · {d.phone}</div>
            </div>
            <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
              <Plate>{d.car_number}</Plate>
              <span className="faint" style={{ fontSize: 12 }}>{d.distance_km != null ? `${String(d.distance_km).replace('.', ',')} km` : 'joylashuv yo\'q'}</span>
            </div>
          </button>
        ))}
      </div>
      <ErrorBox error={error} />
      <div className="actions" style={{ justifyContent: 'flex-end' }}>
        <Btn kind="ghost" onClick={onClose}>Bekor</Btn>
        <Btn disabled={!pick || busy} onClick={save}><I n="link" size={15} /> {busy ? 'Biriktirilmoqda…' : 'Biriktirish'}</Btn>
      </div>
    </Modal>
  );
}

/* ---------------- Bekor qilish ---------------- */
const QUICK = ["Mijoz qo'ng'iroq qilib bekor qildi", 'Takroriy buyurtma', 'Test buyurtma', "Haydovchi bilan bog'lanib bo'lmadi"];
function CancelOrder({ order, onClose, onSaved }) {
  const [reason, setReason] = useState(QUICK[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/orders/${order.id}/cancel`, { reason });
      toast('Buyurtma bekor qilindi');
      onSaved();
      onClose();
    } catch (err) { setError(errText(err)); }
    setBusy(false);
  };
  return (
    <Modal title={`#${order.id} ni bekor qilish`} onClose={onClose} width={480}>
      <p className="muted" style={{ fontSize: 13, marginBottom: 12 }}>Yo'lovchi{order.driver_id ? ' va haydovchi' : ''} ilovasiga xabar boradi{order.driver_id ? ', haydovchi bo\'shaydi' : ''}.</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
        {QUICK.map((x) => <Btn key={x} kind={reason === x ? 'dark' : 'ghost'} className="sm" onClick={() => setReason(x)}>{x}</Btn>)}
      </div>
      <Field label="Sabab"><textarea className="field" rows={2} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} style={{ width: '100%' }} /></Field>
      <ErrorBox error={error} />
      <div className="actions" style={{ justifyContent: 'flex-end' }}>
        <Btn kind="ghost" onClick={onClose}>Ortga</Btn>
        <Btn kind="red" disabled={!reason.trim() || busy} onClick={save}><I n="ban" size={15} /> Bekor qilish</Btn>
      </div>
    </Modal>
  );
}

/* ---------------- Batafsil ---------------- */
export function OrderDrawer({ id, onClose, onChanged, tariffs = [] }) {
  const [o, setO] = useState(null);
  const [modal, setModal] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = () => api.get(`/orders/${id}`).then(({ data }) => setO(data)).catch((e) => toast(errText(e), 'err'));
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = () => { load(); onChanged?.(); };

  const complete = async () => {
    if (!(await ask(`#${id} safarini yakunlangan deb belgilaysizmi? Haydovchi hisobiga ${price(o)} yoziladi.`))) return;
    setBusy(true);
    try { await api.post(`/orders/${id}/complete`); toast('Safar yakunlandi'); changed(); } catch (e) { toast(errText(e), 'err'); }
    setBusy(false);
  };

  if (!o) return <Drawer title={`Buyurtma #${id}`} onClose={onClose}><div className="loading">Yuklanmoqda…</div></Drawer>;
  const steps = [
    ['Buyurtma berildi', o.created_at],
    ['Haydovchi qabul qildi', o.accepted_at],
    ['Haydovchi yetib keldi', o.arrived_at],
    ['Safar boshlandi', o.started_at],
    ...(o.status === 'cancelled' ? [[`Bekor qilindi · ${BY[o.cancelled_by] || 'Tizim'}`, o.cancelled_at, o.cancel_reason]] : [['Yakunlandi', o.completed_at]]),
  ];
  const [ps, pc] = PAY_STATUS[o.payment_status] || [o.payment_status, 'gray'];

  return (
    <Drawer title={<span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>Buyurtma #{o.id} <OrderStatus status={o.status} /></span>} onClose={onClose}>
      {modal === 'edit' && <EditOrder order={o} tariffs={tariffs} onClose={() => setModal(null)} onSaved={changed} />}
      {modal === 'assign' && <AssignDriver order={o} onClose={() => setModal(null)} onSaved={changed} />}
      {modal === 'cancel' && <CancelOrder order={o} onClose={() => setModal(null)} onSaved={changed} />}

      <div className="actions" style={{ marginBottom: 14 }}>
        <Btn kind="ghost" onClick={() => setModal('edit')}><I n="edit" size={15} /> Tahrirlash</Btn>
        {['searching', 'no_drivers'].includes(o.status) && <Btn onClick={() => setModal('assign')}><I n="link" size={15} /> Haydovchi biriktirish</Btn>}
        {ON_RIDE.includes(o.status) && <Btn kind="green" disabled={busy} onClick={complete}><I n="done" size={15} /> Yakunlash</Btn>}
        {[...ACTIVE, 'no_drivers'].includes(o.status) && <Btn kind="red" onClick={() => setModal('cancel')}><I n="ban" size={15} /> Bekor qilish</Btn>}
      </div>

      <div className="card" style={{ padding: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 14 }}>
          <div>
            <div className="num" style={{ fontSize: 28, fontWeight: 800, letterSpacing: '-.03em' }}>{price(o)}</div>
            <div className="muted" style={{ fontSize: 13 }}>
              {[o.tariff_name || 'Tarifsiz', o.distance_km && `${String(o.distance_km).replace('.', ',')} km`, o.duration_min && `${o.duration_min} daq`].filter(Boolean).join(' · ')}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontWeight: 600 }}>{PAY[o.payment_method] || o.payment_method}</div>
            <Badge color={pc}>{ps}</Badge>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', gap: 10 }}><I n="dot" size={16} color="var(--primary)" /><div><div className="faint" style={{ fontSize: 11.5 }}>Qayerdan</div>{o.pickup_address}</div></div>
          <div style={{ display: 'flex', gap: 10 }}><I n="flag" size={16} /><div><div className="faint" style={{ fontSize: 11.5 }}>Qayerga</div>{o.dropoff_address}</div></div>
        </div>
        <a href={`https://yandex.uz/maps/?rtext=${o.pickup_lat},${o.pickup_lng}~${o.dropoff_lat},${o.dropoff_lng}&rtt=auto`} target="_blank" rel="noreferrer"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 12, fontSize: 13, fontWeight: 600 }}><I n="nav" size={14} /> Xaritada ko'rish</a>
      </div>

      <div className="section-title">Ishtirokchilar</div>
      <div className="grid2" style={{ gap: 10 }}>
        <div className="card" style={{ padding: 14 }}>
          <div className="faint" style={{ fontSize: 11.5, marginBottom: 8 }}>Yo'lovchi</div>
          <Person id={o.passenger_id} name={o.passenger_name} sub={o.passenger_phone ? <a href={`tel:${o.passenger_phone}`}>{o.passenger_phone}</a> : (o.passenger_username && `@${o.passenger_username}`)} />
          <div style={{ marginTop: 8, fontSize: 13 }}><Rating value={o.passenger_rating} /></div>
        </div>
        <div className="card" style={{ padding: 14 }}>
          <div className="faint" style={{ fontSize: 11.5, marginBottom: 8 }}>Haydovchi</div>
          {o.driver_id ? (
            <>
              <Person id={o.driver_id} name={o.driver_name} sub={o.driver_phone && <a href={`tel:${o.driver_phone}`}>{o.driver_phone}</a>} />
              <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 13 }}>
                <Plate>{o.car_number}</Plate><span className="muted">{o.car_color} {o.car_model}</span>
              </div>
            </>
          ) : <div className="faint" style={{ fontSize: 13 }}>Biriktirilmagan</div>}
        </div>
      </div>

      <div className="section-title">Jarayon</div>
      <div className="card" style={{ padding: 16 }}>
        <div className="timeline">
          {steps.map(([t, at, note]) => (
            <div key={t} className={`tl${at ? ' done' : ''}`}>
              <i />
              <div>
                <div className="t" style={{ color: at ? undefined : 'var(--faint)' }}>{t}</div>
                <div className="d">{at ? fmtDate(at) : '—'}{note ? ` · ${note}` : ''}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {o.offers?.length > 0 && (
        <>
          <div className="section-title">Takliflar ({o.offers.length})</div>
          <div className="card" style={{ padding: '4px 16px' }}>
            <KV rows={o.offers.map((x) => [
              <span key="n">{x.driver_name} <span className="faint">· {x.distance_km != null ? `${String(x.distance_km).replace('.', ',')} km` : ''}</span></span>,
              <Badge key="s" color={{ accepted: 'green', rejected: 'red', expired: 'gray', cancelled: 'gray', offered: 'orange' }[x.status]}>
                {{ accepted: 'Qabul qildi', rejected: 'Rad etdi', expired: 'Javob bermadi', cancelled: 'Yopildi', offered: 'Kutilmoqda' }[x.status] || x.status}
              </Badge>,
            ])} />
          </div>
        </>
      )}

      {o.ratings?.length > 0 && (
        <>
          <div className="section-title">Baholar</div>
          <div className="card" style={{ padding: '4px 16px' }}>
            <KV rows={o.ratings.map((r) => [r.rated_driver_id ? 'Haydovchiga' : "Yo'lovchiga", <span key="r"><Rating value={r.rating} />{r.comment ? ` · ${r.comment}` : ''}</span>])} />
          </div>
        </>
      )}
    </Drawer>
  );
}

/* ---------------- Ro'yxat ---------------- */
export default function Orders() {
  const list = useList('/orders', { status: '', q: '', tariff_id: '', date_from: '', date_to: '' }, 'orders');
  // ?id=123 — buyurtma oynasini to'g'ridan-to'g'ri ochish (havola orqali ulashish uchun)
  const [open, setOpenState] = useState(() => Number(new URLSearchParams(window.location.search).get('id')) || null);
  const setOpen = (id) => {
    setOpenState(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('id', id); else url.searchParams.delete('id');
    window.history.replaceState(null, '', url);
  };
  const [tariffs, setTariffs] = useState([]);
  const [exporting, setExporting] = useState(false);
  const { params, raw } = list;
  const c = raw.counts || {};

  useEffect(() => { api.get('/tariffs').then(({ data }) => setTariffs(data)).catch(loadErr); }, []);
  // Faol buyurtmalar ko'rinib turganda — har 20 soniyada yangilanadi
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden && !open) list.reload(); }, 20000);
    return () => clearInterval(t);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const doExport = async () => {
    setExporting(true);
    try {
      const { page, limit, ...f } = params; // eslint-disable-line no-unused-vars
      const n = await exportCsv(Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '')));
      toast(`${n} ta buyurtma yuklab olindi`);
    } catch (e) { toast(errText(e), 'err'); }
    setExporting(false);
  };

  return (
    <div>
      {open && <OrderDrawer id={open} tariffs={tariffs} onClose={() => setOpen(null)} onChanged={list.reload} />}
      <Header title="Buyurtmalar" sub="Taksi buyurtmalari: qidirish, tahrirlash, haydovchi biriktirish" right={<>
        <Btn kind="ghost" onClick={list.reload} title="Yangilash"><I n="refresh" size={15} /></Btn>
        <Btn kind="ghost" disabled={exporting} onClick={doExport}><I n="download" size={15} /> {exporting ? 'Tayyorlanmoqda…' : 'CSV'}</Btn>
      </>} />

      <div className="stats-row">
        <div className="mini-stat"><div className="l">Jami (filtr bo'yicha)</div><div className="v num">{c.all ?? '—'}</div></div>
        <div className="mini-stat"><div className="l">Faol hozir</div><div className="v num" style={{ color: c.active ? 'var(--orange-ink)' : undefined }}>{c.active ?? '—'}</div></div>
        <div className="mini-stat"><div className="l">Yakunlangan</div><div className="v num">{c.completed ?? 0}</div></div>
        <div className="mini-stat"><div className="l">Bekor / topilmadi</div><div className="v num">{(c.cancelled ?? 0) + (c.no_drivers ?? 0)}</div></div>
        <div className="mini-stat"><div className="l">Tushum</div><div className="v num">{raw.revenue != null ? fmtMoney(raw.revenue) : '—'}</div></div>
      </div>

      <Tabs value={params.status} onChange={(v) => list.set({ status: v })} items={[
        ['', 'Hammasi', c.all], ['active', 'Faol', c.active], ['completed', 'Yakunlangan', c.completed],
        ['cancelled', 'Bekor qilingan', c.cancelled], ['no_drivers', 'Haydovchi topilmadi', c.no_drivers],
      ]} />

      <div className="toolbar">
        <SearchInput className="grow" value={params.q} onChange={(q) => list.set({ q })} placeholder="#ID, manzil, ism, telefon yoki davlat raqami" />
        <select className="field" value={params.tariff_id} onChange={(e) => list.set({ tariff_id: e.target.value })}>
          <option value="">Barcha tariflar</option>
          {tariffs.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <Input type="date" value={params.date_from} onChange={(e) => list.set({ date_from: e.target.value })} title="Sanadan" />
        <span className="faint">—</span>
        <Input type="date" value={params.date_to} onChange={(e) => list.set({ date_to: e.target.value })} title="Sanagacha" />
        {(params.q || params.tariff_id || params.date_from || params.date_to) && (
          <Btn kind="plain" onClick={() => list.set({ q: '', tariff_id: '', date_from: '', date_to: '' })}>Tozalash</Btn>
        )}
      </div>

      <Table rows={list.rows} loading={list.loading} empty="Buyurtmalar topilmadi" onRowClick={(o) => setOpen(o.id)} columns={[
        { title: '#', render: (o) => <span className="faint num">#{o.id}</span> },
        { title: "Yo'nalish", render: (o) => <Route from={o.pickup_address} to={o.dropoff_address} /> },
        { title: "Yo'lovchi", render: (o) => <Person id={o.passenger_id} name={o.passenger_name} sub={o.passenger_phone} /> },
        { title: 'Haydovchi', render: (o) => (o.driver_id
          ? <div><div style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{o.driver_name}</div><div style={{ marginTop: 3 }}><Plate>{o.car_number}</Plate></div></div>
          : <span className="faint">—</span>) },
        { title: 'Tarif', render: (o) => o.tariff_name || <span className="faint">—</span> },
        { title: 'Narx', render: (o) => <div style={{ whiteSpace: 'nowrap' }}><b className="num">{price(o)}</b>
          <div className="faint" style={{ fontSize: 11.5 }}>{PAY[o.payment_method] || o.payment_method} · {(PAY_STATUS[o.payment_status] || [o.payment_status])[0].toLowerCase()}</div></div> },
        { title: 'Holat', render: (o) => <OrderStatus status={o.status} short /> },
        { title: 'Sana', render: (o) => <span className="muted" style={{ whiteSpace: 'nowrap' }}>{fmtDate(o.created_at)}</span> },
      ]} />
      <Pager page={params.page} total={list.total} limit={params.limit} onChange={list.setPage} onLimit={list.setLimit} />
    </div>
  );
}
