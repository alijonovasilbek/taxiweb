import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Link, useLocation } from 'react-router-dom';
import Dashboard from './pages/Dashboard';
import Drivers from './pages/Drivers';
import Orders from './pages/Orders';
import Payments from './pages/Payments';
import Reports from './pages/Reports';
import Tariffs from './pages/Tariffs';
import Login from './pages/Login';
import Users from './pages/Users';
import Vehicles from './pages/Vehicles';
import Carpool from './pages/Carpool';
import Requests from './pages/Requests';
import Services from './pages/Services';
import Places from './pages/Places';
import Audit from './pages/Audit';
import Chats from './pages/Chats';
import Balance from './pages/Balance';
import LiveMap from './pages/LiveMap';
import Market from './pages/Market';
import api from './services/api';
import { I } from './components/icons';
import { Mark } from './components/Logo';
import { Toasts } from './components/ui';

const NAV_ITEMS = [
  { path: '/', label: 'Dashboard', icon: 'dashboard' },
  { path: '/map', label: 'Xarita', icon: 'map' },
  { section: 'Platforma' },
  { path: '/users', label: 'Foydalanuvchilar', icon: 'users' },
  { path: '/vehicles', label: 'Transport va hujjatlar', icon: 'truck', badge: 'vehicles' },
  { path: '/services', label: 'Servislar va tariflar', icon: 'puzzle' },
  { path: '/places', label: 'Mashhur joylar', icon: 'pin' },
  { path: '/chats', label: 'Chatlar', icon: 'chat', badge: 'chats' },
  { path: '/balance', label: 'Balans', icon: 'wallet', badge: 'topups' },
  { path: '/audit', label: 'Jurnal', icon: 'shield' },
  { section: 'Servislar' },
  { path: '/carpool', label: "Po'puti", icon: 'route' },
  { path: '/requests', label: 'Yuk va texnika', icon: 'tractor' },
  { path: '/market', label: 'Market va dorixonalar', icon: 'shop', badge: 'shops' },
  { path: '/resorts', label: 'Sanatoriyalar', icon: 'bed', badge: 'resorts' },
  { path: '/xizmatlar', label: 'Xizmatlar', icon: 'services', badge: 'autos' },
  { section: 'Taksi' },
  { path: '/drivers', label: 'Haydovchilar', icon: 'car' },
  { path: '/orders', label: 'Buyurtmalar', icon: 'orders' },
  { path: '/payments', label: "To'lovlar", icon: 'card' },
  { path: '/tariffs', label: 'Tariflar', icon: 'coins' },
  { path: '/reports', label: 'Hisobotlar', icon: 'chart' },
];

const THEMES = [['auto', 'monitor', 'Avto'], ['light', 'sun', "Yorug'"], ['dark', 'moon', "Qorong'i"]];
function ThemeSwitch() {
  const [mode, setMode] = useState(() => { try { return localStorage.getItem('admin_theme') || 'auto'; } catch { return 'auto'; } });
  const pick = (m) => {
    setMode(m);
    try { localStorage.setItem('admin_theme', m); } catch { /* saqlanmasa ham ishlaydi */ }
    if (m === 'auto') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', m);
  };
  return (
    <div className="theme-seg" role="radiogroup" aria-label="Mavzu">
      {THEMES.map(([m, icon, label]) => (
        <button key={m} className={mode === m ? 'on' : ''} onClick={() => pick(m)} title={label} role="radio" aria-checked={mode === m}>
          <I n={icon} size={14} /><span>{label}</span>
        </button>
      ))}
    </div>
  );
}

/** Yon menyudagi sonlar: o'qilmagan chatlar va tekshirilmagan cheklar (har 20 soniyada) */
function useBadges() {
  const [b, setB] = useState({});
  useEffect(() => {
    const load = () => Promise.all([
      api.get('/support/threads').then(({ data }) => data.unread).catch(() => 0),
      api.get('/balance/topups', { params: { limit: 1 } }).then(({ data }) => data.pending).catch(() => 0),
      // Tekshiruvni kutayotgan transportlar (hujjatlari bilan)
      api.get('/vehicles', { params: { status: 'pending', limit: 1 } }).then(({ data }) => data.total).catch(() => 0),
      // Tasdiqlashni kutayotgan do'konlar
      api.get('/market/summary').then(({ data }) => data.sections).catch(() => null),
    ]).then(([chats, topups, vehicles, s]) => setB({
      chats, topups, vehicles,
      shops: (s?.market?.pending || 0) + (s?.pharmacy?.pending || 0), resorts: s?.resort?.pending || 0, autos: s?.auto?.pending || 0,
    }));
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, []);
  return b;
}

function Sidebar({ onLogout }) {
  const { pathname } = useLocation();
  const badges = useBadges();
  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark"><Mark size={34} /></span>
        <div>
          <div className="n">chortoq <em>taxi</em></div>
          <div className="s">Boshqaruv paneli</div>
        </div>
      </div>
      <nav className="side-scroll">
        {NAV_ITEMS.map((item) => item.section ? (
          <div key={item.section} className="side-section">{item.section}</div>
        ) : (
          <Link key={item.path} to={item.path} className={`side-link${(item.path === '/' ? pathname === '/' : pathname.startsWith(item.path)) ? ' active' : ''}`}>
            <span className="si"><I n={item.icon} size={16} /></span>{item.label}
            {item.badge && badges[item.badge] > 0 && <span className="side-badge">{badges[item.badge]}</span>}
          </Link>
        ))}
      </nav>
      <div className="side-foot">
        <ThemeSwitch />
        <button className="side-link" onClick={onLogout} style={{ width: '100%', border: 'none', background: 'none', cursor: 'pointer' }}>
          <span className="si"><I n="logout" size={16} /></span>Chiqish
        </button>
      </div>
    </aside>
  );
}

export default function App() {
  const [token, setToken] = useState(localStorage.getItem('taxigo_admin_token'));

  const handleLogout = () => {
    localStorage.removeItem('taxigo_admin_token');
    setToken(null);
  };

  if (!token) return <Login onLogin={setToken} />;

  return (
    <BrowserRouter basename="/admin">
      <div>
        <Sidebar onLogout={handleLogout} />
        <main className="main">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/drivers" element={<Drivers />} />
            <Route path="/orders" element={<Orders />} />
            <Route path="/payments" element={<Payments />} />
            <Route path="/tariffs" element={<Tariffs />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/users" element={<Users />} />
            <Route path="/vehicles" element={<Vehicles />} />
            <Route path="/services" element={<Services />} />
            <Route path="/places" element={<Places />} />
            <Route path="/audit" element={<Audit />} />
            <Route path="/chats" element={<Chats />} />
            <Route path="/balance" element={<Balance />} />
            <Route path="/map" element={<LiveMap />} />
            <Route path="/carpool" element={<Carpool />} />
            <Route path="/requests" element={<Requests />} />
            <Route path="/market" element={<Market kind="market" />} />
            <Route path="/resorts" element={<Market kind="resort" />} />
            <Route path="/xizmatlar" element={<Market kind="auto" />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
        <Toasts />
      </div>
    </BrowserRouter>
  );
}
