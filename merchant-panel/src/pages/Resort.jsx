import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import api from '../services/api';
import { I } from '../components/icons';
import { Badge, Btn, Card, Drawer, Field, Header, Input, KV, Modal, Switch, Tabs, errText, fmtDate, fmtMoney, toast } from '../components/ui';

/** Sanatoriya kabineti: bronlar, xona turlari va 3D hudud xaritasi (rejani admin chizadi) */
export const BOOKING = {
  pending: ['Yangi — javob bering', 'orange'], confirmed: ['Tasdiqlangan', 'blue'], completed: ['Yakunlandi', 'green'],
  rejected: ['Rad etildi', 'red'], cancelled: ['Bekor qilindi', 'red'],
};
const day = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00`).toLocaleDateString('uz-UZ', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const todayISO = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);

export function ResortBookings({ shop, tick, onChange }) {
  const { bid } = useParams();
  const nav = useNavigate();
  const [tab, setTab] = useState('active');
  const [rows, setRows] = useState(null);
  const load = useCallback(() => api.get(`/resorts/shops/${shop.id}/bookings`, { params: { status: tab } })
    .then(({ data }) => setRows(data)).catch((e) => toast(errText(e), 'err')), [shop.id, tab]);
  useEffect(() => { load(); }, [load, tick]);
  const t = todayISO();
  return (
    <div>
      <Header title="Bronlar" sub={shop.name} />
      <div style={{ marginBottom: 14 }}>
        <Tabs value={tab} onChange={setTab} items={[['active', 'Faol', shop.new_bookings], ['done', 'Tarix']]} />
      </div>
      {rows === null && <div className="muted">Yuklanmoqda…</div>}
      {rows?.length === 0 && <Card style={{ padding: 30, textAlign: 'center' }} className="muted">{tab === 'active' ? "Hozircha faol bron yo'q. Yangi bron kelganda shu yerda paydo bo'ladi va ovozli signal chalinadi." : "Tarix bo'sh"}</Card>}
      <div className="order-grid">
        {rows?.map((b) => {
          const [l, c] = BOOKING[b.status] || [b.status, 'gray'];
          const here = b.status === 'confirmed' && String(b.check_in).slice(0, 10) <= t;
          return (
            <Card key={b.id} className={`order-card ${b.status === 'pending' ? 'new' : b.status}`}>
              <div onClick={() => nav(`/bookings/${b.id}`)}>
                <div className="between" style={{ marginBottom: 8 }}>
                  <b style={{ fontSize: 16 }}>#{b.id}</b>
                  <Badge color={c}>{l}</Badge>
                </div>
                <div style={{ marginBottom: 6, fontWeight: 600 }}>{b.room_name} × {b.rooms}</div>
                <div style={{ marginBottom: 8 }}><I n="calendar" /> {day(b.check_in)} – {day(b.check_out)} · {b.nights} kecha · {b.guests} kishi</div>
                <div className="between">
                  <span className="muted">{b.client_name} {b.client_last || ''}</span>
                  <b>{fmtMoney(b.total)}</b>
                </div>
                {here && <div className="faint" style={{ fontSize: 12, marginTop: 6 }}>Mehmon kelgan bo'lishi kerak — chiqib ketgach yakunlang</div>}
              </div>
            </Card>
          );
        })}
      </div>
      {bid && <BookingDrawer shop={shop} id={Number(bid)} onClose={() => nav('/')} onDone={() => { load(); onChange(); }} />}
    </div>
  );
}

function BookingDrawer({ shop, id, onClose, onDone }) {
  const [b, setB] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const base = `/resorts/shops/${shop.id}/bookings/${id}`;
  useEffect(() => {
    api.get(base).then(({ data }) => setB(data)).catch((e) => { toast(errText(e), 'err'); onClose(); });
  }, [base, onClose]);
  const act = async (path, msg, needNote) => {
    if (needNote && !note.trim()) return toast('Sababini yozing — mijozga yuboriladi', 'err');
    setBusy(true);
    try { const { data } = await api.post(`${base}/${path}`, { note: note.trim() || null }); setB(data); setNote(''); toast(msg); onDone(); } catch (e) { toast(errText(e), 'err'); } finally { setBusy(false); }
    return null;
  };
  if (!b) return <Drawer title={`Bron #${id}`} onClose={onClose}><div className="muted">Yuklanmoqda…</div></Drawer>;
  const [l, c] = BOOKING[b.status] || [b.status, 'gray'];
  const started = String(b.check_in).slice(0, 10) <= todayISO();
  return (
    <Drawer title={`Bron #${b.id}`} onClose={onClose}>
      <div className="row" style={{ marginBottom: 14 }}><Badge color={c}>{l}</Badge></div>
      <KV rows={[
        ['Mijoz', `${b.client_name || ''} ${b.client_last || ''}`],
        ['Telefon', b.client_phone ? <a key="p" href={`tel:${b.client_phone}`}>{b.client_phone}</a> : '—'],
        ['Xona turi', `${b.room_name} × ${b.rooms}`],
        ['Kelish', `${day(b.check_in)}, ${String(b.check_in_time || '').slice(0, 5)} dan`],
        ['Ketish', `${day(b.check_out)}, ${String(b.check_out_time || '').slice(0, 5)} gacha`],
        ['Mehmonlar', `${b.guests} kishi · ${b.nights} kecha`],
        ['Narx', `${fmtMoney(b.price)} / kecha`],
        ['Jami', <b key="t">{fmtMoney(b.total)}</b>],
        b.comment && ['Mijoz izohi', b.comment],
        b.merchant_note && ['Sizning izohingiz', b.merchant_note],
        b.cancel_reason && ['Sabab', b.cancel_reason],
        b.rating && ['Baho', `★ ${b.rating}${b.review ? ` — ${b.review}` : ''}`],
        ['Yaratilgan', fmtDate(b.created_at)],
      ]} />
      {['pending', 'confirmed'].includes(b.status) && (
        <>
          <Field label={b.status === 'pending' ? 'Izoh (tasdiqlashda — ixtiyoriy, rad etishda — sabab)' : 'Bekor qilish sababi'}>
            <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500}
              placeholder={b.status === 'pending' ? "Masalan: 14:00 dan keyin qabulxonaga keling" : 'Masalan: xonada ta\'mirlash'} />
          </Field>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {b.status === 'pending' && <Btn disabled={busy} onClick={() => act('confirm', 'Bron tasdiqlandi')}><I n="check" /> Tasdiqlash</Btn>}
            {b.status === 'pending' && <Btn kind="ghost" disabled={busy} onClick={() => act('reject', 'Bron rad etildi')}><I n="close" /> Rad etish</Btn>}
            {b.status === 'confirmed' && <Btn kind="green" disabled={busy || !started} title={started ? '' : 'Kelish kunidan keyin'}
              onClick={() => act('complete', 'Bron yakunlandi')}><I n="done" /> Yakunlash (mehmon kelib ketdi)</Btn>}
            {b.status === 'confirmed' && <Btn kind="red" disabled={busy} onClick={() => act('cancel', 'Bron bekor qilindi', true)}><I n="ban" /> Bekor qilish</Btn>}
          </div>
          <div className="faint" style={{ fontSize: 12, marginTop: 10 }}>
            To'lov joyida olinadi. Bron yakunlanganda platforma xizmat haqi balansingizdan yechiladi.
            Javobsiz bron 24 soatdan keyin avtomatik rad etiladi.
          </div>
        </>
      )}
    </Drawer>
  );
}

const ROOM = { name: '', description: '', price: '', capacity: '2', quantity: '1', amenities: '', building: '', is_active: true };

export function Rooms({ shop }) {
  const [rows, setRows] = useState(null);
  const [plan, setPlan] = useState(null);
  const [edit, setEdit] = useState(null);
  const load = useCallback(() => api.get(`/resorts/shops/${shop.id}/rooms`).then(({ data }) => setRows(data))
    .catch((e) => toast(errText(e), 'err')), [shop.id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { api.get(`/resorts/shops/${shop.id}/plan`).then(({ data }) => setPlan(data)).catch(() => {}); }, [shop.id]);
  const buildings = (plan?.plan?.objects || []).filter((o) => plan.types[o.type]?.kind === 'block');
  const bName = (id) => buildings.find((o) => o.id === id)?.label || id;
  return (
    <div>
      <Header title="Xona turlari" sub="Narx — bir kecha uchun, bitta xonaga. Soni — shu turdagi xonalar nechta."
        right={<Btn onClick={() => setEdit({ ...ROOM })}><I n="plus" /> Xona turi qo'shish</Btn>} />
      {rows === null && <div className="muted">Yuklanmoqda…</div>}
      {rows?.length === 0 && <Card style={{ padding: 30, textAlign: 'center' }} className="muted">Hali xona turi yo'q. Masalan: «Standart 2 kishilik», «Lyuks», «Oilaviy».</Card>}
      <div style={{ display: 'grid', gap: 10 }}>
        {rows?.map((r) => (
          <Card key={r.id} style={{ padding: 14, opacity: r.is_active ? 1 : 0.55, cursor: 'pointer' }}>
            <div className="row" onClick={() => setEdit(r)} style={{ alignItems: 'flex-start' }}>
              {r.image_url ? <img src={r.image_url} alt="" style={{ width: 88, height: 66, borderRadius: 10, objectFit: 'cover' }} />
                : <span className="prod-thumb" style={{ width: 88, height: 66 }}><I n="image" size={22} /></span>}
              <div style={{ flex: 1 }}>
                <div className="between"><b>{r.name}</b><b>{fmtMoney(r.price)}<span className="muted" style={{ fontWeight: 400 }}> / kecha</span></b></div>
                <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                  {r.capacity} kishigacha · {r.quantity} ta xona{r.building ? ` · ${bName(r.building)}` : ''} · bugun band: {r.busy_today}
                  {!r.is_active && ' · yashirilgan'}
                </div>
                {r.amenities?.length > 0 && <div className="faint" style={{ fontSize: 12, marginTop: 4 }}>{r.amenities.join(' · ')}</div>}
              </div>
            </div>
          </Card>
        ))}
      </div>
      {edit && <RoomModal shop={shop} room={edit} buildings={buildings} onClose={() => setEdit(null)} onSaved={load} />}
    </div>
  );
}

function RoomModal({ shop, room, buildings, onClose, onSaved }) {
  const [f, setF] = useState(() => ({
    ...ROOM, ...room, price: room.price ? String(Math.round(room.price)) : '', capacity: String(room.capacity || 2),
    quantity: String(room.quantity ?? 1), amenities: (room.amenities || []).join(', '), building: room.building || '',
  }));
  const [cur, setCur] = useState(room);
  const [busy, setBusy] = useState(false);
  const isNew = !cur.id;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const num = (k) => (e) => setF({ ...f, [k]: e.target.value.replace(/\D/g, '') });
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    const body = {
      name: f.name.trim(), description: f.description?.trim() || null, price: Number(f.price) || 0,
      capacity: Number(f.capacity) || 1, quantity: Number(f.quantity) || 0, building: f.building || null, is_active: f.is_active,
      amenities: f.amenities.split(',').map((x) => x.trim()).filter(Boolean),
    };
    try {
      const { data } = isNew ? await api.post(`/resorts/shops/${shop.id}/rooms`, body)
        : await api.put(`/resorts/shops/${shop.id}/rooms/${cur.id}`, body);
      onSaved();
      if (isNew) { setCur(data); toast("Saqlandi. Endi rasmlarini qo'shing"); } else { toast('Saqlandi'); onClose(); }
    } catch (err) { toast(errText(err), 'err'); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm("Xona turini o'chirasizmi?")) return;
    try {
      const { data } = await api.delete(`/resorts/shops/${shop.id}/rooms/${cur.id}`);
      toast(data.hidden ? "Bronlari bor — o'chirilmadi, yashirildi" : "O'chirildi");
      onSaved(); onClose();
    } catch (err) { toast(errText(err), 'err'); }
  };
  const addImage = async (file) => {
    if (!file || !cur.id) return;
    const fd = new FormData(); fd.append('file', file);
    try { const { data } = await api.post(`/resorts/shops/${shop.id}/rooms/${cur.id}/images`, fd); setCur(data); onSaved(); } catch (err) { toast(errText(err), 'err'); }
  };
  const delImage = async (url) => {
    try { const { data } = await api.delete(`/resorts/shops/${shop.id}/rooms/${cur.id}/images`, { params: { url } }); setCur(data); onSaved(); } catch (err) { toast(errText(err), 'err'); }
  };
  const images = [cur.image_url, ...(cur.images || [])].filter(Boolean);
  return (
    <Modal title={isNew ? 'Yangi xona turi' : f.name || 'Xona turi'} onClose={onClose} width={560}>
      <form onSubmit={save}>
        <Field label="Nomi *"><Input value={f.name} onChange={set('name')} required minLength={2} maxLength={120} placeholder="Standart 2 kishilik" /></Field>
        <div className="row">
          <div style={{ flex: 1 }}><Field label="Narx (1 kecha), so'm *"><Input value={f.price} inputMode="numeric" onChange={num('price')} required /></Field></div>
          <div style={{ flex: 1 }}><Field label="Necha kishilik"><Input value={f.capacity} inputMode="numeric" onChange={num('capacity')} /></Field></div>
          <div style={{ flex: 1 }}><Field label="Xonalar soni"><Input value={f.quantity} inputMode="numeric" onChange={num('quantity')} /></Field></div>
        </div>
        <Field label="Korpus (3D xaritada)" hint="Mijoz xaritada binoni bosganda shu xonalar ko'rsatiladi">
          <select className="field" value={f.building} onChange={set('building')}>
            <option value="">Tanlanmagan</option>
            {buildings.map((o) => <option key={o.id} value={o.id}>{o.label || o.id}</option>)}
          </select>
        </Field>
        <Field label="Qulayliklar" hint="Vergul bilan: Konditsioner, Wi-Fi, Televizor, Balkon"><Input value={f.amenities} onChange={set('amenities')} /></Field>
        <Field label="Tavsif"><textarea className="field" rows={3} value={f.description || ''} onChange={set('description')} maxLength={1500} /></Field>
        <label className="row" style={{ marginBottom: 12 }}><Switch on={f.is_active} onChange={() => setF({ ...f, is_active: !f.is_active })} /> Mijozlarga ko'rinadi</label>
        {cur.id ? (
          <Field label={`Rasmlar (${images.length}/9) — birinchisi asosiy`}>
            <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
              {images.map((u) => (
                <span key={u} style={{ position: 'relative' }}>
                  <img src={u} alt="" style={{ width: 84, height: 64, borderRadius: 8, objectFit: 'cover' }} />
                  <button type="button" className="close-btn" onClick={() => delImage(u)} style={{ position: 'absolute', top: -6, right: -6, width: 22, height: 22 }}><I n="close" size={12} /></button>
                </span>
              ))}
            </div>
            {images.length < 9 && <input type="file" accept="image/*" style={{ marginTop: 8 }} onChange={(e) => { addImage(e.target.files?.[0]); e.target.value = ''; }} />}
          </Field>
        ) : <div className="faint" style={{ fontSize: 12, marginBottom: 12 }}>Rasmlarni saqlagandan keyin qo'shasiz.</div>}
        <div className="between">
          {!isNew ? <Btn type="button" kind="red" onClick={remove}><I n="trash" /> O'chirish</Btn> : <span />}
          <Btn disabled={busy}><I n="check" /> Saqlash</Btn>
        </div>
      </form>
    </Modal>
  );
}

export function ResortMap({ shop }) {
  return (
    <div>
      <Header title="3D hudud xaritasi" sub="Rejani administrator chizadi. O'zgartirish kerak bo'lsa — administratorga yozing." />
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <iframe title="3D xarita" src={`/api/resorts/${shop.id}/view`} style={{ width: '100%', height: 'calc(100vh - 190px)', minHeight: 420, border: 0, display: 'block' }} />
      </Card>
    </div>
  );
}
