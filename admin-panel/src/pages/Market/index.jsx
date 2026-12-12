import React, { useCallback, useEffect, useState } from 'react';
import api from '../../services/api';
import { I } from '../../components/icons';
import ResortPlan from './ResortPlan';
import MapPicker from '../../components/MapPicker';
import {
  Badge, Btn, Card, Drawer, Field, Header, Input, KV, Modal, Pager, Person, SearchInput, Stat, Switch, Table, Tabs,
  errText, fmtDate, fmtMoney, toast, useList, fetchAllPages, loadErr } from '../../components/ui';
import { ask } from '../../components/dialog';

/**
 * Chortoq Market — do'konlar marketplace'i: do'kon arizalarini tasdiqlash, mahsulotlarni yashirish,
 * bronlarni kuzatish va bekor qilish, kategoriyalar va platforma sozlamalari (foiz, yetkazish narxi).
 */
export default function Market() {
  const [tab, setTab] = useState('shops');
  const [sum, setSum] = useState(null);
  const loadSum = useCallback(() => api.get('/market/summary').then(({ data }) => setSum(data)).catch(loadErr), []);
  useEffect(() => { loadSum(); }, [loadSum]);
  return (
    <div>
      <Header title="Market, sanatoriya va xizmatlar" sub="Do'konlar, dorixonalar, sanatoriyalar, servislar (avtoservis, sartarosh, klinika…) va ularning bronlari" />
      {sum && (
        <div className="grid4" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 14, marginBottom: 18 }}>
          <Stat icon="shop" label="Faol do'konlar" value={sum.shops_active} sub={sum.shops_pending ? `${sum.shops_pending} ta ariza kutmoqda` : 'Yangi ariza yo\'q'} />
          <Stat icon="package" label="Mahsulotlar" value={sum.products} />
          <Stat icon="orders" label="Faol bronlar" value={sum.orders_active} sub={`Bugun yakunlangan: ${sum.completed_today}`} />
          <Stat icon="coins" label="30 kunlik savdo" value={fmtMoney(sum.gmv_30d)} sub={`Platforma daromadi: ${fmtMoney(sum.fees_30d)}`} />
        </div>
      )}
      <div style={{ marginBottom: 16 }}>
        <Tabs value={tab} onChange={setTab} items={[['shops', "Do'konlar", sum?.shops_pending], ['orders', 'Bronlar'], ['resort', 'Sanatoriya bronlari'], ['auto', 'Xizmat bronlari'],
          ['categories', 'Kategoriyalar'], ['banners', 'Bannerlar'], ['settings', 'Sozlamalar']]} />
      </div>
      {tab === 'shops' && <Shops onChange={loadSum} />}
      {tab === 'orders' && <Orders />}
      {tab === 'resort' && <ResortBookings />}
      {tab === 'auto' && <AutoVisits />}
      {tab === 'categories' && <Categories />}
      {tab === 'banners' && <Banners />}
      {tab === 'settings' && <Settings />}
    </div>
  );
}

const SHOP = { pending: ['Ariza', 'orange'], approved: ['Faol', 'green'], rejected: ['Rad etilgan', 'red'], blocked: ['Bloklangan', 'red'] };
const ORDER = {
  pending: ['Do\'kon javobini kutmoqda', 'orange'], changed: ['Mijoz roziligi kutilmoqda', 'orange'],
  confirmed: ['Tayyorlanmoqda', 'blue'], ready: ['Tayyor', 'blue'], delivering: ["Yo'lda", 'blue'],
  completed: ['Yakunlandi', 'green'], cancelled: ['Bekor qilindi', 'red'],
};
const DELIVERY = { pickup: "O'zi olib ketadi", platform: 'Kuryer', own: "Do'kon kuryeri" };
const ACTOR = { client: 'Mijoz', merchant: "Do'kon", courier: 'Kuryer', system: 'Tizim', admin: 'Admin' };
const time = (t) => String(t || '').slice(0, 5);
const SECTION_TABS = [['', 'Hammasi'], ['market', "Do'konlar"], ['pharmacy', 'Dorixonalar'], ['resort', 'Sanatoriyalar'], ['auto', 'Xizmatlar']];
const ORDER_SECTIONS = SECTION_TABS.filter(([k]) => !['resort', 'auto'].includes(k)); // ularning bronlari alohida tablarda
const SECTION_OPTIONS = <><option value="market">Market</option><option value="pharmacy">Dorixonalar</option><option value="resort">Sanatoriyalar</option><option value="auto">Xizmatlar (avtoservis, sartarosh, klinika…)</option></>;
const SectionBadge = ({ s }) => (s === 'pharmacy' ? <Badge color="green">Dorixona</Badge>
  : s === 'resort' ? <Badge color="blue">Sanatoriya</Badge> : s === 'auto' ? <Badge color="teal">Xizmat</Badge> : null);

function Shops({ onChange }) {
  const [status, setStatus] = useState('pending');
  const [section, setSection] = useState('');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => {
    setLoading(true);
    api.get('/market/merchants', { params: { status: status === 'all' ? undefined : status, q: q || undefined, section: section || undefined } })
      .then(({ data }) => setRows(data)).catch((e) => toast(errText(e), 'err')).finally(() => setLoading(false));
  }, [status, q, section]);
  useEffect(() => { load(); }, [load]);
  return (
    <>
      <div style={{ display: 'flex', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
        <Tabs value={status} onChange={setStatus} items={[['pending', 'Arizalar'], ['approved', 'Faol'], ['blocked', 'Bloklangan'], ['rejected', 'Rad etilgan'], ['all', 'Hammasi']]} />
        <Tabs value={section} onChange={setSection} items={SECTION_TABS} />
        <SearchInput value={q} onChange={setQ} placeholder="Nomi yoki telefon" />
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Btn kind="ghost" onClick={() => setAdding('resort')}><I n="plus" /> Sanatoriya qo'shish</Btn>
          <Btn kind="ghost" onClick={() => setAdding('auto')}><I n="plus" /> Servis qo'shish</Btn>
        </div>
      </div>
      <Table exportName="dokonlar" loading={loading} rows={rows} empty="Do'konlar yo'q" onRowClick={(m) => setOpen(m.id)}
        columns={[
          { title: "Do'kon", render: (m) => <div><b>{m.name}</b> <SectionBadge s={m.section} /><div className="muted" style={{ fontSize: 12 }}>{m.category || '—'}</div></div> },
          { title: 'Egasi', render: (m) => <Person id={m.owner_id} name={`${m.owner_name || ''} ${m.owner_last || ''}`.trim()} sub={m.owner_phone} /> },
          { title: 'Manzil', render: (m) => <span className="muted">{m.address}</span> },
          { title: 'Mahsulot / xizmat', render: (m) => m.products },
          { title: 'Bronlar', render: (m) => m.orders },
          { title: 'Reyting', render: (m) => (m.rating_count ? `★ ${Number(m.rating).toFixed(1)} (${m.rating_count})` : '—') },
          { title: 'Holat', render: (m) => { const [l, c] = SHOP[m.status] || [m.status, 'gray']; return <Badge color={c}>{l}</Badge>; } },
          { title: 'Sana', render: (m) => <span className="muted">{fmtDate(m.created_at)}</span> },
        ]} />
      {open && <ShopDrawer id={open} onClose={() => setOpen(null)} onDone={() => { load(); onChange(); }} />}
      {adding && <AddPlace kind={adding} onClose={() => setAdding(false)} onDone={(id) => { setAdding(false); setStatus('approved'); setSection(adding); onChange(); setOpen(id); }} />}
    </>
  );
}

function ShopDrawer({ id, onClose, onDone }) {
  const [m, setM] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const closePlan = useCallback(() => setPlanOpen(false), []);
  const load = useCallback(() => api.get(`/market/merchants/${id}`).then(({ data }) => { setM(data); setNote(data.admin_note || ''); })
    .catch((e) => toast(errText(e), 'err')), [id]);
  useEffect(() => { load(); }, [load]);
  const setStatus = async (status) => {
    if ((status === 'rejected' || status === 'blocked') && !note.trim()) return toast('Sababini yozing', 'err');
    setBusy(true);
    try {
      await api.put(`/market/merchants/${id}/status`, { status, note: note.trim() || null });
      toast('Saqlandi');
      await load();
      onDone();
    } catch (e) { toast(errText(e), 'err'); } finally { setBusy(false); }
  };
  const toggleProduct = async (p) => {
    try {
      await api.put(`/market/products/${p.id}`, { is_active: !p.is_active });
      load();
    } catch (e) { toast(errText(e), 'err'); }
  };
  if (!m) return <Drawer title="Do'kon" onClose={onClose}><div className="muted">Yuklanmoqda…</div></Drawer>;
  const [l, c] = SHOP[m.status] || [m.status, 'gray'];
  return (
    <Drawer title={m.name} onClose={onClose}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 14 }}>
        {m.logo_url ? <img src={m.logo_url} alt="" style={{ width: 56, height: 56, borderRadius: 12, objectFit: 'cover' }} />
          : <div className="app-icon" style={{ width: 56, height: 56, borderRadius: 12, background: 'var(--soft)' }}><I n="shop" size={24} /></div>}
        <div><Badge color={c}>{l}</Badge> <SectionBadge s={m.section} /><div className="muted" style={{ marginTop: 4 }}>{m.category || 'Kategoriya tanlanmagan'}</div></div>
      </div>
      {m.section === 'pharmacy' && (
        <div className={`notice ${m.license_no && m.license_link ? 'green' : 'orange'}`} style={{ marginBottom: 14 }}>
          <b>Litsenziya:</b> {m.license_no || 'raqam kiritilmagan'}{' · '}
          {m.license_link ? <a href={m.license_link} target="_blank" rel="noreferrer">hujjatni ochish</a>
            : 'hujjat yuklanmagan'}
          <div className="faint" style={{ fontSize: 12, marginTop: 4 }}>Tasdiqlashdan oldin litsenziya raqami va hujjatini tekshiring.</div>
        </div>
      )}
      <KV rows={[
        ['Egasi', `${m.owner_name || ''} ${m.owner_last || ''} · ${m.owner_phone || '—'}`],
        ["Do'kon telefoni", m.phone],
        ['Manzil', <a key="a" href={`https://yandex.uz/maps/?pt=${m.lng},${m.lat}&z=17`} target="_blank" rel="noreferrer">{m.address}</a>],
        ['Ish vaqti', `${time(m.work_from)} – ${time(m.work_to)}${m.break_from ? `, tanaffus ${time(m.break_from)}–${time(m.break_to)}` : ''}${m.is_open ? '' : ' (yopiq)'}`],
        ['Ish kunlari', (m.work_days || []).length === 7 ? 'Har kuni' : (m.work_days || []).map((d) => ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'][d - 1]).join(', ')],
        m.section !== 'auto' && ['Topshirish', [m.pickup && "O'zi olib ketadi", m.platform_delivery && 'Platforma kuryeri', m.own_delivery && `O'z kuryeri (${fmtMoney(m.own_delivery_fee)})`].filter(Boolean).join(', ')],
        m.section !== 'auto' && ['Minimal buyurtma', fmtMoney(m.min_order)],
        ['Tavsif', m.description],
        ['Yakunlangan bronlar', m.orders_done],
        ['Xodimlar', m.staff.map((s) => `${s.first_name} (${s.role === 'owner' ? 'egasi' : 'xodim'})`).join(', ')],
      ]} />
      <Field label="Izoh (rad etish yoki bloklash sababi — egasiga yuboriladi)">
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Masalan: manzil noto'g'ri" />
      </Field>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 20 }}>
        {m.status !== 'approved' && <Btn disabled={busy} onClick={() => setStatus('approved')}><I n="check" /> Tasdiqlash</Btn>}
        {m.status === 'pending' && <Btn kind="ghost" disabled={busy} onClick={() => setStatus('rejected')}><I n="close" /> Rad etish</Btn>}
        {m.status !== 'blocked' && m.status !== 'pending' && <Btn kind="red" disabled={busy} onClick={() => setStatus('blocked')}><I n="ban" /> Bloklash</Btn>}
      </div>
      {m.section === 'resort' && (
        <div className="notice" style={{ marginBottom: 18 }}>
          <b>3D hudud xaritasi</b>
          <div className="faint" style={{ fontSize: 12, margin: '4px 0 10px' }}>
            Binolar, yo'llar, basseynlar va boshqa obyektlarni chizing — mijozlar ilovada 3D ko'rinishda ko'radi.
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Btn onClick={() => setPlanOpen(true)}><I n="map" /> Rejani tahrirlash</Btn>
            <Btn kind="ghost" onClick={() => window.open(`/api/resorts/${m.id}/view`, '_blank')}><I n="eye" /> 3D ko'rish</Btn>
          </div>
        </div>
      )}
      {planOpen && <ResortPlan merchant={m} onClose={closePlan} />}
      {m.section === 'auto' && (
        <>
          <h3 style={{ margin: '0 0 8px' }}>Xizmatlar ({m.services.length})</h3>
          {!m.services.length && <div className="muted">Egasi hali xizmat kiritmagan — mijozlar bron qila olmaydi</div>}
          {m.services.map((s) => (
            <div key={s.id} className="kv-row"><span className="k">{s.name} · {s.duration_min} daqiqa{s.is_active ? '' : ' · yashirilgan'}</span>
              <span className="v">{s.price_type === 'inspect' ? "ko'rikdan keyin" : `${fmtMoney(s.price)}${s.price_type === 'from' ? ' dan' : ''}`}</span></div>
          ))}
          <h3 style={{ margin: '16px 0 8px' }}>{m.vehicle === false ? 'Joylar (ustalar)' : 'Bokslar'} ({m.posts.length})</h3>
          {m.posts.map((p) => <div key={p.id} className="kv-row"><span className="k">{p.name}</span><span className="v">{p.is_active ? 'Ochiq' : `Yopiq${p.note ? ` · ${p.note}` : ''}`}</span></div>)}
        </>
      )}
      {!['resort', 'auto'].includes(m.section) && <h3 style={{ margin: '0 0 8px' }}>Mahsulotlar ({m.products.length})</h3>}
      {!['resort', 'auto'].includes(m.section) && m.products.length === 0 && <div className="muted">Hali mahsulot qo'shilmagan</div>}
      {m.products.map((p) => (
        <div key={p.id} className="kv-row" style={{ alignItems: 'center', gap: 10 }}>
          {p.image_url ? <img src={p.image_url} alt="" style={{ width: 36, height: 36, borderRadius: 8, objectFit: 'cover' }} /> : <span style={{ width: 36 }} />}
          <span className="k" style={{ flex: 1 }}>{p.name}<div className="faint" style={{ fontSize: 11 }}>{p.section || ''}{p.in_stock ? '' : ' · yo\'q'}</div></span>
          <span className="v">{fmtMoney(p.price)} / {p.unit}</span>
          <Switch on={p.is_active} onChange={() => toggleProduct(p)} title={p.is_active ? 'Yashirish' : 'Ko\'rsatish'} />
        </div>
      ))}
    </Drawer>
  );
}

function Orders() {
  const list = useList('/market/orders', { status: 'active' });
  const [open, setOpen] = useState(null);
  return (
    <>
      <div style={{ display: 'flex', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
        <Tabs value={list.params.status} onChange={(v) => list.set({ status: v })}
          items={[['active', 'Faol'], ['completed', 'Yakunlangan'], ['cancelled', 'Bekor qilingan'], ['', 'Hammasi']]} />
        <Tabs value={list.params.section || ''} onChange={(v) => list.set({ section: v })} items={ORDER_SECTIONS} />
      </div>
      <Table exportName="market-buyurtmalar" fetchAll={() => fetchAllPages('/market/orders', list.params)} loading={list.loading} rows={list.rows} empty="Bronlar yo'q" onRowClick={(o) => setOpen(o.id)}
        columns={[
          { title: '#', render: (o) => <b>#{o.id}</b> },
          { title: "Do'kon", render: (o) => <span>{o.merchant_name} <SectionBadge s={o.section} /></span> },
          { title: 'Mijoz', render: (o) => <Person name={o.client_name} sub={o.client_phone} /> },
          { title: 'Summa', render: (o) => <b>{fmtMoney(o.total)}</b> },
          { title: 'Topshirish', render: (o) => <span>{DELIVERY[o.delivery_type]}{o.courier_name ? ` · ${o.courier_name}` : ''}</span> },
          { title: 'Holat', render: (o) => { const [l, c] = ORDER[o.status] || [o.status, 'gray']; return <Badge color={c}>{l}</Badge>; } },
          { title: 'Sana', render: (o) => <span className="muted">{fmtDate(o.created_at)}</span> },
        ]} />
      <Pager page={list.params.page} total={list.total} limit={list.params.limit} onChange={list.setPage} onLimit={list.setLimit} />
      {open && <OrderDrawer id={open} onClose={() => setOpen(null)} onDone={list.reload} />}
    </>
  );
}

function OrderDrawer({ id, onClose, onDone }) {
  const [o, setO] = useState(null);
  const [reason, setReason] = useState('');
  const load = useCallback(() => api.get(`/market/orders/${id}`).then(({ data }) => setO(data)).catch((e) => toast(errText(e), 'err')), [id]);
  useEffect(() => { load(); }, [load]);
  const cancel = async () => {
    if (reason.trim().length < 2) return toast('Sababini yozing', 'err');
    try {
      await api.post(`/market/orders/${id}/cancel`, { reason: reason.trim() });
      toast('Bekor qilindi');
      load();
      onDone();
    } catch (e) { toast(errText(e), 'err'); }
  };
  if (!o) return <Drawer title={`Bron #${id}`} onClose={onClose}><div className="muted">Yuklanmoqda…</div></Drawer>;
  const [l, c] = ORDER[o.status] || [o.status, 'gray'];
  const active = ['pending', 'changed', 'confirmed', 'ready', 'delivering'].includes(o.status);
  return (
    <Drawer title={`Bron #${o.id}`} onClose={onClose}>
      <div style={{ marginBottom: 12 }}><Badge color={c}>{l}</Badge></div>
      <KV rows={[
        ["Do'kon", `${o.merchant?.name} · ${o.merchant?.phone || ''}`],
        ['Mijoz', `${o.client?.first_name || ''} ${o.client?.last_name || ''} · ${o.client?.phone || '—'}`],
        ['Topshirish', o.delivery_name],
        o.address && ['Manzil', `${o.address}${o.distance_km ? ` (${o.distance_km} km)` : ''}`],
        o.courier && ['Kuryer', `${o.courier.first_name} · ${o.courier.phone || ''} · ${o.courier.vehicle || ''} ${o.courier.plate || ''}`],
        ['Mahsulotlar', fmtMoney(o.items_total)],
        ['Yetkazish', fmtMoney(o.delivery_fee)],
        ['Jami', <b key="t">{fmtMoney(o.total)}</b>],
        o.comment && ['Izoh', o.comment],
        o.cancel_reason && ['Bekor qilish sababi', o.cancel_reason],
      ]} />
      <h3 style={{ margin: '16px 0 8px' }}>Mahsulotlar</h3>
      {o.items.map((it) => (
        <div key={it.id} className="kv-row">
          <span className="k">{it.name} × {Number(it.qty)} {it.unit}
            {(Number(it.qty) !== Number(it.asked_qty) || Number(it.price) !== Number(it.asked_price)) && <span className="faint"> (so'ralgan: {Number(it.asked_qty)} × {fmtMoney(it.asked_price)})</span>}
          </span>
          <span className="v">{fmtMoney(it.price * it.qty)}</span>
        </div>
      ))}
      <h3 style={{ margin: '16px 0 8px' }}>Tarix</h3>
      {o.events.map((e, i) => (
        <div key={i} className="kv-row"><span className="k">{ORDER[e.status]?.[0] || e.status} · {ACTOR[e.actor] || e.actor}{e.note ? ` — ${e.note}` : ''}</span><span className="v muted">{fmtDate(e.created_at)}</span></div>
      ))}
      {active && (
        <div style={{ marginTop: 18 }}>
          <Field label="Bekor qilish sababi"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Btn kind="red" onClick={cancel}><I n="ban" /> Bronni bekor qilish</Btn>
        </div>
      )}
    </Drawer>
  );
}

function Categories() {
  const [rows, setRows] = useState([]);
  const [name, setName] = useState('');
  const [section, setSection] = useState('market');
  const load = useCallback(() => api.get('/market/categories').then(({ data }) => setRows(data)).catch((e) => toast(errText(e), 'err')), []);
  useEffect(() => { load(); }, [load]);
  const add = async () => {
    if (name.trim().length < 2) return;
    try { await api.post('/market/categories', { name: name.trim(), section, sort_order: rows.filter((r) => r.section === section).length + 1 }); setName(''); load(); } catch (e) { toast(errText(e), 'err'); }
  };
  const save = async (c, patch) => {
    try { await api.put(`/market/categories/${c.id}`, { name: c.name, icon: c.icon, sort_order: c.sort_order, is_active: c.is_active, section: c.section, ...patch }); load(); } catch (e) { toast(errText(e), 'err'); }
  };
  return (
    <Card style={{ padding: 18, maxWidth: 760 }}>
      {rows.map((c) => (
        <div key={c.id} className="kv-row" style={{ alignItems: 'center', gap: 10 }}>
          <Input defaultValue={c.name} onBlur={(e) => e.target.value.trim() !== c.name && save(c, { name: e.target.value.trim() })} style={{ flex: 1 }} />
          <select className="field" value={c.section} onChange={(e) => save(c, { section: e.target.value })} style={{ width: 140 }}>
            {SECTION_OPTIONS}
          </select>
          {c.section === 'auto' ? (
            <label className="muted" style={{ width: 120, fontSize: 13, cursor: 'pointer' }} title="Mashina turi, raqami va mashina turiga qarab narx so'raladi">
              <input type="checkbox" checked={!!c.vehicle} onChange={() => save(c, { vehicle: !c.vehicle })} /> mashina bilan
            </label>
          ) : null}
          <span className="muted" style={{ width: 90 }}>{c.shops} do'kon</span>
          <Switch on={c.is_active} onChange={() => save(c, { is_active: !c.is_active })} />
        </div>
      ))}
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Yangi kategoriya" />
        <select className="field" value={section} onChange={(e) => setSection(e.target.value)} style={{ width: 150 }}>
          {SECTION_OPTIONS}
        </select>
        <Btn onClick={add}><I n="plus" /> Qo'shish</Btn>
      </div>
    </Card>
  );
}

function Settings() {
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get('/market/settings').then(({ data }) => setS(data)).catch((e) => toast(errText(e), 'err')); }, []);
  if (!s) return null;
  const num = (k) => ({ value: s[k], onChange: (e) => setS({ ...s, [k]: e.target.value.replace(/[^\d.]/g, '') }) });
  const save = async () => {
    setBusy(true);
    try {
      const body = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Number(v)]));
      const { data } = await api.put('/market/settings', body);
      setS(data);
      toast('Saqlandi');
    } catch (e) { toast(errText(e), 'err'); } finally { setBusy(false); }
  };
  return (
    <Card style={{ padding: 22, maxWidth: 560 }}>
      <div style={{ marginBottom: 18 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 10 }}><Switch on={s.auto_enabled} onChange={(v) => setS({ ...s, auto_enabled: v })} /> <b>Xizmatlar bo'limi {s.auto_enabled ? 'yoqilgan' : "o'chirilgan"}</b></label>
        <div className="faint" style={{ fontSize: 12, marginTop: 6 }}>O'chirilsa, yangi bron ochilmaydi. Mavjud bronlar saqlanadi. «Saqlash» bosilgandan keyin ishlaydi.</div>
      </div>
      <Field label="Do'kon, sanatoriya va servisdan xizmat haqi, %" hint="Har yakunlangan bron summasidan egasining balansidan yechiladi"><Input {...num('fee_percent')} /></Field>
      <Field label="Kuryerdan xizmat haqi, so'm" hint="Har bir yetkazish uchun kuryer balansidan"><Input {...num('courier_fee')} /></Field>
      <Field label="Yetkazish: boshlang'ich narx, so'm" hint="Birinchi 1 km shu narxga kiradi"><Input {...num('delivery_base')} /></Field>
      <Field label="Yetkazish: har km uchun, so'm"><Input {...num('delivery_per_km')} /></Field>
      <Field label="Do'kon/mijoz javob berish muddati, daqiqa" hint="Shu vaqtda javob bo'lmasa bron avtomatik bekor bo'ladi"><Input {...num('confirm_min')} /></Field>
      <Field label="Qidiruv radiusi, km"><Input {...num('radius_km')} /></Field>
      <Btn disabled={busy} onClick={save}><I n="check" /> Saqlash</Btn>
    </Card>
  );
}

function Banners() {
  const [rows, setRows] = useState([]);
  const [f, setF] = useState({ section: 'market', title: '', subtitle: '', merchant_id: '' });
  const [shops, setShops] = useState([]);
  const load = useCallback(() => api.get('/market/banners').then(({ data }) => setRows(data)).catch((e) => toast(errText(e), 'err')), []);
  useEffect(() => { load(); api.get('/market/merchants', { params: { status: 'approved' } }).then(({ data }) => setShops(data)).catch(loadErr); }, [load]);
  const body = (b, patch = {}) => ({ section: b.section, title: b.title, subtitle: b.subtitle || null,
    merchant_id: b.merchant_id ? Number(b.merchant_id) : null, is_active: b.is_active ?? true, sort_order: b.sort_order || 0, ...patch });
  const add = async () => {
    if (f.title.trim().length < 2) return toast('Sarlavha kiriting', 'err');
    try { await api.post('/market/banners', body(f)); setF({ ...f, title: '', subtitle: '', merchant_id: '' }); load(); } catch (e) { toast(errText(e), 'err'); }
  };
  const save = async (b, patch) => { try { await api.put(`/market/banners/${b.id}`, body(b, patch)); load(); } catch (e) { toast(errText(e), 'err'); } };
  const image = async (b, file) => {
    if (!file) return;
    const fd = new FormData(); fd.append('file', file);
    try { await api.post(`/market/banners/${b.id}/image`, fd); load(); } catch (e) { toast(errText(e), 'err'); }
  };
  const remove = async (b) => { if (!(await ask("Banner o'chirilsinmi?", { danger: true }))) return; await api.delete(`/market/banners/${b.id}`).catch(loadErr); load(); };
  const shopsOf = (sec) => shops.filter((m) => (m.section || 'market') === sec);
  return (
    <Card style={{ padding: 18, maxWidth: 900 }}>
      <div className="muted" style={{ marginBottom: 14 }}>Bannerlar Market yoki Dorixonalar bosh sahifasining tepasida chiqadi. Do'kon tanlansa — bosilganda o'sha do'kon ochiladi.</div>
      {rows.map((b) => (
        <div key={b.id} className="kv-row" style={{ alignItems: 'center', gap: 10 }}>
          {b.image_url ? <img src={b.image_url} alt="" style={{ width: 96, height: 48, borderRadius: 8, objectFit: 'cover' }} />
            : <span style={{ width: 96, height: 48, borderRadius: 8, background: 'var(--soft)', display: 'inline-block' }} />}
          <span className="k" style={{ flex: 1 }}>
            <b>{b.title}</b> <SectionBadge s={b.section} />
            <div className="faint" style={{ fontSize: 12 }}>{b.subtitle || ''}{b.merchant_name ? ` → ${b.merchant_name}` : ''}</div>
          </span>
          <label className="btn plain" style={{ cursor: 'pointer' }}><I n="image" /> Rasm<input type="file" accept="image/*" hidden onChange={(e) => image(b, e.target.files?.[0])} /></label>
          <Switch on={b.is_active} onChange={() => save(b, { is_active: !b.is_active })} />
          <Btn kind="ghost" onClick={() => remove(b)}><I n="trash" /></Btn>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
        <select className="field" value={f.section} onChange={(e) => setF({ ...f, section: e.target.value, merchant_id: '' })} style={{ width: 150 }}>
          {SECTION_OPTIONS}
        </select>
        <Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Sarlavha (masalan: Hafta chegirmalari)" style={{ flex: 1, minWidth: 200 }} />
        <Input value={f.subtitle} onChange={(e) => setF({ ...f, subtitle: e.target.value })} placeholder="Qo'shimcha matn" style={{ flex: 1, minWidth: 160 }} />
        <select className="field" value={f.merchant_id} onChange={(e) => setF({ ...f, merchant_id: e.target.value })} style={{ width: 200 }}>
          <option value="">Do'konsiz</option>
          {shopsOf(f.section).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <Btn onClick={add}><I n="plus" /> Qo'shish</Btn>
      </div>
    </Card>
  );
}

const BOOKING = {
  pending: ['Javob kutilmoqda', 'orange'], confirmed: ['Tasdiqlangan', 'blue'], completed: ['Yakunlandi', 'green'],
  rejected: ['Rad etildi', 'red'], cancelled: ['Bekor qilindi', 'red'],
};
const day = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00`).toLocaleDateString('uz-UZ', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—');

/** Sanatoriya bronlari — faqat kuzatish (boshqaruv egasining kabinetida) */
function ResortBookings() {
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    setLoading(true);
    api.get('/market/resort-bookings', { params: { status: status || undefined } })
      .then(({ data }) => setRows(data)).catch((e) => toast(errText(e), 'err')).finally(() => setLoading(false));
  }, [status]);
  return (
    <>
      <div style={{ marginBottom: 12 }}>
        <Tabs value={status} onChange={setStatus} items={[['', 'Hammasi'], ...Object.entries(BOOKING).map(([k, [l]]) => [k, l])]} />
      </div>
      <Table exportName="sanatoriya-bronlari" loading={loading} rows={rows} empty="Bronlar yo'q"
        columns={[
          { title: '#', render: (b) => b.id },
          { title: 'Sanatoriya', render: (b) => <div><b>{b.merchant_name}</b><div className="muted" style={{ fontSize: 12 }}>{b.room_name} × {b.rooms}{b.unit_numbers?.length ? ` · ${b.unit_numbers.join(', ')}-xona` : ''}</div></div> },
          { title: 'Mijoz', render: (b) => <Person id={b.client_id} name={b.client_name} sub={b.client_phone} /> },
          { title: 'Sanalar', render: (b) => <span>{day(b.check_in)} – {day(b.check_out)}<div className="faint" style={{ fontSize: 12 }}>{b.nights} kecha · {b.guests} kishi</div></span> },
          { title: 'Summa', render: (b) => fmtMoney(b.total) },
          { title: 'Holat', render: (b) => { const [l, c] = BOOKING[b.status] || [b.status, 'gray']; return <span><Badge color={c}>{l}</Badge>{b.cancel_reason && <div className="faint" style={{ fontSize: 11, maxWidth: 180 }}>{b.cancel_reason}</div>}</span>; } },
          { title: 'Baho', render: (b) => (b.rating ? `★ ${b.rating}` : '—') },
          { title: 'Sana', render: (b) => <span className="muted">{fmtDate(b.created_at)}</span> },
        ]} />
    </>
  );
}

/** Xizmatlar hisoboti: jami, servislar kesimida, bronga kelmaydigan mijozlar */
function AutoReport({ views }) {
  const [days, setDays] = useState('30');
  const [d, setD] = useState(null);
  useEffect(() => {
    let alive = true;
    api.get('/market/auto-report', { params: { days } }).then(({ data }) => { if (alive) setD(data); }).catch(loadErr);
    return () => { alive = false; };
  }, [days]);
  const t = d?.total;
  const warn = (n) => (n > 0 ? <Badge color="orange">{n}</Badge> : <span className="muted">0</span>);
  return (
    <>
      <div style={{ display: 'flex', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
        {views}
        <Tabs value={days} onChange={setDays} items={[['1', 'Bugun'], ['7', '7 kun'], ['30', '30 kun'], ['90', '90 kun']]} />
      </div>
      {t && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 14, marginBottom: 18 }}>
          <Stat icon="coins" label="Ilova orqali aylanma" value={fmtMoney(t.revenue)} sub={`Xizmat haqi: ${fmtMoney(t.fee)}`} />
          <Stat icon="orders" label="Ilovadan bronlar" value={t.booked} sub={`Yakunlangan: ${t.done} · navbatsiz: ${t.walkins}`} />
          <Stat icon="users" label="Kelmagan mijozlar" value={t.no_shows} sub={`Bekor va rad etilgan: ${t.cancelled}`} />
          <Stat icon="clock" label="Servis javob bermagan" value={t.unanswered} sub="Muddati o'tib bekor bo'lgan bronlar" />
        </div>
      )}
      <Table exportName="xizmatlar-hisobot" loading={!d} rows={d?.shops || []} empty="Servis hali qo'shilmagan"
        columns={[
          { title: 'Servis', render: (m) => <div><b>{m.name}</b><div className="muted" style={{ fontSize: 12 }}>{m.category}</div></div> },
          { title: 'Ilovadan', render: (m) => m.booked },
          { title: 'Yakunlangan', render: (m) => m.done },
          { title: 'Navbatsiz', render: (m) => m.walkins },
          { title: 'Kelmagan', render: (m) => m.no_shows },
          { title: 'Bekor', render: (m) => m.cancelled },
          { title: 'Javobsiz', render: (m) => warn(m.unanswered) },
          { title: "0 so'm", render: (m) => warn(m.zero) },
          { title: 'Aylanma', render: (m) => fmtMoney(m.revenue) },
          { title: 'Xizmat haqi', render: (m) => fmtMoney(m.fee) },
          { title: 'Baho', render: (m) => (m.rating_count ? `★ ${Number(m.rating).toFixed(1)} (${m.rating_count})` : '—') },
        ]} />
      <div className="faint" style={{ fontSize: 12.5, margin: '8px 2px 20px' }}>«0 so'm» — ilovadan kelgan bron summasiz yopilgan, undan xizmat haqi olinmagan. Takrorlansa, servis egasidan so'rang.</div>
      {d && (
        <>
          <h3 style={{ margin: '0 0 8px' }}>Bronga ko'p kelmaydigan mijozlar</h3>
          <div className="muted" style={{ fontSize: 13, marginBottom: 10 }}>Oxirgi 30 kunda 2 va undan ko'p marta. {d.no_show_limit} martadan keyin bronlari darhol tasdiqlanmaydi.</div>
          <Table rows={d.clients} empty="Bunday mijoz yo'q"
            columns={[
              { title: 'Mijoz', render: (c) => <Person id={c.id} name={c.name} sub={c.phone} /> },
              { title: 'Kelmagan', render: (c) => <Badge color={c.missed >= d.no_show_limit ? 'red' : 'orange'}>{c.missed} marta</Badge> },
              { title: 'Kelgan (jami)', render: (c) => c.done },
              { title: 'Oxirgisi', render: (c) => fmtDate(c.last_at) },
            ]} />
        </>
      )}
    </>
  );
}

const VISIT = {
  pending: ['Javob kutilmoqda', 'orange'], proposed: ['Boshqa vaqt taklif qilingan', 'yellow'], confirmed: ['Tasdiqlangan', 'blue'],
  in_progress: ['Bajarilmoqda', 'teal'], completed: ['Yakunlandi', 'green'], rejected: ['Rad etildi', 'red'],
  cancelled: ['Bekor qilindi', 'red'], no_show: ['Kelmadi', 'gray'],
};

/** Xizmat bronlari — faqat kuzatish (boshqaruv egasining kabinetida) */
function AutoVisits() {
  const [view, setView] = useState('list');
  const list = useList('/market/auto-visits', { status: '', q: '' });
  const views = <Tabs value={view} onChange={setView} items={[['list', 'Bronlar'], ['report', 'Hisobot']]} />;
  if (view === 'report') return <AutoReport views={views} />;
  return (
    <>
      <div style={{ marginBottom: 12 }}>{views}</div>
      <div style={{ display: 'flex', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
        <Tabs value={list.params.status} onChange={(v) => list.set({ status: v })} items={[['', 'Hammasi'], ...Object.entries(VISIT).map(([k, [l]]) => [k, l])]} />
        <SearchInput value={list.params.q} onChange={(q) => list.set({ q })} placeholder="Servis, mijoz, telefon, mashina raqami yoki #" />
      </div>
      <Table exportName="xizmat-bronlari" fetchAll={() => fetchAllPages('/market/auto-visits', list.params)} loading={list.loading} rows={list.rows} empty="Bronlar yo'q"
        columns={[
          { title: '#', render: (v) => v.id },
          { title: 'Servis', render: (v) => <div><b>{v.merchant_name}</b><div className="muted" style={{ fontSize: 12 }}>{v.services.join(', ')}</div></div> },
          { title: 'Mijoz', render: (v) => (v.source === 'walkin' ? <span className="muted">Navbatsiz{v.client_phone ? ` · ${v.client_phone}` : ''}</span> : <Person id={v.client_id} name={v.client_name} sub={v.client_phone} />) },
          { title: 'Mashina', render: (v) => <span>{v.car_model || v.car_class_name || '—'}<div className="faint" style={{ fontSize: 12 }}>{v.car_plate}</div></span> },
          { title: 'Vaqti', render: (v) => fmtDate(v.starts_at) },
          { title: 'Summa', render: (v) => (v.final_total != null ? fmtMoney(v.final_total) : v.price_fixed ? fmtMoney(v.total) : Number(v.total) ? `${fmtMoney(v.total)} dan` : "Ko'rikdan keyin") },
          { title: 'Holat', render: (v) => { const [l, c] = VISIT[v.status] || [v.status, 'gray']; return <span><Badge color={c}>{l}</Badge>{v.cancel_reason && <div className="faint" style={{ fontSize: 11, maxWidth: 180 }}>{v.cancel_reason}</div>}</span>; } },
          { title: 'Baho', render: (v) => (v.rating ? `★ ${v.rating}` : '—') },
        ]} />
      <Pager page={list.params.page} total={list.total} limit={list.params.limit} onChange={list.setPage} onLimit={list.setLimit} />
    </>
  );
}

const PLACE = {
  resort: { title: "Sanatoriya qo'shish", url: '/market/resorts', phone: 'Qabulxona telefoni', done: "Sanatoriya qo'shildi. Endi 3D rejasini chizing" },
  auto: { title: "Servis qo'shish", url: '/market/autos', phone: 'Servis telefoni', done: "Servis qo'shildi. Xizmat va narxlarni egasi kabinetida kiritadi" },
};

/** Admin sanatoriya yoki servisni (avtoservis, sartarosh…) o'zi qo'shadi: egasi ilovada ro'yxatdan o'tgan bo'lishi kerak (telefoni bo'yicha topiladi) */
function AddPlace({ kind, onClose, onDone }) {
  const place = PLACE[kind];
  const [cats, setCats] = useState([]);
  const [f, setF] = useState({ owner_phone: '', category_id: '', name: '', description: '', phone: '', address: '', lat: null, lng: null });
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    api.get('/market/categories').then(({ data }) => {
      const rc = data.filter((c) => c.section === kind && c.is_active);
      setCats(rc);
      if (rc[0]) setF((x) => ({ ...x, category_id: rc[0].id }));
    }).catch(loadErr);
  }, [kind]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    if (f.lat == null || f.lng == null) return toast('Joylashuvni xaritadan tanlang', 'err');
    const { lat, lng } = f;
    setBusy(true);
    try {
      const { data } = await api.post(place.url, {
        owner_phone: f.owner_phone.trim(), category_id: Number(f.category_id), name: f.name.trim(),
        description: f.description.trim() || null, phone: f.phone.trim() || null, address: f.address.trim(), lat, lng,
      });
      toast(place.done);
      onDone(data.id);
    } catch (err) { toast(errText(err), 'err'); } finally { setBusy(false); }
    return null;
  };
  return (
    <>
    <Modal title={place.title} onClose={onClose} width={520}>
      <form onSubmit={submit}>
        <Field label="Egasining telefoni" hint="Egasi Chortoq ilovasida shu raqam bilan ro'yxatdan o'tgan bo'lishi kerak">
          <Input value={f.owner_phone} onChange={set('owner_phone')} placeholder="+998 90 123 45 67" required />
        </Field>
        <Field label="Turi">
          <select className="field" value={f.category_id} onChange={set('category_id')} required>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Nomi"><Input value={f.name} onChange={set('name')} required minLength={2} maxLength={120} /></Field>
        <Field label="Tavsif"><textarea className="field" rows={3} value={f.description} onChange={set('description')} maxLength={1000} style={{ width: '100%' }} /></Field>
        <Field label={place.phone}><Input value={f.phone} onChange={set('phone')} maxLength={20} /></Field>
        <Field label="Manzil"><Input value={f.address} onChange={set('address')} required minLength={3} /></Field>
        <Field label="Joylashuv" hint="Xaritada bosing yoki qidiruvdan toping — manzil avtomatik to'ldiriladi">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Btn kind={f.lat == null ? undefined : 'ghost'} type="button" onClick={() => setPicking(true)}><I n="map" /> {f.lat == null ? 'Xaritadan tanlash' : "O'zgartirish"}</Btn>
            {f.lat != null && <a className="faint" style={{ fontSize: 12 }} href={`https://yandex.uz/maps/?pt=${f.lng},${f.lat}&z=17`} target="_blank" rel="noreferrer">{f.lat.toFixed(5)}, {f.lng.toFixed(5)}</a>}
          </div>
        </Field>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <Btn kind="ghost" type="button" onClick={onClose}>Bekor</Btn>
          <Btn disabled={busy || !cats.length} type="submit"><I n="plus" /> Qo'shish</Btn>
        </div>
      </form>
    </Modal>
    {picking && <MapPicker lat={f.lat} lng={f.lng} onClose={() => setPicking(false)}
      onPick={(p) => setF((x) => ({ ...x, lat: p.lat, lng: p.lng, address: x.address.trim() ? x.address : (p.address || '') }))} />}
    </>
  );
}
