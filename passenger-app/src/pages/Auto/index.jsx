import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import YandexMap from '../../components/Map/YandexMap';
import api from '../../services/api';
import { getSocket } from '../../services/socket';
import { Empty, Field, Modal, Page, Spinner, Stars, Toggle } from '../../components/ui';
import { I } from '../../components/icons';
import { Cover, Thumb, myPoint, openText, scheduleText } from '../Market';
import { useAppStore } from '../../store/appStore';
import { useUserStore } from '../../store/userStore';
import { ask, askText } from '../../utils/dialog';
import { loadErr } from '../../utils/loadErr';
import { apiError, formatPrice } from '../../utils/formatters';

/**
 * Xizmatlar (Mini App): avtoservis, sartaroshxona, go'zallik saloni, klinika… — ro'yxat, xarita, xizmat va soat tanlab bron,
 * mening mashinalarim. Mashina (turi, raqami, turiga qarab narx) faqat `vehicle` servislarda so'raladi.
 * API: /api/auto/* va /api/market/merchants?section=auto. To'lov joyida.
 */

const ACTIVE = ['pending', 'proposed', 'confirmed', 'in_progress'];
const TONE = { pending: 'orange', proposed: 'orange', confirmed: 'green', in_progress: 'blue', completed: 'green', rejected: 'red', cancelled: 'red', no_show: 'red' };
const CLASSES = [['sedan', 'Yengil'], ['suv', 'Krossover / jip'], ['minivan', 'Mikroavtobus'], ['truck', 'Yuk mashinasi']];
const className = (c) => CLASSES.find(([k]) => k === c)?.[1] || c;
const CAR_KEY = 'chortoq.auto.car';
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const WD = ['Yak', 'Du', 'Se', 'Cho', 'Pay', 'Ju', 'Sha'];
const num = (v) => Number(v || 0);

// Server vaqtni Toshkent mintaqasida beradi ("2026-12-12T10:15:00+05:00") — telefon mintaqasidan qat'i nazar shunday ko'rsatiladi
const todayIso = () => new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10);
const plusDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const dayName = (iso) => {
  const today = todayIso();
  if (iso === today) return 'Bugun';
  if (iso === plusDays(today, 1)) return 'Ertaga';
  return `${Number(iso.slice(8, 10))}-${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
};
const weekday = (iso) => WD[new Date(`${iso}T00:00:00Z`).getUTCDay()];
const when = (ts) => (ts ? `${dayName(ts.slice(0, 10))}, ${ts.slice(11, 16)}` : '');
const minutesText = (m) => (m < 60 ? `${m} daqiqa` : `${Math.floor(m / 60)} soat${m % 60 ? ` ${m % 60} daqiqa` : ''}`);
const routeUrl = (m) => `https://yandex.uz/maps/?rtext=~${m.lat},${m.lng}&rtt=auto`;

const unitPrice = (s, cls) => (s.price_type === 'inspect' ? null : num((cls && s.prices?.[cls]) ?? s.price));
const priceText = (s, cls) => (s.price_type === 'inspect' ? "Ko'rikdan keyin" : `${formatPrice(unitPrice(s, cls))}${s.price_type === 'from' ? ' dan' : ''}`);
const totalText = (total, fixed) => (fixed ? formatPrice(total) : num(total) ? `${formatPrice(total)} dan` : "Ko'rikdan keyin");
const visitPrice = (v) => (v.final_total != null ? formatPrice(v.final_total) : totalText(v.total, v.price_fixed));
const carText = (v) => [v.car_model || v.car_class_name, v.car_plate].filter(Boolean).join(' · ');

/** Bron holati o'zgarsa (tasdiq, taklif, yakun) — sahifa o'zi yangilanadi */
function useVisitEvents(cb) {
  const ref = useRef(cb);
  ref.current = cb;
  useEffect(() => {
    const socket = getSocket();
    const on = (p) => ref.current(p);
    const back = () => { if (document.visibilityState === 'visible') ref.current({}); };
    socket.on('auto_visit', on);
    document.addEventListener('visibilitychange', back);
    return () => { socket.off('auto_visit', on); document.removeEventListener('visibilitychange', back); };
  }, []);
}

/** Pastki menyu: Servislar · Xarita · Bronlarim · Mashinam (faqat saqlangan mashinasi borlarga — sartarosh, klinika mijozlariga kerak emas) */
function AutoNav({ refresh }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [active, setActive] = useState(0);
  const [hasCar, setHasCar] = useState(false);
  const load = useCallback(() => {
    api.get('/auto/visits/my').then(({ data }) => setActive(data.filter((v) => ACTIVE.includes(v.status)).length)).catch(() => {});
    api.get('/auto/cars').then(({ data }) => setHasCar(data.length > 0)).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load, refresh]);
  useVisitEvents(load);
  const items = [
    { path: '/auto', icon: 'services', label: 'Servislar' },
    { path: '/auto/map', icon: 'map', label: 'Xarita' },
    { path: '/auto/visits', icon: 'calendar', label: 'Bronlarim', badge: active },
    (hasCar || pathname === '/auto/cars') && { path: '/auto/cars', icon: 'car', label: 'Mashinam' },
  ].filter(Boolean);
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

const Meta = ({ m }) => (
  <div className="faint ellipsis">{m.category || 'Servis'}{m.distance_km != null ? ` · ${m.distance_km} km` : ''}{m.rating_count ? ` · ★ ${num(m.rating).toFixed(1)}` : ''}</div>
);
function OpenBadges({ m }) {
  return (
    <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
      <span className={`badge ${m.open_now ? 'green' : 'gray'}`}>{openText(m)}</span>
      {m.open_now && num(m.free_posts) > 0 && <span className="badge blue">Hozir bo'sh</span>}
      {m.min_price != null && <span className="badge gray">{formatPrice(m.min_price)} dan</span>}
    </div>
  );
}

export function AutoHome() {
  const navigate = useNavigate();
  const [here, setHere] = useState(undefined);
  const [enabled, setEnabled] = useState(true);
  const [cats, setCats] = useState([]);
  const [cat, setCat] = useState(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState(null);
  const [sort, setSort] = useState('near');
  const [rows, setRows] = useState(null);
  const [active, setActive] = useState([]);
  const loadActive = () => api.get('/auto/visits/my').then(({ data }) => setActive(data.filter((v) => ACTIVE.includes(v.status)))).catch(() => {});
  useEffect(() => {
    myPoint().then(setHere);
    api.get('/auto/config').then(({ data }) => setEnabled(data.enabled)).catch(() => {});
    api.get('/market/categories', { params: { section: 'auto' } }).then(({ data }) => setCats(data)).catch(() => {});
    loadActive();
  }, []);
  useVisitEvents(loadActive);
  useEffect(() => {
    if (here === undefined) return undefined;
    let live = true;
    const t = setTimeout(() => {
      api.get('/market/merchants', { params: {
        section: 'auto', category_id: cat || undefined, q: q.trim().length >= 2 ? q.trim() : undefined, lat: here?.lat, lng: here?.lng,
        open_now: filter === 'open' || undefined, free_now: filter === 'free' || undefined, favorites: filter === 'fav' || undefined,
      } }).then(({ data }) => live && setRows(data)).catch((e) => { if (live) { setRows([]); loadErr(e); } });
    }, q ? 300 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [here, cat, q, filter]);
  const list = useMemo(() => (sort === 'rating'
    ? [...(rows || [])].sort((a, b) => (b.rating_count > 0) - (a.rating_count > 0) || num(b.rating) - num(a.rating) || num(b.rating_count) - num(a.rating_count))
    : rows), [rows, sort]);

  return (
    <Page title="Xizmatlar" sub="Avtoservis, sartarosh, go'zallik saloni, klinika — qulay soatga navbatsiz yoziling">
      {!enabled && <div className="card accent-left"><b>Bo'lim vaqtincha to'xtatilgan</b><div className="faint mt8">Yangi bron qabul qilinmaydi, avvalgi bronlaringiz saqlanadi.</div></div>}
      <div className="card row" style={{ padding: '10px 14px' }}>
        <I n="search" size={18} color="var(--faint)" />
        <input className="grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Soch olish, moyka, stomatolog…"
          style={{ border: 0, outline: 0, background: 'none', font: 'inherit', color: 'var(--text)' }} />
      </div>
      {active.map((v) => (
        <div key={v.id} className="card clickable row accent-left" onClick={() => navigate(`/auto/visits/${v.id}`)}>
          <I n="services" size={24} color="var(--primary)" />
          <div className="grow"><div className="bold">{v.status_name}</div><div className="faint ellipsis">{v.merchant_name} · {when(v.starts_at)}</div></div>
          <I n="next" size={18} className="chev" />
        </div>
      ))}
      <div className="chips" style={{ marginBottom: 6 }}>
        {[['open', 'Hozir ochiq'], ['free', "Hozir bo'sh"], ['fav', '♥ Sevimlilar']].map(([v, l]) => (
          <button key={v} className={`chip${filter === v ? ' active' : ''}`} onClick={() => setFilter(filter === v ? null : v)}>{l}</button>
        ))}
        <button className={`chip${sort === 'rating' ? ' active' : ''}`} onClick={() => setSort(sort === 'rating' ? 'near' : 'rating')}>★ Reyting bo'yicha</button>
      </div>
      <div className="chips" style={{ marginBottom: 10 }}>
        <button className={`chip${!cat ? ' active' : ''}`} onClick={() => setCat(null)}>Hammasi</button>
        {cats.filter((c) => c.shops > 0).map((c) => <button key={c.id} className={`chip${cat === c.id ? ' active' : ''}`} onClick={() => setCat(cat === c.id ? null : c.id)}>{c.name}</button>)}
      </div>
      {rows === null && <Spinner />}
      {rows?.length === 0 && (filter === 'fav' ? <Empty icon="heart" title="Sevimlilar yo'q" text="Servis sahifasida ♡ ni bosing" />
        : q || filter || cat ? <Empty icon="search" title="Mos servis topilmadi" text="Qidiruv yoki filtrni o'zgartirib ko'ring" />
          : <Empty icon="services" title="Yaqin atrofda servis yo'q" text="Servislar ulanishi bilan shu yerda paydo bo'ladi" />)}
      {list?.map((m) => (
        <div key={m.id} className="card clickable" style={{ padding: 0, overflow: 'hidden', opacity: m.open_now ? 1 : 0.75 }} onClick={() => navigate(`/auto/${m.id}`)}>
          <Cover url={m.cover_url || m.logo_url} icon="services" height={130} />
          <div style={{ padding: 12 }}>
            <div className="bold ellipsis" style={{ fontSize: 17 }}>{m.is_fav ? <span style={{ color: 'var(--primary)' }}>♥ </span> : null}{m.name}</div>
            <Meta m={m} />
            <OpenBadges m={m} />
          </div>
        </div>
      ))}
      <div style={{ height: 70 }} />
      <AutoNav />
    </Page>
  );
}

export function AutoMap() {
  const navigate = useNavigate();
  const [here, setHere] = useState(undefined);
  const [rows, setRows] = useState([]);
  const [picked, setPicked] = useState(null);
  const [focus, setFocus] = useState(null);
  useEffect(() => { myPoint().then(setHere); }, []);
  useEffect(() => {
    if (here === undefined) return;
    api.get('/market/merchants', { params: { section: 'auto', lat: here?.lat, lng: here?.lng, limit: 100 } }).then(({ data }) => setRows(data)).catch(loadErr);
  }, [here]);
  const markers = useMemo(() => [
    ...rows.map((m) => ({ id: m.id, type: 'auto', on: m.open_now, vehicle: m.vehicle, lat: m.lat, lng: m.lng, title: m.name })),
    ...(here ? [{ type: 'pickup', lat: here.lat, lng: here.lng }] : []),
  ], [rows, here]);
  const show = (r) => { setPicked(r.id); setFocus({ lat: r.lat, lng: r.lng, ts: Date.now() }); };
  const m = rows.find((x) => x.id === picked);
  if (here === undefined) return <Page title="Xarita" back={false}><Spinner /><AutoNav /></Page>;
  return (
    <div className="page" style={{ padding: 0, height: '100vh', position: 'relative', overflow: 'hidden' }}>
      <YandexMap center={here} zoom={13} focus={focus} markers={markers} style={{ position: 'absolute', inset: 0 }}
        onMarkerClick={(x) => { const r = rows.find((y) => y.id === x.id); if (r) show(r); }} />
      <div className="card row" style={{ position: 'absolute', top: 'calc(10px + env(safe-area-inset-top))', left: 12, right: 12, zIndex: 5, padding: '10px 14px', boxShadow: '0 6px 20px rgba(0,0,0,.16)' }}>
        <I n="map" size={18} color="var(--primary)" />
        <b className="grow">Servislar xaritasi</b>
        <span className="faint">{rows.length} ta</span>
      </div>
      <div style={{ position: 'absolute', left: 12, right: 12, bottom: 'calc(84px + env(safe-area-inset-bottom))', zIndex: 5 }}>
        {m ? (
          <div className="card clickable row" style={{ margin: 0, boxShadow: '0 8px 24px rgba(0,0,0,.2)' }} onClick={() => navigate(`/auto/${m.id}`)}>
            <Thumb url={m.logo_url || m.cover_url} icon="services" size={56} />
            <div className="grow"><div className="bold ellipsis">{m.name}</div><Meta m={m} /><OpenBadges m={m} /></div>
            <I n="next" size={20} />
          </div>
        ) : (
          <div className="chips">{rows.map((r) => <button key={r.id} className="chip" onClick={() => show(r)}>{r.name}</button>)}</div>
        )}
      </div>
      <AutoNav />
    </div>
  );
}

// ── Servis sahifasi ─────────────────────────────────────────────────────────

const savedCar = () => { try { return Number(localStorage.getItem(CAR_KEY)) || null; } catch { return null; } };
const keepCar = (id) => { try { if (id) localStorage.setItem(CAR_KEY, String(id)); } catch { /* xotira yopiq — shu seansda ishlaydi */ } };

export function AutoShop() {
  const { shopId } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { toast } = useAppStore();
  const [m, setM] = useState(null);
  const [gone, setGone] = useState(false);
  const [info, setInfo] = useState(null);
  const [cars, setCars] = useState(null);
  const [carId, setCarId] = useState(null);
  const [carCls, setCls] = useState('sedan');
  const [picked, setPicked] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [carForm, setCarForm] = useState(false);
  const [book, setBook] = useState(false);

  useEffect(() => {
    myPoint().then((here) => api.get(`/market/merchants/${shopId}`, { params: { lat: here?.lat, lng: here?.lng } }))
      .then(({ data }) => setM(data)).catch((e) => { setGone(true); loadErr(e); });
    api.get(`/auto/${shopId}/services`).then(({ data }) => {
      setInfo(data);
      // «Yana bron qilish»: oldingi xizmatlar tayyor tanlangan holda ochiladi
      const want = (params.get('services') || '').split(',').map(Number);
      setPicked(data.services.filter((s) => s.bookable && want.includes(s.id)).map((s) => s.id));
    }).catch(() => setInfo({ services: [], bookable: false }));
    api.get('/auto/cars').then(({ data }) => {
      setCars(data);
      const c = data.find((x) => x.id === savedCar()) || data[0];
      if (c) { setCarId(c.id); setCls(c.car_class); }
    }).catch(() => setCars([]));
    api.get(`/market/merchants/${shopId}/reviews`).then(({ data }) => setReviews(data)).catch(() => {});
  }, [shopId]); // eslint-disable-line react-hooks/exhaustive-deps

  const vehicle = info?.vehicle !== false; // sartarosh, klinika… — mashina so'ralmaydi
  const car = vehicle ? cars?.find((c) => c.id === carId) || null : null;
  const cls = vehicle ? carCls : null;
  const fitsCar = (s) => !cls || s.car_classes.includes(cls);
  const chosen = (info?.services || []).filter((s) => picked.includes(s.id) && fitsCar(s));
  const minutes = chosen.reduce((a, s) => a + s.duration_min, 0);
  const total = chosen.reduce((a, s) => a + num(unitPrice(s, cls)), 0);
  const fixed = chosen.every((s) => s.price_type === 'fixed');

  const selectCar = (c) => { setCarId(c.id); setCls(c.car_class); keepCar(c.id); };
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const toggleFav = async () => {
    const on = !m.is_fav;
    setM({ ...m, is_fav: on });
    try { if (on) await api.post(`/market/merchants/${m.id}/favorite`); else await api.delete(`/market/merchants/${m.id}/favorite`); } catch (e) { setM({ ...m, is_fav: !on }); toast('Xatolik', apiError(e), 'error'); }
  };

  if (gone) return <Page title="Servis"><Empty icon="services" title="Servis topilmadi" action={<button className="btn" onClick={() => navigate('/auto', { replace: true })}>Servislar ro'yxati</button>} /></Page>;
  if (!m || !info || !cars) return <Page title="Servis"><Spinner /></Page>;
  return (
    <Page title={m.name} sub={`${m.category || 'Servis'}${m.distance_km != null ? ` · ${m.distance_km} km` : ''} · ${openText(m)}`}>
      <div className="card" style={{ padding: 0, overflow: 'hidden', position: 'relative' }}>
        <Cover url={m.cover_url || m.logo_url} icon="services" height={180} />
        <button onClick={toggleFav} aria-label="Sevimli" style={{ position: 'absolute', top: 10, right: 10, width: 42, height: 42, borderRadius: 21, border: 'none',
          background: 'var(--card)', color: m.is_fav ? 'var(--primary)' : 'var(--text)', fontSize: 22, cursor: 'pointer', boxShadow: '0 2px 8px rgba(0,0,0,.15)' }}>{m.is_fav ? '♥' : '♡'}</button>
        <div style={{ padding: 14 }}>
          {m.description && <div style={{ marginBottom: 8 }}>{m.description}</div>}
          <div className="faint" style={{ marginBottom: 4 }}><I n="clock" size={13} /> {scheduleText(m)}</div>
          <div className="faint"><I n="pin" size={13} /> {m.address}</div>
          {m.rating_count > 0 && <div className="faint" style={{ marginTop: 4 }}>★ {num(m.rating).toFixed(1)} · {m.rating_count} baho</div>}
        </div>
      </div>
      <div className="row" style={{ gap: 8, marginBottom: 12 }}>
        <a className="btn ghost grow" href={routeUrl(m)} target="_blank" rel="noreferrer"><I n="nav" size={16} /> Yo'l</a>
        {m.phone && <a className="btn ghost grow" href={`tel:${m.phone}`}><I n="phone" size={16} /> Qo'ng'iroq</a>}
      </div>

      {vehicle && <div className="card">
        <div className="between" style={{ marginBottom: 10 }}>
          <b>{cars.length ? 'Mashinangiz' : 'Mashina turi'}</b>
          <button className="btn sm ghost" onClick={() => setCarForm(true)}><I n="plus" size={14} /> Mashina</button>
        </div>
        <div className="chips" style={{ flexWrap: 'wrap' }}>
          {cars.length
            ? cars.map((c) => <button key={c.id} className={`chip${carId === c.id ? ' active' : ''}`} onClick={() => selectCar(c)}><I n="car" size={14} /> {[c.model, c.plate].filter(Boolean).join(' · ')}</button>)
            : CLASSES.map(([k, l]) => <button key={k} className={`chip${cls === k ? ' active' : ''}`} onClick={() => setCls(k)}>{l}</button>)}
        </div>
        <div className="hint" style={{ marginLeft: 0 }}>{car ? `${className(cls)}. Narxlar shu turga ko'ra ko'rsatilgan` : "Narx mashina turiga qarab o'zgaradi"}</div>
      </div>}

      <h3 style={{ margin: '16px 0 8px' }}>Xizmatlar</h3>
      {!info.services.length && <Empty icon="services" title="Xizmatlar hali kiritilmagan" text="Narx va vaqtni telefon orqali so'rang" />}
      {info.services.length > 0 && !info.bookable && (
        <div className="card accent-left faint">Servis hozir ilova orqali bron qabul qilmayapti. Qo'ng'iroq qilib yozilishingiz mumkin.</div>
      )}
      {info.services.map((s) => {
        const ok = fitsCar(s);
        const can = ok && s.bookable && info.bookable;
        const on = can && picked.includes(s.id);
        return (
          <button key={s.id} type="button" className="card row av-service" aria-pressed={on} disabled={!can} onClick={() => toggle(s.id)}
            style={{ opacity: ok ? 1 : 0.5, boxShadow: on ? 'inset 0 0 0 2px var(--primary)' : 'none' }}>
            <span className="grow">
              <span className="bold" style={{ display: 'block' }}>{s.name}</span>
              {s.description && <span className="faint" style={{ display: 'block', marginTop: 2 }}>{s.description}</span>}
              <span className="faint" style={{ display: 'block', marginTop: 4 }}><I n="clock" size={12} /> {minutesText(s.duration_min)}
                {!ok ? ' · bu turdagi mashinaga ko\'rsatilmaydi' : !s.bookable && info.bookable ? ' · faqat telefon orqali' : ''}</span>
            </span>
            <b style={{ textAlign: 'right' }}>{priceText(s, cls)}</b>
            {can && <span className={`av-check${on ? ' on' : ''}`}>{on && <I n="check" size={15} stroke={3} />}</span>}
          </button>
        );
      })}

      {reviews.length > 0 && <h3 style={{ margin: '18px 0 8px' }}>Sharhlar</h3>}
      {reviews.slice(0, 10).map((r, i) => (
        <div key={i} className="card">
          <div className="between"><b>{r.first_name || 'Mijoz'}</b><span style={{ color: 'var(--orange)' }}>{'★'.repeat(num(r.stars))}</span></div>
          {r.comment && <div style={{ marginTop: 4 }}>{r.comment}</div>}
        </div>
      ))}

      <div style={{ height: 80 }} />
      {chosen.length > 0 && (
        <div className="bottom-bar">
          <button className="btn block" onClick={() => setBook(true)}><I n="calendar" size={18} /> Vaqt tanlash · {totalText(total, fixed)}</button>
          <div className="faint" style={{ textAlign: 'center', marginTop: 6 }}>{chosen.length} ta xizmat · {minutesText(minutes)}</div>
        </div>
      )}
      {carForm && <CarModal onClose={() => setCarForm(false)} onSaved={(c) => { setCars((l) => [c, ...l]); selectCar(c); setCarForm(false); }} />}
      {book && <BookSheet shop={m} services={chosen} cls={cls} car={car} instant={info.instant} masters={info.masters} onClose={() => setBook(false)}
        onCar={(c) => { setCars((l) => [c, ...l]); selectCar(c); }} onDone={(v) => navigate(`/auto/visits/${v.id}`, { replace: true })} />}
    </Page>
  );
}

const PARTS = [['Ertalab', 0, 12], ['Kunduzi', 12, 17], ['Kechqurun', 17, 24]];

/** Tanlangan xizmatlarning hammasini qila oladigan ustalar (service_ids bo'sh — hammasini qiladi) */
const mastersFor = (list, ids) => (list || []).filter((m) => !m.service_ids.length || ids.every((i) => m.service_ids.includes(i)));

/** Usta: "Farqi yo'q" (birinchi bo'sh usta) yoki aniq usta — rasmi, ismi va u haqida */
function MasterPicker({ list, value, onChange }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <b style={{ display: 'block', marginBottom: 6 }}>Usta</b>
      <div className="chips av-masters">
        {[null, ...list].map((m) => {
          const id = m?.id || 0;
          return (
            <button key={id} className={`av-master${value === id ? ' on' : ''}`} onClick={() => onChange(id)} aria-pressed={value === id}>
              {m ? (m.photo_url ? <img src={m.photo_url} alt="" /> : <span className="av-ava">{m.name.trim().charAt(0).toUpperCase()}</span>)
                : <span className="av-ava any"><I n="users" size={20} /></span>}
              <b className="ellipsis">{m ? m.name : "Farqi yo'q"}</b>
              <small>{m ? m.about || '' : "Birinchi bo'sh usta"}</small>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function BookSheet({ shop, services, cls, car, instant, masters: allMasters, onClose, onCar, onDone }) {
  const { toast } = useAppStore();
  const user = useUserStore((s) => s.user);
  const today = todayIso();
  const days = useMemo(() => Array.from({ length: 31 }, (_, i) => plusDays(today, i)), [today]);
  const [day, setDay] = useState(today);
  const [data, setData] = useState(null);
  const [slot, setSlot] = useState(null);
  const [model, setModel] = useState('');
  const [plate, setPlate] = useState('');
  const [remember, setRemember] = useState(true);
  const [phone, setPhone] = useState(user?.phone || '');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const seek = useRef(true); // birinchi ochilishda bugun joy bo'lmasa, eng yaqin bo'sh kunga o'tadi
  const strip = useRef(null);
  const form = useRef(null);
  const ids = services.map((s) => s.id).join(',');
  const masters = useMemo(() => mastersFor(allMasters, services.map((s) => s.id)), [allMasters, ids]); // eslint-disable-line react-hooks/exhaustive-deps
  const [master, setMaster] = useState(0); // 0 — farqi yo'q
  const post = masters.some((m) => m.id === master) ? master : 0;

  useEffect(() => {
    let live = true;
    setData(null);
    setSlot(null);
    (async () => {
      let d = day;
      try {
        for (;;) {
          // eslint-disable-next-line no-await-in-loop
          const { data: r } = await api.get(`/auto/${shop.id}/slots`, { params: { day: d, service_ids: ids, car_class: cls || undefined, post_id: post || undefined } });
          if (!live) return;
          if (!seek.current || r.slots.some((s) => s.free > 0) || days.indexOf(d) >= 7) {
            const empty = seek.current && !r.slots.some((s) => s.free > 0);
            seek.current = false;
            if (d !== day && !empty) { setDay(d); return; }
            setData(d === day ? r : { ...r, slots: [] });
            return;
          }
          d = plusDays(d, 1);
        }
      } catch (e) { if (live) { seek.current = false; setData({ slots: [], failed: true }); toast('Xatolik', apiError(e), 'error'); } }
    })();
    return () => { live = false; };
  }, [day, ids, cls, shop.id, tick, post]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { strip.current?.querySelector('.active')?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [day]);

  // Vaqt tanlangach pastdagi ma'lumotlar va «Bron qilish» ko'rinsin
  useEffect(() => { if (slot) form.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [slot]);

  const minutes = services.reduce((a, s) => a + s.duration_min, 0);
  const total = services.reduce((a, s) => a + num(unitPrice(s, cls)), 0);
  const fixed = services.every((s) => s.price_type === 'fixed');
  const anyFree = data?.slots.some((s) => s.free > 0);

  const submit = async () => {
    if (cls && !car && model.trim().length < 2) { toast('Mashina rusumini yozing', 'Masalan: Cobalt', 'error'); return; }
    setBusy(true);
    try {
      let c = car;
      if (cls && !c && remember) {
        // Saqlanmasa ham (masalan, 10 tadan ko'p) bron to'xtamaydi
        try {
          c = (await api.post('/auto/cars', { model: model.trim(), plate: plate.trim() || null, car_class: cls })).data;
          onCar(c);
        } catch { c = null; }
      }
      const { data: v } = await api.post('/auto/visits', {
        merchant_id: shop.id, service_ids: services.map((s) => s.id), starts_at: slot.starts_at, phone: phone.trim() || null, comment: comment.trim() || null,
        ...(post ? { post_id: post } : {}),
        ...(!cls ? {} : c ? { car_id: c.id } : { car_class: cls, car_model: model.trim(), car_plate: plate.trim() || null }),
      });
      toast(v.status === 'confirmed' ? 'Bron tasdiqlandi' : 'Bron yuborildi', v.status === 'confirmed' ? `${when(v.starts_at)} da kutamiz` : 'Servis javob bergach xabar olasiz', 'success');
      onDone(v);
    } catch (e) {
      toast('Bron qilinmadi', apiError(e), 'error');
      setBusy(false);
      if (e.response?.status === 409) setTick((n) => n + 1); // vaqt band bo'lib qolgan bo'lishi mumkin
    }
  };

  return (
    <Modal title="Vaqt tanlang" onClose={onClose}>
      {masters.length > 1 && <MasterPicker list={masters} value={post} onChange={(id) => { seek.current = false; setMaster(id); }} />}
      <div className="chips" ref={strip} style={{ marginBottom: 12 }}>
        {days.map((d) => (
          <button key={d} className={`chip av-day${day === d ? ' active' : ''}`} onClick={() => { seek.current = false; setDay(d); }}>
            <small>{weekday(d)}</small>{dayName(d)}
          </button>
        ))}
      </div>
      {!data && <Spinner />}
      {data && !anyFree && (
        <div className="card" style={{ textAlign: 'center' }}>
          <b>{data.failed ? "Vaqtlarni yuklab bo'lmadi" : post ? "Bu kunda ustaning bo'sh vaqti yo'q" : "Bu kunda bo'sh vaqt yo'q"}</b>
          {!data.failed && post > 0 && <div className="mt12"><button className="btn sm secondary" onClick={() => setMaster(0)}>Istalgan usta</button></div>}
          <div className="mt12">{data.failed
            ? <button className="btn sm secondary" onClick={() => setTick((n) => n + 1)}>Qayta urinish</button>
            : day < days[days.length - 1] && <button className="btn sm secondary" onClick={() => setDay(plusDays(day, 1))}>Keyingi kun</button>}</div>
        </div>
      )}
      {anyFree && PARTS.map(([label, a, b]) => {
        const list = data.slots.filter((s) => { const h = Number(s.label.slice(0, 2)); return h >= a && h < b; });
        if (!list.length) return null;
        return (
          <div key={label} style={{ marginBottom: 12 }}>
            <div className="faint" style={{ marginBottom: 6 }}>{label}</div>
            <div className="av-slots">
              {list.map((s) => <button key={s.starts_at} className={`av-slot${slot?.starts_at === s.starts_at ? ' on' : ''}`} disabled={!s.free} onClick={() => setSlot(s)}>{s.label}</button>)}
            </div>
          </div>
        );
      })}
      {slot && (
        <div ref={form}>
          {!cls ? null : car ? <div className="card row"><I n="car" size={20} /><div className="grow"><b>{car.model}</b><div className="faint">{[car.plate, className(car.car_class)].filter(Boolean).join(' · ')}</div></div></div> : (
            <div className="card">
              <div className="grid2">
                <Field label="Mashina"><input className="input" value={model} onChange={(e) => setModel(e.target.value)} maxLength={60} placeholder="Cobalt" /></Field>
                <Field label="Raqami"><input className="input" value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} maxLength={20} placeholder="50 A 777 AA" /></Field>
              </div>
              <div className="between"><span>Keyingi safar uchun eslab qolish</span><Toggle on={remember} onChange={setRemember} /></div>
            </div>
          )}
          <Field label="Telefon"><input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" maxLength={20} placeholder="+998" /></Field>
          <Field label="Izoh (ixtiyoriy)"><textarea className="input" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} placeholder={cls ? 'Nima bezovta qilyapti, istaklaringiz…' : 'Istaklaringiz…'} /></Field>
          <div className="card">
            {post > 0 && <div className="between" style={{ padding: '3px 0' }}><span className="faint">Usta</span><b>{masters.find((m) => m.id === post)?.name}</b></div>}
            {services.map((s) => <div key={s.id} className="between" style={{ padding: '3px 0' }}><span className="faint">{s.name}</span><span>{priceText(s, cls)}</span></div>)}
            <div className="between" style={{ marginTop: 6 }}><b>Jami · {minutesText(minutes)}</b><b>{totalText(total, fixed)}</b></div>
          </div>
          <div className="faint" style={{ margin: '0 4px 12px' }}>
            {instant ? 'Bron darhol tasdiqlanadi.' : 'Servis bronni tasdiqlashi kerak, javobi haqida xabar keladi.'} To'lov joyida.
            {!fixed && " Yakuniy narx ko'rikdan keyin aytiladi."}
          </div>
          <button className="btn block" disabled={busy} onClick={submit}><I n="check" size={18} /> {when(slot.starts_at)} ga bron qilish</button>
        </div>
      )}
    </Modal>
  );
}

// ── Bronlarim ───────────────────────────────────────────────────────────────

export function AutoVisits() {
  const navigate = useNavigate();
  const [rows, setRows] = useState(null);
  const load = () => api.get('/auto/visits/my').then(({ data }) => setRows(data)).catch((e) => { setRows((r) => r || []); loadErr(e); });
  useEffect(() => { load(); }, []);
  useVisitEvents(load);
  return (
    <Page title="Bronlarim" back={false}>
      {rows === null && <Spinner />}
      {rows?.length === 0 && <Empty icon="calendar" title="Hali bron yo'q" text="Servis tanlab, qulay vaqtga yoziling"
        action={<button className="btn" onClick={() => navigate('/auto', { replace: true })}>Servis tanlash</button>} />}
      {rows?.map((v) => (
        <div key={v.id} className="card clickable row" onClick={() => navigate(`/auto/visits/${v.id}`)}>
          <Thumb url={v.logo_url} icon="services" size={48} />
          <div className="grow">
            <div className="between"><b className="ellipsis">{v.merchant_name}</b><span className={`badge ${TONE[v.status]}`}>{v.status === 'completed' && !v.rated ? 'Baholang' : v.status_name}</span></div>
            <div className="ellipsis" style={{ fontSize: 14, marginTop: 3 }}>{v.services.join(', ')}</div>
            <div className="between faint" style={{ marginTop: 3 }}><span className="ellipsis">{[when(v.starts_at), carText(v)].filter(Boolean).join(' · ')}</span><span style={{ flexShrink: 0 }}>{visitPrice(v)}</span></div>
          </div>
        </div>
      ))}
      <div style={{ height: 70 }} />
      <AutoNav />
    </Page>
  );
}

export function AutoVisit() {
  const { visitId } = useParams();
  const navigate = useNavigate();
  const { toast } = useAppStore();
  const [v, setV] = useState(null);
  const [gone, setGone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stars, setStars] = useState(0);
  const [review, setReview] = useState('');
  const load = (first) => api.get(`/auto/visits/${visitId}`).then(({ data }) => setV(data))
    .catch((e) => { if (first === true || e.response?.status === 404) { setGone(true); loadErr(e); } });
  useEffect(() => {
    setV(null); setGone(false);
    load(true);
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 30000);
    return () => clearInterval(t);
  }, [visitId]); // eslint-disable-line react-hooks/exhaustive-deps
  useVisitEvents((p) => { if (!p.id || p.id === Number(visitId)) load(); });

  const act = async (path, body, msg) => {
    setBusy(true);
    try { await api.post(`/auto/visits/${visitId}/${path}`, body); toast(msg, '', 'success'); } catch (e) { toast('Xatolik', apiError(e), 'error'); }
    await load();
    setBusy(false);
  };
  const cancel = async () => {
    if (v.status === 'proposed') {
      if (await ask("Taklif qilingan vaqt rad etilib, bron bekor bo'ladi. Davom etamizmi?", { danger: true })) act('cancel', { note: "Taklif qilingan vaqt to'g'ri kelmadi" }, 'Bron bekor qilindi');
      return;
    }
    const note = await askText('Bronni bekor qilish', { text: 'Sababini yozsangiz, servisga yetkazamiz (ixtiyoriy).', required: false, ok: 'Bekor qilish', cancel: 'Ortga', danger: true, maxLength: 300, placeholder: "Masalan: rejam o'zgardi" });
    if (note !== null) act('cancel', { note: note || null }, 'Bron bekor qilindi');
  };

  if (gone) return <Page title="Bron"><Empty icon="calendar" title="Bron topilmadi" action={<button className="btn" onClick={() => navigate('/auto/visits', { replace: true })}>Bronlarim</button>} /></Page>;
  if (!v) return <Page title="Bron"><Spinner /></Page>;
  const closed = !ACTIVE.includes(v.status);
  const again = v.items.map((i) => i.service_id).filter(Boolean).join(',');
  const rows = [
    ['Vaqti', `${when(v.starts_at)} – ${v.ends_at.slice(11, 16)}`],
    ...(v.post_name && (v.post_chosen || ['confirmed', 'in_progress'].includes(v.status)) ? [[v.post_chosen ? 'Usta' : 'Joyi', v.post_name]] : []),
    ...(carText(v) ? [['Mashina', carText(v)]] : []),
    ...(v.comment ? [['Izohingiz', v.comment]] : []),
  ];
  return (
    <Page title={`Bron #${v.id}`} sub={v.merchant_name}>
      {v.status === 'proposed' && (
        <div className="card accent-left">
          <b>Servis boshqa vaqt taklif qildi</b>
          {v.orig_starts_at && <div className="faint mt8">Siz so'ragan vaqt: <s>{when(v.orig_starts_at)}</s></div>}
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>{when(v.starts_at)}</div>
          {v.merchant_note && <div className="mt8">{v.merchant_note}</div>}
          {v.respond_by && <div className="faint mt8">{when(v.respond_by)} gacha javob bering, aks holda bron bekor bo'ladi.</div>}
          <div className="row mt12" style={{ gap: 8 }}>
            <button className="btn ghost grow" disabled={busy} onClick={cancel}>Rad etish</button>
            <button className="btn grow" disabled={busy} onClick={() => act('accept', {}, 'Yangi vaqt tasdiqlandi')}>Roziman</button>
          </div>
        </div>
      )}
      {v.status === 'pending' && <div className="card accent-left"><b>Servis javobini kutyapmiz</b><div className="faint mt8">{v.respond_by ? `${when(v.respond_by)} gacha javob beradi. ` : ''}Xabar Telegram'ga keladi.</div></div>}
      <div className="card">
        <div className="between" style={{ marginBottom: 8 }}><b className="ellipsis">{v.merchant_name}</b><span className={`badge ${TONE[v.status]}`}>{v.status === 'no_show' ? 'Kelmagansiz' : v.status_name}</span></div>
        {rows.map(([k, x]) => <div key={k} className="between" style={{ padding: '5px 0', alignItems: 'flex-start' }}><span className="faint">{k}</span><span className="bold" style={{ textAlign: 'right' }}>{x}</span></div>)}
        <div style={{ borderTop: '1px solid var(--line)', margin: '8px 0' }} />
        {v.items.map((i) => <div key={i.id} className="between" style={{ padding: '3px 0' }}><span>{i.name}</span><span className="faint">{i.price == null ? "Ko'rikdan keyin" : `${formatPrice(i.price)}${i.price_type === 'from' ? ' dan' : ''}`}</span></div>)}
        <div className="between" style={{ marginTop: 6 }}><b>{v.final_total != null ? "Yakuniy summa" : 'Jami'}</b><b>{visitPrice(v)}</b></div>
        {!closed && <div className="faint mt8">To'lov joyida. Manzil: {v.merchant_address}</div>}
        {v.merchant_note && v.status !== 'proposed' && <div className="mt8"><b>Servis:</b> {v.merchant_note}</div>}
        {v.cancel_reason && closed && v.status !== 'completed' && <div className="mt8" style={{ color: 'var(--red)' }}>Sabab: {v.cancel_reason}</div>}
      </div>
      <div className="row" style={{ gap: 8, marginBottom: 12 }}>
        <a className="btn ghost grow" href={routeUrl(v)} target="_blank" rel="noreferrer"><I n="nav" size={16} /> Yo'l</a>
        {v.merchant_phone && <a className="btn ghost grow" href={`tel:${v.merchant_phone}`}><I n="phone" size={16} /> Qo'ng'iroq</a>}
      </div>
      {v.status === 'completed' && !v.rating && (
        <div className="card">
          <b style={{ display: 'block', textAlign: 'center', marginBottom: 10 }}>Xizmat yoqdimi?</b>
          <Stars value={stars} onChange={setStars} />
          <textarea className="input mt12" rows={2} value={review} onChange={(e) => setReview(e.target.value)} placeholder="Fikringiz (ixtiyoriy)" maxLength={500} />
          <button className="btn block mt12" disabled={!stars || busy} onClick={() => act('rate', { stars, comment: review.trim() || null }, 'Rahmat!')}>Baholash</button>
        </div>
      )}
      {v.rating && <div className="card">Bahoyingiz: <span style={{ color: 'var(--orange)' }}>{'★'.repeat(v.rating)}</span>{v.review ? ` · ${v.review}` : ''}</div>}
      {closed && <button className="btn secondary block" onClick={() => navigate(`/auto/${v.merchant_id}${again ? `?services=${again}` : ''}`)}><I n="repeat" size={17} /> Yana bron qilish</button>}
      {v.can_cancel && v.status !== 'proposed' && <button className="btn red-soft block" disabled={busy} onClick={cancel}>Bronni bekor qilish</button>}
      {v.status === 'confirmed' && !v.can_cancel && <div className="faint" style={{ textAlign: 'center' }}>Bron vaqtiga 1 soatdan kam qoldi. Kela olmasangiz, servisga qo'ng'iroq qiling.</div>}
    </Page>
  );
}

// ── Mening mashinalarim ─────────────────────────────────────────────────────

function CarModal({ car, onClose, onSaved }) {
  const { toast } = useAppStore();
  const [model, setModel] = useState(car?.model || '');
  const [plate, setPlate] = useState(car?.plate || '');
  const [cls, setCls] = useState(car?.car_class || 'sedan');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const body = { model: model.trim(), plate: plate.trim() || null, car_class: cls };
    try { onSaved((await (car ? api.put(`/auto/cars/${car.id}`, body) : api.post('/auto/cars', body))).data); } catch (e) { toast('Saqlanmadi', apiError(e), 'error'); setBusy(false); }
  };
  return (
    <Modal title={car ? 'Mashinani tahrirlash' : "Mashina qo'shish"} onClose={onClose}>
      <Field label="Rusumi"><input className="input" value={model} onChange={(e) => setModel(e.target.value)} maxLength={60} placeholder="Masalan: Cobalt" /></Field>
      <Field label="Davlat raqami (ixtiyoriy)"><input className="input" value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} maxLength={20} placeholder="50 A 777 AA" /></Field>
      <Field label="Turi"><div className="chips" style={{ flexWrap: 'wrap' }}>{CLASSES.map(([k, l]) => <button key={k} type="button" className={`chip${cls === k ? ' active' : ''}`} onClick={() => setCls(k)}>{l}</button>)}</div></Field>
      <button className="btn block" disabled={busy || model.trim().length < 2} onClick={save}>Saqlash</button>
    </Modal>
  );
}

export function AutoCars() {
  const { toast } = useAppStore();
  const [cars, setCars] = useState(null);
  const [edit, setEdit] = useState(null);
  useEffect(() => { api.get('/auto/cars').then(({ data }) => setCars(data)).catch((e) => { setCars([]); loadErr(e); }); }, []);
  const remove = async (c) => {
    if (!(await ask(`${c.model} ro'yxatdan o'chirilsinmi? Bronlaringizga ta'sir qilmaydi.`, { ok: "O'chirish", danger: true }))) return;
    try { await api.delete(`/auto/cars/${c.id}`); setCars((l) => l.filter((x) => x.id !== c.id)); } catch (e) { toast('Xatolik', apiError(e), 'error'); }
  };
  return (
    <Page title="Mening mashinam" back={false}>
      {cars === null && <Spinner />}
      {cars?.length === 0 && <Empty icon="car" title="Mashina qo'shilmagan" text="Bir marta saqlang: narxlar mashinangiz turiga ko'ra chiqadi, bronda qayta yozmaysiz" />}
      {cars?.map((c) => (
        <div key={c.id} className="card row">
          <span className="icon-box"><I n={c.car_class === 'truck' ? 'truck' : 'car'} size={21} /></span>
          <div className="grow"><div className="bold ellipsis">{c.model}</div><div className="faint">{[c.plate, className(c.car_class)].filter(Boolean).join(' · ')}</div></div>
          <button className="icon-btn" aria-label={`${c.model} — tahrirlash`} onClick={() => setEdit(c)}><I n="edit" size={17} /></button>
          <button className="icon-btn" aria-label={`${c.model} — o'chirish`} onClick={() => remove(c)}><I n="trash" size={17} /></button>
        </div>
      ))}
      {cars && cars.length < 10 && <button className="btn block secondary" onClick={() => setEdit({})}><I n="plus" size={18} /> Mashina qo'shish</button>}
      {edit && <CarModal car={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={(c) => { setCars((l) => (edit.id ? l.map((x) => (x.id === c.id ? c : x)) : [c, ...l])); setEdit(null); }} />}
      <div style={{ height: 70 }} />
      <AutoNav />
    </Page>
  );
}
