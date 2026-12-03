import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../services/api';
import { I } from '../../components/icons';
import { Badge, Btn, Header, Input, SearchInput, Tabs, errText, fmtDate, fmtMoney, toast } from '../../components/ui';
import { UserDrawer } from '../Users';

/**
 * Ijrochilar xaritasi: taksi, po'putchi, yuk va texnika egalari hozir qayerda.
 * Ma'lumot har 10 soniyada yangilanadi; ko'p belgilar guruhlanadi (klaster).
 * Haydovchini tanlab, kunlik yurgan yo'lini xaritada chiziq qilib ko'rish mumkin.
 */
const REFRESH_MS = 10000;
const KINDS = [['all', 'Hammasi'], ['taxi', 'Taksi'], ['carpool', "Po'putchi"], ['cargo', 'Yuk'], ['equipment', 'Texnika']];
const KIND_LETTER = { taxi: 'T', carpool: 'P', cargo: 'Y', equipment: 'X' };
const KIND_NAME = { taxi: 'Taksi', carpool: "Po'putchi", cargo: 'Yuk tashish', equipment: 'Maxsus texnika' };
const STATUS = {
  free: { label: "Bo'sh", color: '#1a7f43', badge: 'green' },
  busy: { label: 'Buyurtmada', color: '#7b1e3a', badge: 'red' },
  stale: { label: "Aloqa yo'q", color: '#c47a12', badge: 'orange' },
  offline: { label: 'Oflayn', color: '#8a8a85', badge: 'gray' },
};
const ORDER_STATUS = { accepted: "Yo'lovchi oldiga ketyapti", driver_arrived: 'Yetib kelgan, kutyapti', in_progress: 'Safarda' };
const CENTER = [41.0694, 71.8237]; // Chortoq

const icon = (status, kind, on) => {
  const c = STATUS[status]?.color || '#8a8a85';
  const s = on ? 40 : 32;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 32 32">`
    + `<circle cx="16" cy="16" r="13" fill="${c}" stroke="${on ? '#111' : '#fff'}" stroke-width="${on ? 3 : 2.5}"/>`
    + `<text x="16" y="20.5" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="13" fill="#fff">${KIND_LETTER[kind] || '•'}</text></svg>`;
  return { href: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, size: s };
};

const ago = (v) => {
  if (!v) return '—';
  const m = Math.round((Date.now() - new Date(String(v).replace(' ', 'T')).getTime()) / 60000);
  if (m < 1) return 'hozirgina';
  if (m < 60) return `${m} daqiqa oldin`;
  if (m < 1440) return `${Math.floor(m / 60)} soat oldin`;
  return fmtDate(v);
};
const today = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD (mahalliy)

let ymapsPromise = null;
function loadYmaps(key) {
  if (window.ymaps) return new Promise((res) => window.ymaps.ready(() => res(window.ymaps)));
  if (!ymapsPromise) {
    ymapsPromise = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = `https://api-maps.yandex.ru/2.1/?lang=uz_UZ&apikey=${encodeURIComponent(key)}`;
      s.async = true;
      s.onload = () => window.ymaps.ready(() => res(window.ymaps));
      s.onerror = () => { ymapsPromise = null; rej(new Error('Yandex xarita yuklanmadi')); };
      document.head.appendChild(s);
    });
  }
  return ymapsPromise;
}

export default function LiveMap() {
  const navigate = useNavigate();
  const box = useRef(null);
  const map = useRef(null);
  const om = useRef(null);
  const trackLayer = useRef(null);
  const fitted = useRef(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [kind, setKind] = useState('all');
  const [data, setData] = useState({ items: [], counts: {} });
  const [q, setQ] = useState('');
  const [onlyActive, setOnlyActive] = useState(true);
  const [sel, setSel] = useState(null);
  const [user, setUser] = useState(null);
  const [day, setDay] = useState(today());
  const [track, setTrack] = useState(null);

  // Xarita
  useEffect(() => {
    let dead = false;
    api.get('/map-config')
      .then(({ data: cfg }) => loadYmaps(cfg.yandex_key))
      .then((ymaps) => {
        if (dead || !box.current) return;
        map.current = new ymaps.Map(box.current, { center: CENTER, zoom: 12, controls: ['zoomControl', 'typeSelector', 'fullscreenControl'] },
          { suppressMapOpenBlock: true });
        om.current = new ymaps.ObjectManager({ clusterize: true, gridSize: 64, clusterDisableClickZoom: false });
        om.current.clusters.options.set({ preset: 'islands#invertedRedClusterIcons', clusterIconColor: '#7b1e3a' });
        om.current.objects.events.add('click', (e) => setSel(e.get('objectId')));
        map.current.geoObjects.add(om.current);
        setReady(true);
      })
      .catch((e) => setError(errText(e)));
    return () => {
      dead = true;
      if (map.current) { map.current.destroy(); map.current = null; }
    };
  }, []);

  // Ma'lumot (har 10 soniyada)
  const load = useCallback(() => {
    api.get('/live-map', { params: { kind } })
      .then(({ data: d }) => setData(d))
      .catch((e) => toast(errText(e), 'err'));
  }, [kind]);
  useEffect(() => {
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  const items = useMemo(() => {
    const s = q.trim().toLowerCase();
    return data.items.filter((i) => (!onlyActive || i.status !== 'offline')
      && (!s || `${i.name} ${i.phone} ${i.plate} ${i.vehicle}`.toLowerCase().includes(s)));
  }, [data.items, q, onlyActive]);
  const selected = data.items.find((i) => i.key === sel) || null;

  // Belgilarni chizish
  useEffect(() => {
    if (!ready || !om.current) return;
    om.current.removeAll();
    om.current.add({
      type: 'FeatureCollection',
      features: items.filter((i) => i.lat != null).map((i) => {
        const ic = icon(i.status, i.kind, i.key === sel);
        return {
          type: 'Feature', id: i.key, geometry: { type: 'Point', coordinates: [i.lat, i.lng] },
          properties: { hintContent: `${i.name} · ${i.plate || ''} · ${STATUS[i.status]?.label || ''}` },
          options: { iconLayout: 'default#image', iconImageHref: ic.href, iconImageSize: [ic.size, ic.size],
            iconImageOffset: [-ic.size / 2, -ic.size / 2], zIndex: i.key === sel ? 1000 : 1 },
        };
      }),
    });
    // Birinchi yuklashda barcha belgilar ko'rinadigan qilib
    if (!fitted.current && items.length) {
      fitted.current = true;
      const b = om.current.getBounds();
      if (b && items.length > 1) map.current.setBounds(b, { checkZoomRange: true, zoomMargin: 40 });
      else map.current.setCenter([items[0].lat, items[0].lng], 14);
    }
  }, [ready, items, sel]);

  // Yo'l chizig'i
  useEffect(() => {
    if (!ready || !map.current) return;
    if (trackLayer.current) { map.current.geoObjects.remove(trackLayer.current); trackLayer.current = null; }
    if (!track?.points?.length) return;
    const ymaps = window.ymaps;
    const coords = track.points.map((p) => [p[0], p[1]]);
    const g = new ymaps.GeoObjectCollection();
    g.add(new ymaps.Polyline(coords, {}, { strokeColor: '#7b1e3a', strokeWidth: 4, strokeOpacity: 0.85 }));
    g.add(new ymaps.Placemark(coords[0], { iconCaption: `Boshlanish ${track.points[0][2].slice(11, 16)}` }, { preset: 'islands#greenCircleDotIcon' }));
    const last = track.points[track.points.length - 1];
    g.add(new ymaps.Placemark(coords[coords.length - 1], { iconCaption: `Oxiri ${last[2].slice(11, 16)}` }, { preset: 'islands#redCircleDotIcon' }));
    map.current.geoObjects.add(g);
    trackLayer.current = g;
    map.current.setBounds(g.getBounds(), { checkZoomRange: true, zoomMargin: 40 });
  }, [ready, track]);

  const focus = (i) => {
    setSel(i.key);
    setTrack(null);
    if (map.current && i.lat != null) map.current.setCenter([i.lat, i.lng], Math.max(map.current.getZoom(), 15), { duration: 300 });
  };

  const showTrack = async () => {
    if (!selected?.driver_id) return;
    try {
      const { data: t } = await api.get(`/drivers/${selected.driver_id}/track`, { params: { day } });
      if (!t.points.length) toast("Bu kunda yo'l qayd etilmagan", 'err');
      setTrack(t);
    } catch (e) {
      toast(errText(e), 'err');
    }
  };

  const c = data.counts || {};
  return (
    <div>
      <Header title="Xarita" sub="Ijrochilar hozir qayerda — har 10 soniyada yangilanadi" right={
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {['free', 'busy', 'stale', 'offline'].map((s) => (
            <span key={s} className="map-legend"><i style={{ background: STATUS[s].color }} />{STATUS[s].label}: <b>{c[s] || 0}</b></span>
          ))}
        </div>
      } />
      <div className="map-layout card" style={{ padding: 0 }}>
        <aside className="map-side">
          <div style={{ padding: 12, display: 'grid', gap: 10, borderBottom: '1px solid var(--line)' }}>
            <Tabs value={kind} onChange={(k) => { setKind(k); setSel(null); setTrack(null); fitted.current = false; }} items={KINDS} />
            <SearchInput value={q} onChange={setQ} placeholder="Ism, telefon yoki raqam…" />
            <label className="faint" style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
              <input type="checkbox" checked={onlyActive} onChange={(e) => setOnlyActive(e.target.checked)} />
              Oflaynlarni yashirish
            </label>
          </div>

          {selected ? (
            <div className="map-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 16 }}>{selected.name || '—'}</div>
                  <div className="faint">{KIND_NAME[selected.kind]} · {selected.vehicle}</div>
                </div>
                <button className="btn ghost" onClick={() => { setSel(null); setTrack(null); }} title="Yopish"><I n="close" size={16} /></button>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <Badge color={STATUS[selected.status]?.badge}>{STATUS[selected.status]?.label}</Badge>
                {selected.plate && <Badge color="gray">{selected.plate}</Badge>}
                {selected.rating && <Badge color="gray">★ {Number(selected.rating).toFixed(1)}</Badge>}
                {selected.mock_gps > 0 && <Badge color="red">Soxta GPS: {selected.mock_gps} marta</Badge>}
              </div>
              {selected.mock_gps > 0 && (
                <div className="faint" style={{ fontSize: 13 }}>Oxirgi soxta GPS: {ago(selected.mock_gps_at)}</div>
              )}
              <div className="faint" style={{ fontSize: 13 }}>
                Joylashuv: {ago(selected.updated_at)}{selected.address ? ` · ${selected.address}` : ''}
              </div>
              {selected.order && (
                <div className="map-order" onClick={() => navigate(`/orders?id=${selected.order.id}`)}>
                  <b>#{selected.order.id} · {ORDER_STATUS[selected.order.status] || selected.order.status}</b>
                  <span>{selected.order.from} → {selected.order.to}</span>
                </div>
              )}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {selected.phone && <a className="btn ghost" href={`tel:${selected.phone}`}><I n="phone" size={15} />{selected.phone}</a>}
                {selected.user_id && <Btn kind="ghost" onClick={() => setUser(selected.user_id)}><I n="users" size={15} />Profil</Btn>}
                {selected.user_id && <Btn kind="ghost" onClick={() => navigate(`/chats?user=${selected.user_id}`)}><I n="chat" size={15} />Yozish</Btn>}
              </div>
              {selected.driver_id && (
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <Input type="date" value={day} max={today()} onChange={(e) => setDay(e.target.value)} style={{ flex: 1 }} />
                  <Btn onClick={showTrack}><I n="route" size={15} />Yurgan yo'li</Btn>
                </div>
              )}
              {track && (
                <div className="faint" style={{ fontSize: 13 }}>
                  {track.points.length} nuqta · {track.orders.length} ta buyurtma
                  {track.orders.length ? ` · ${fmtMoney(track.orders.reduce((a, o) => a + Number(o.final_price || 0), 0))}` : ''}
                  {' · '}<a href="#" onClick={(e) => { e.preventDefault(); setTrack(null); }}>tozalash</a>
                </div>
              )}
            </div>
          ) : null}

          <div className="map-list">
            {!items.length && <div className="faint" style={{ padding: 24, textAlign: 'center' }}>Xaritada hech kim yo'q</div>}
            {items.map((i) => (
              <button key={i.key} className={`map-item${sel === i.key ? ' on' : ''}`} onClick={() => focus(i)}>
                <span className="map-dot" style={{ background: STATUS[i.status]?.color }}>{KIND_LETTER[i.kind]}</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <b>{i.name || '—'}</b>
                  <small>{i.plate || ''} · {i.order ? `#${i.order.id} ${ORDER_STATUS[i.order.status] || ''}` : STATUS[i.status]?.label}</small>
                </span>
                <small className="faint">{ago(i.updated_at)}</small>
              </button>
            ))}
          </div>
        </aside>
        <div className="map-box">
          <div ref={box} style={{ position: 'absolute', inset: 0 }} />
          {error && <div className="map-error">{error}</div>}
        </div>
      </div>
      {user && <UserDrawer id={user} onClose={() => setUser(null)} onChanged={load} />}
    </div>
  );
}
