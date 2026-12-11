import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import YandexMap from '../../components/Map/YandexMap';
import { create } from 'zustand';
import api from '../../services/api';
import LocationPicker from '../../components/LocationPicker';
import { Empty, Field, Page, Spinner, Stars } from '../../components/ui';
import { I } from '../../components/icons';
import { useAppStore } from '../../store/appStore';
import { useUserStore } from '../../store/userStore';
import { apiError, formatDateTime, formatPrice } from '../../utils/formatters';
import { ask } from '../../utils/dialog';

/**
 * Chortoq Market va Dorixonalar (Mini App): do'konlar, mahsulotlar, savat (bitta do'kondan) → bron, kuzatish va baholash.
 * Ilova (client-mobile) bilan bir xil API: /api/market/*. Bo'lim yo'ldan olinadi: /market yoki /pharmacy.
 */

const SECTIONS = {
  market: {
    base: '/market', title: 'Market', sub: "Yaqin do'konlardan bron qiling", shops: "Do'konlar", shop: "Do'kon", icon: 'shop',
    item: 'parcel', search: 'Mahsulot qidirish: non, sement, telefon…', mapTitle: "Do'konlar xaritasi", empty: "Yaqin atrofda do'kon yo'q",
    emptyText: "Do'konlar ulanishi bilan shu yerda paydo bo'ladi", pickHint: "Do'kondan mahsulot tanlang",
  },
  pharmacy: {
    base: '/pharmacy', title: 'Dorixonalar', sub: 'Yaqin dorixonalardan dori bron qiling', shops: 'Dorixonalar', shop: 'Dorixona', icon: 'pill',
    item: 'pill', search: 'Dori qidirish: paratsetamol, vitamin…', mapTitle: 'Dorixonalar xaritasi', empty: "Yaqin atrofda dorixona yo'q",
    emptyText: "Dorixonalar ulanishi bilan shu yerda paydo bo'ladi", pickHint: 'Dorixonadan dori tanlang',
  },
};
const sectionOf = (pathname) => (pathname.startsWith('/pharmacy') ? 'pharmacy' : 'market');
function useSection() { return sectionOf(useLocation().pathname); }
const ofSection = (rows, section) => (rows || []).filter((o) => (o.section || 'market') === section);
const cartIn = (merchant, section) => !!merchant && (merchant.section || 'market') === section;

const ACTIVE = ['pending', 'changed', 'confirmed', 'ready', 'delivering'];
const TONE = { pending: 'orange', changed: 'orange', confirmed: 'blue', ready: 'blue', delivering: 'blue', completed: 'green', cancelled: 'red' };
const num = (v) => Number(v || 0);
const step = (unit) => (['kg', 'litr', 'metr', 'm²'].includes(unit) ? 0.5 : 1);

const CART_KEY = 'chortoq.market.cart';
const savedCart = (() => { try { return JSON.parse(localStorage.getItem(CART_KEY)) || null; } catch { return null; } })();
const useCart = create((set) => ({
  merchant: savedCart?.merchant || null,
  lines: savedCart?.lines || {},
  set: (merchant, product, qty) => set((s) => {
    const lines = s.merchant?.id === merchant.id ? { ...s.lines } : {};
    if (qty <= 0) delete lines[product.id]; else lines[product.id] = { product, qty: Math.round(qty * 100) / 100 };
    return { merchant: Object.keys(lines).length ? merchant : null, lines };
  }),
  clear: () => set({ merchant: null, lines: {} }),
}));
useCart.subscribe((st) => {
  try {
    if (st.merchant) localStorage.setItem(CART_KEY, JSON.stringify({ merchant: st.merchant, lines: st.lines }));
    else localStorage.removeItem(CART_KEY);
  } catch { /* xotira to'la — savat faqat shu seansda */ }
});
const maxQty = (p) => (p.stock_qty == null ? Infinity : Number(p.stock_qty));
const DAY = ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'];
const hm = (v) => String(v || '').slice(0, 5);
export function scheduleText(m) {
  if (m.always_open) return 'Kecha-kunduz, har kuni';
  const days = m.work_days || [1, 2, 3, 4, 5, 6, 7];
  const seq = days.every((d, i) => i === 0 || d === days[i - 1] + 1);
  const dt = days.length === 7 ? 'Har kuni' : seq && days.length > 2 ? `${DAY[days[0] - 1]}–${DAY[days[days.length - 1] - 1]}` : days.map((d) => DAY[d - 1]).join(', ');
  return `${dt} · ${hm(m.work_from)}–${hm(m.work_to)}${m.break_from ? ` · tanaffus ${hm(m.break_from)}–${hm(m.break_to)}` : ''}`;
}
function worksToday(m) {
  const d = new Date(Date.now() + 5 * 3600000).getUTCDay();
  return (m.work_days || [1, 2, 3, 4, 5, 6, 7]).includes(d === 0 ? 7 : d);
}
// Hozir tushlik tanaffusimi (Toshkent vaqti)
const onBreak = (m) => {
  const now = new Date(Date.now() + 5 * 3600000).toISOString().slice(11, 16);
  return !!m.break_from && now >= hm(m.break_from) && now < hm(m.break_to);
};
export const openText = (m) => (m.open_now ? (m.always_open ? 'Ochiq · 24/7' : `Ochiq · ${hm(m.work_to)} gacha`)
  : !worksToday(m) ? 'Bugun dam olish' : onBreak(m) ? `Tanaffus · ${hm(m.break_to)} gacha` : `Yopiq · ${hm(m.work_from)} da ochiladi`);
const pct = (p) => Math.round((1 - num(p.price) / num(p.old_price)) * 100);
const cartTotal = (lines) => Object.values(lines).reduce((a, l) => a + num(l.product.price) * l.qty, 0);

export function myPoint() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null), { timeout: 6000, maximumAge: 300000 });
  });
}

export function Thumb({ url, icon = 'parcel', size = 52 }) {
  if (url) return <img src={url} alt="" style={{ width: size, height: size, borderRadius: size * 0.24, objectFit: 'cover', flex: 'none', background: 'var(--fill)' }} />;
  return <span style={{ width: size, height: size, borderRadius: size * 0.24, background: 'var(--fill)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}><I n={icon} size={size * 0.45} /></span>;
}

export function Cover({ url, icon = 'shop', height = 140, radius = 0 }) {
  if (url) return <img src={url} alt="" style={{ width: '100%', height, objectFit: 'cover', display: 'block', borderRadius: radius, background: 'var(--fill)' }} />;
  return <div style={{ width: '100%', height, borderRadius: radius, background: 'var(--primary-soft)', color: 'var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><I n={icon} size={Math.min(48, height * 0.4)} /></div>;
}

/** Market'ning o'z pastki menyusi: Do'konlar · Xarita · Savat · Bronlar */
function MarketNav() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const section = sectionOf(pathname);
  const S = SECTIONS[section];
  const { merchant, lines } = useCart();
  const [active, setActive] = useState(0);
  useEffect(() => {
    api.get('/market/orders/my', { params: { active: true } }).then(({ data }) => setActive(ofSection(data, section).length)).catch(() => {});
  }, [pathname, section]);
  const items = [
    { path: S.base, icon: S.icon, label: S.shops },
    { path: `${S.base}/map`, icon: 'map', label: 'Xarita' },
    { path: `${S.base}/cart`, icon: 'cart', label: 'Savat', badge: cartIn(merchant, section) ? Object.keys(lines).length : 0 },
    { path: `${S.base}/orders`, icon: 'orders', label: 'Bronlar', badge: active },
  ];
  return (
    <div className="nav-bar">
      {items.map((n) => {
        const on = pathname === n.path;
        return (
          <button key={n.path} className={`nav-item${on ? ' active' : ''}`} onClick={() => !on && navigate(n.path, { replace: true })}>
            <span className="ic"><I n={n.icon} size={21} stroke={on ? 2.2 : 1.8} /></span>
            {n.label}
            {n.badge > 0 && <span className="dot" style={{ top: -2, right: '22%' }}>{n.badge}</span>}
          </button>
        );
      })}
    </div>
  );
}

function CartBar({ section }) {
  const navigate = useNavigate();
  const { merchant, lines } = useCart();
  if (!merchant) return null;
  return (
    <div className="bottom-bar">
      <button className="btn block" onClick={() => navigate(`${SECTIONS[section].base}/cart`)}>
        <I n="parcel" size={18} /> Savat · {Object.keys(lines).length} ta · {formatPrice(cartTotal(lines))}
      </button>
    </div>
  );
}

export function MarketHome() {
  const navigate = useNavigate();
  const section = useSection();
  const S = SECTIONS[section];
  const [cats, setCats] = useState([]);
  const [cat, setCat] = useState(null);
  const [q, setQ] = useState('');
  const [shops, setShops] = useState(null);
  const [found, setFound] = useState([]);
  const [here, setHere] = useState(undefined);
  const [orders, setOrders] = useState([]);
  const [filter, setFilter] = useState(null);
  const [banners, setBanners] = useState([]);
  const [deals, setDeals] = useState([]);
  const FILTERS = [['open', 'Hozir ochiq'], ...(section === 'pharmacy' ? [['always', 'Navbatchi 24/7']] : []), ['fav', '♥ Sevimlilar']];

  useEffect(() => {
    setCat(null); setFilter(null);
    api.get('/market/banners', { params: { section } }).then(({ data }) => setBanners(data)).catch(() => setBanners([]));
    api.get('/market/categories', { params: { section } }).then(({ data }) => setCats(data)).catch(() => {});
    api.get('/market/orders/my', { params: { active: true } }).then(({ data }) => setOrders(ofSection(data, section))).catch(() => {});
    myPoint().then(setHere);
  }, [section]);
  useEffect(() => {
    if (here === undefined) return;
    api.get('/market/merchants', { params: {
      section, category_id: cat || undefined, lat: here?.lat, lng: here?.lng,
      open_now: filter === 'open' || undefined, always_open: filter === 'always' || undefined, favorites: filter === 'fav' || undefined,
    } }).then(({ data }) => setShops(data)).catch(() => setShops([]));
  }, [cat, here, section, filter]);
  useEffect(() => {
    if (here === undefined) return;
    api.get('/market/deals', { params: { section, lat: here?.lat, lng: here?.lng } }).then(({ data }) => setDeals(data)).catch(() => setDeals([]));
  }, [here, section]);
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return undefined; }
    const t = setTimeout(() => api.get('/market/search', { params: { q: q.trim(), section, lat: here?.lat, lng: here?.lng } })
      .then(({ data }) => setFound(data)).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [q, section, here]);

  return (
    <Page title={S.title} sub={S.sub}>
      <div className="card" style={{ padding: 8 }}>
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={S.search} />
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
              <Thumb url={p.image_url} icon={S.item} />
              <div className="grow"><div className="bold ellipsis">{p.name}</div>
                <div className="faint ellipsis">{p.merchant_name}{p.distance_km != null ? ` · ${p.distance_km} km` : ''}{p.open_now ? '' : ' · yopiq'}</div>
                {p.rx_required && <div style={{ fontSize: 12, color: 'var(--red)' }}>Retsept bilan</div>}</div>
              <div style={{ textAlign: 'right' }}><b>{formatPrice(p.price)}</b>
                {p.cheapest && found.length > 1 && <div><span className="badge green">Eng arzon</span></div>}</div>
            </div>
          ))}
        </>
      ) : (
        <>
          {banners.length > 0 && (
            <div style={{ display: 'flex', gap: 10, overflowX: 'auto', margin: '0 -16px 10px', padding: '0 16px' }}>
              {banners.map((b) => (
                <div key={b.id} onClick={() => b.merchant_id && navigate(`/market/shop/${b.merchant_id}`)}
                  style={{ flex: 'none', width: 270, height: 120, borderRadius: 18, overflow: 'hidden', position: 'relative', cursor: b.merchant_id ? 'pointer' : 'default',
                    background: b.image_url ? `#101114 center/cover url(${b.image_url})` : 'linear-gradient(135deg, var(--primary), #101114)' }}>
                  <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 12, background: 'rgba(0,0,0,.35)', color: '#fff' }}>
                    <div style={{ fontWeight: 800, fontSize: 17 }}>{b.title}</div>
                    {b.subtitle && <div style={{ fontSize: 13, opacity: 0.9 }}>{b.subtitle}</div>}
                  </div>
                </div>
              ))}
            </div>
          )}
          {deals.length > 0 && !cat && !filter && (
            <>
              <div className="section-title">Chegirmalar</div>
              <div style={{ display: 'flex', gap: 10, overflowX: 'auto', margin: '0 -16px 10px', padding: '0 16px' }}>
                {deals.map((p) => (
                  <div key={p.id} className="card clickable" onClick={() => navigate(`/market/shop/${p.merchant_id}`)}
                    style={{ flex: 'none', width: 140, padding: 0, margin: 0, overflow: 'hidden', position: 'relative' }}>
                    <Cover url={p.image_url} icon={S.item} height={96} />
                    <span className="badge" style={{ position: 'absolute', top: 8, left: 8, background: 'var(--primary)', color: '#fff' }}>−{pct(p)}%</span>
                    <div style={{ padding: 8 }}>
                      <b>{formatPrice(p.price)}</b> <span className="faint" style={{ textDecoration: 'line-through', fontSize: 12 }}>{formatPrice(p.old_price)}</span>
                      <div className="ellipsis" style={{ fontSize: 13, fontWeight: 600 }}>{p.name}</div>
                      <div className="faint ellipsis" style={{ fontSize: 12 }}>{p.merchant_name}</div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
          <div className="chips" style={{ marginBottom: 6 }}>
            {FILTERS.map(([v, l]) => <button key={v} className={`chip${filter === v ? ' active' : ''}`} onClick={() => setFilter(filter === v ? null : v)}>{l}</button>)}
          </div>
          <div className="chips" style={{ marginBottom: 8 }}>
            <button className={`chip${!cat ? ' active' : ''}`} onClick={() => setCat(null)}>Hammasi</button>
            {cats.filter((c) => c.shops > 0).map((c) => (
              <button key={c.id} className={`chip${cat === c.id ? ' active' : ''}`} onClick={() => setCat(cat === c.id ? null : c.id)}>{c.name}</button>
            ))}
          </div>
          {shops === null && <Spinner />}
          {shops?.length === 0 && (filter === 'fav' ? <Empty icon="heart" title="Sevimlilar yo'q" text={`${S.shop} sahifasida ♡ ni bosing`} />
            : filter ? <Empty icon="clock" title="Hozir mos joy topilmadi" text="Filtrni olib tashlab ko'ring" />
              : <Empty icon={S.icon} title={S.empty} text={S.emptyText} />)}
          {shops?.map((m) => (
            <div key={m.id} className="card clickable" style={{ padding: 0, overflow: 'hidden', opacity: m.open_now ? 1 : 0.65 }} onClick={() => navigate(`/market/shop/${m.id}`)}>
              <Cover url={m.cover_url || m.logo_url} icon={S.icon} height={130} />
              <div className="row" style={{ gap: 12, padding: '0 12px 12px', alignItems: 'flex-start' }}>
                <div style={{ marginTop: -24, border: '3px solid var(--card)', borderRadius: 16, background: 'var(--card)', flex: 'none' }}><Thumb url={m.logo_url} icon={S.icon} size={50} /></div>
                <div className="grow" style={{ minWidth: 0, paddingTop: 8 }}>
                  <div className="bold ellipsis" style={{ fontSize: 17 }}>{m.is_fav ? <span style={{ color: 'var(--primary)' }}>♥ </span> : null}{m.name}</div>
                  <div className="faint ellipsis">{m.category || S.shop}{m.distance_km != null ? ` · ${m.distance_km} km` : ''}{m.rating_count ? ` · ★ ${num(m.rating).toFixed(1)}` : ''}</div>
                  <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                    <span className={`badge ${m.open_now ? 'green' : 'gray'}`}>{openText(m)}</span>
                    {(m.platform_delivery || m.own_delivery) && <span className="badge blue">Yetkazadi</span>}
                    {m.pickup && <span className="badge gray">Olib ketish</span>}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </>
      )}
      <MarketNav />
    </Page>
  );
}

export function MarketShop() {
  const { shopId } = useParams();
  const { toast } = useAppStore();
  const cart = useCart();
  const [m, setM] = useState(null);
  const [section, setSection] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [detail, setDetail] = useState(null);
  useEffect(() => {
    myPoint().then((here) => api.get(`/market/merchants/${shopId}`, { params: { lat: here?.lat, lng: here?.lng } }))
      .then(({ data }) => setM(data)).catch((e) => toast('Xatolik', apiError(e), 'error'));
    api.get(`/market/merchants/${shopId}/reviews`).then(({ data }) => setReviews(data)).catch(() => {});
  }, [shopId]);
  const toggleFav = async () => {
    const on = !m.is_fav;
    setM({ ...m, is_fav: on });
    try { if (on) await api.post(`/market/merchants/${m.id}/favorite`); else await api.delete(`/market/merchants/${m.id}/favorite`); }
    catch (e) { setM({ ...m, is_fav: !on }); toast('Xatolik', apiError(e), 'error'); }
  };
  const groups = useMemo(() => {
    const map = new Map();
    (m?.products || []).filter((p) => !section || p.section === section)
      .forEach((p) => { const k = p.section || 'Boshqa'; map.set(k, [...(map.get(k) || []), p]); });
    return [...map.entries()];
  }, [m, section]);
  if (!m) return <Page title=""><Spinner /></Page>;
  const S = SECTIONS[m.section || 'market'];
  const inCart = cart.merchant?.id === m.id;
  const change = async (p, want) => {
    const qty = Math.min(want, maxQty(p));
    if (want > maxQty(p)) toast('Qoldiq yetarli emas', `Faqat ${maxQty(p)} ${p.unit} qolgan`, 'error');
    if (cart.merchant && cart.merchant.id !== m.id && qty > 0
      && !(await ask(`Savatda «${cart.merchant.name}» mahsulotlari bor. Tozalab, yangi savat boshlansinmi?`))) return;
    cart.set({ id: m.id, name: m.name, section: m.section || 'market' }, p, qty);
  };
  return (
    <Page title={m.name} sub={`${m.category || S.shop}${m.distance_km != null ? ` · ${m.distance_km} km` : ''} · ${openText(m)}`}>
      <div className="card" style={{ padding: 0, overflow: 'hidden', position: 'relative' }}>
        <Cover url={m.cover_url || m.logo_url} icon={S.icon} height={170} />
        <button onClick={toggleFav} aria-label="Sevimli" style={{ position: 'absolute', top: 10, right: 10, width: 42, height: 42, borderRadius: 21, border: 'none',
          background: 'var(--card)', color: m.is_fav ? 'var(--primary)' : 'var(--text)', fontSize: 22, cursor: 'pointer', boxShadow: '0 2px 8px rgba(0,0,0,.15)' }}>{m.is_fav ? '♥' : '♡'}</button>
        <div className="row" style={{ gap: 12, padding: '0 14px 14px', alignItems: 'flex-start' }}>
          <div style={{ marginTop: -28, border: '3px solid var(--card)', borderRadius: 18, background: 'var(--card)', flex: 'none' }}><Thumb url={m.logo_url} icon={S.icon} size={64} /></div>
          <div className="grow" style={{ paddingTop: 8 }}>
            {m.description && <div style={{ marginBottom: 6 }}>{m.description}</div>}
            <div className="faint" style={{ fontSize: 13, marginBottom: 4 }}><I n="clock" size={13} /> {scheduleText(m)}{m.rating_count ? ` · ★ ${num(m.rating).toFixed(1)} (${m.rating_count})` : ''}</div>
            <a className="faint" href={`https://yandex.uz/maps/?pt=${m.lng},${m.lat}&z=17&l=map`} target="_blank" rel="noreferrer"><I n="pin" size={13} /> {m.address}</a>
            {m.section === 'pharmacy' && m.license_no && <div className="faint" style={{ fontSize: 12, marginTop: 4 }}>Litsenziya: {m.license_no}</div>}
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
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          {list.map((p) => {
            const qty = inCart ? cart.lines[p.id]?.qty || 0 : 0;
            const st = step(p.unit);
            const sale = num(p.old_price) > num(p.price);
            return (
              <div key={p.id} className="card" style={{ padding: 0, margin: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', opacity: p.in_stock ? 1 : 0.5, outline: qty ? '2px solid var(--primary)' : 'none' }}>
                <div style={{ position: 'relative', cursor: 'pointer' }} onClick={() => setDetail(p)}>
                  <Cover url={p.image_url} icon={S.item} height={130} />
                  {sale && <span className="badge" style={{ position: 'absolute', top: 8, left: 8, background: 'var(--primary)', color: '#fff' }}>−{pct(p)}%</span>}
                  {p.rx_required && <span className="badge" style={{ position: 'absolute', bottom: 8, left: 8, background: '#101114', color: '#fff' }}>Rx · retsept</span>}
                  {p.images?.length > 0 && <span className="badge" style={{ position: 'absolute', top: 8, right: 8, background: 'rgba(0,0,0,.55)', color: '#fff' }}><I n="image" size={11} /> {p.images.length + 1}</span>}
                </div>
                <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 3, flex: 1 }}>
                  <div><b style={{ fontSize: 16 }}>{formatPrice(p.price)}</b>
                    {sale && <span className="faint" style={{ textDecoration: 'line-through', marginLeft: 5, fontSize: 12 }}>{formatPrice(p.old_price)}</span>}</div>
                  <div style={{ fontWeight: 600, fontSize: 14, lineHeight: 1.25 }}>{p.name}</div>
                  {Number.isFinite(maxQty(p)) && maxQty(p) > 0 && maxQty(p) <= 5
                    ? <div style={{ fontSize: 12, color: 'var(--orange, #c77700)' }}>{maxQty(p)} {p.unit} qoldi</div>
                    : <div className="faint ellipsis" style={{ fontSize: 12 }}>{p.description || `1 ${p.unit}`}</div>}
                  <div style={{ flex: 1 }} />
                  {!p.in_stock ? <span className="badge gray">Hozir yo'q</span> : qty ? (
                    <div className="between" style={{ background: 'var(--primary-soft)', borderRadius: 18, padding: 2, marginTop: 6 }}>
                      <button className="btn ghost sm" onClick={() => change(p, qty - st)}>−</button>
                      <b>{qty}{p.unit === 'dona' ? '' : ` ${p.unit}`}</b>
                      <button className="btn ghost sm" onClick={() => change(p, qty + st)}>+</button>
                    </div>
                  ) : (
                    <button className="btn sm block" style={{ marginTop: 6 }} disabled={!m.open_now} onClick={() => change(p, 1)}><I n="plus" size={15} /> Savatga</button>
                  )}
                </div>
              </div>
            );
          })}
          </div>
        </div>
      ))}
      {reviews.length > 0 && (
        <>
          <div className="section-title">Mijozlar sharhlari</div>
          {reviews.slice(0, 5).map((r, i) => (
            <div key={i} className="card">
              <div className="between"><b>{r.first_name || 'Mijoz'}</b><span style={{ color: '#e8a400' }}>{'★'.repeat(r.stars)}{'☆'.repeat(5 - r.stars)}</span></div>
              {r.comment && <div className="mt8">{r.comment}</div>}
              <div className="faint" style={{ fontSize: 12, marginTop: 4 }}>{formatDateTime(r.created_at)}</div>
            </div>
          ))}
        </>
      )}
      {detail && <ProductSheet p={detail} S={S} open={m.open_now} qty={inCart ? cart.lines[detail.id]?.qty || 0 : 0}
        onChange={(q) => change(detail, q)} onClose={() => setDetail(null)} />}
      <CartBar section={m.section || 'market'} />
    </Page>
  );
}

/** Mahsulot tafsiloti: barcha rasmlar (gorizontal varaqlash), tavsif, retsept va qoldiq */
function ProductSheet({ p, S, open, qty, onChange, onClose }) {
  const st = step(p.unit);
  const pics = [p.image_url, ...(p.images || [])].filter(Boolean);
  const left = maxQty(p);
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 1000, display: 'flex', alignItems: 'flex-end' }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--bg)', width: '100%', maxHeight: '90vh', overflowY: 'auto', borderRadius: '22px 22px 0 0' }}>
        {pics.length ? (
          <div style={{ display: 'flex', overflowX: 'auto', scrollSnapType: 'x mandatory' }}>
            {pics.map((u) => <img key={u} src={u} alt="" style={{ width: '100%', flex: 'none', height: 280, objectFit: 'cover', scrollSnapAlign: 'start' }} />)}
          </div>
        ) : <Cover url={null} icon={S.item} height={140} />}
        <div style={{ padding: 16 }}>
          <div className="between"><span className="price">{formatPrice(p.price)} <span className="faint" style={{ fontSize: 13 }}>/ {p.unit}</span></span>
            <button className="btn ghost sm" onClick={onClose}><I n="close" size={16} /></button></div>
          <div className="bold" style={{ fontSize: 18, margin: '6px 0' }}>{p.name}</div>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {p.rx_required && <span className="badge red">Retsept bilan beriladi</span>}
            {Number.isFinite(left) && left > 0 && left <= 5 && <span className="badge orange">{left} {p.unit} qoldi</span>}
            {pics.length > 1 && <span className="badge gray">{pics.length} ta rasm — suring</span>}
          </div>
          {p.description && <div className="muted mt8">{p.description}</div>}
          {p.rx_required && <div className="hint">Bron qilishda shifokor retseptining rasmini yuklaysiz.</div>}
          <div style={{ marginTop: 14, paddingBottom: 'env(safe-area-inset-bottom)' }}>
            {!p.in_stock ? <span className="badge gray">Hozir yo'q</span> : qty ? (
              <div className="between" style={{ background: 'var(--primary-soft)', borderRadius: 24, padding: 4 }}>
                <button className="btn ghost" onClick={() => onChange(qty - st)}>−</button>
                <b style={{ fontSize: 17 }}>{qty}{p.unit === 'dona' ? '' : ` ${p.unit}`}</b>
                <button className="btn ghost" disabled={qty + st > left} onClick={() => onChange(qty + st)}>+</button>
              </div>
            ) : <button className="btn block" disabled={!open} onClick={() => onChange(1)}><I n="plus" size={16} /> Savatga</button>}
          </div>
        </div>
      </div>
    </div>
  );
}

export function MarketCart() {
  const navigate = useNavigate();
  const section = useSection();
  const S = SECTIONS[section];
  const { toast } = useAppStore();
  const { user } = useUserStore();
  const cart = useCart();
  const mine = cartIn(cart.merchant, section);
  const [m, setM] = useState(null);
  const [mode, setMode] = useState(null);
  const [place, setPlace] = useState(null);
  const [comment, setComment] = useState('');
  const [phone, setPhone] = useState(user?.phone || '');
  const [fee, setFee] = useState(null);
  const [saving, setSaving] = useState(false);
  const [rx, setRx] = useState(null);
  const [rxBusy, setRxBusy] = useState(false);
  const pickRx = async (file) => {
    if (!file) return;
    setRxBusy(true);
    try {
      const fd = new FormData(); fd.append('file', file);
      const { data } = await api.post('/market/prescriptions', fd);
      setRx({ url: URL.createObjectURL(file), token: data.token });
    } catch (e) { toast('Retsept yuklanmadi', apiError(e), 'error'); } finally { setRxBusy(false); }
  };
  useEffect(() => { if (mine) api.get(`/market/merchants/${cart.merchant.id}`).then(({ data }) => setM(data)).catch(() => {}); }, [cart.merchant?.id, mine]);
  const options = m ? [m.pickup && ['pickup', "O'zim olib ketaman"], m.platform_delivery && ['platform', 'Kuryer yetkazsin'], m.own_delivery && ['own', "Do'kon yetkazsin"]].filter(Boolean) : [];
  const delivery = mode || options[0]?.[0] || 'pickup';
  const needsPlace = delivery !== 'pickup';
  useEffect(() => {
    if (!m || !needsPlace || !place) { setFee(null); return; }
    api.post('/market/quote', { merchant_id: m.id, delivery_type: delivery, lat: place.lat, lng: place.lng })
      .then(({ data }) => setFee(data)).catch(() => setFee(null));
  }, [m, delivery, place, needsPlace]);

  const lines = Object.values(cart.lines);
  if (!mine || !lines.length) {
    return <Page title="Savat" back={false}><Empty icon="cart" title="Savat bo'sh" text={S.pickHint} action={<button className="btn" onClick={() => navigate(S.base, { replace: true })}>{S.shops}ni ko'rish</button>} /><MarketNav /></Page>;
  }
  const items = cartTotal(cart.lines);
  const needsRx = lines.some((l) => l.product.rx_required);
  const cap = (pid, fallback) => maxQty(m?.products?.find((p) => p.id === pid) || fallback);
  const dfee = needsPlace ? fee?.delivery_fee || 0 : 0;
  const submit = async () => {
    if (needsPlace && !place) return toast('Yetkazish manzilini tanlang', '', 'error');
    if (needsRx && !rx) return toast('Retsept kerak', 'Shifokor retseptining rasmini yuklang', 'error');
    setSaving(true);
    try {
      const { data } = await api.post('/market/orders', {
        merchant_id: cart.merchant.id, delivery_type: delivery,
        items: lines.map((l) => ({ product_id: l.product.id, qty: l.qty })),
        address: needsPlace ? place.address : null, lat: needsPlace ? place.lat : null, lng: needsPlace ? place.lng : null,
        phone: phone || null, comment: comment.trim() || null, prescription: rx?.token || null,
      });
      cart.clear();
      toast('Bron yuborildi', `${S.shop} tasdiqlagach xabar olasiz`);
      navigate(`/market/orders/${data.id}`, { replace: true });
    } catch (e) { toast('Xatolik', apiError(e), 'error'); } finally { setSaving(false); }
  };
  return (
    <Page title="Savat" sub={cart.merchant.name} back={false}>
      <div className="card">
        {lines.map((l) => {
          const st = step(l.product.unit);
          return (
            <div key={l.product.id} className="row" style={{ gap: 10, marginBottom: 10 }}>
              <Thumb url={l.product.image_url} icon={S.item} size={44} />
              <div className="grow"><div className="bold">{l.product.name}</div><div className="faint">{formatPrice(num(l.product.price) * l.qty)}{l.product.rx_required ? ' · Rx retsept' : ''}</div></div>
              <button className="btn ghost sm" onClick={() => cart.set(cart.merchant, l.product, l.qty - st)}>−</button>
              <b>{l.qty}</b>
              <button className="btn ghost sm" disabled={l.qty + st > cap(l.product.id, l.product)} onClick={() => cart.set(cart.merchant, l.product, l.qty + st)}>+</button>
            </div>
          );
        })}
      </div>
      {needsRx && (
        <div className="card" style={{ border: `1.5px solid ${rx ? 'var(--green)' : 'var(--orange, #e8a400)'}` }}>
          <div className="bold">{rx ? '✓ Retsept yuklandi' : 'Retsept kerak'}</div>
          <div className="hint">Savatda retsept bilan beriladigan dori bor. Retsept rasmini faqat dorixona ko'radi.</div>
          {rx && <img src={rx.url} alt="" style={{ width: '100%', maxHeight: 180, objectFit: 'cover', borderRadius: 12, marginTop: 8 }} />}
          <label className="btn ghost block mt8" style={{ cursor: 'pointer' }}>
            <I n="camera" size={16} /> {rxBusy ? 'Yuklanmoqda…' : rx ? 'Boshqa rasm' : 'Retsept rasmini yuklash'}
            <input type="file" accept="image/*" hidden onChange={(e) => pickRx(e.target.files?.[0])} />
          </label>
        </div>
      )}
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
      <div>
        <button className="btn block" disabled={saving || (m && !m.open_now)} onClick={submit}>{saving ? 'Yuborilmoqda…' : m && !m.open_now ? `${S.shop} yopiq` : 'Bron qilish'}</button>
      </div>
      <MarketNav />
    </Page>
  );
}

export function MarketOrders() {
  const navigate = useNavigate();
  const section = useSection();
  const S = SECTIONS[section];
  const [rows, setRows] = useState(null);
  useEffect(() => { api.get('/market/orders/my').then(({ data }) => setRows(ofSection(data, section))).catch(() => setRows([])); }, [section]);
  return (
    <Page title="Bronlarim" back={false}>
      {rows === null && <Spinner />}
      {rows?.length === 0 && <Empty icon="parcel" title="Hali bron yo'q" text={S.pickHint} action={<button className="btn" onClick={() => navigate(S.base)}>{S.shops}ga o'tish</button>} />}
      {rows?.map((o) => (
        <div key={o.id} className="card clickable row" onClick={() => navigate(`/market/orders/${o.id}`)}>
          <Thumb url={o.logo_url} icon={S.icon} size={44} />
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
      <MarketNav />
    </Page>
  );
}

export function MarketOrder() {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const cart = useCart();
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
  const reorder = async () => {
    setBusy(true);
    try {
      const { data: shop } = await api.get(`/market/merchants/${o.merchant.id}`);
      const byId = new Map(shop.products.map((p) => [p.id, p]));
      const avail = o.items.filter((it) => num(it.asked_qty) > 0 && byId.get(it.product_id)?.in_stock);
      if (!avail.length) return toast("Mahsulotlar hozir yo'q", '', 'error');
      if (cart.merchant && !(await ask('Hozirgi savat almashtirilsinmi?'))) return;
      cart.clear();
      avail.forEach((it) => cart.set({ id: shop.id, name: shop.name, section: shop.section || 'market' }, byId.get(it.product_id), num(it.asked_qty)));
      if (avail.length < o.items.length) toast('Diqqat', `${o.items.length - avail.length} ta mahsulot hozir yo'q`);
      navigate(`${SECTIONS[shop.section || 'market'].base}/cart`);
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
            <span>{it.name} × {num(it.qty)} {it.unit}{(num(it.qty) !== num(it.asked_qty) || num(it.price) !== num(it.asked_price)) && <span className="faint"> (so'ragansiz: {num(it.asked_qty)})</span>}
              {it.substitute && <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--orange, #c77700)' }}>↔ O'rniga: {it.substitute}</div>}</span>
            <b>{formatPrice(num(it.qty) * num(it.price))}</b>
          </div>
        ))}
        {num(o.delivery_fee) > 0 && <div className="between"><span className="muted">Yetkazish</span><b>{formatPrice(o.delivery_fee)}</b></div>}
        <div className="between mt8"><b>Jami</b><span className="price">{formatPrice(o.total)}</span></div>
        {o.address && <div className="faint mt8"><I n="pin" size={13} /> {o.address}</div>}
      </div>
      {o.prescription_url && (
        <div className="card"><div className="bold mb12">Retsept</div>
          <img src={o.prescription_url} alt="Retsept" style={{ width: '100%', maxHeight: 220, objectFit: 'contain', borderRadius: 12 }} /></div>
      )}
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
      {['completed', 'cancelled'].includes(o.status) && (
        <button className="btn ghost block" disabled={busy} onClick={reorder}><I n="repeat" size={16} /> Qayta buyurtma</button>
      )}
      {['pending', 'changed', 'confirmed'].includes(o.status) && (
        <button className="btn ghost block" disabled={busy} onClick={async () => { if (await ask('Bron bekor qilinsinmi?')) act('cancel', { reason: 'Mijoz bekor qildi' }); }}>Bronni bekor qilish</button>
      )}
    </Page>
  );
}

export function MarketMap() {
  const navigate = useNavigate();
  const section = useSection();
  const S = SECTIONS[section];
  const [here, setHere] = useState(undefined);
  const [cats, setCats] = useState([]);
  const [cat, setCat] = useState(null);
  const [shops, setShops] = useState([]);
  const [picked, setPicked] = useState(null);
  const [focus, setFocus] = useState(null);
  useEffect(() => {
    setCat(null); setPicked(null);
    api.get('/market/categories', { params: { section } }).then(({ data }) => setCats(data)).catch(() => {});
    myPoint().then(setHere);
  }, [section]);
  useEffect(() => {
    if (here === undefined) return;
    api.get('/market/merchants', { params: { section, category_id: cat || undefined, lat: here?.lat, lng: here?.lng } })
      .then(({ data }) => setShops(data)).catch(() => setShops([]));
  }, [cat, here, section]);
  const markers = useMemo(() => [
    ...shops.map((m) => ({ id: m.id, type: section === 'pharmacy' ? 'pharmacy' : 'shop', lat: m.lat, lng: m.lng, title: m.name, on: m.open_now })),
    ...(here ? [{ type: 'pickup', lat: here.lat, lng: here.lng }] : []),
  ], [shops, here, section]);
  const shop = shops.find((m) => m.id === picked);
  // Joylashuv aniqlanmasa — xarita eng yaqin (birinchi) do'konga olib boriladi
  useEffect(() => {
    if (!here && shops.length) setFocus({ lat: shops[0].lat, lng: shops[0].lng, ts: Date.now() });
  }, [here, shops]);
  const select = (m) => { setPicked(m.id); setFocus({ lat: m.lat, lng: m.lng, ts: Date.now() }); };
  if (here === undefined) return <Page title="Xarita" back={false}><Spinner /><MarketNav /></Page>;
  return (
    <div className="page" style={{ padding: 0, height: '100vh', position: 'relative', overflow: 'hidden' }}>
      <YandexMap center={here} zoom={14} focus={focus} markers={markers} style={{ position: 'absolute', inset: 0 }}
        onMarkerClick={(m) => { const s = shops.find((x) => x.id === m.id); if (s) select(s); }} />
      <div style={{ position: 'absolute', top: 'calc(10px + env(safe-area-inset-top))', left: 0, right: 0, zIndex: 5 }}>
        <div className="card row" style={{ margin: '0 12px 8px', padding: '10px 14px', boxShadow: '0 6px 20px rgba(0,0,0,.16)' }}>
          <I n="map" size={18} color="var(--primary)" />
          <b className="grow">{S.mapTitle}</b>
          <span className="faint">{shops.length} ta</span>
        </div>
        <div className="chips" style={{ padding: '0 12px' }}>
          <button className={`chip${!cat ? ' active' : ''}`} onClick={() => { setCat(null); setPicked(null); }}>Hammasi</button>
          {cats.filter((c) => c.shops > 0).map((c) => (
            <button key={c.id} className={`chip${cat === c.id ? ' active' : ''}`} onClick={() => { setCat(c.id); setPicked(null); }}>{c.name}</button>
          ))}
        </div>
      </div>
      <div style={{ position: 'absolute', left: 12, right: 12, bottom: 'calc(84px + env(safe-area-inset-bottom))', zIndex: 5 }}>
        {here && (
          <button className="close-btn" style={{ marginLeft: 'auto', width: 44, height: 44, marginBottom: 8, display: 'flex', background: 'var(--card)', boxShadow: '0 4px 14px rgba(0,0,0,.18)' }}
            onClick={() => setFocus({ lat: here.lat, lng: here.lng, ts: Date.now() })}><I n="locate" size={20} color="var(--primary)" /></button>
        )}
        {shop ? (
          <div className="card clickable row" style={{ margin: 0, boxShadow: '0 8px 24px rgba(0,0,0,.2)' }} onClick={() => navigate(`/market/shop/${shop.id}`)}>
            <Thumb url={shop.logo_url || shop.cover_url} icon={S.icon} size={56} />
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="bold ellipsis">{shop.name}</div>
              <div className="faint ellipsis" style={{ fontSize: 13 }}>{shop.category || S.shop}{shop.distance_km != null ? ` · ${shop.distance_km} km` : ''} · {shop.address}</div>
              <div className="row" style={{ gap: 6, marginTop: 4 }}>
                <span className={`badge ${shop.open_now ? 'green' : 'gray'}`}>{shop.open_now ? 'Ochiq' : 'Yopiq'}</span>
                {(shop.platform_delivery || shop.own_delivery) && <span className="badge blue">Yetkazadi</span>}
              </div>
            </div>
            <I n="next" size={20} className="chev" />
          </div>
        ) : (
          <div className="chips">
            {shops.length ? shops.map((m) => (
              <button key={m.id} className="card row" style={{ margin: 0, padding: 8, gap: 8, border: 'none', flex: 'none', color: 'var(--text)', fontFamily: 'inherit', boxShadow: '0 4px 14px rgba(0,0,0,.16)', opacity: m.open_now ? 1 : 0.7 }} onClick={() => select(m)}>
                <Thumb url={m.logo_url || m.cover_url} icon={S.icon} size={38} />
                <span style={{ textAlign: 'left' }}><b style={{ display: 'block' }}>{m.name}</b><span className="faint" style={{ fontSize: 12 }}>{m.distance_km != null ? `${m.distance_km} km` : m.category}</span></span>
              </button>
            )) : <div className="card" style={{ margin: 0 }}>{S.empty}</div>}
          </div>
        )}
      </div>
      <MarketNav />
    </div>
  );
}
