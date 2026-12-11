import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import api from '../services/api';
import { I } from '../components/icons';
import { Badge, Btn, Card, Drawer, Field, Header, Input, KV, Tabs, errText, fmtDate, fmtMoney, toast, loadErr } from '../components/ui';

export const ORDER = {
  pending: ['Yangi — javob kuting', 'orange'], changed: ['Mijoz roziligi kutilmoqda', 'orange'],
  confirmed: ['Tayyorlanmoqda', 'blue'], ready: ['Tayyor', 'blue'], delivering: ["Yo'lda", 'blue'],
  completed: ['Yakunlandi', 'green'], cancelled: ['Bekor qilindi', 'red'],
};
const DELIVERY = { pickup: "O'zi olib ketadi", platform: 'Platforma kuryeri', own: "O'z kuryeringiz" };
const ACTOR = { client: 'Mijoz', merchant: "Do'kon", courier: 'Kuryer', system: 'Tizim', admin: 'Admin' };
const qty = (v) => String(Number(v));

export default function Orders({ shop, tick, onChange }) {
  const { oid } = useParams();
  const nav = useNavigate();
  const [tab, setTab] = useState('active');
  const [rows, setRows] = useState(null);
  const load = useCallback(() => api.get(`/market/shops/${shop.id}/orders`, { params: { status: tab } })
    .then(({ data }) => setRows(data)).catch((e) => toast(errText(e), 'err')), [shop.id, tab]);
  useEffect(() => { load(); }, [load, tick]);

  return (
    <div>
      <Header title="Bronlar" sub={`${shop.name} · ${shop.open_now ? 'hozir ochiq' : 'hozir yopiq'}`}
        right={<OpenSwitch shop={shop} onChange={onChange} />} />
      <div style={{ marginBottom: 14 }}>
        <Tabs value={tab} onChange={setTab} items={[['active', 'Faol', shop.active_orders], ['done', 'Tarix']]} />
      </div>
      {rows === null && <div className="muted">Yuklanmoqda…</div>}
      {rows?.length === 0 && <Card style={{ padding: 30, textAlign: 'center' }} className="muted">{tab === 'active' ? "Hozircha faol bron yo'q. Yangi bron kelganda shu yerda paydo bo'ladi va ovozli signal chalinadi." : "Tarix bo'sh"}</Card>}
      <div className="order-grid">
        {rows?.map((o) => {
          const [l, c] = ORDER[o.status] || [o.status, 'gray'];
          return (
            <Card key={o.id} className={`order-card ${o.status === 'pending' ? 'new' : o.status}`} >
              <div onClick={() => nav(`/orders/${o.id}`)}>
                <div className="between" style={{ marginBottom: 8 }}>
                  <b style={{ fontSize: 16 }}>#{o.id}</b>
                  <Badge color={c}>{l}</Badge>
                </div>
                <div style={{ marginBottom: 8, lineHeight: 1.45 }}>{o.items_text}</div>
                <div className="between">
                  <span className="muted">{DELIVERY[o.delivery_type]} · {o.client_name}</span>
                  <b>{fmtMoney(o.items_total)}</b>
                </div>
                <div className="faint" style={{ fontSize: 12, marginTop: 6 }}>{fmtDate(o.created_at)}</div>
              </div>
            </Card>
          );
        })}
      </div>
      {oid && <OrderDrawer shop={shop} id={Number(oid)} onClose={() => nav('/')} onDone={() => { load(); onChange(); }} />}
    </div>
  );
}

export function OpenSwitch({ shop, onChange }) {
  const toggle = async () => {
    try { await api.put(`/market/shops/${shop.id}/open`, { is_open: !shop.is_open }); onChange(); } catch (e) { toast(errText(e), 'err'); }
  };
  return (
    <Btn kind={shop.is_open ? 'green' : 'ghost'} onClick={toggle}>
      <I n={shop.is_open ? 'done' : 'ban'} /> {shop.is_open ? 'Bron qabul qilinmoqda' : "Bron qabul qilinmaydi"}
    </Btn>
  );
}

function OrderDrawer({ shop, id, onClose, onDone }) {
  const [o, setO] = useState(null);
  const [edit, setEdit] = useState({});
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const base = `/market/shops/${shop.id}/orders/${id}`;
  const load = useCallback(() => api.get(base).then(({ data }) => {
    setO(data);
    setEdit(Object.fromEntries(data.items.map((it) => [it.id, { qty: qty(it.qty), price: String(Math.round(it.price)), substitute: it.substitute || '', sub: !!it.substitute }])));
  }).catch((e) => { toast(errText(e), 'err'); onClose(); }), [base, onClose]);
  useEffect(() => { load(); }, [load]);

  const act = async (path, body = {}, msg = 'Saqlandi') => {
    setBusy(true);
    try { const { data } = await api.post(`${base}/${path}`, body); setO(data); toast(msg); onDone(); } catch (e) { toast(errText(e), 'err'); } finally { setBusy(false); }
  };
  if (!o) return <Drawer title={`Bron #${id}`} onClose={onClose}><div className="muted">Yuklanmoqda…</div></Drawer>;

  const pending = o.status === 'pending';
  const subOf = (it) => (edit[it.id]?.sub ? (edit[it.id].substitute || '').trim() : '');
  const changedItems = o.items.filter((it) => edit[it.id] && (Number(edit[it.id].qty) !== Number(it.qty)
    || Number(edit[it.id].price) !== Number(it.price) || subOf(it) !== (it.substitute || '')));
  const newTotal = o.items.reduce((a, it) => a + Number(edit[it.id]?.qty || 0) * Number(edit[it.id]?.price || 0), 0);
  const confirm = () => {
    const items = changedItems.map((it) => ({ id: it.id, qty: Number(edit[it.id].qty), price: Number(edit[it.id].price), substitute: subOf(it) || null }));
    act('confirm', { items: items.length ? items : null, note: note.trim() || null },
      items.length ? "O'zgarishlar mijozga yuborildi" : 'Bron tasdiqlandi');
  };
  const [l, c] = ORDER[o.status] || [o.status, 'gray'];
  const canComplete = (o.delivery_type === 'pickup' && ['confirmed', 'ready'].includes(o.status))
    || (o.delivery_type === 'own' && ['confirmed', 'ready', 'delivering'].includes(o.status));

  return (
    <Drawer title={`Bron #${o.id}`} onClose={onClose}>
      <div className="row" style={{ marginBottom: 14 }}><Badge color={c}>{l}</Badge><span className="muted">{DELIVERY[o.delivery_type]}</span></div>
      <KV rows={[
        ['Mijoz', `${o.client.first_name || ''} ${o.client.last_name || ''}`],
        ['Telefon', o.client.phone ? <a key="p" href={`tel:${o.client.phone}`}>{o.client.phone}</a> : '—'],
        o.address && ['Manzil', `${o.address}${o.distance_km ? ` · ${o.distance_km} km` : ''}`],
        o.comment && ['Mijoz izohi', o.comment],
        o.prescription_url && ['Retsept', <a key="rx" href={o.prescription_url} target="_blank" rel="noreferrer"><I n="image" /> Retsept rasmini ochish</a>],
        o.courier && ['Kuryer', <span key="c">{o.courier.first_name} · <a href={`tel:${o.courier.phone}`}>{o.courier.phone}</a> · {o.courier.vehicle || ''} {o.courier.plate || ''}</span>],
        o.delivery_type === 'platform' && !o.courier && ['Kuryer', ['confirmed', 'ready'].includes(o.status) ? 'Qidirilmoqda…' : 'Tasdiqlagach qidiriladi'],
        o.cancel_reason && ['Bekor qilish sababi', o.cancel_reason],
      ]} />

      <h3 style={{ margin: '18px 0 8px' }}>Mahsulotlar</h3>
      {o.items.map((it) => (
        <div key={it.id} className="kv-row" style={{ alignItems: 'center', gap: 8 }}>
          {it.image_url ? <img className="prod-thumb" src={it.image_url} alt="" /> : <span className="prod-thumb"><I n="package" /></span>}
          <span className="k" style={{ flex: 1 }}>
            {it.name}{it.note && <div className="faint" style={{ fontSize: 12 }}>💬 {it.note}</div>}
            {!pending && (Number(it.qty) !== Number(it.asked_qty) || Number(it.price) !== Number(it.asked_price)) &&
              <div className="faint" style={{ fontSize: 12 }}>So'ralgan: {qty(it.asked_qty)} × {fmtMoney(it.asked_price)}</div>}
            {!pending && it.substitute && <div style={{ fontSize: 12, color: 'var(--orange-ink)' }}>O'rniga: {it.substitute}</div>}
            {pending && (edit[it.id]?.sub ? (
              <Input value={edit[it.id].substitute} placeholder="O'rniga beriladigan mahsulot (analog)" maxLength={150} style={{ marginTop: 6 }}
                onChange={(e) => setEdit({ ...edit, [it.id]: { ...edit[it.id], substitute: e.target.value } })} />
            ) : (
              <button type="button" className="btn plain" style={{ padding: 0, fontSize: 12 }}
                onClick={() => setEdit({ ...edit, [it.id]: { ...edit[it.id], sub: true } })}>↔ Yo'q — analog taklif qilish</button>
            ))}
          </span>
          {pending ? (
            <>
              <Input className="qty-input" value={edit[it.id]?.qty ?? ''} inputMode="decimal"
                onChange={(e) => setEdit({ ...edit, [it.id]: { ...edit[it.id], qty: e.target.value.replace(/[^\d.]/g, '') } })} />
              <span className="faint">{it.unit} ×</span>
              <Input className="price-input" value={edit[it.id]?.price ?? ''} inputMode="numeric"
                onChange={(e) => setEdit({ ...edit, [it.id]: { ...edit[it.id], price: e.target.value.replace(/\D/g, '') } })} />
            </>
          ) : <span className="v">{qty(it.qty)} {it.unit} × {fmtMoney(it.price)}</span>}
        </div>
      ))}
      <div className="between" style={{ marginTop: 12 }}>
        <span className="muted">Mahsulotlar{o.delivery_fee > 0 ? ` + yetkazish ${fmtMoney(o.delivery_fee)}` : ''}</span>
        <span className="big-total">{fmtMoney(pending ? newTotal : o.items_total)}</span>
      </div>

      {pending && (
        <div style={{ marginTop: 18 }}>
          {changedItems.length > 0 && <div className="notice orange">Siz {changedItems.length} ta mahsulotni o'zgartirdingiz — mijoz rozi bo'lishi kerak. Mahsulot yo'q bo'lsa sonini 0 qiling.</div>}
          <Field label="Mijozga izoh (ixtiyoriy)"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Masalan: sut 1 litr qoldi" /></Field>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <Btn kind="green" disabled={busy} onClick={confirm}><I n="check" /> {changedItems.length ? "O'zgarish bilan tasdiqlash" : 'Tasdiqlash — hammasi bor'}</Btn>
          </div>
        </div>
      )}
      {o.status === 'confirmed' && (
        <div style={{ marginTop: 18 }}><Btn disabled={busy} onClick={() => act('ready', {}, 'Mijozga xabar berildi')}><I n="package" /> Tayyor</Btn></div>
      )}
      {o.delivery_type === 'own' && ['confirmed', 'ready'].includes(o.status) && (
        <div style={{ marginTop: 10 }}><Btn kind="ghost" disabled={busy} onClick={() => act('handover', {}, "Mijozga 'yo'lda' xabari yuborildi")}><I n="nav" /> Kuryerimiz yo'lga chiqdi</Btn></div>
      )}
      {canComplete && (
        <Card style={{ padding: 16, marginTop: 16 }}>
          <Field label="Mijozdan 4 xonali kodni so'rang" hint="Kod to'g'ri bo'lsa — mahsulot topshirilgan hisoblanadi">
            <Input className="code-input" value={code} maxLength={4} inputMode="numeric" onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          </Field>
          <Btn kind="green" disabled={busy || code.length !== 4} onClick={() => act('complete', { code }, 'Topshirildi')}><I n="done" /> Topshirildi</Btn>
        </Card>
      )}
      {['pending', 'changed', 'confirmed', 'ready'].includes(o.status) && (
        <div style={{ marginTop: 18 }}>
          <Field label="Rad etish / bekor qilish sababi"><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Masalan: mahsulot tugagan" /></Field>
          <Btn kind="red" disabled={busy} onClick={() => act('reject', { reason: reason.trim() || null }, 'Bron bekor qilindi')}><I n="close" /> {pending ? 'Rad etish' : 'Bekor qilish'}</Btn>
        </div>
      )}

      <Chat id={o.id} active={['pending', 'changed', 'confirmed', 'ready', 'delivering'].includes(o.status)} />

      <h3 style={{ margin: '18px 0 8px' }}>Tarix</h3>
      {o.events.map((e, i) => (
        <div key={i} className="kv-row"><span className="k">{ORDER[e.status]?.[0] || e.status} · {ACTOR[e.actor] || e.actor}{e.note ? ` — ${e.note}` : ''}</span><span className="v muted">{fmtDate(e.created_at)}</span></div>
      ))}
    </Drawer>
  );
}

function Chat({ id, active }) {
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const load = useCallback(() => api.get(`/market/orders/${id}/chat`).then(({ data }) => setMsgs(data.items)).catch(() => {}), [id]); // har 8 soniyada — uzilishda toast yog'dirmasin
  useEffect(() => { load(); const t = setInterval(load, 8000); return () => clearInterval(t); }, [load]);
  const send = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    try { await api.post(`/market/orders/${id}/chat`, { text: text.trim() }); setText(''); load(); } catch (err) { toast(errText(err), 'err'); }
  };
  const WHO = { client: 'Mijoz', merchant: "Do'kon", courier: 'Kuryer' };
  if (!active && !msgs.length) return null;
  return (
    <div style={{ marginTop: 18 }}>
      <h3 style={{ margin: '0 0 4px' }}>Chat</h3>
      <div className="chat-box">
        {msgs.length === 0 && <div className="faint">Xabarlar yo'q</div>}
        {msgs.map((m) => (
          <div key={m.id} className={`chat-msg${m.sender_role === 'merchant' ? ' mine' : ''}`}>
            <div className="who">{WHO[m.sender_role] || m.sender_role} · {fmtDate(m.created_at)}</div>{m.text}
          </div>
        ))}
      </div>
      {active && (
        <form onSubmit={send} className="row">
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Mijoz yoki kuryerga xabar" />
          <Btn><I n="send" /></Btn>
        </form>
      )}
    </div>
  );
}
