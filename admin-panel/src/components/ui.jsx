import React from 'react';
import api from '../services/api';
import { I, Tile, GRAD } from './icons';

export const STATUS = {
  pending: ['Kutilmoqda', 'orange'], approved: ['Tasdiqlangan', 'green'], rejected: ['Rad etilgan', 'red'],
  blocked: ['Bloklangan', 'red'], open: ['Ochiq', 'orange'], assigned: ['Tayinlangan', 'blue'],
  in_progress: ['Bajarilmoqda', 'blue'], completed: ['Yakunlangan', 'green'], cancelled: ['Bekor', 'red'],
  expired: ['Muddati o\'tgan', 'gray'], active: ['Faol', 'green'], full: ['To\'lgan', 'orange'],
  departed: ['Yo\'lda', 'blue'], confirmed: ['Tasdiqlangan', 'green'], accepted: ['Qabul qilingan', 'green'],
  withdrawn: ['Qaytarilgan', 'gray'],
};

export const CATEGORY = {
  sedan: 'Yengil', minivan: 'Miniven', bus: 'Mikroavtobus', damas: 'Damas', labo: 'Labo',
  gazel: 'Gazel', isuzu: 'Isuzu', kamaz: 'KamAZ', dump_truck: 'Samosval', excavator: 'Ekskavator',
  bulldozer: 'Buldozer', crane: 'Avtokran', loader: 'Yuklagich', tractor: 'Traktor',
  concrete_mixer: 'Beton aralashtirgich',
};

export const SERVICE = { taxi: 'Taksi', carpool: 'Po\'puti', cargo: 'Yuk tashish', equipment: 'Spets texnika' };
export const SERVICE_TILE = {
  taxi: ['taxi', GRAD.taxi], carpool: ['users', GRAD.green], cargo: ['truck', GRAD.teal], equipment: ['tractor', GRAD.orange],
};

export const ROLE = { client: 'Mijoz', driver: 'Haydovchi', cargo: 'Yuk tashuvchi', equipment_owner: 'Texnika egasi', company: 'Kompaniya' };

export const fmtMoney = (v) => (v === null || v === undefined ? '—' : new Intl.NumberFormat('uz-UZ').format(Math.round(Number(v))) + ' so\'m');
export const fmtDate = (v) => (v ? new Date(String(v).replace(' ', 'T')).toLocaleString('uz-UZ', { dateStyle: 'short', timeStyle: 'short' }) : '—');

export function Badge({ children, color = 'gray' }) {
  return <span className={`badge ${color}`}>{children}</span>;
}

export function StatusBadge({ status }) {
  const [label, color] = STATUS[status] || [status, 'gray'];
  return <Badge color={color}>{label}</Badge>;
}

export function Rating({ value }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      <I n="star" size={14} color="#ff9f0a" style={{ fill: '#ffcc00' }} />{Number(value || 5).toFixed(1)}
    </span>
  );
}

export function Header({ title, right, sub }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      <div className="right">{right}</div>
    </div>
  );
}

export function Card({ children, style, className = '' }) {
  return <div className={`card ${className}`} style={style}>{children}</div>;
}

/** icon — ikonka nomi (icons.jsx), tile — fon gradienti (GRAD) */
export function Stat({ icon, label, value, tile = GRAD.burgundy, sub }) {
  return (
    <Card style={{ padding: 18 }}>
      <div className="stat">
        <Tile n={icon} bg={tile} size={44} icon={22} radius={11} />
        <div>
          <div className="v">{value}</div>
          <div className="l">{label}</div>
          {sub && <div className="s">{sub}</div>}
        </div>
      </div>
    </Card>
  );
}

/* ── Jadval: saralash (sarlavhani bosish) va Excel'ga (CSV) eksport ─────────────────────────────
   Ustunlar `render` bilan JSX qaytaradi — saralash/eksport uchun katakning ko'rinadigan matni olinadi
   (react-dom/server faqat kerak bo'lganda yuklanadi). */
const NUM = /^[-+]?\d+(?:[.,]\d+)?$/;
const DATE = /^(\d{1,2})[./](\d{1,2})[./](\d{2,4})(?:,?\s+(\d{1,2}):(\d{2}))?/;

function sortValue(text) {
  const t = String(text || '').trim();
  const d = t.match(DATE);
  if (d) {
    const y = d[3].length === 2 ? 2000 + Number(d[3]) : Number(d[3]);
    return [1, new Date(y, Number(d[2]) - 1, Number(d[1]), Number(d[4] || 0), Number(d[5] || 0)).getTime()];
  }
  const n = t.replace(/[\s  ]/g, '').replace(/(so['ʻ‘’]?m|%|★|#)/gi, '');
  if (NUM.test(n)) return [1, Number(n.replace(',', '.'))];
  return [0, t.toLowerCase()];
}

const blank = (t) => !t || /^[—–-]$/.test(String(t).trim());

function compareText(a, b) {
  if (blank(a) || blank(b)) return blank(a) - blank(b); // bo'sh katak doim oxirida
  const [ka, va] = sortValue(a);
  const [kb, vb] = sortValue(b);
  if (ka && kb) return va - vb;
  return String(va).localeCompare(String(vb), 'uz');
}

export async function cellTexts(columns, rows) {
  const { renderToStaticMarkup } = await import('react-dom/server');
  const parser = new DOMParser();
  return rows.map((r) => columns.map((c) => {
    try {
      const v = c.render ? c.render(r) : r[c.key];
      if (v === null || v === undefined || typeof v === 'boolean') return '';
      if (typeof v !== 'object') return String(v).trim();
      // DOMParser — rasmlar yuklanmaydi, skriptlar ishlamaydi
      const doc = parser.parseFromString(`<body>${renderToStaticMarkup(<>{v}</>)}</body>`, 'text/html');
      return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
    } catch {
      return '';
    }
  }));
}

/** Server sahifalab beradigan ro'yxatning hamma sahifalarini yig'adi (eksport uchun, ko'pi bilan `max` qator) */
export async function fetchAllPages(url, params = {}, key = 'items', max = 5000) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined));
  const out = [];
  for (let page = 1; page <= Math.ceil(max / 100); page += 1) {
    const { data } = await api.get(url, { params: { ...clean, page, limit: 100 } });
    const rows = data[key] || [];
    out.push(...rows);
    if (!rows.length || out.length >= (data.total ?? 0)) break;
  }
  return out.slice(0, max);
}

function downloadCsv(name, head, lines) {
  const esc = (v) => (/[";\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v);
  // Excel (uz/ru sozlamalarda) ";" ajratuvchini va UTF-8 BOM'ni to'g'ri o'qiydi
  const body = [head, ...lines].map((r) => r.map((x) => esc(x ?? '')).join(';')).join('\r\n');
  const blob = new Blob([`﻿${body}`], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export function Table({ columns, rows, empty = 'Ma\'lumot topilmadi', onRowClick, loading = false, exportName, fetchAll }) {
  const skeleton = loading && rows.length === 0;
  const [sort, setSort] = React.useState(null); // { i, dir: 1 | -1 }
  const [order, setOrder] = React.useState(null); // saralangan indekslar
  const [exporting, setExporting] = React.useState(false);
  const cols = React.useRef(columns);
  cols.current = columns;
  const sortable = (c) => c.sort !== false && typeof c.title === 'string' && c.title.trim() !== '' && c.title !== '#';

  React.useEffect(() => {
    if (!sort) { setOrder(null); return undefined; }
    let alive = true;
    cellTexts([cols.current[sort.i]], rows).then((t) => {
      if (!alive) return;
      const idx = rows.map((_, i) => i);
      idx.sort((a, b) => compareText(t[a][0], t[b][0]) * sort.dir);
      setOrder(idx);
    });
    return () => { alive = false; };
  }, [sort, rows]);

  const shown = order && order.length === rows.length ? order.map((i) => rows[i]) : rows;
  const clickHead = (i) => setSort((s) => (s && s.i === i ? (s.dir === 1 ? { i, dir: -1 } : null) : { i, dir: 1 }));

  const doExport = async () => {
    setExporting(true);
    try {
      const all = fetchAll ? await fetchAll() : shown;
      const use = cols.current.filter((c) => typeof c.title === 'string' && c.title.trim() !== '');
      const texts = await cellTexts(use, all);
      downloadCsv(exportName, use.map((c) => c.title), texts);
      toast(`${all.length} ta qator yuklab olindi`);
    } catch (e) {
      toast(errText(e), 'err');
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      {exportName && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
          <button type="button" className="btn ghost sm" disabled={exporting || (!rows.length && !fetchAll)} onClick={doExport}
            title="Excel'da ochiladigan CSV fayl">
            <I n="download" size={14} /> {exporting ? 'Tayyorlanmoqda…' : 'Excel'}
          </button>
        </div>
      )}
      <div className={`table-wrap${loading ? ' busy' : ''}`}>
        <table className="table">
          <thead>
            <tr>{columns.map((c, i) => {
              const on = sort && sort.i === i;
              const can = sortable(c);
              return (
                <th key={c.key || c.title || i} style={{ ...c.thStyle, ...(can ? { cursor: 'pointer', userSelect: 'none' } : {}) }}
                  onClick={can ? () => clickHead(i) : undefined} title={can ? 'Saralash' : undefined}
                  aria-sort={on ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                  {c.title}{on ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
                </th>
              );
            })}</tr>
          </thead>
          <tbody>
            {skeleton && Array.from({ length: 6 }, (_, i) => (
              <tr key={`sk${i}`}>{columns.map((c, j) => <td key={c.key || c.title || j}><span className="sk" style={{ width: `${40 + ((i * 17 + j * 23) % 50)}%` }} /></td>)}</tr>
            ))}
            {shown.map((r, i) => (
              <tr key={r.id ?? i} className={onRowClick ? 'clickable' : ''} onClick={onRowClick ? () => onRowClick(r) : undefined}>
                {columns.map((c, j) => (
                  <td key={c.key || c.title || j} style={c.style}>{c.render ? c.render(r) : r[c.key]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && rows.length === 0 && <div className="empty"><span className="ei"><I n="search" size={22} /></span>{empty}</div>}
      </div>
    </>
  );
}

/** Sahifa raqamlari: 1 … 4 5 [6] 7 8 … 20 */
function pageList(page, pages) {
  if (pages <= 9) return Array.from({ length: pages }, (_, i) => i + 1);
  const from = Math.max(2, Math.min(page - 2, pages - 5));
  const to = Math.min(pages - 1, Math.max(page + 2, 6));
  const out = [1];
  if (from > 2) out.push('l');
  for (let i = from; i <= to; i += 1) out.push(i);
  if (to < pages - 1) out.push('r');
  out.push(pages);
  return out;
}

/** Zamonaviy sahifalash: oraliq (1–20 / 245), sahifadagi qatorlar soni, raqamlar, sahifaga o'tish */
export function Pager({ page, total, limit = 20, onChange, onLimit, sizes = [10, 20, 50, 100] }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  const [jump, setJump] = React.useState('');
  const from = total ? (page - 1) * limit + 1 : 0;
  const to = Math.min(total, page * limit);
  const fmt = (n) => new Intl.NumberFormat('uz-UZ').format(n);
  const go = (p) => { const n = Math.min(pages, Math.max(1, p)); if (n !== page) onChange(n); };
  if (!total) return null;
  return (
    <nav className="pagination" aria-label="Sahifalash">
      <span className="info">{fmt(from)}–{fmt(to)} / {fmt(total)} ta</span>
      <div className="pages">
        <button className="pg" disabled={page <= 1} onClick={() => go(page - 1)} aria-label="Oldingi"><I n="prev" size={14} /></button>
        {pageList(page, pages).map((p) => (typeof p === 'string'
          ? <button key={p} className="pg gap" title={p === 'l' ? '5 sahifa orqaga' : '5 sahifa oldinga'}
              onClick={() => go(p === 'l' ? page - 5 : page + 5)}><span className="dots">•••</span><I n={p === 'l' ? 'prev' : 'next'} size={14} /></button>
          : <button key={p} className={`pg${p === page ? ' on' : ''}`} onClick={() => go(p)} aria-current={p === page ? 'page' : undefined}>{p}</button>))}
        <button className="pg" disabled={page >= pages} onClick={() => go(page + 1)} aria-label="Keyingi"><I n="next" size={14} /></button>
      </div>
      {onLimit && (
        <select className="pg-size" value={limit} onChange={(e) => onLimit(Number(e.target.value))} aria-label="Sahifadagi qatorlar">
          {[...new Set([...sizes, limit])].sort((x, y) => x - y).map((n) => <option key={n} value={n}>{n} / sahifa</option>)}
        </select>
      )}
      {pages > 10 && (
        <form className="pg-jump" onSubmit={(e) => { e.preventDefault(); if (jump) go(Number(jump)); setJump(''); }}>
          O'tish <input inputMode="numeric" value={jump} aria-label="Sahifa raqami"
            onChange={(e) => setJump(e.target.value.replace(/\D/g, ''))} />
        </form>
      )}
    </nav>
  );
}

/** Qidiruv maydoni (yozish to'xtagach 350 ms keyin onChange) */
export function SearchInput({ value, onChange, placeholder = 'Qidirish…', className = '' }) {
  const [v, setV] = React.useState(value || '');
  const first = React.useRef(true);
  React.useEffect(() => {
    if (first.current) { first.current = false; return undefined; }
    const t = setTimeout(() => onChange(v.trim()), 350);
    return () => clearTimeout(t);
  }, [v]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={`search ${className}`}>
      <I n="search" size={16} />
      <input className="field" value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} />
      {v && <button type="button" className="clear" onClick={() => setV('')} aria-label="Tozalash"><I n="close" size={12} stroke={2.6} /></button>}
    </div>
  );
}

/** Segment tablar (holatlar bo'yicha, sonlari bilan): items = [[qiymat, nom, son?], ...] */
export function Tabs({ value, onChange, items }) {
  return (
    <div className="tabs" role="tablist">
      {items.map(([v, label, n]) => (
        <button key={v || 'all'} role="tab" aria-selected={value === v} className={`tab${value === v ? ' on' : ''}`} onClick={() => onChange(v)}>
          {label}{n !== undefined && <span className="n">{n}</span>}
        </button>
      ))}
    </div>
  );
}

export function Switch({ on, onChange, disabled, title }) {
  return <button type="button" className={`switch${on ? ' on' : ''}`} disabled={disabled} title={title} aria-pressed={!!on}
    onClick={(e) => { e.stopPropagation(); onChange(!on); }} />;
}

const AV_COLORS = ['#b02a52', '#2563eb', '#13743d', '#b35c00', '#7c3aed', '#0e7c8c', '#101114'];
export function Person({ name, sub, id }) {
  const initials = (name || '?').split(' ').filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
  return (
    <div className="person">
      <span className="av" style={{ background: AV_COLORS[(id || initials.charCodeAt(0) || 0) % AV_COLORS.length] }}>{initials || '?'}</span>
      <div style={{ minWidth: 0 }}>
        <div className="nm">{name || '—'}</div>
        {sub && <div className="ph">{sub}</div>}
      </div>
    </div>
  );
}

export function Plate({ children }) {
  return children ? <span className="plate">{children}</span> : <span className="faint">—</span>;
}

/* ---- Toast: toast('Saqlandi') yoki toast(xato, 'err') ---- */
const toastSubs = new Set();
export function toast(text, kind = 'ok') {
  const item = { id: Math.random(), text, kind };
  toastSubs.forEach((f) => f(item));
}
export function Toasts() {
  const [items, setItems] = React.useState([]);
  React.useEffect(() => {
    const f = (it) => {
      setItems((x) => [...x, it]);
      setTimeout(() => setItems((x) => x.filter((y) => y.id !== it.id)), 3200);
    };
    toastSubs.add(f);
    return () => { toastSubs.delete(f); };
  }, []);
  return (
    <div className="toasts">
      {items.map((t) => <div key={t.id} className={`toast ${t.kind}`}><I n={t.kind === 'err' ? 'warn' : 'check'} size={16} />{t.text}</div>)}
    </div>
  );
}

/** Ro'yxat sahifasi: sahifa, limit va filtrlar (params), yuklash holati. key — javobdagi ro'yxat nomi */
export function useList(url, initial = {}, key = 'items') {
  const [params, setParams] = React.useState({ page: 1, limit: 20, ...initial });
  const [data, setData] = React.useState({ rows: [], total: 0, raw: {} });
  const [loading, setLoading] = React.useState(true);
  const [tick, setTick] = React.useState(0);
  const query = JSON.stringify(params);
  React.useEffect(() => {
    let alive = true;
    setLoading(true);
    const clean = Object.fromEntries(Object.entries(JSON.parse(query)).filter(([, v]) => v !== '' && v !== null && v !== undefined));
    api.get(url, { params: clean })
      .then(({ data: d }) => { if (alive) setData({ rows: d[key] || [], total: d.total || 0, raw: d }); })
      .catch((e) => { if (alive) toast(errText(e), 'err'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [url, key, tick, query]);
  const set = (patch) => setParams((p) => ({ ...p, page: 1, ...patch }));
  return {
    ...data, loading, params, set,
    setPage: (page) => setParams((p) => ({ ...p, page })),
    setLimit: (limit) => setParams((p) => ({ ...p, page: 1, limit })),
    reload: () => setTick((t) => t + 1),
  };
}

export function Btn({ kind = 'primary', children, style, className = '', ...props }) {
  return <button {...props} className={`btn ${kind} ${className}`} style={style}>{children}</button>;
}

export function Select({ value, onChange, options, placeholder }) {
  return (
    <select className="field" value={value || ''} onChange={(e) => onChange(e.target.value || null)}>
      {placeholder && <option value="">{placeholder}</option>}
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}

export function Input({ className = '', ...props }) {
  return <input {...props} className={`field ${className}`} />;
}

export function Drawer({ title, onClose, children }) {
  return (
    <div className="drawer-back" onClick={onClose}>
      <div className="drawer" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <h2>{title}</h2>
          <button className="close-btn" onClick={onClose} aria-label="Yopish"><I n="close" size={15} stroke={2.6} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Markazdagi oyna (forma uchun) */
export function Modal({ title, onClose, children, width = 480 }) {
  return (
    <div className="drawer-back" style={{ justifyContent: 'center', alignItems: 'center', zIndex: 150 }} onClick={onClose}>
      <div className="card" onClick={(e) => e.stopPropagation()}
        style={{ padding: 26, width, maxWidth: 'calc(100vw - 32px)', maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 24px 60px rgba(0,0,0,.22)' }}>
        <div className="drawer-head" style={{ marginBottom: 18 }}>
          <h2>{title}</h2>
          <button type="button" className="close-btn" onClick={onClose} aria-label="Yopish"><I n="close" size={15} stroke={2.6} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <label className="lbl">{label}</label>
      {children}
      {hint && <div style={{ fontSize: 11, color: 'var(--faint)', marginTop: 3 }}>{hint}</div>}
    </div>
  );
}

export function ErrorBox({ error }) {
  if (!error) return null;
  return <div style={{ background: 'var(--red-soft)', borderRadius: 8, padding: '10px 14px', marginBottom: 12, color: 'var(--red-ink)', fontSize: 13 }}>{error}</div>;
}

/** Backend xatosini o'qiladigan matnga aylantiradi (FastAPI 422 — ro'yxat) */
export const errText = (e) => {
  const d = e?.response?.data?.detail;
  if (Array.isArray(d)) return d.map((x) => x.msg?.replace(/^Value error, /, '')).join('; ');
  return d || e?.message || 'Xatolik yuz berdi';
};

export function KV({ rows }) {
  return (
    <div>
      {rows.filter(Boolean).map(([k, v]) => (
        <div key={k} className="kv-row"><span className="k">{k}</span><span className="v">{v ?? '—'}</span></div>
      ))}
    </div>
  );
}

/** Yuklash xatosi jim yutilmasin: foydalanuvchi sababini ko'rsin (`.catch(loadErr)`) */
export const loadErr = (e) => toast(`Yuklab bo'lmadi: ${errText(e)}`, 'err');
