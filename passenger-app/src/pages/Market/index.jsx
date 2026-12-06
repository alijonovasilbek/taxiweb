import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { create } from 'zustand';
import api from '../../services/api';
import LocationPicker from '../../components/LocationPicker';
import { Empty, Field, Page, Spinner, Stars } from '../../components/ui';
import { I } from '../../components/icons';
import { useAppStore } from '../../store/appStore';
import { useUserStore } from '../../store/userStore';
import { apiError, formatDateTime, formatPrice } from '../../utils/formatters';

/**
 * Chortoq Market (Mini App): do'konlar, mahsulotlar, savat (bitta do'kondan) → bron, kuzatish va baholash.
 * Ilova (client-mobile) bilan bir xil API: /api/market/*.
 */

const ACTIVE = ['pending', 'changed', 'confirmed', 'ready', 'delivering'];
const TONE = { pending: 'orange', changed: 'orange', confirmed: 'blue', ready: 'blue', delivering: 'blue', completed: 'green', cancelled: 'red' };
const num = (v) => Number(v || 0);
const step = (unit) => (['kg', 'litr', 'metr', 'm²'].includes(unit) ? 0.5 : 1);

const useCart = create((set) => ({
  merchant: null,
  lines: {},
  set: (merchant, product, qty) => set((s) => {
    const lines = s.merchant?.id === merchant.id ? { ...s.lines } : {};
    if (qty <= 0) delete lines[product.id]; else lines[product.id] = { product, qty: Math.round(qty * 100) / 100 };
    return { merchant: Object.keys(lines).length ? merchant : null, lines };
  }),
  clear: () => set({ merchant: null, lines: {} }),
}));
const cartTotal = (lines) => Object.values(lines).reduce((a, l) => a + num(l.product.price) * l.qty, 0);

function myPoint() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null), { timeout: 6000, maximumAge: 300000 });
  });
}

function Thumb({ url, icon = 'parcel', size = 52 }) {
  if (url) return <img src={url} alt="" style={{ width: size, height: size, borderRadius: size * 0.24, objectFit: 'cover', flex: 'none', background: 'var(--fill)' }} />;
  return <span style={{ width: size, height: size, borderRadius: size * 0.24, background: 'var(--fill)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}><I n={icon} size={size * 0.45} /></span>;
}

function CartBar() {
  const navigate = useNavigate();
  const { merchant, lines } = useCart();
  if (!merchant) return null;
  return (
    <div className="bottom-bar">
      <button className="btn block" onClick={() => navigate('/market/cart')}>
        <I n="parcel" size={18} /> Savat · {Object.keys(lines).length} ta · {formatPrice(cartTotal(lines))}
      </button>
    </div>
  );
}

export function MarketHome() {
  const navigate = useNavigate();
  const [cats, setCats] = useState([]);
  const [cat, setCat] = useState(null);
  const [q, setQ] = useState('');
  const [shops, setShops] = useState(null);
  const [found, setFound] = useState([]);
  const [here, setHere] = useState(undefined);
  const [orders, setOrders] = useState([]);

  useEffect(() => {
    api.get('/market/categories').then(({ data }) => setCats(data)).catch(() => {});
    api.get('/market/orders/my', { params: { active: true } }).then(({ data }) => setOrders(data)).catch(() => {});
    myPoint().then(setHere);
  }, []);
  useEffect(() => {
    if (here === undefined) return;
    api.get('/market/merchants', { params: { category_id: cat || undefined, lat: here?.lat, lng: here?.lng } })
      .then(({ data }) => setShops(data)).catch(() => setShops([]));
  }, [cat, here]);
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return undefined; }
    const t = setTimeout(() => api.get('/market/search', { params: { q: q.trim() } }).then(({ data }) => setFound(data)).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <Page title="Market" sub="Yaqin do'konlardan bron qiling"
      right={<button className="btn ghost sm" onClick={() => navigate('/market/orders')}><I n="orders" size={16} /> Bronlarim</button>}>
      <div className="card" style={{ padding: 8 }}>
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Mahsulot qidirish: non, sement, telefon…" />
      </div>
      {orders.map((o) => (
        <div key={o.id} className="card clickable row accent-left" onClick={() => navigate(`/market/orders/${o.id}`)}>
          <Thumb url={o.logo_url} icon="parcel" size={40} />
          <div className="grow"><div className="bold">{o.status_name}</div><div className="faint ellipsis">{o.merchant_name} · {formatPrice(o.total)}</div></div>
          <I n="next" size={18} className="chev" />
        </div>
      ))}
      {q.trim().length >= 2 ? (
        <>
          <div className="section-title">Mahsulotlar</div>
          {!found.length && <Empty icon="search" title="Hech narsa topilmadi" />}
          {found.map((p) => (
            <div key={p.id} className="card clickable row" onClick={() => navigate(`/market/shop/${p.merchant_id}`)}>
              <Thumb url={p.image_url} />
              <div className="grow"><div className="bold ellipsis">{p.name}</div><div className="faint ellipsis">{p.merchant_name}{p.open_now ? '' : ' · yopiq'}</div></div>
              <b>{formatPrice(p.price)}</b>
            </div>
          ))}
        </>
      ) : (
        <>
          <div className="chips" style={{ marginBottom: 8 }}>
            <button className={`chip${!cat ? ' active' : ''}`} onClick={() => setCat(null)}>Hammasi</button>
            {cats.filter((c) => c.shops > 0).map((c) => (
              <button key={c.id} className={`chip${cat === c.id ? ' active' : ''}`} onClick={() => setCat(cat === c.id ? null : c.id)}>{c.name}</button>
            ))}
          </div>
          {shops === null && <Spinner />}
          {shops?.length === 0 && <Empty icon="parcel" title="Yaqin atrofda do'kon yo'q" text="Do'konlar ulanishi bilan shu yerda paydo bo'ladi" />}
          {shops?.map((m) => (
            <div key={m.id} className="card clickable row" style={{ opacity: m.open_now ? 1 : 0.6 }} onClick={() => navigate(`/market/shop/${m.id}`)}>
              <Thumb url={m.logo_url} size={60} />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="bold ellipsis">{m.name}</div>
                <div className="faint ellipsis">{m.category || "Do'kon"}{m.distance_km != null ? ` · ${m.distance_km} km` : ''}{m.rating_count ? ` · ★ ${num(m.rating).toFixed(1)}` : ''}</div>
                <div className="row" style={{ gap: 6, marginTop: 4 }}>
                  <span className={`badge ${m.open_now ? 'green' : 'gray'}`}>{m.open_now ? 'Ochiq' : `Yopiq · ${String(m.work_from).slice(0, 5)}`}</span>
                  {(m.platform_delivery || m.own_delivery) && <span className="badge blue">Yetkazadi</span>}
                </div>
              </div>
              <I n="next" size={18} className="chev" />
            </div>
          ))}
        </>
      )}
      <CartBar />
    </Page>
  );
}

export function MarketShop() {
  const { shopId } = useParams();
  const { toast } = useAppStore();
  const cart = useCart();
  const [m, setM] = useState(null);
  const [section, setSection] = useState(null);
  useEffect(() => { api.get(`/market/merchants/${shopId}`).then(({ data }) => setM(data)).catch((e) => toast('Xatolik', apiError(e), 'error')); }, [shopId]);
  const groups = useMemo(() => {
    const map = new Map();
    (m?.products || []).filter((p) => !section || p.section === section)
      .forEach((p) => { const k = p.section || 'Boshqa'; map.set(k, [...(map.get(k) || []), p]); });
    return [...map.entries()];
  }, [m, section]);
  if (!m) return <Page title="Do'kon"><Spinner /></Page>;
  const inCart = cart.merchant?.id === m.id;
  const change = (p, qty) => {
    if (cart.merchant && cart.merchant.id !== m.id && qty > 0
      && !window.confirm(`Savatda «${cart.merchant.name}» mahsulotlari bor. Tozalab, yangi savat boshlansinmi?`)) return;
    cart.set({ id: m.id, name: m.name }, p, qty);
  };
  return (
    <Page title={m.name} sub={`${m.category || "Do'kon"} · ${m.open_now ? `ochiq, ${String(m.work_to).slice(0, 5)} gacha` : `yopiq, ${String(m.work_from).slice(0, 5)} da ochiladi`}`}>
      <div className="card">
        <div className="row" style={{ gap: 12 }}>
          <Thumb url={m.logo_url} size={64} />
          <div className="grow">
            {m.description && <div style={{ marginBottom: 6 }}>{m.description}</div>}
            <a className="faint" href={`https://yandex.uz/maps/?pt=${m.lng},${m.lat}&z=17&l=map`} target="_blank" rel="noreferrer"><I n="pin" size={13} /> {m.address}</a>
            <div className="faint" style={{ fontSize: 13, marginTop: 4 }}>
              {[m.pickup && "O'zi olib ketish", (m.platform_delivery || m.own_delivery) && 'Yetkazib berish'].filter(Boolean).join(' · ')}
              {num(m.min_order) > 0 ? ` · minimal ${formatPrice(m.min_order)}` : ''}
            </div>
          </div>
        </div>
      </div>
      {m.sections.length > 1 && (
        <div className="chips" style={{ marginBottom: 8 }}>
          <button className={`chip${!section ? ' active' : ''}`} onClick={() => setSection(null)}>Hammasi</button>
          {m.sections.map((s) => <button key={s} className={`chip${section === s ? ' active' : ''}`} onClick={() => setSection(s)}>{s}</button>)}
        </div>
      )}
      {!m.products.length && <Empty icon="parcel" title="Hali mahsulot qo'shilmagan" />}
      {groups.map(([sec, list]) => (
        <div key={sec}>
          {m.sections.length > 0 && <div className="section-title">{sec}</div>}
          {list.map((p) => {
            const qty = inCart ? cart.lines[p.id]?.qty || 0 : 0;
            const st = step(p.unit);
            return (
              <div key={p.id} className="card row" style={{ gap: 12, opacity: p.in_stock ? 1 : 0.5, outline: qty ? '2px solid var(--primary)' : 'none' }}>
                <Thumb url={p.image_url} size={64} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="bold">{p.name}</div>
                  {p.description && <div className="faint ellipsis" style={{ fontSize: 13 }}>{p.description}</div>}
                  <div><b>{formatPrice(p.price)}</b> <span className="faint">/ {p.unit}</span>
                    {num(p.old_price) > num(p.price) && <span className="faint" style={{ textDecoration: 'line-through', marginLeft: 6 }}>{formatPrice(p.old_price)}</span>}</div>
                </div>
                {!p.in_stock ? <span className="badge gray">Yo'q</span> : qty ? (
                  <div className="row" style={{ gap: 4, background: 'var(--primary-soft)', borderRadius: 20, padding: 2 }}>
                    <button className="btn ghost sm" onClick={() => change(p, qty - st)}>−</button>
                    <b style={{ minWidth: 22, textAlign: 'center' }}>{qty}</b>
                    <button className="btn ghost sm" onClick={() => change(p, qty + st)}>+</button>
                  </div>
                ) : (
                  <button className="btn sm" disabled={!m.open_now} onClick={() => change(p, 1)}><I n="plus" size={16} /></button>
                )}
              </div>
            );
          })}
        </div>
      ))}
      <CartBar />
    </Page>
  );
}

export function MarketCart() {
  const navigate = useNavigate();
  const { toast } = useAppStore();
  const { user } = useUserStore();
  const cart = useCart();
  const [m, setM] = useState(null);
  const [mode, setMode] = useState(null);
  const [place, setPlace] = useState(null);
  const [comment, setComment] = useState('');
  const [phone, setPhone] = useState(user?.phone || '');
  const [fee, setFee] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (cart.merchant) api.get(`/market/merchants/${cart.merchant.id}`).then(({ data }) => setM(data)).catch(() => {}); }, [cart.merchant?.id]);
  const options = m ? [m.pickup && ['pickup', "O'zim olib ketaman"], m.platform_delivery && ['platform', 'Kuryer yetkazsin'], m.own_delivery && ['own', "Do'kon yetkazsin"]].filter(Boolean) : [];
  const delivery = mode || options[0]?.[0] || 'pickup';
  const needsPlace = delivery !== 'pickup';
  useEffect(() => {
    if (!m || !needsPlace || !place) { setFee(null); return; }
    api.post('/market/quote', { merchant_id: m.id, delivery_type: delivery, lat: place.lat, lng: place.lng })
      .then(({ data }) => setFee(data)).catch(() => setFee(null));
  }, [m, delivery, place, needsPlace]);

  const lines = Object.values(cart.lines);
  if (!cart.merchant || !lines.length) {
    return <Page title="Savat"><Empty icon="parcel" title="Savat bo'sh" action={<button className="btn" onClick={() => navigate('/market')}>Market'ga o'tish</button>} /></Page>;
  }
  const items = cartTotal(cart.lines);
  const dfee = needsPlace ? fee?.delivery_fee || 0 : 0;
  const submit = async () => {
    if (needsPlace && !place) return toast('Yetkazish manzilini tanlang', '', 'error');
    setSaving(true);
    try {
      const { data } = await api.post('/market/orders', {
        merchant_id: cart.merchant.id, delivery_type: delivery,
        items: lines.map((l) => ({ product_id: l.product.id, qty: l.qty })),
        address: needsPlace ? place.address : null, lat: needsPlace ? place.lat : null, lng: needsPlace ? place.lng : null,
        phone: phone || null, comment: comment.trim() || null,
      });
      cart.clear();
      toast('Bron yuborildi', "Do'kon tasdiqlagach xabar olasiz");
      navigate(`/market/orders/${data.id}`, { replace: true });
    } catch (e) { toast('Xatolik', apiError(e), 'error'); } finally { setSaving(false); }
  };
  return (
    <Page title="Savat" sub={cart.merchant.name}>
      <div className="card">
        {lines.map((l) => {
          const st = step(l.product.unit);
          return (
            <div key={l.product.id} className="row" style={{ gap: 10, marginBottom: 10 }}>
              <Thumb url={l.product.image_url} size={44} />
              <div className="grow"><div className="bold">{l.product.name}</div><div className="faint">{formatPrice(num(l.product.price) * l.qty)}</div></div>
              <button className="btn ghost sm" onClick={() => cart.set(cart.merchant, l.product, l.qty - st)}>−</button>
              <b>{l.qty}</b>
              <button className="btn ghost sm" onClick={() => cart.set(cart.merchant, l.product, l.qty + st)}>+</button>
            </div>
          );
        })}
      </div>
      <div className="card">
        {options.length > 1 && (
          <Field label="Qanday olasiz?">
            <div className="tabs">{options.map(([v, l]) => <button key={v} className={`tab${delivery === v ? ' active' : ''}`} onClick={() => setMode(v)}>{l}</button>)}</div>
          </Field>
        )}
        {needsPlace ? <LocationPicker label="Yetkazish manzili" value={place} onChange={setPlace} dot="red" />
          : m && <div className="faint">Olib ketish manzili: <b>{m.address}</b></div>}
        <Field label="Izoh"><textarea className="textarea" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Ixtiyoriy" /></Field>
        <Field label="Telefon"><input className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
      </div>
      <div className="card">
        <div className="between"><span className="muted">Mahsulotlar</span><b>{formatPrice(items)}</b></div>
        {needsPlace && <div className="between mt8"><span className="muted">Yetkazish{fee?.distance_km ? ` · ${fee.distance_km} km` : ''}</span><b>{place ? formatPrice(dfee) : '—'}</b></div>}
        <div className="between mt8"><b>Jami</b><span className="price">{formatPrice(items + dfee)}</span></div>
        <div className="hint">To'lov mahsulotni olganda — naqd yoki karta orqali.</div>
      </div>
      <div className="bottom-bar">
        <button className="btn block" disabled={saving || (m && !m.open_now)} onClick={submit}>{saving ? 'Yuborilmoqda…' : m && !m.open_now ? "Do'kon yopiq" : 'Bron qilish'}</button>
      </div>
    </Page>
  );
}

export function MarketOrders() {
  const navigate = useNavigate();
  const [rows, setRows] = useState(null);
  useEffect(() => { api.get('/market/orders/my').then(({ data }) => setRows(data)).catch(() => setRows([])); }, []);
  return (
    <Page title="Market bronlarim">
      {rows === null && <Spinner />}
      {rows?.length === 0 && <Empty icon="parcel" title="Hali bron yo'q" action={<button className="btn" onClick={() => navigate('/market')}>Market'ga o'tish</button>} />}
      {rows?.map((o) => (
        <div key={o.id} className="card clickable row" onClick={() => navigate(`/market/orders/${o.id}`)}>
          <Thumb url={o.logo_url} size={44} />
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="bold ellipsis">{o.merchant_name}</div>
            <div className="faint">#{o.id} · {formatDateTime(o.created_at)}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <b>{formatPrice(o.total)}</b><br />
            <span className={`badge ${TONE[o.status]}`}>{o.status === 'completed' && !o.rated ? 'Baholang' : o.status_name}</span>
          </div>
        </div>
      ))}
    </Page>
  );
}

export function MarketOrder() {
  const { orderId } = useParams();
  const { toast } = useAppStore();
  const [o, setO] = useState(null);
  const [busy, setBusy] = useState(false);
  const [stars, setStars] = useState({ merchant: 0, courier: 0 });
  const load = () => api.get(`/market/orders/${orderId}`).then(({ data }) => setO(data)).catch((e) => toast('Xatolik', apiError(e), 'error'));
  useEffect(() => {
    load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 15000);
    return () => clearInterval(t);
  }, [orderId]);
  const act = async (path, body = {}) => {
    setBusy(true);
    try { const { data } = await api.post(`/market/orders/${orderId}/${path}`, body); setO(data); } catch (e) { toast('Xatolik', apiError(e), 'error'); } finally { setBusy(false); }
  };
  const rate = async () => {
    setBusy(true);
    try {
      await api.post(`/market/orders/${orderId}/rate`, { merchant_stars: stars.merchant || null, courier_stars: stars.courier || null });
      toast('Rahmat!', 'Bahoyingiz qabul qilindi');
      load();
    } catch (e) { toast('Xatolik', apiError(e), 'error'); } finally { setBusy(false); }
  };
  if (!o) return <Page title={`Bron #${orderId}`}><Spinner /></Page>;
  const showCode = ['confirmed', 'ready', 'delivering'].includes(o.status);
  return (
    <Page title={`Bron #${o.id}`} sub={`${o.merchant.name} · ${o.delivery_name}`}>
      <div className="card"><span className={`badge ${TONE[o.status]}`}>{o.status_name}</span>
        {o.cancel_reason && <div className="faint mt8">{o.cancel_reason}</div>}</div>
      {o.status === 'changed' && (
        <div className="card" style={{ background: 'var(--orange-soft, #fff4e0)' }}>
          <div className="bold">Do'kon bronni o'zgartirdi</div>
          {o.merchant_note && <div>{o.merchant_note}</div>}
          <div className="mt8">Yangi summa: <b>{formatPrice(o.total)}</b></div>
          <button className="btn block mt12" disabled={busy} onClick={() => act('accept')}>Roziman</button>
        </div>
      )}
      {showCode && o.code && (
        <div className="card" style={{ textAlign: 'center', background: '#101114', color: '#fff' }}>
          <div style={{ opacity: 0.7 }}>{o.delivery_type === 'pickup' ? "Do'konda sotuvchiga ayting" : 'Kuryer kelganda ayting'}</div>
          <div style={{ fontSize: 42, fontWeight: 800, letterSpacing: 10 }}>{o.code}</div>
        </div>
      )}
      {o.courier && ACTIVE.includes(o.status) && (
        <div className="card row">
          <div className="grow"><div className="bold">{o.courier.first_name} · kuryer</div><div className="faint">{[o.courier.vehicle, o.courier.plate].filter(Boolean).join(' · ')}</div></div>
          {o.courier.phone && <a className="btn ghost sm" href={`tel:${o.courier.phone}`}><I n="phone" size={16} /></a>}
        </div>
      )}
      <div className="card">
        {o.items.map((it) => (
          <div key={it.id} className="between" style={{ marginBottom: 8 }}>
            <span>{it.name} × {num(it.qty)} {it.unit}{(num(it.qty) !== num(it.asked_qty) || num(it.price) !== num(it.asked_price)) && <span className="faint"> (so'ragansiz: {num(it.asked_qty)})</span>}</span>
            <b>{formatPrice(num(it.qty) * num(it.price))}</b>
          </div>
        ))}
        {num(o.delivery_fee) > 0 && <div className="between"><span className="muted">Yetkazish</span><b>{formatPrice(o.delivery_fee)}</b></div>}
        <div className="between mt8"><b>Jami</b><span className="price">{formatPrice(o.total)}</span></div>
        {o.address && <div className="faint mt8"><I n="pin" size={13} /> {o.address}</div>}
      </div>
      <div className="card row">
        <div className="grow"><div className="bold">{o.merchant.name}</div><div className="faint">{o.merchant.address}</div></div>
        {o.merchant.phone && <a className="btn ghost sm" href={`tel:${o.merchant.phone}`}><I n="phone" size={16} /></a>}
      </div>
      {o.status === 'completed' && !o.rating && (
        <div className="card">
          <div className="bold mb12">Do'konni baholang</div>
          <Stars value={stars.merchant} onChange={(v) => setStars({ ...stars, merchant: v })} />
          {o.courier && o.delivery_type === 'platform' && <><div className="bold mt12 mb12">Kuryerni baholang</div><Stars value={stars.courier} onChange={(v) => setStars({ ...stars, courier: v })} /></>}
          <button className="btn block mt12" disabled={busy || (!stars.merchant && !stars.courier)} onClick={rate}>Yuborish</button>
        </div>
      )}
      {['pending', 'changed', 'confirmed'].includes(o.status) && (
        <button className="btn ghost block" disabled={busy} onClick={() => window.confirm('Bron bekor qilinsinmi?') && act('cancel', { reason: 'Mijoz bekor qildi' })}>Bronni bekor qilish</button>
      )}
    </Page>
  );
}
