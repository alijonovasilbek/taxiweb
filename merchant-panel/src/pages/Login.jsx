import React, { useEffect, useState } from 'react';
import { LogoTile } from '../components/Logo';
import { saveTokens } from '../services/api';

async function post(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Xatolik');
  return data;
}

function deviceId() {
  let id = localStorage.getItem('merchant_device');
  if (!id) {
    id = `web-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    localStorage.setItem('merchant_device', id);
  }
  return id;
}

/**
 * Kirish: Telegram ichida (bot tugmasi) — avtomatik; brauzerda — Chortoq login va paroli
 * (bot birinchi kirishda yuboradi, /parol buyrug'i — yangisi).
 */
export default function Login({ onLogin }) {
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const finish = (data) => {
    saveTokens(data);
    onLogin(data.access_token || data.token);
  };

  useEffect(() => {
    const initData = window.Telegram?.WebApp?.initData;
    if (!initData) return;
    setLoading(true);
    post('/api/auth/verify-telegram', { initData, role: 'passenger' })
      .then(finish)
      .catch((err) => { setError(err.message); setLoading(false); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true); setError('');
    try {
      finish(await post('/api/auth/app/password', { login: login.trim(), password, device_id: deviceId(), device_name: "Do'kon kabineti (veb)" }));
    } catch (err) { setError(err.message); setLoading(false); }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
      background: 'radial-gradient(900px 500px at 85% -10%, rgba(176,42,82,.45), transparent 60%), radial-gradient(700px 500px at 0% 110%, rgba(122,26,58,.5), transparent 60%), #101114' }}>
      <form onSubmit={submit} className="card" style={{ padding: 32, width: 400, maxWidth: '100%' }}>
        <div style={{ textAlign: 'center', marginBottom: 22 }}>
          <LogoTile size={60} />
          <h1 style={{ margin: '16px 0 4px', fontSize: 24 }}>Chortoq Market</h1>
          <div className="muted">Do'kon kabineti</div>
        </div>
        {error && <div className="login-err">{error}</div>}
        <label className="lbl">Login</label>
        <input className="field" value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" style={{ marginBottom: 12 }} />
        <label className="lbl">Parol</label>
        <input className="field" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" style={{ marginBottom: 18 }} />
        <button className="btn primary" style={{ width: '100%', justifyContent: 'center' }} disabled={loading || !login || !password}>
          {loading ? 'Kirilmoqda…' : 'Kirish'}
        </button>
        <div className="muted" style={{ fontSize: 12, marginTop: 16, lineHeight: 1.5 }}>
          Login va parol Chortoq botida: <b>@chortoqgotaxibot</b> → <b>/parol</b>. Botdagi «Kabinetda ochish» tugmasi
          orqali kirsangiz — parol kerak emas.
        </div>
      </form>
    </div>
  );
}
