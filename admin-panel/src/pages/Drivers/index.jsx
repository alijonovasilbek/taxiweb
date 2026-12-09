import React, { useEffect, useState } from 'react';
import api from '../../services/api';
import {
  Header, Table, Pager, Btn, Drawer, Modal, Field, Input, ErrorBox, Person, Plate, SearchInput, Tabs, StatusBadge, Rating,
  CATEGORY, errText, fmtDate, fmtMoney, toast, useList, fetchAllPages, loadErr } from '../../components/ui';
import { I } from '../../components/icons';
import { OrderDrawer, OrderStatus } from '../Orders';
import { ask, askText } from '../../components/dialog';

const full = (d) => `${d.first_name || ''} ${d.last_name || ''}`.trim();

/* ---------------- Yangi haydovchi ---------------- */
const EMPTY = { first_name: '', last_name: '', phone: '', car_model: '', car_color: '', car_number: '', car_year: '', telegram_id: '', driver_login: '', password: '' };

function AddDriver({ onClose, onSaved }) {
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/drivers', { ...f, car_year: f.car_year ? Number(f.car_year) : null, telegram_id: f.telegram_id ? Number(f.telegram_id) : null });
      toast("Haydovchi qo'shildi");
      onSaved();
      onClose();
    } catch (err) { setError(errText(err)); }
    setBusy(false);
  };
  const inp = { width: '100%' };
  return (
    <Modal title="Yangi haydovchi" onClose={onClose} width={540}>
      <form onSubmit={save}>
        <div className="grid2">
          <Field label="Ism *"><Input style={inp} value={f.first_name} onChange={set('first_name')} required /></Field>
          <Field label="Familiya *"><Input style={inp} value={f.last_name} onChange={set('last_name')} required /></Field>
          <Field label="Telefon *"><Input style={inp} placeholder="+998901234567" value={f.phone} onChange={set('phone')} required /></Field>
          <Field label="Telegram ID" hint="Bo'sh — avtomatik"><Input style={inp} type="number" value={f.telegram_id} onChange={set('telegram_id')} /></Field>
          <Field label="Mashina modeli *"><Input style={inp} placeholder="Cobalt" value={f.car_model} onChange={set('car_model')} required /></Field>
          <Field label="Rangi *"><Input style={inp} placeholder="Oq" value={f.car_color} onChange={set('car_color')} required /></Field>
          <Field label="Davlat raqami *"><Input style={inp} placeholder="01A123BC" value={f.car_number} onChange={set('car_number')} required /></Field>
          <Field label="Yili"><Input style={inp} type="number" placeholder="2020" value={f.car_year} onChange={set('car_year')} /></Field>
          <Field label="Login *"><Input style={inp} placeholder="driver01" value={f.driver_login} onChange={set('driver_login')} required /></Field>
          <Field label="Parol *"><Input style={inp} placeholder="Kamida 4 belgi" value={f.password} onChange={set('password')} required /></Field>
        </div>
        <ErrorBox error={error} />
        <div className="actions" style={{ justifyContent: 'flex-end' }}>
          <Btn type="button" kind="ghost" onClick={onClose}>Bekor</Btn>
          <Btn type="submit" disabled={busy}>{busy ? 'Saqlanmoqda…' : "Qo'shish"}</Btn>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------- Transport tanlash ---------------- */
function VehiclePicker({ driver, onClose, onSaved }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    api.get('/taxi-vehicles', { params: q ? { q } : {} }).then(({ data }) => setList(data)).catch((e) => setError(errText(e)));
  }, [q]);
  const pick = async (v) => {
    setBusy(v.id);
    setError(null);
    try {
      await api.put(`/drivers/${driver.id}/vehicle`, { vehicle_id: v.id });
      toast(`${v.model} · ${v.plate_number} biriktirildi`);
      onSaved();
      onClose();
    } catch (err) { setError(errText(err)); }
    setBusy(null);
  };
  return (
    <Modal title={`${full(driver)} — transport biriktirish`} onClose={onClose} width={580}>
      <p className="muted" style={{ fontSize: 13, marginBottom: 12 }}>
        Tasdiqlangan yengil mashina va minivenlar. Model, rang va raqam haydovchi kartasiga ko'chadi — mijoz ilovasida shular ko'rinadi.
      </p>
      <SearchInput value={q} onChange={setQ} placeholder="Model, raqam yoki egasi" />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, margin: '12px 0', maxHeight: 400, overflowY: 'auto' }}>
        {list === null && !error && <div className="loading" style={{ padding: 24 }}>Yuklanmoqda…</div>}
        {list && list.length === 0 && <div className="faint" style={{ padding: 20, textAlign: 'center' }}>Tasdiqlangan transport topilmadi</div>}
        {(list || []).map((v) => {
          const mine = v.driver_id === driver.id;
          const taken = v.driver_id && !mine;
          return (
            <button key={v.id} type="button" className={`pick${mine ? ' on' : ''}`} disabled={!!taken || mine || busy} onClick={() => pick(v)}>
              {v.photo_url
                ? <img src={v.photo_url} alt="" style={{ width: 56, height: 42, objectFit: 'cover', borderRadius: 8 }} />
                : <span style={{ width: 56, height: 42, borderRadius: 8, background: 'var(--fill)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><I n="car" size={20} color="var(--faint)" /></span>}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{v.model} {v.year || ''} <span className="muted" style={{ fontWeight: 500 }}>· {v.color || '—'}</span></div>
                <div className="muted" style={{ fontSize: 12 }}>
                  {CATEGORY[v.category] || v.category}{v.seats ? ` · ${v.seats} o'rin` : ''} · egasi: {v.owner_name}
                  {taken && <> · <b style={{ color: 'var(--orange-ink)' }}>{v.driver_name}da</b></>}
                  {mine && <> · <b style={{ color: 'var(--primary)' }}>hozir shu haydovchida</b></>}
                </div>
              </div>
              <Plate>{v.plate_number}</Plate>
            </button>
          );
        })}
      </div>
      <ErrorBox error={error} />
    </Modal>
  );
}

/* ---------------- Login / parol ---------------- */
function Credentials({ driver, onClose, onSaved }) {
  const [f, setF] = useState({ driver_login: driver.driver_login || '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.put(`/drivers/${driver.id}/credentials`, f);
      toast('Login va parol saqlandi');
      onSaved();
      onClose();
    } catch (err) { setError(errText(err)); }
    setBusy(false);
  };
  return (
    <Modal title="Login va parol" onClose={onClose} width={420}>
      <form onSubmit={save}>
        <Field label="Login"><Input style={{ width: '100%' }} value={f.driver_login} onChange={(e) => setF({ ...f, driver_login: e.target.value })} required /></Field>
        <Field label="Yangi parol" hint="Kamida 4 belgi"><Input style={{ width: '100%' }} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required /></Field>
        <ErrorBox error={error} />
        <div className="actions" style={{ justifyContent: 'flex-end' }}>
          <Btn type="button" kind="ghost" onClick={onClose}>Bekor</Btn>
          <Btn type="submit" disabled={busy}>Saqlash</Btn>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------- Haydovchi oynasi ---------------- */
const EDIT_KEYS = ['first_name', 'last_name', 'phone', 'car_model', 'car_color', 'car_number', 'car_year', 'tariff_id'];

function DriverDrawer({ driver, tariffs, onClose, onChanged }) {
  const [d, setD] = useState(driver);
  const [f, setF] = useState(() => Object.fromEntries(EDIT_KEYS.map((k) => [k, driver[k] ?? ''])));
  const [modal, setModal] = useState(null);
  const [orders, setOrders] = useState(null);
  const [openOrder, setOpenOrder] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const refresh = async () => {
    const { data } = await api.get('/drivers', { params: { q: String(driver.id), limit: 100 } });
    const fresh = data.drivers.find((x) => x.id === driver.id);
    if (fresh) setD(fresh);
    onChanged();
  };
  useEffect(() => {
    api.get('/orders', { params: { driver_id: driver.id, limit: 8 } }).then(({ data }) => setOrders(data)).catch(() => setOrders({ orders: [], total: 0 }));
  }, [driver.id]);

  const dirty = EDIT_KEYS.filter((k) => String(f[k] ?? '') !== String(d[k] ?? ''));
  const save = async () => {
    setBusy(true);
    setError(null);
    const body = Object.fromEntries(dirty.map((k) => [k, ['car_year', 'tariff_id'].includes(k) ? (f[k] === '' ? null : Number(f[k])) : f[k]]));
    try {
      await api.put(`/drivers/${d.id}`, body);
      toast('Haydovchi saqlandi');
      await refresh();
    } catch (e) { setError(errText(e)); }
    setBusy(false);
  };
  const act = async (fn, msg) => {
    setBusy(true);
    try { await fn(); toast(msg); await refresh(); } catch (e) { toast(errText(e), 'err'); }
    setBusy(false);
  };
  const block = async () => {
    const reason = await askText('Bloklash sababi', { value: 'Qoidabuzarlik', ok: 'Bloklash', danger: true });
    if (reason) act(() => api.put(`/drivers/${d.id}/block`, { reason }), 'Haydovchi bloklandi');
  };
  const unlink = async () => (await ask('Transportni haydovchidan ajratasizmi? (mashina ma\'lumotlari kartada qoladi)'))
    && act(() => api.put(`/drivers/${d.id}/vehicle`, { vehicle_id: null }), 'Transport ajratildi');
  const inp = { width: '100%' };

  return (
    <Drawer title="Haydovchi" onClose={onClose}>
      {modal === 'vehicle' && <VehiclePicker driver={d} onClose={() => setModal(null)} onSaved={refresh} />}
      {modal === 'creds' && <Credentials driver={d} onClose={() => setModal(null)} onSaved={refresh} />}
      {openOrder && <OrderDrawer id={openOrder} tariffs={tariffs} onClose={() => setOpenOrder(null)} />}

      <div className="card" style={{ padding: 18, display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 200 }}><Person id={d.id} name={full(d)} sub={<><span className={`dot ${d.is_online ? 'on' : 'off'}`} /> {d.is_online ? (d.is_on_ride ? 'Safarda' : 'Liniyada') : 'Oflayn'} · ID {d.id}</>} /></div>
        <StatusBadge status={d.status} />
      </div>
      <div className="stats-row" style={{ marginTop: 12, gridTemplateColumns: 'repeat(3, 1fr)' }}>
        <div className="mini-stat"><div className="l">Reyting</div><div className="v"><Rating value={d.rating} /></div></div>
        <div className="mini-stat"><div className="l">Safarlar</div><div className="v num">{d.completed_rides ?? d.total_rides ?? 0}</div></div>
        <div className="mini-stat"><div className="l">Daromad</div><div className="v num" style={{ fontSize: 17 }}>{fmtMoney(d.total_earnings)}</div></div>
      </div>

      <div className="actions">
        {d.status === 'pending' && <Btn kind="green" disabled={busy} onClick={() => act(() => api.put(`/drivers/${d.id}/approve`), 'Tasdiqlandi')}><I n="check" size={15} /> Tasdiqlash</Btn>}
        {d.status === 'blocked'
          ? <Btn kind="green" disabled={busy} onClick={() => act(() => api.put(`/drivers/${d.id}/unblock`), 'Blokdan chiqarildi')}><I n="undo" size={15} /> Blokdan chiqarish</Btn>
          : <Btn kind="red" disabled={busy} onClick={block}><I n="ban" size={15} /> Bloklash</Btn>}
        <Btn kind="ghost" onClick={() => setModal('creds')}><I n="key" size={15} /> Login/parol</Btn>
      </div>

      <div className="section-title">Transport</div>
      <div className="card" style={{ padding: 16 }}>
        {d.vehicle_id ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {d.vehicle_photo ? <img src={d.vehicle_photo} alt="" style={{ width: 64, height: 48, objectFit: 'cover', borderRadius: 10 }} /> : <I n="car" size={26} />}
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700 }}>{d.vehicle_model} <span className="badge brand plain" style={{ marginLeft: 6 }}><I n="link" size={11} /> biriktirilgan</span></div>
              <div className="muted" style={{ fontSize: 12.5 }}>{CATEGORY[d.vehicle_category] || d.vehicle_category}{d.vehicle_seats ? ` · ${d.vehicle_seats} o'rin` : ''}</div>
            </div>
            <Plate>{d.vehicle_plate}</Plate>
          </div>
        ) : <div className="muted" style={{ fontSize: 13 }}>Ro'yxatdan o'tgan transport biriktirilmagan — quyidagi qo'lda kiritilgan ma'lumotlar ishlatiladi.</div>}
        <div className="actions" style={{ marginTop: 12 }}>
          <Btn kind="ghost" className="sm" onClick={() => setModal('vehicle')}><I n="link" size={14} /> {d.vehicle_id ? 'Boshqa transport' : 'Transport biriktirish'}</Btn>
          {d.vehicle_id && <Btn kind="plain" className="sm" onClick={unlink}><I n="unlink" size={14} /> Ajratish</Btn>}
        </div>
      </div>

      <div className="section-title">Ma'lumotlar</div>
      <div className="card" style={{ padding: 18 }}>
        <div className="grid2">
          <Field label="Ism"><Input style={inp} value={f.first_name} onChange={set('first_name')} /></Field>
          <Field label="Familiya"><Input style={inp} value={f.last_name} onChange={set('last_name')} /></Field>
          <Field label="Telefon"><Input style={inp} value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Tarif sinfi" hint="Shu va undan past sinf buyurtmalari keladi">
            <select className="field" style={inp} value={f.tariff_id} onChange={set('tariff_id')}>
              <option value="">Ekonom (standart)</option>
              {tariffs.filter((t) => t.is_active || t.id === d.tariff_id).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
          <Field label="Mashina modeli"><Input style={inp} value={f.car_model} onChange={set('car_model')} /></Field>
          <Field label="Rangi"><Input style={inp} value={f.car_color} onChange={set('car_color')} /></Field>
          <Field label="Davlat raqami"><Input style={inp} value={f.car_number} onChange={set('car_number')} /></Field>
          <Field label="Yili"><Input style={inp} type="number" value={f.car_year} onChange={set('car_year')} /></Field>
        </div>
        <ErrorBox error={error} />
        <div className="actions" style={{ justifyContent: 'flex-end' }}>
          {dirty.length > 0 && <Btn kind="ghost" onClick={() => setF(Object.fromEntries(EDIT_KEYS.map((k) => [k, d[k] ?? ''])))}>Qaytarish</Btn>}
          <Btn disabled={!dirty.length || busy} onClick={save}>{busy ? 'Saqlanmoqda…' : 'Saqlash'}</Btn>
        </div>
      </div>

      <div className="section-title">Oxirgi buyurtmalar{orders ? ` (${orders.total})` : ''}</div>
      <div className="card" style={{ padding: 6 }}>
        {orders === null && <div className="loading" style={{ padding: 20 }}>Yuklanmoqda…</div>}
        {orders && orders.orders.length === 0 && <div className="faint" style={{ padding: 16, textAlign: 'center' }}>Buyurtmalar yo'q</div>}
        {orders?.orders.map((o) => (
          <button key={o.id} type="button" className="pick" style={{ border: 'none' }} onClick={() => setOpenOrder(o.id)}>
            <span className="faint num" style={{ width: 44 }}>#{o.id}</span>
            <div style={{ flex: 1, minWidth: 0, fontSize: 13 }}>
              <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{o.pickup_address} → {o.dropoff_address}</div>
              <div className="faint" style={{ fontSize: 12 }}>{fmtDate(o.created_at)}</div>
            </div>
            <b className="num" style={{ fontSize: 13 }}>{fmtMoney(o.final_price ?? o.estimated_price)}</b>
            <OrderStatus status={o.status} />
          </button>
        ))}
      </div>
    </Drawer>
  );
}

/* ---------------- Ro'yxat ---------------- */
export default function Drivers() {
  const list = useList('/drivers', { status: '', q: '', tariff_id: '', online: '' }, 'drivers');
  const [tariffs, setTariffs] = useState([]);
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(false);
  const { params, raw } = list;
  const c = raw.counts || {};

  useEffect(() => { api.get('/tariffs').then(({ data }) => setTariffs(data)).catch(loadErr); }, []);

  const setTariff = async (d, v) => {
    try {
      await api.put(`/drivers/${d.id}/tariff`, { tariff_id: v ? Number(v) : null });
      toast(`${full(d)}: tarif o'zgardi`);
      list.reload();
    } catch (e) { toast(errText(e), 'err'); }
  };

  return (
    <div>
      {adding && <AddDriver onClose={() => setAdding(false)} onSaved={list.reload} />}
      {open && <DriverDrawer key={open.id} driver={open} tariffs={tariffs} onClose={() => setOpen(null)} onChanged={list.reload} />}
      <Header title="Haydovchilar" sub="Taksi haydovchilari: tarif sinfi, transport, holat" right={
        <Btn onClick={() => setAdding(true)}><I n="userPlus" size={15} /> Haydovchi qo'shish</Btn>
      } />

      <Tabs value={params.status} onChange={(v) => list.set({ status: v })} items={[
        ['', 'Hammasi', c.all], ['approved', 'Tasdiqlangan', c.approved ?? 0], ['pending', 'Kutilmoqda', c.pending ?? 0], ['blocked', 'Bloklangan', c.blocked ?? 0],
      ]} />
      <div className="toolbar">
        <SearchInput className="grow" value={params.q} onChange={(q) => list.set({ q })} placeholder="Ism, telefon, davlat raqami yoki login" />
        <select className="field" value={params.tariff_id} onChange={(e) => list.set({ tariff_id: e.target.value })}>
          <option value="">Barcha tariflar</option>
          <option value="0">Tarifsiz (Ekonom)</option>
          {tariffs.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <select className="field" value={params.online} onChange={(e) => list.set({ online: e.target.value })}>
          <option value="">Liniya: hammasi</option>
          <option value="true">Liniyada</option>
          <option value="false">Oflayn</option>
        </select>
      </div>

      <Table exportName="haydovchilar" fetchAll={() => fetchAllPages('/drivers', list.params, 'drivers')} rows={list.rows} loading={list.loading} empty="Haydovchilar topilmadi" onRowClick={(d) => setOpen(d)} columns={[
        { title: 'Haydovchi', render: (d) => <Person id={d.id} name={full(d)} sub={d.phone} /> },
        { title: 'Liniya', render: (d) => <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 13 }}>
          <span className={`dot ${d.is_online ? 'on' : 'off'}`} />{d.is_online ? (d.is_on_ride ? 'Safarda' : 'Liniyada') : 'Oflayn'}</span> },
        { title: 'Mashina', render: (d) => (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>{d.car_model} <span className="muted">· {d.car_color}</span>
              {d.vehicle_id && <span title="Ro'yxatdagi transport biriktirilgan" style={{ color: 'var(--primary)', display: 'flex' }}><I n="link" size={13} /></span>}</div>
            <div style={{ marginTop: 3 }}><Plate>{d.car_number}</Plate></div>
          </div>
        ) },
        { title: 'Tarif', render: (d) => (
          <select className="field" style={{ height: 32, fontSize: 13 }} value={d.tariff_id ?? ''} onClick={(e) => e.stopPropagation()}
            onChange={(e) => setTariff(d, e.target.value)}>
            <option value="">Ekonom (standart)</option>
            {tariffs.filter((t) => t.is_active || t.id === d.tariff_id).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        ) },
        { title: 'Reyting', render: (d) => <Rating value={d.rating} /> },
        { title: 'Safarlar', render: (d) => <span className="num">{d.completed_rides ?? 0}</span> },
        { title: 'Holat', render: (d) => <StatusBadge status={d.status} /> },
        { title: '', render: () => <span className="faint"><I n="next" size={16} /></span>, style: { width: 32 } },
      ]} />
      <Pager page={params.page} total={list.total} limit={params.limit} onChange={list.setPage} onLimit={list.setLimit} />
    </div>
  );
}
