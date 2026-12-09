import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import YandexMap from '../../components/Map/YandexMap';
import api from '../../services/api';
import { Empty, Field, Page, Spinner, Stars } from '../../components/ui';
import { I } from '../../components/icons';
import { useAppStore } from '../../store/appStore';
import { apiError, formatDateTime, formatPrice } from '../../utils/formatters';

/**
 * Sanatoriyalar (Mini App): ro'yxat, xarita, 3D hudud xaritasi, xona turlari va bron (to'lov joyida).
 * Ilova (client-mobile) bilan bir xil API: /api/resorts/* va /api/market/merchants?section=resort.
 */

const ACTIVE = ['pending', 'confirmed'];
const TONE = { pending: 'orange', confirmed: 'blue', completed: 'green', rejected: 'red', cancelled: 'red' };
const num = (v) => Number(v || 0);
const hm = (v) => String(v || '').slice(0, 5);
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const nightsOf = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const dayText = (s) => { const d = parse(s); return `${d.getDate()}-${MONTHS[d.getMonth()]}`; };

function myPoint() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null), { timeout: 6000, maximumAge: 300000 });
  });
}

function Cover({ url, height = 160 }) {
  if (url) return <img src={url} alt="" style={{ width: '100%', height, objectFit: 'cover', display: 'block', background: 'var(--fill)' }} />;
  return <div style={{ width: '100%', height, background: 'var(--primary-soft)', color: 'var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><I n="leaf" size={44} /></div>;
}
function Thumb({ url, size = 48 }) {
  if (url) return <img src={url} alt="" style={{ width: size, height: size, borderRadius: size * 0.24, objectFit: 'cover', flex: 'none', background: 'var(--fill)' }} />;
  return <span style={{ width: size, height: size, borderRadius: size * 0.24, background: 'var(--fill)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}><I n="bed" size={size * 0.45} /></span>;
}

/** Sanatoriyalarning pastki menyusi: Sanatoriyalar · Xarita · Bronlarim */
function ResortNav() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [active, setActive] = useState(0);
  useEffect(() => {
    api.get('/resorts/bookings/my').then(({ data }) => setActive(data.filter((b) => ACTIVE.includes(b.status)).length)).catch(() => {});
  }, [pathname]);
  const items = [
    { path: '/resort', icon: 'leaf', label: 'Sanatoriyalar' },
    { path: '/resort/map', icon: 'map', label: 'Xarita' },
    { path: '/resort/bookings', icon: 'calendar', label: 'Bronlarim', badge: active },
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

export function ResortHome() {
  const navigate = useNavigate();
  const [here, setHere] = useState(undefined);
  const [cats, setCats] = useState([]);
  const [cat, setCat] = useState(null);
  const [q, setQ] = useState('');
  const [rows, setRows] = useState(null);
  const [active, setActive] = useState([]);
  useEffect(() => {
    myPoint().then(setHere);
    api.get('/market/categories', { params: { section: 'resort' } }).then(({ data }) => setCats(data)).catch(() => {});
    api.get('/resorts/bookings/my').then(({ data }) => setActive(data.filter((b) => ACTIVE.includes(b.status)))).catch(() => {});
  }, []);
  useEffect(() => {
    if (here === undefined) return undefined;
    const t = setTimeout(() => {
      api.get('/market/merchants', { params: { section: 'resort', category_id: cat || undefined, q: q.trim().length >= 2 ? q.trim() : undefined, lat: here?.lat, lng: here?.lng } })
        .then(({ data }) => setRows(data)).catch(() => setRows([]));
    }, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [here, cat, q]);
  return (
    <Page title="Sanatoriyalar" sub="Sanatoriya va dam olish maskanlarida xona bron qiling">
      <div className="card row" style={{ padding: '10px 14px' }}>
        <I n="search" size={18} color="var(--faint)" />
        <input className="grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Sanatoriya yoki dam olish maskani"
          style={{ border: 0, outline: 0, background: 'none', font: 'inherit', color: 'var(--text)' }} />
      </div>
      {active.map((b) => (
        <div key={b.id} className="card clickable row" style={{ background: 'var(--ink, #111)', color: '#fff' }} onClick={() => navigate(`/resort/bookings/${b.id}`)}>
          <I n="bed" size={22} />
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="bold">{b.status_name}</div>
            <div className="ellipsis" style={{ fontSize: 13, opacity: 0.8 }}>{b.merchant_name} · {dayText(b.check_in)} – {dayText(b.check_out)}</div>
          </div>
          <I n="next" size={18} />
        </div>
      ))}
      {cats.length > 1 && (
        <div className="chips" style={{ marginBottom: 12 }}>
          <button className={`chip${!cat ? ' active' : ''}`} onClick={() => setCat(null)}>Hammasi</button>
          {cats.map((c) => <button key={c.id} className={`chip${cat === c.id ? ' active' : ''}`} onClick={() => setCat(c.id)}>{c.name}</button>)}
        </div>
      )}
      {rows === null && <Spinner />}
      {rows?.length === 0 && <Empty icon="leaf" title={q ? 'Topilmadi' : "Hozircha sanatoriya yo'q"} text={q ? '' : "Sanatoriyalar ulanishi bilan shu yerda paydo bo'ladi"} />}
      {rows?.map((m) => (
        <div key={m.id} className="card clickable" style={{ padding: 0, overflow: 'hidden' }} onClick={() => navigate(`/resort/${m.id}`)}>
          <div style={{ position: 'relative' }}>
            <Cover url={m.cover_url || m.logo_url} />
            {m.has_plan && <span className="badge" style={{ position: 'absolute', left: 10, top: 10, background: 'rgba(0,0,0,.6)', color: '#fff' }}><I n="cube" size={12} /> 3D xarita</span>}
          </div>
          <div style={{ padding: 14 }}>
            <div className="between"><b className="ellipsis" style={{ fontSize: 17 }}>{m.name}</b>{m.rating_count > 0 && <span>★ {num(m.rating).toFixed(1)}</span>}</div>
            <div className="faint ellipsis" style={{ fontSize: 13, marginTop: 3 }}>{m.category || 'Sanatoriya'}{m.distance_km != null ? ` · ${m.distance_km} km` : ''} · {m.address}</div>
            {m.amenities?.length > 0 && <div className="faint ellipsis" style={{ fontSize: 12, marginTop: 3 }}>{m.amenities.slice(0, 4).join(' · ')}</div>}
            <div className="between" style={{ marginTop: 8 }}>
              {m.min_price != null ? <span><b>{formatPrice(m.min_price)}</b> <span className="faint" style={{ fontSize: 13 }}>/ kecha dan</span></span> : <span className="faint">Xonalar hali qo'shilmagan</span>}
              <span className="badge blue">Bron qilish</span>
            </div>
          </div>
        </div>
      ))}
      <div style={{ height: 70 }} />
      <ResortNav />
    </Page>
  );
}

export function ResortMap() {
  const navigate = useNavigate();
  const [here, setHere] = useState(undefined);
  const [rows, setRows] = useState([]);
  const [picked, setPicked] = useState(null);
  const [focus, setFocus] = useState(null);
  useEffect(() => { myPoint().then(setHere); }, []);
  useEffect(() => {
    if (here === undefined) return;
    api.get('/market/merchants', { params: { section: 'resort', lat: here?.lat, lng: here?.lng } }).then(({ data }) => setRows(data)).catch(() => setRows([]));
  }, [here]);
  useEffect(() => { if (!here && rows.length) setFocus({ lat: rows[0].lat, lng: rows[0].lng, ts: Date.now() }); }, [here, rows]);
  const markers = useMemo(() => [
    ...rows.map((m) => ({ id: m.id, type: 'resort', lat: m.lat, lng: m.lng, title: m.name })),
    ...(here ? [{ type: 'pickup', lat: here.lat, lng: here.lng }] : []),
  ], [rows, here]);
  const m = rows.find((x) => x.id === picked);
  if (here === undefined) return <Page title="Xarita" back={false}><Spinner /><ResortNav /></Page>;
  return (
    <div className="page" style={{ padding: 0, height: '100vh', position: 'relative', overflow: 'hidden' }}>
      <YandexMap center={here} zoom={11} focus={focus} markers={markers} style={{ position: 'absolute', inset: 0 }}
        onMarkerClick={(x) => { const r = rows.find((y) => y.id === x.id); if (r) { setPicked(r.id); setFocus({ lat: r.lat, lng: r.lng, ts: Date.now() }); } }} />
      <div className="card row" style={{ position: 'absolute', top: 'calc(10px + env(safe-area-inset-top))', left: 12, right: 12, zIndex: 5, padding: '10px 14px', boxShadow: '0 6px 20px rgba(0,0,0,.16)' }}>
        <I n="map" size={18} color="var(--primary)" />
        <b className="grow">Sanatoriyalar xaritasi</b>
        <span className="faint">{rows.length} ta</span>
      </div>
      <div style={{ position: 'absolute', left: 12, right: 12, bottom: 'calc(84px + env(safe-area-inset-bottom))', zIndex: 5 }}>
        {m ? (
          <div className="card clickable row" style={{ margin: 0, boxShadow: '0 8px 24px rgba(0,0,0,.2)' }} onClick={() => navigate(`/resort/${m.id}`)}>
            <Thumb url={m.logo_url || m.cover_url} size={56} />
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="bold ellipsis">{m.name}</div>
              <div className="faint ellipsis" style={{ fontSize: 13 }}>{m.category || 'Sanatoriya'}{m.distance_km != null ? ` · ${m.distance_km} km` : ''}</div>
              <div className="row" style={{ gap: 6, marginTop: 4 }}>
                {m.min_price != null && <span className="badge blue">{formatPrice(m.min_price)} / kecha dan</span>}
                {m.has_plan && <span className="badge green">3D xarita</span>}
              </div>
            </div>
            <I n="next" size={20} />
          </div>
        ) : (
          <div className="chips">
            {rows.map((r) => <button key={r.id} className="chip" style={{ background: 'var(--card)' }} onClick={() => { setPicked(r.id); setFocus({ lat: r.lat, lng: r.lng, ts: Date.now() }); }}>{r.name}</button>)}
          </div>
        )}
      </div>
      <ResortNav />
    </div>
  );
}

export function ResortPage() {
  const { resortId } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { toast } = useAppStore();
  const today = iso(new Date());
  const [m, setM] = useState(null);
  const [cin, setCin] = useState(addDays(today, 1));
  const [cout, setCout] = useState(addDays(today, 3));
  const [guests, setGuests] = useState(2);
  const [rooms, setRooms] = useState(null);
  const [pick, setPick] = useState(null);
  const [view3d, setView3d] = useState(false);
  const building = params.get('building');
  const buildingLabel = params.get('label');
  useEffect(() => {
    api.get(`/market/merchants/${resortId}`).then(({ data }) => setM(data)).catch((e) => toast('Xatolik', apiError(e), 'error'));
  }, [resortId, toast]);
  const valid = cin >= today && cout > cin && nightsOf(cin, cout) <= 60;
  useEffect(() => {
    if (!valid) return;
    setRooms(null);
    api.get(`/resorts/${resortId}/rooms`, { params: { check_in: cin, check_out: cout, guests } })
      .then(({ data }) => setRooms(data)).catch((e) => { setRooms([]); toast('Xatolik', apiError(e), 'error'); });
  }, [resortId, cin, cout, guests, valid, toast]);
  // 3D xaritada "Xonalarni ko'rish" — shu bino xonalari
  useEffect(() => {
    if (!view3d) return undefined;
    const on = (e) => {
      if (e.data?.type === 'rooms' && e.data.building) {
        setView3d(false);
        setParams({ building: e.data.building, ...(e.data.label ? { label: e.data.label } : {}) }, { replace: true });
      } else if (e.data?.type === 'unit' && e.data.unit) {
        // Qavat sxemasidan aniq xona — bron oynasi shu xona bilan
        const u = e.data.unit;
        const r = (rooms || []).find((x) => x.id === u.room_id);
        setView3d(false);
        if (r) setPick({ room: r, need: 1, unit: u });
      }
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, [view3d, setParams, rooms]);
  if (!m) return <Page title="Sanatoriya"><Spinner /></Page>;
  const list = (rooms || []).filter((r) => !building || r.building === building);
  const nights = nightsOf(cin, cout);
  const dark = document.documentElement.classList.contains('dark') || window.Telegram?.WebApp?.colorScheme === 'dark';
  return (
    <Page title={m.name} sub={`${m.category || 'Sanatoriya'}${m.distance_km != null ? ` · ${m.distance_km} km` : ''}`}>
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}><Cover url={m.cover_url || m.logo_url} height={190} /></div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        {m.rating_count > 0 && <span className="badge orange">★ {num(m.rating).toFixed(1)} · {m.rating_count} baho</span>}
        <span className="badge gray">Kirish {hm(m.check_in_time) || '14:00'} · chiqish {hm(m.check_out_time) || '12:00'}</span>
      </div>
      <div className="row" style={{ gap: 8, marginBottom: 12, whiteSpace: 'nowrap' }}>
        {m.has_plan && <button className="btn grow" onClick={() => setView3d(true)}><I n="cube" size={18} /> 3D xarita</button>}
        <a className="btn ghost grow" href={`https://yandex.uz/maps/?rtext=~${m.lat},${m.lng}&rtt=auto`} target="_blank" rel="noreferrer"><I n="nav" size={16} /> Yo'l</a>
        {m.phone && <a className="btn ghost grow" href={`tel:${m.phone}`}><I n="phone" size={16} /> Qo'ng'iroq</a>}
      </div>
      <div className="faint" style={{ marginBottom: 8 }}><I n="pin" size={14} /> {m.address}</div>
      {m.description && <p style={{ marginTop: 0 }}>{m.description}</p>}
      {m.amenities?.length > 0 && <div className="chips" style={{ flexWrap: 'wrap', marginBottom: 12 }}>{m.amenities.map((a) => <span key={a} className="badge green">{a}</span>)}</div>}

      <div className="card">
        <div className="row" style={{ gap: 10 }}>
          <Field label="Kelish"><input className="input" type="date" value={cin} min={today} onChange={(e) => { setCin(e.target.value); if (e.target.value >= cout) setCout(addDays(e.target.value, 1)); }} /></Field>
          <Field label="Ketish"><input className="input" type="date" value={cout} min={addDays(cin, 1)} max={addDays(cin, 60)} onChange={(e) => setCout(e.target.value)} /></Field>
        </div>
        <div className="between">
          <span>{valid ? `${nights} kecha` : "Sanalarni to'g'ri tanlang"}</span>
          <span className="row" style={{ gap: 10 }}>
            Mehmon
            <button className="close-btn" onClick={() => setGuests(Math.max(1, guests - 1))}>−</button>
            <b>{guests}</b>
            <button className="close-btn" onClick={() => setGuests(Math.min(20, guests + 1))}>+</button>
          </span>
        </div>
      </div>

      <div className="between" style={{ margin: '14px 0 8px' }}>
        <h3 style={{ margin: 0 }}>Xona turlari</h3>
        {building && <button className="chip active" onClick={() => setParams({}, { replace: true })}>{buildingLabel || building} ✕</button>}
      </div>
      {valid && rooms === null && <Spinner />}
      {rooms && list.length === 0 && <Empty icon="bed" title="Xona topilmadi" text={building ? 'Bu binoda xona turi kiritilmagan' : "Sanatoriya hali xona turlarini qo'shmagan"} />}
      {list.map((r) => {
        const need = Math.ceil(guests / Math.max(1, r.capacity));
        const free = r.free ?? r.quantity;
        const ok = free >= need;
        return (
          <div key={r.id} className="card" style={{ padding: 0, overflow: 'hidden' }}>
            {r.image_url && <img src={r.image_url} alt="" style={{ width: '100%', height: 160, objectFit: 'cover', display: 'block' }} />}
            <div style={{ padding: 14 }}>
              <div className="between"><b>{r.name}</b><span><b>{formatPrice(r.price)}</b> <span className="faint" style={{ fontSize: 12 }}>/ kecha</span></span></div>
              <div className="faint" style={{ fontSize: 13, marginTop: 4 }}>{r.capacity} kishigacha{need > 1 ? ` · ${guests} kishiga ${need} ta xona` : ''}</div>
              {r.amenities?.length > 0 && <div className="faint" style={{ fontSize: 12, marginTop: 3 }}>{r.amenities.join(' · ')}</div>}
              {r.description && <div style={{ fontSize: 13, marginTop: 6 }}>{r.description}</div>}
              <div className="between" style={{ marginTop: 10 }}>
                <div>
                  {r.total != null && <b>{formatPrice(num(r.total) * need)} · {r.nights} kecha</b>}
                  <div style={{ fontSize: 12, color: ok ? 'var(--green, #16a34a)' : 'var(--red, #e5484d)' }}>{free > 0 ? `${free} ta xona bo'sh` : "Bo'sh xona yo'q"}</div>
                </div>
                <button className="btn" disabled={!ok || !valid} onClick={() => setPick({ room: r, need })}>Tanlash</button>
              </div>
            </div>
          </div>
        );
      })}
      {pick && <BookModal resortId={resortId} room={pick.room} need={pick.need} unit={pick.unit} cin={cin} cout={cout} guests={guests}
        onClose={() => setPick(null)} onDone={(b) => navigate(`/resort/bookings/${b.id}`)} />}
      {view3d && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 300, background: 'var(--bg)' }}>
          <iframe title="3D xarita" src={`/api/resorts/${m.id}/view?top=52${dark ? '&dark=1' : ''}${valid ? `&ci=${cin}&co=${cout}` : ''}`} style={{ width: '100%', height: '100%', border: 0, display: 'block' }} />
          <button className="close-btn" onClick={() => setView3d(false)}
            style={{ position: 'absolute', top: 'calc(12px + env(safe-area-inset-top))', left: 12, width: 44, height: 44, background: 'var(--card)', boxShadow: '0 4px 14px rgba(0,0,0,.2)' }}>
            <I n="back" size={22} />
          </button>
        </div>
      )}
    </Page>
  );
}

function BookModal({ resortId, room, need, unit, cin, cout, guests, onClose, onDone }) {
  const { toast } = useAppStore();
  const free = room.free ?? room.quantity;
  const [count, setCount] = useState(unit ? 1 : Math.min(need, Math.max(1, free)));
  const [phone, setPhone] = useState('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const nights = nightsOf(cin, cout);
  const submit = async () => {
    setBusy(true);
    try {
      const { data } = await api.post('/resorts/bookings', {
        room_id: room.id, check_in: cin, check_out: cout, guests, rooms: count, unit_ids: unit ? [unit.id] : [], phone: phone.trim() || null, comment: comment.trim() || null,
      });
      toast('Bron yuborildi', 'Sanatoriya tasdiqlagach xabar olasiz');
      onDone(data);
    } catch (e) { toast('Xatolik', apiError(e), 'error'); } finally { setBusy(false); }
  };
  void resortId;
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ marginTop: 0 }}>{room.name}</h3>
        <div className="faint" style={{ marginBottom: 12 }}>{dayText(cin)} – {dayText(cout)} · {nights} kecha · {guests} kishi</div>
        {unit ? (
          <div className="between card" style={{ background: 'var(--fill)', marginBottom: 12 }}>
            <b>{unit.number}-xona · {unit.building} korpus</b>
            {guests > room.capacity ? <span style={{ color: 'var(--red)', fontSize: 13 }}>{room.capacity} kishigacha</span> : null}
          </div>
        ) : <div className="between" style={{ marginBottom: 12 }}>
          <span>Xonalar soni</span>
          <span className="row" style={{ gap: 10 }}>
            <button className="close-btn" onClick={() => setCount(Math.max(need, count - 1))}>−</button>
            <b>{count}</b>
            <button className="close-btn" onClick={() => setCount(Math.min(Math.max(need, free), count + 1))}>+</button>
          </span>
        </div>}
        <Field label="Telefon (ixtiyoriy)"><input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" maxLength={20} placeholder="Profildagi raqam ishlatiladi" /></Field>
        <Field label="Izoh"><textarea className="input" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} placeholder="Kelish vaqti, istaklar…" /></Field>
        <div className="between card" style={{ background: 'var(--fill)' }}><span>Jami</span><b>{formatPrice(num(room.price) * nights * count)}</b></div>
        <div className="faint" style={{ fontSize: 12, margin: '8px 0 12px' }}>To'lov sanatoriyaga joyida qilinadi.</div>
        <button className="btn block" disabled={busy} onClick={submit}><I n="check" size={18} /> Bron qilish</button>
      </div>
    </div>
  );
}

export function ResortBookings() {
  const navigate = useNavigate();
  const [rows, setRows] = useState(null);
  useEffect(() => { api.get('/resorts/bookings/my').then(({ data }) => setRows(data)).catch(() => setRows([])); }, []);
  return (
    <Page title="Bronlarim" back={false}>
      {rows === null && <Spinner />}
      {rows?.length === 0 && <Empty icon="bed" title="Hali bron yo'q" text="Sanatoriyadan xona tanlab bron qiling"
        action={<button className="btn" onClick={() => navigate('/resort')}>Sanatoriyalarga o'tish</button>} />}
      {rows?.map((b) => (
        <div key={b.id} className="card clickable row" onClick={() => navigate(`/resort/bookings/${b.id}`)}>
          <Thumb url={b.room_image || b.logo_url} size={48} />
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="bold ellipsis">{b.merchant_name}</div>
            <div className="faint ellipsis">{b.room_name}{b.unit_numbers?.length ? ` (${b.unit_numbers.join(', ')}-xona)` : ''} · {dayText(b.check_in)} – {dayText(b.check_out)}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <b>{formatPrice(b.total)}</b><br />
            <span className={`badge ${TONE[b.status]}`}>{b.status === 'completed' && !b.rated ? 'Baholang' : b.status_name}</span>
          </div>
        </div>
      ))}
      <div style={{ height: 70 }} />
      <ResortNav />
    </Page>
  );
}

export function ResortBooking() {
  const { bookingId } = useParams();
  const navigate = useNavigate();
  const { toast } = useAppStore();
  const [b, setB] = useState(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [stars, setStars] = useState(0);
  const [review, setReview] = useState('');
  const load = () => api.get(`/resorts/bookings/${bookingId}`).then(({ data }) => setB(data)).catch((e) => toast('Xatolik', apiError(e), 'error'));
  useEffect(() => {
    load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 20000);
    return () => clearInterval(t);
  }, [bookingId]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (path, body, msg) => {
    setBusy(true);
    try { await api.post(`/resorts/bookings/${bookingId}/${path}`, body); toast(msg, ''); setCancelOpen(false); await load(); } catch (e) { toast('Xatolik', apiError(e), 'error'); } finally { setBusy(false); }
  };
  if (!b) return <Page title="Bron"><Spinner /></Page>;
  const started = b.check_in.slice(0, 10) <= iso(new Date());
  const canCancel = b.status === 'pending' || (b.status === 'confirmed' && !started);
  const rows = [
    ['Xona', `${b.room_name} × ${b.rooms}`],
    ...(b.units?.length ? [['Xona raqami', b.units.map((u) => `${u.number}${u.building ? ` (${u.building})` : ''}`).join(', ')]] : []),
    ['Kelish', `${dayText(b.check_in)}, ${hm(b.check_in_time) || '14:00'} dan`],
    ['Ketish', `${dayText(b.check_out)}, ${hm(b.check_out_time) || '12:00'} gacha`],
    ['Mehmonlar', `${b.guests} kishi · ${b.nights} kecha`],
    ['Narx', `${formatPrice(b.price)} / kecha`],
    ['Jami', formatPrice(b.total)],
  ];
  return (
    <Page title={`Bron #${b.id}`} sub={b.merchant_name}>
      <div className="card">
        <div className="between" style={{ marginBottom: 8 }}><b>{b.merchant_name}</b><span className={`badge ${TONE[b.status]}`}>{b.status_name}</span></div>
        {rows.map(([k, v]) => <div key={k} className="between" style={{ padding: '5px 0' }}><span className="faint">{k}</span><b>{v}</b></div>)}
        <div className="faint" style={{ fontSize: 12, marginTop: 6 }}>To'lov sanatoriyaga joyida qilinadi · {formatDateTime(b.created_at)}</div>
        {b.merchant_note && <div style={{ marginTop: 8 }}><b>Sanatoriya:</b> {b.merchant_note}</div>}
        {b.cancel_reason && <div style={{ marginTop: 8, color: 'var(--red, #e5484d)' }}>Sabab: {b.cancel_reason}</div>}
      </div>
      <div className="row" style={{ gap: 8, marginBottom: 12 }}>
        {b.merchant_phone && <a className="btn ghost grow" href={`tel:${b.merchant_phone}`}><I n="phone" size={16} /> Qo'ng'iroq</a>}
        <a className="btn ghost grow" href={`https://yandex.uz/maps/?rtext=~${b.lat},${b.lng}&rtt=auto`} target="_blank" rel="noreferrer"><I n="nav" size={16} /> Yo'l</a>
        <button className="btn ghost grow" onClick={() => navigate(`/resort/${b.merchant_id}`)}>Sahifa</button>
      </div>
      {b.status === 'completed' && !b.rating && (
        <div className="card">
          <b>Dam olish qanday o'tdi?</b>
          <Stars value={stars} onChange={setStars} />
          <textarea className="input" rows={2} value={review} onChange={(e) => setReview(e.target.value)} placeholder="Fikringiz (ixtiyoriy)" maxLength={500} />
          <button className="btn block" style={{ marginTop: 10 }} disabled={!stars || busy} onClick={() => act('rate', { stars, comment: review.trim() || null }, 'Rahmat!')}>Baholash</button>
        </div>
      )}
      {b.rating && <div className="card">Bahoyingiz: {'★'.repeat(b.rating)}{b.review ? ` — ${b.review}` : ''}</div>}
      {canCancel && (cancelOpen ? (
        <div className="card">
          <Field label="Bekor qilish sababi"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="Masalan: rejalar o'zgardi" /></Field>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn ghost grow" onClick={() => setCancelOpen(false)}>Ortga</button>
            <button className="btn red grow" disabled={busy} onClick={() => act('cancel', { note: reason.trim() || null }, 'Bron bekor qilindi')}>Bekor qilish</button>
          </div>
        </div>
      ) : <button className="btn ghost block" style={{ color: 'var(--red, #e5484d)' }} onClick={() => setCancelOpen(true)}>Bronni bekor qilish</button>)}
    </Page>
  );
}
