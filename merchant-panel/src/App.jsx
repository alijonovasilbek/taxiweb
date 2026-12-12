import React, { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { io } from 'socket.io-client';
import api, { TOKEN, logout } from './services/api';
import { I } from './components/icons';
import { Mark } from './components/Logo';
import { Toasts, toast } from './components/ui';
import Login from './pages/Login';
import Orders from './pages/Orders';
import Products from './pages/Products';
import { Apply, ShopSettings } from './pages/Shop';
import Staff from './pages/Staff';
import Stats from './pages/Stats';
import Balance from './pages/Balance';
import { ResortBookings, ResortMap, Rooms, Units } from './pages/Resort';
import { AutoHome, AutoPosts, AutoServices, AutoStats, isVeh } from './pages/Auto';

const SHOP_KEY = 'merchant_shop';

/** Yangi bron kelganda qisqa ovoz (brauzer ruxsat bersa) */
function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.25].forEach((t) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.2, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.2);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.2);
    });
  } catch { /* ovozsiz ham ishlaydi */ }
}

function Sidebar({ shops, shop, onPick, badge }) {
  const { pathname } = useLocation();
  const owner = shop?.my_role === 'owner';
  const resort = shop?.section === 'resort';
  const auto = shop?.section === 'auto';
  const items = auto ? [
    { path: '/', label: 'Bronlar', icon: 'calendar', badge },
    { path: '/services', label: 'Xizmatlar', icon: 'wrench' },
    { path: '/posts', label: isVeh(shop) ? 'Bokslar' : 'Joylar (ustalar)', icon: isVeh(shop) ? 'car' : 'users' },
    { path: '/stats', label: 'Hisobot', icon: 'chart' },
    owner && { path: '/settings', label: 'Servis', icon: 'shop' },
    { path: '/staff', label: 'Xodimlar', icon: 'users' },
    owner && { path: '/balance', label: 'Balans', icon: 'wallet' },
  ].filter(Boolean) : resort ? [
    { path: '/', label: 'Bronlar', icon: 'calendar', badge },
    { path: '/units', label: 'Xonalar', icon: 'hash' },
    { path: '/rooms', label: 'Xona turlari', icon: 'package' },
    { path: '/map', label: '3D xarita', icon: 'map' },
    owner && { path: '/settings', label: 'Sanatoriya', icon: 'shop' },
    { path: '/staff', label: 'Xodimlar', icon: 'users' },
    owner && { path: '/balance', label: 'Balans', icon: 'wallet' },
  ].filter(Boolean) : [
    { path: '/', label: 'Bronlar', icon: 'orders', badge },
    { path: '/products', label: 'Mahsulotlar', icon: 'package' },
    { path: '/stats', label: 'Hisobot', icon: 'chart' },
    owner && { path: '/settings', label: "Do'kon", icon: 'shop' },
    { path: '/staff', label: 'Xodimlar', icon: 'users' },
    owner && { path: '/balance', label: 'Balans', icon: 'wallet' },
    { path: '/new', label: "Yangi do'kon", icon: 'plus' },
  ].filter(Boolean);
  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark"><Mark size={34} /></span>
        <div>
          <div className="n">chortoq <em>market</em></div>
          <div className="s">{auto ? (isVeh(shop) ? 'Avtoservis kabineti' : 'Servis kabineti') : resort ? 'Sanatoriya kabineti' : "Do'kon kabineti"}</div>
        </div>
      </div>
      {shops.length > 1 && (
        <div className="shop-pick-wrap" style={{ padding: '0 14px 10px' }}>
          <select className="shop-pick" value={shop?.id || ''} onChange={(e) => onPick(Number(e.target.value))}>
            {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      )}
      <nav className="side-scroll">
        {items.map((item) => (
          <Link key={item.path} to={item.path}
            className={`side-link${(item.path === '/' ? pathname === '/' || pathname.startsWith('/orders') || pathname.startsWith('/bookings') || pathname.startsWith('/visits') : pathname.startsWith(item.path)) ? ' active' : ''}`}>
            <span className="si"><I n={item.icon} size={16} /></span>{item.label}
            {item.badge > 0 && <span className="side-badge">{item.badge}</span>}
          </Link>
        ))}
      </nav>
      <div className="side-foot">
        <button className="side-link" onClick={logout} style={{ width: '100%', border: 'none', background: 'none', cursor: 'pointer' }}>
          <span className="si"><I n="logout" size={16} /></span>Chiqish
        </button>
      </div>
    </aside>
  );
}

function Shell() {
  const [data, setData] = useState(null);
  // Xabardagi havola (?shop=…) — bron qaysi servisniki bo'lsa, o'shasi ochiladi
  const [shopId, setShopId] = useState(() => Number(new URLSearchParams(window.location.search).get('shop')) || Number(localStorage.getItem(SHOP_KEY)) || null);
  const [tick, setTick] = useState(0);

  const load = useCallback(() => api.get('/market/my-shops').then(({ data: d }) => setData(d))
    .catch((e) => toast(e?.response?.data?.detail || 'Yuklab bo\'lmadi', 'err')), []);
  useEffect(() => { load(); }, [load]);

  // Real vaqt: bronlar o'zgarsa ro'yxat yangilanadi, yangi bron — ovoz
  useEffect(() => {
    const s = io({ path: '/socket.io', auth: { token: localStorage.getItem(TOKEN) }, transports: ['websocket', 'polling'] });
    s.on('market_order', (p) => {
      if (p.status === 'pending') beep();
      setTick((t) => t + 1);
      load();
    });
    s.on('resort_booking', (p) => {
      if (p.status === 'pending') beep();
      setTick((t) => t + 1);
      load();
    });
    s.on('auto_visit', (p) => {
      if (p.status === 'pending') beep();
      setTick((t) => t + 1);
      load();
    });
    s.on('notification', (n) => { if (['market', 'resort', 'auto_merchant'].some((t) => n?.type?.startsWith(t))) toast(n.title); });
    return () => s.disconnect();
  }, [load]);

  if (!data) return <div style={{ padding: 40 }} className="muted">Yuklanmoqda…</div>;
  const shops = data.shops;
  const shop = shops.find((s) => s.id === shopId) || shops[0];
  const pick = (id) => { localStorage.setItem(SHOP_KEY, String(id)); setShopId(id); };

  if (!shops.length) {
    return (
      <main className="main" style={{ marginLeft: 0, maxWidth: 760, margin: '0 auto' }}>
        <Apply first onDone={(s) => { pick(s.id); return load(); }} />
        <Toasts />
      </main>
    );
  }
  const resort = shop.section === 'resort';
  const auto = shop.section === 'auto';
  const badge = auto ? shop.new_visits : resort ? shop.new_bookings : shop.new_orders;
  return (
    <div>
      <Sidebar shops={shops} shop={shop} onPick={pick} badge={badge} />
      <main className="main">
        {shop.status === 'pending' && <div className="notice orange"><b>Ariza ko'rib chiqilmoqda.</b> Administrator tasdiqlaguncha mijozlarga ko'rinmaydi. Bu vaqtda {auto ? `xizmatlar va ${isVeh(shop) ? 'bokslarni' : 'joylarni'}` : resort ? 'xona turlarini' : 'mahsulotlarni'} qo'shib qo'ying.</div>}
        {shop.status === 'rejected' && <div className="notice red"><b>Ariza rad etildi:</b> {shop.admin_note || 'sababini admin bilan aniqlang'}. Ma'lumotlarni to'g'rilab saqlasangiz, ariza qayta yuboriladi.</div>}
        {shop.status === 'blocked' && <div className="notice red"><b>{auto ? 'Servis' : "Do'kon"} bloklangan:</b> {shop.admin_note || 'administratorga murojaat qiling'}.</div>}
        {auto ? (
          <Routes>
            <Route path="/" element={<AutoHome key={shop.id} shop={shop} tick={tick} onChange={load} />} />
            <Route path="/visits/:vid" element={<AutoHome key={shop.id} shop={shop} tick={tick} onChange={load} />} />
            <Route path="/services" element={<AutoServices key={shop.id} shop={shop} />} />
            <Route path="/posts" element={<AutoPosts key={shop.id} shop={shop} />} />
            <Route path="/stats" element={<AutoStats key={shop.id} shop={shop} feePercent={data.settings.fee_percent} />} />
            <Route path="/settings" element={<ShopSettings key={shop.id} shop={shop} onSaved={load} />} />
            <Route path="/staff" element={<Staff shop={shop} />} />
            <Route path="/balance" element={<Balance feePercent={data.settings.fee_percent} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        ) : resort ? (
          <Routes>
            <Route path="/" element={<ResortBookings shop={shop} tick={tick} onChange={load} />} />
            <Route path="/bookings/:bid" element={<ResortBookings shop={shop} tick={tick} onChange={load} />} />
            <Route path="/units" element={<Units shop={shop} />} />
            <Route path="/rooms" element={<Rooms shop={shop} />} />
            <Route path="/map" element={<ResortMap shop={shop} />} />
            <Route path="/settings" element={<ShopSettings shop={shop} onSaved={load} />} />
            <Route path="/staff" element={<Staff shop={shop} />} />
            <Route path="/balance" element={<Balance feePercent={data.settings.fee_percent} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        ) : (
        <Routes>
          <Route path="/" element={<Orders shop={shop} tick={tick} onChange={load} />} />
          <Route path="/orders/:oid" element={<Orders shop={shop} tick={tick} onChange={load} />} />
          <Route path="/products" element={<Products shop={shop} />} />
          <Route path="/stats" element={<Stats shop={shop} feePercent={data.settings.fee_percent} />} />
          <Route path="/settings" element={<ShopSettings shop={shop} onSaved={load} />} />
          <Route path="/staff" element={<Staff shop={shop} />} />
          <Route path="/balance" element={<Balance feePercent={data.settings.fee_percent} />} />
          <Route path="/new" element={<Apply onDone={(s) => { pick(s.id); return load(); }} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        )}
      </main>
      <Toasts />
    </div>
  );
}

export default function App() {
  const [token, setToken] = useState(localStorage.getItem(TOKEN));
  useEffect(() => { window.Telegram?.WebApp?.ready?.(); window.Telegram?.WebApp?.expand?.(); }, []);
  if (!token) return <Login onLogin={setToken} />;
  return <BrowserRouter basename="/merchant"><Shell /></BrowserRouter>;
}
