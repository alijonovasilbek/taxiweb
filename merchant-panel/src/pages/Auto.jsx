import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import api from '../services/api';
import { I } from '../components/icons';
import {
  Badge, Btn, Card, Drawer, Field, Header, Input, KV, Modal, Pager, Plate, Stat, Switch, Tabs, errText, fmtDate, fmtMoney, toast, useList,
} from '../components/ui';
import { ask, askText } from '../components/dialog';
import { OpenSwitch } from './Orders';

/** Servis kabineti (avtoservis, sartaroshxona, klinika…): kunlik jadval (joylar × soatlar), navbatsiz mijoz, xizmatlar,
 * joylar, hisobot. Mashina (turi, raqami, turiga qarab narx) faqat mashinali servisda; u yerda joy — «boks». */
export const VISIT = {
  pending: ['Yangi — javob bering', 'orange'], proposed: ['Mijoz javobi kutilmoqda', 'yellow'], confirmed: ['Tasdiqlangan', 'blue'],
  in_progress: ['Bajarilmoqda', 'teal'], completed: ['Yakunlandi', 'green'], rejected: ['Rad etildi', 'red'],
  cancelled: ['Bekor qilindi', 'red'], no_show: ['Mijoz kelmadi', 'gray'],
};
const ACTIVE = ['pending', 'proposed', 'confirmed', 'in_progress'];
const CAR_CLASSES = [['sedan', 'Yengil'], ['suv', 'Krossover / jip'], ['minivan', 'Mikroavtobus'], ['truck', 'Yuk mashinasi']];
/** Mashinali servis (moyka, ustaxona…). Eski server maydonni bermasa — ha */
export const isVeh = (shop) => shop?.vehicle !== false;
/** Bir vaqtda xizmat ko'rsatiladigan joy: avtoservisda — boks, qolganlarida — usta / kreslo / xona */
export const place = (shop) => (isVeh(shop) ? { one: 'boks', One: 'Boks', many: 'Bokslar' } : { one: 'joy', One: 'Joy', many: 'Joylar' });

// Servis vaqti — Toshkent (UTC+5): brauzer boshqa mintaqada bo'lsa ham jadval siljimasin
const TZ = 5 * 3600e3;
const local = (v) => new Date(new Date(v).getTime() + TZ);
const todayISO = () => local(Date.now()).toISOString().slice(0, 10);
const hm = (v) => local(v).toISOString().slice(11, 16);
const dm = (v) => local(v).toISOString().slice(5, 10).split('-').reverse().join('.');
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const WEEK = ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'];
const dayName = (iso) => {
  const diff = Math.round((Date.parse(iso) - Date.parse(todayISO())) / 864e5);
  return { 0: 'Bugun', 1: 'Ertaga', '-1': 'Kecha' }[diff] || WEEK[new Date(`${iso}T00:00Z`).getUTCDay()];
};
const dur = (m) => (m < 60 ? `${m} daqiqa` : `${Math.floor(m / 60)} soat${m % 60 ? ` ${m % 60} daqiqa` : ''}`);
const car = (v) => v.car_model || v.car_class_name;
const digits = (s) => String(s || '').replace(/\D/g, '');
const priceText = (v) => {
  if (v.final_total !== null && v.final_total !== undefined) return fmtMoney(v.final_total);
  if (v.price_fixed) return fmtMoney(v.total);
  return Number(v.total) > 0 ? `${fmtMoney(v.total)} dan` : "Ko'rikdan keyin";
};

/** Har 30 soniyada yangilanadigan "hozir" */
function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  return now;
}

// ── Bosh sahifa: jadval / faol bronlar / tarix ───────────────────────────────

export function AutoHome({ shop, tick, onChange }) {
  const { vid } = useParams();
  const nav = useNavigate();
  const [tab, setTab] = useState('day');
  const [own, setOwn] = useState(0);
  const [walkin, setWalkin] = useState(false);
  const done = useCallback(() => { setOwn((x) => x + 1); onChange(); }, [onChange]);
  const key = tick + own;
  const open = (id) => nav(`/visits/${id}`);
  return (
    <div>
      <Header title="Bronlar" sub={`${shop.name} · ${shop.open_now ? 'hozir ochiq' : 'hozir yopiq'}`}
        right={<><OpenSwitch shop={shop} onChange={onChange} />
          <Btn onClick={() => setWalkin(true)}><I n="plus" /> Navbatsiz mijoz</Btn></>} />
      <Tabs value={tab} onChange={setTab} items={[['day', 'Kunlik jadval'], ['active', 'Faol', shop.new_visits || undefined], ['done', 'Tarix']]} />
      {tab === 'day' ? <Day shop={shop} tick={key} onOpen={open} /> : <VisitList key={tab} shop={shop} status={tab} tick={key} onOpen={open} />}
      {walkin && <WalkinModal shop={shop} onClose={() => setWalkin(false)} onDone={(v) => { setWalkin(false); done(); toast(`${v.post_name} band qilindi — ${hm(v.ends_at)} gacha`); }} />}
      {vid && <VisitDrawer key={vid} shop={shop} id={Number(vid)} tick={tick} onClose={() => nav('/')} onDone={done} />}
    </div>
  );
}

function VisitCard({ v, onOpen, showDate }) {
  const [l, c] = VISIT[v.status] || [v.status, 'gray'];
  return (
    <Card className={`order-card ${v.status === 'pending' ? 'new' : v.status}`}>
      <div onClick={() => onOpen(v.id)}>
        <div className="between" style={{ marginBottom: 6 }}>
          <b style={{ fontSize: 16 }}>{showDate ? `${dm(v.starts_at)}, ` : ''}{hm(v.starts_at)}–{hm(v.ends_at)}</b>
          <Badge color={c}>{l}</Badge>
        </div>
        {car(v) ? <div className="row" style={{ marginBottom: 6, flexWrap: 'wrap' }}><I n="car" /> <b>{car(v)}</b> {v.car_plate && <Plate>{v.car_plate}</Plate>}</div>
          : <div className="row" style={{ marginBottom: 6 }}><I n="users" /> <b>{v.source === 'walkin' ? 'Navbatsiz mijoz' : v.client_name || 'Mijoz'}</b></div>}
        <div style={{ marginBottom: 6, lineHeight: 1.4 }}>{v.services.join(', ')}</div>
        <div className="between">
          <span className="muted">{v.post_chosen ? <b title="Mijoz shu ustani o'zi tanlagan">👤 {v.post_name}</b> : v.post_name} · {v.source === 'walkin' ? 'navbatsiz' : v.client_name || 'Mijoz'}</span>
          <b>{priceText(v)}</b>
        </div>
      </div>
    </Card>
  );
}

function VisitList({ shop, status, tick, onOpen }) {
  const list = useList(`/auto/shops/${shop.id}/visits`, { status });
  const { reload } = list;
  const first = useRef(true);
  useEffect(() => { if (first.current) first.current = false; else reload(); }, [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      {list.loading && !list.rows.length && <div className="muted">Yuklanmoqda…</div>}
      {!list.loading && !list.rows.length && <Card style={{ padding: 30, textAlign: 'center' }} className="muted">
        {status === 'active' ? "Hozircha faol bron yo'q. Yangi bron kelganda shu yerda paydo bo'ladi va ovozli signal chalinadi." : "Tarix bo'sh"}</Card>}
      <div className="order-grid" style={{ marginBottom: 14 }}>{list.rows.map((v) => <VisitCard key={v.id} v={v} onOpen={onOpen} showDate />)}</div>
      {list.total > list.params.limit && <Pager page={list.params.page} total={list.total} limit={list.params.limit} onChange={list.setPage} onLimit={list.setLimit} />}
    </>
  );
}

const PX = 1.3; // bir daqiqa balandligi

function Day({ shop, tick, onOpen }) {
  const nav = useNavigate();
  const [day, setDay] = useState(todayISO());
  const [b, setB] = useState(null);
  const now = useNow();
  useEffect(() => {
    let alive = true;
    api.get(`/auto/shops/${shop.id}/board`, { params: { day } })
      .then(({ data }) => { if (alive) setB(data); }).catch((e) => { if (alive) toast(errText(e), 'err'); });
    return () => { alive = false; };
  }, [shop.id, day, tick]);
  const n = (st) => b?.visits.filter((v) => st.includes(v.status)).length || 0;
  return (
    <>
      <div className="row" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
        <Btn kind="ghost" className="icon" onClick={() => setDay(addDays(day, -1))} aria-label="Oldingi kun"><I n="prev" /></Btn>
        <Input type="date" value={day} onChange={(e) => setDay(e.target.value || todayISO())} style={{ width: 150 }} />
        <Btn kind="ghost" className="icon" onClick={() => setDay(addDays(day, 1))} aria-label="Keyingi kun"><I n="next" /></Btn>
        <b>{dayName(day)}</b>
        {day !== todayISO() && <Btn kind="ghost" className="sm" onClick={() => setDay(todayISO())}>Bugunga qaytish</Btn>}
        {b && <span className="muted" style={{ fontSize: 13 }}>{n(ACTIVE)} ta faol · {n(['completed'])} ta yakunlangan</span>}
      </div>
      {!b && <div className="muted">Yuklanmoqda…</div>}
      {b && !b.posts.length && (
        <Card style={{ padding: 30, textAlign: 'center' }}>
          <div className="muted" style={{ marginBottom: 12 }}>Jadval ochilishi uchun avval xizmatlaringizni kiriting. Birinchi xizmat bilan «1-{place(shop).one}» o'zi ochiladi.</div>
          <Btn onClick={() => nav('/services')}><I n="plus" /> Xizmat qo'shish</Btn>
        </Card>
      )}
      {b?.posts.length > 0 && (
        <>
          <Board b={b} now={now} onOpen={onOpen} />
          <div className="auto-agenda">
            {!b.visits.length && <Card style={{ padding: 24, textAlign: 'center' }} className="muted">{b.windows.length ? "Bu kunga bron yo'q" : 'Dam olish kuni'}</Card>}
            {b.visits.map((v) => <VisitCard key={v.id} v={v} onOpen={onOpen} />)}
          </div>
        </>
      )}
    </>
  );
}

/** Joylar (bokslar, ustalar) × soatlar. Kun chegarasidan o'tgan (tungi) bronlar shu kunga kesib ko'rsatiladi. */
function Board({ b, now, onOpen }) {
  const day0 = Date.parse(`${b.day}T00:00Z`) - TZ;
  const min = (v) => Math.max(0, Math.min(1440, (new Date(v).getTime() - day0) / 60000));
  // Erta yakunlangan ish joyni bo'shatadi, cho'zilgani — hozirgacha band
  const blocks = b.visits.map((v) => {
    const s = min(v.starts_at);
    let e = min(v.ends_at);
    if (v.status === 'completed' && v.completed_at) e = Math.min(e, min(v.completed_at));
    if (v.status === 'in_progress') e = Math.max(e, min(now));
    return { v, s, e: Math.max(e, s + 12) };
  });
  const edges = [...b.windows.flatMap((w) => [min(w.from), min(w.to)]), ...blocks.flatMap((x) => [x.s, x.e])];
  const h0 = edges.length ? Math.floor(Math.min(...edges) / 60) : 8;
  const h1 = edges.length ? Math.max(h0 + 1, Math.min(24, Math.ceil(Math.max(...edges) / 60))) : 20;
  const y = (m) => (m - h0 * 60) * PX;
  const height = (h1 - h0) * 60 * PX;
  const nowMin = (now - day0) / 60000;
  const showNow = nowMin >= h0 * 60 && nowMin <= h1 * 60;
  const box = useRef(null);
  // Uzun (24 soatlik) jadval hozirgi vaqtdan ochilsin
  useEffect(() => { if (box.current) box.current.scrollTop = showNow ? Math.max(0, y(nowMin) - 140) : 0; }, [b.day]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Card className="auto-board" style={{ padding: 0 }}>
      <div className="ab-scroll" ref={box}>
        <div className="ab-grid" style={{ gridTemplateColumns: `52px repeat(${b.posts.length}, minmax(150px, 1fr))` }}>
          <div className="ab-head" />
          {b.posts.map((p) => <div key={p.id} className="ab-head"><b>{p.name}</b>{!p.is_active && <div className="faint" style={{ fontSize: 11 }}>yopiq{p.note ? ` · ${p.note}` : ''}</div>}</div>)}
          <div className="ab-hours" style={{ height }}>
            {Array.from({ length: h1 - h0 }, (_, i) => <span key={i} style={{ top: i * 60 * PX }}>{String(h0 + i).padStart(2, '0')}:00</span>)}
          </div>
          {b.posts.map((p) => (
            <div key={p.id} className="ab-col" style={{ height, backgroundSize: `100% ${60 * PX}px` }}>
              {p.is_active && b.windows.map((w) => <i key={w.from} className="ab-open" style={{ top: y(min(w.from)), height: (min(w.to) - min(w.from)) * PX, backgroundSize: `100% ${60 * PX}px`, backgroundPositionY: -(min(w.from) % 60) * PX }} />)}
              {blocks.filter((x) => x.v.post_id === p.id).map(({ v, s, e }) => (
                <button key={v.id} type="button" className={`ab-visit ${v.status}${(e - s) * PX < 36 ? ' short' : ''}`} style={{ top: y(s) + 1, height: Math.max(15, (e - s) * PX - 2) }} onClick={() => onOpen(v.id)}
                  title={`#${v.id} · ${hm(v.starts_at)}–${hm(v.ends_at)} · ${VISIT[v.status]?.[0]}\n${car(v) || v.client_name || ''} ${v.car_plate || ''}\n${v.services.join(', ')}`}>
                  <span><b>{hm(v.starts_at)} {car(v) || v.client_name}</b> {v.car_plate}</span>
                  <small>{v.services.join(', ')}</small>
                </button>
              ))}
              {showNow && <u className="ab-now" style={{ top: y(nowMin) }} />}
            </div>
          ))}
        </div>
      </div>
      <div className="ab-legend">
        {['pending', 'proposed', 'confirmed', 'in_progress', 'completed', 'no_show'].map((s) => <span key={s}><i className={`ab-visit ${s}`} />{VISIT[s][0]}</span>)}
        <span><i style={{ background: 'var(--fill)' }} />Ish vaqti emas</span>
      </div>
    </Card>
  );
}

// ── Bron oynasi ──────────────────────────────────────────────────────────────

function VisitDrawer({ shop, id, tick, onClose, onDone }) {
  const [v, setV] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [moving, setMoving] = useState(false);
  const [posts, setPosts] = useState([]);
  const now = useNow();
  const close = useRef(onClose);
  close.current = onClose;
  const base = `/auto/shops/${shop.id}/visits/${id}`;
  useEffect(() => {
    api.get(base).then(({ data }) => setV(data)).catch((e) => { toast(errText(e), 'err'); if (e.response?.status === 404) close.current(); });
  }, [base, tick]);
  useEffect(() => { api.get(`/auto/shops/${shop.id}/posts`).then(({ data }) => setPosts(data)).catch(() => setPosts([])); }, [shop.id]);
  const act = async (path, body, msg) => {
    setBusy(true);
    try {
      const { data } = await api.post(`${base}/${path}`, body);
      setV(data); setNote(''); toast(msg); onDone();
      return true;
    } catch (e) { toast(errText(e), 'err'); return false; } finally { setBusy(false); }
  };
  if (!v) return <Drawer title={`Bron #${id}`} onClose={onClose}><div className="muted">Yuklanmoqda…</div></Drawer>;
  const [l, c] = VISIT[v.status] || [v.status, 'gray'];
  const start = new Date(v.starts_at).getTime();
  const active = ACTIVE.includes(v.status);
  const walk = v.source === 'walkin';
  const tel = v.client_phone;
  // Shu ishning hammasini bajara oladigan boshqa ochiq joylar
  const others = posts.filter((p) => p.is_active && p.id !== v.post_id
    && (p.all_services || v.items.every((i) => !i.service_id || p.service_ids.includes(i.service_id))));

  const complete = async () => {
    const raw = await askText('Ishni yakunlash', {
      text: `${v.price_fixed ? "Summa o'zgargan bo'lsa, to'g'rilang." : "Narxi oldindan aniq emas edi — yakuniy summani kiriting."}${walk ? '' : "\nXizmat haqi shu summadan hisoblanadi."}`,
      ok: 'Yakunlash', placeholder: "Yakuniy summa, so'm", value: v.price_fixed ? String(Math.round(v.total)) : '', maxLength: 13,
    });
    if (raw === null) return;
    if (!digits(raw)) { toast('Summani raqam bilan kiriting', 'err'); return; }
    act('complete', { final_total: Number(digits(raw)) }, 'Bron yakunlandi');
  };
  const cancel = async () => {
    const r = await askText('Bronni bekor qilish', { text: walk ? 'Sababi:' : 'Sababi mijozga yuboriladi.', ok: 'Bekor qilish', cancel: 'Yopish', danger: true, placeholder: 'Masalan: uskuna ishdan chiqdi' });
    if (r) act('cancel', { note: r }, 'Bron bekor qilindi');
  };
  const reject = async () => {
    if (await ask('Mijozga boshqa vaqt taklif qilish ham mumkin. Baribir rad etilsinmi?', { title: 'Bronni rad etish', ok: 'Rad etish', danger: true })) act('reject', { note: note.trim() || null }, 'Bron rad etildi');
  };
  const noShow = async () => {
    if (await ask('Mijoz kelmadi deb belgilansinmi?', { ok: 'Kelmadi', danger: true })) act('no-show', {}, 'Belgilandi');
  };
  const changePost = (p) => act('reschedule', { starts_at: v.starts_at, post_id: p.id }, `${p.name} ga o'tkazildi`);

  return (
    <Drawer title={`Bron #${v.id}`} onClose={onClose}>
      <div className="row" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
        <Badge color={c}>{l}</Badge>{walk && <Badge color="gray">Navbatsiz</Badge>}
        {['pending', 'proposed'].includes(v.status) && v.respond_by && <span className="muted" style={{ fontSize: 13 }}><I n="timer" size={14} /> {v.status === 'pending' ? 'Javob muddati' : 'Mijoz javobi'}: {hm(v.respond_by)} gacha</span>}
        {v.status === 'in_progress' && now > new Date(v.ends_at).getTime() && <span style={{ color: 'var(--red-ink)', fontSize: 13, fontWeight: 600 }}>Vaqti o'tib ketdi</span>}
      </div>
      <Card style={{ padding: 16, marginBottom: 14 }}>
        <div className="between" style={{ flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: 20, fontWeight: 800 }}>{dayName(local(v.starts_at).toISOString().slice(0, 10))}, {hm(v.starts_at)}–{hm(v.ends_at)}</div>
            <div className="muted">{dm(v.starts_at)} · {v.post_name}{v.post_chosen && <span style={{ marginLeft: 6 }}><Badge color="blue">Mijoz o'zi tanlagan</Badge></span>}</div>
            {v.post_chosen && <div className="faint" style={{ fontSize: 12, marginTop: 4 }}>Boshqa ustaga o'tkazsangiz, mijozga xabar boradi</div>}
          </div>
          {tel && <a className="btn ghost" href={`tel:${tel}`}><I n="phone" /> {tel}</a>}
        </div>
        {v.status === 'proposed' && v.orig_starts_at && <div className="faint" style={{ fontSize: 12.5, marginTop: 8 }}>Mijoz so'ragan vaqt: {dm(v.orig_starts_at)}, {hm(v.orig_starts_at)}</div>}
      </Card>
      <KV rows={[
        car(v) && ['Mashina', <span key="c">{car(v)} {v.car_model && <span className="muted">({v.car_class_name})</span>} {v.car_plate && <Plate>{v.car_plate}</Plate>}</span>],
        !walk && ['Mijoz', <span key="m">{v.client_name || '—'}{v.client_done > 0 && <span className="muted"> · sizda {v.client_done} marta bo'lgan</span>}</span>],
        ...v.items.map((i) => [`${i.name} · ${dur(i.duration_min)}`, i.price_type === 'inspect' ? "ko'rikdan keyin" : `${fmtMoney(i.price)}${i.price_type === 'from' ? ' dan' : ''}`]),
        ['Jami', <b key="t">{priceText(v)}</b>],
        v.comment && ['Mijoz izohi', v.comment],
        v.merchant_note && ['Sizning izohingiz', v.merchant_note],
        v.cancel_reason && ['Sabab', v.cancel_reason],
        v.rating && ['Baho', `★ ${v.rating}${v.review ? ` — ${v.review}` : ''}`],
        ['Yaratilgan', fmtDate(v.created_at)],
      ]} />
      {active && v.client_missed > 0 && (
        <div className="notice orange" style={{ marginTop: 12 }}>
          Bu mijoz oxirgi 30 kunda {v.client_missed} marta bronga kelmagan. Oldin qo'ng'iroq qilib aniqlab oling.
        </div>
      )}
      {v.status === 'no_show' && now - start < 48 * 3600e3 && (
        <div style={{ marginTop: 16 }}>
          <Btn kind="ghost" disabled={busy} onClick={complete}><I n="done" /> Adashibman, mijoz kelgan edi</Btn>
          <div className="faint" style={{ fontSize: 12, marginTop: 8 }}>Bron yakunlangan deb tuzatiladi va xizmat haqi hisoblanadi. Vaqtidan 2 kungacha mumkin.</div>
        </div>
      )}
      {active && (
        <div style={{ marginTop: 16 }}>
          {v.status === 'pending' && <Field label="Mijozga izoh (ixtiyoriy)"><Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Masalan: 10 daqiqa oldin keling" style={{ width: '100%' }} /></Field>}
          <div className="actions">
            {v.status === 'pending' && <Btn disabled={busy} onClick={() => act('confirm', { note: note.trim() || null }, 'Bron tasdiqlandi')}><I n="check" /> Tasdiqlash</Btn>}
            {v.status === 'confirmed' && <Btn disabled={busy} onClick={() => act('start', {}, 'Ish boshlandi')}><I n={car(v) ? 'car' : 'users'} /> {car(v) ? 'Mashina' : 'Mijoz'} keldi — boshlash</Btn>}
            {(v.status === 'in_progress' || (v.status === 'confirmed' && start <= now)) && <Btn kind="green" disabled={busy} onClick={complete}><I n="done" /> Yakunlash</Btn>}
            {v.status !== 'in_progress' && <Btn kind="ghost" disabled={busy} onClick={() => setMoving(true)}><I n="clock" /> Boshqa vaqt</Btn>}
            {v.status === 'confirmed' && now >= start + 15 * 60000 && <Btn kind="ghost" disabled={busy} onClick={noShow}><I n="ban" /> Kelmadi</Btn>}
            {v.status === 'pending' ? <Btn kind="red" disabled={busy} onClick={reject}><I n="close" /> Rad etish</Btn>
              : <Btn kind="red" disabled={busy} onClick={cancel}><I n="ban" /> Bekor qilish</Btn>}
          </div>
          {v.status === 'in_progress' && (
            <>
              <div className="section-title">Ish cho'zildimi?</div>
              <div className="actions">{[15, 30, 60].map((m) => <Btn key={m} kind="ghost" className="sm" disabled={busy} onClick={() => act('extend', { minutes: m }, `${dur(m)} qo'shildi`)}>+{dur(m)}</Btn>)}</div>
            </>
          )}
          {others.length > 0 && (
            <>
              <div className="section-title">Boshqa {place(shop).one}ga o'tkazish</div>
              <div className="actions">{others.map((p) => <Btn key={p.id} kind="ghost" className="sm" disabled={busy} onClick={() => changePost(p)}>{p.name}</Btn>)}</div>
            </>
          )}
          <div className="faint" style={{ fontSize: 12, marginTop: 14 }}>
            {walk ? 'Navbatsiz mijozdan platforma xizmat haqi olinmaydi.' : "To'lov joyida olinadi. Bron yakunlanganda platforma xizmat haqi balansingizdan yechiladi."}
          </div>
        </div>
      )}
      {moving && <MoveModal base={base} v={v} busy={busy} onClose={() => setMoving(false)}
        onPick={async (body) => { if (await act('reschedule', body, 'Yangi vaqt mijozga yuborildi')) setMoving(false); }} />}
    </Drawer>
  );
}

function MoveModal({ base, v, busy, onClose, onPick }) {
  const [day, setDay] = useState(() => { const d = local(v.starts_at).toISOString().slice(0, 10); return d < todayISO() ? todayISO() : d; });
  const [slots, setSlots] = useState(null);
  const [at, setAt] = useState(null);
  const [note, setNote] = useState('');
  useEffect(() => {
    let alive = true;
    setSlots(null); setAt(null);
    api.get(`${base}/slots`, { params: { day } }).then(({ data }) => { if (alive) setSlots(data.slots); })
      .catch((e) => { if (alive) { setSlots([]); toast(errText(e), 'err'); } });
    return () => { alive = false; };
  }, [base, day]);
  const current = new Date(v.starts_at).getTime();
  const free = (slots || []).filter((s) => s.free > 0 && new Date(s.starts_at).getTime() !== current);
  return (
    <Modal title="Boshqa vaqt taklif qilish" onClose={onClose} width={520}>
      <div className="row" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
        <Input type="date" value={day} min={todayISO()} max={addDays(todayISO(), 30)} onChange={(e) => setDay(e.target.value || todayISO())} style={{ width: 160 }} />
        {[0, 1, 2].map((n) => <Btn key={n} kind={day === addDays(todayISO(), n) ? 'dark' : 'ghost'} className="sm" onClick={() => setDay(addDays(todayISO(), n))}>{dayName(addDays(todayISO(), n))}</Btn>)}
      </div>
      {slots === null ? <div className="muted">Yuklanmoqda…</div> : free.length === 0 ? <div className="muted" style={{ marginBottom: 14 }}>Bu kunda bo'sh vaqt yo'q</div>
        : <div className="chips" style={{ maxHeight: 230, overflowY: 'auto', marginBottom: 14 }}>{free.map((s) => <button key={s.starts_at} type="button" className={`chip${at === s.starts_at ? ' on' : ''}`} onClick={() => setAt(s.starts_at)}>{s.label}</button>)}</div>}
      <Field label="Izoh (ixtiyoriy)"><Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Masalan: ertalab joy band" style={{ width: '100%' }} /></Field>
      <div className="faint" style={{ fontSize: 12, marginBottom: 12 }}>Mijozga xabar boradi. U rozi bo'lguncha (ko'pi bilan 2 soat) yangi vaqt band qilib turiladi, eski vaqt bo'shaydi.</div>
      <Btn disabled={!at || busy} onClick={() => onPick({ starts_at: at, note: note.trim() || null })}><I n="send" /> Taklif yuborish</Btn>
    </Modal>
  );
}

// ── Navbatsiz mijoz ──────────────────────────────────────────────────────────

function WalkinModal({ shop, onClose, onDone }) {
  const nav = useNavigate();
  const [list, setList] = useState(null);
  const [posts, setPosts] = useState([]);
  const [sel, setSel] = useState([]);
  const [f, setF] = useState({ car_class: 'sedan', car_model: '', car_plate: '', phone: '', post_id: '' });
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get(`/auto/shops/${shop.id}/services`).then(({ data }) => {
      const rows = data.services.filter((s) => s.is_active);
      setList(rows);
      if (rows.length === 1) setSel([rows[0].id]);
    }).catch((e) => { setList([]); toast(errText(e), 'err'); });
    api.get(`/auto/shops/${shop.id}/posts`).then(({ data }) => setPosts(data.filter((p) => p.is_active))).catch(() => setPosts([]));
  }, [shop.id]);
  const veh = isVeh(shop);
  const P = place(shop);
  const fits = (s) => !veh || s.car_classes.includes(f.car_class);
  const picked = (list || []).filter((s) => sel.includes(s.id) && fits(s));
  const minutes = picked.reduce((a, s) => a + s.duration_min, 0);
  const total = picked.reduce((a, s) => a + (s.price_type === 'inspect' ? 0 : Number((veh && s.prices[f.car_class]) ?? s.price)), 0);
  const exact = picked.every((s) => s.price_type === 'fixed');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.post(`/auto/shops/${shop.id}/walkin`, {
        service_ids: picked.map((s) => s.id), car_class: veh ? f.car_class : null, car_model: (veh && f.car_model.trim()) || null,
        car_plate: (veh && f.car_plate.trim()) || null, phone: f.phone.trim() || null, post_id: f.post_id ? Number(f.post_id) : null,
      });
      onDone(data);
    } catch (er) { toast(errText(er), 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title="Navbatsiz mijoz" onClose={onClose} width={540}>
      {list === null && <div className="muted">Yuklanmoqda…</div>}
      {list?.length === 0 && <><div className="muted" style={{ marginBottom: 12 }}>Avval xizmat qo'shing.</div><Btn onClick={() => { onClose(); nav('/services'); }}><I n="plus" /> Xizmatlar</Btn></>}
      {list?.length > 0 && (
        <form onSubmit={submit}>
          {veh && <Field label="Mashina turi">
            <div className="chips">{CAR_CLASSES.map(([k, l]) => <button key={k} type="button" className={`chip${f.car_class === k ? ' on' : ''}`} onClick={() => setF({ ...f, car_class: k })}>{l}</button>)}</div>
          </Field>}
          <Field label="Xizmat">
            <div className="chips" style={{ maxHeight: 240, overflowY: 'auto' }}>
              {list.map((s) => <button key={s.id} type="button" disabled={!fits(s)} className={`chip${sel.includes(s.id) && fits(s) ? ' on' : ''}`}
                onClick={() => setSel(sel.includes(s.id) ? sel.filter((x) => x !== s.id) : [...sel, s.id])}>{s.name}</button>)}
            </div>
          </Field>
          {more ? (
            <>
              <div className="form-2">
                {veh && <Field label="Rusumi"><Input value={f.car_model} onChange={set('car_model')} maxLength={60} placeholder="Cobalt" /></Field>}
                {veh && <Field label="Davlat raqami"><Input value={f.car_plate} onChange={set('car_plate')} maxLength={20} placeholder="50 A 777 AA" /></Field>}
                <Field label="Telefon"><Input value={f.phone} onChange={set('phone')} maxLength={20} inputMode="tel" placeholder="+998 90 123 45 67" /></Field>
                <Field label={P.One}><select className="field" value={f.post_id} onChange={set('post_id')}><option value="">Bo'shini o'zi tanlasin</option>{posts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
              </div>
            </>
          ) : <Btn type="button" kind="plain" style={{ marginBottom: 12 }} onClick={() => setMore(true)}><I n="plus" /> {veh ? 'Mashina raqami, telefon, boks' : `Telefon, ${P.one}`}</Btn>}
          <div className="between" style={{ flexWrap: 'wrap' }}>
            <span className="muted">{picked.length ? <>{dur(minutes)} · <b style={{ color: 'var(--text)' }}>{total || exact ? `${fmtMoney(total)}${exact ? '' : ' dan'}` : "narxi ko'rikdan keyin"}</b></> : 'Xizmatni tanlang'}</span>
            <Btn disabled={busy || !picked.length}><I n={veh ? 'car' : 'check'} /> Boshlash</Btn>
          </div>
        </form>
      )}
    </Modal>
  );
}

// ── Xizmatlar ────────────────────────────────────────────────────────────────

const PRICE = [['fixed', 'Aniq narx'], ['from', '...dan boshlab'], ['inspect', "Ko'rikdan keyin"]];
const servicePrice = (s) => (s.price_type === 'inspect' ? "Ko'rikdan keyin" : `${fmtMoney(s.price)}${s.price_type === 'from' ? ' dan' : ''}`);

export function AutoServices({ shop }) {
  const [d, setD] = useState(null);
  const [edit, setEdit] = useState(null);
  const load = useCallback(() => api.get(`/auto/shops/${shop.id}/services`).then(({ data }) => setD(data)).catch((e) => toast(errText(e), 'err')), [shop.id]);
  useEffect(() => { load(); }, [load]);
  const rows = d?.services || [];
  const names = new Set(rows.map((s) => s.name.toLowerCase()));
  const templates = (d?.templates || []).filter((t) => !names.has(t.name.toLowerCase()));
  const toggle = async (s) => {
    try { await api.put(`/auto/shops/${shop.id}/services/${s.id}`, { ...s, is_active: !s.is_active }); load(); } catch (e) { toast(errText(e), 'err'); }
  };
  return (
    <div>
      <Header title="Xizmatlar" sub="Davomiyligi muhim: mijozga bo'sh soatlar shunga qarab ko'rsatiladi"
        right={<Btn onClick={() => setEdit({})}><I n="plus" /> Xizmat qo'shish</Btn>} />
      {!d && <div className="muted">Yuklanmoqda…</div>}
      {templates.length > 0 && (
        <Card style={{ padding: 16, marginBottom: 14 }}>
          <div style={{ marginBottom: 10 }}><b>Tayyor xizmatlar</b> <span className="muted" style={{ fontSize: 13 }}>— bosing, narxini o'zingiznikiga to'g'rilab saqlang</span></div>
          <div className="chips">{templates.map((t) => <button key={t.name} type="button" className="chip" onClick={() => setEdit(t)}><I n="plus" size={13} /> {t.name}</button>)}</div>
        </Card>
      )}
      {d && !rows.length && <Card style={{ padding: 30, textAlign: 'center' }} className="muted">Hali xizmat yo'q. Xizmat kiritilmaguncha mijozlar bron qila olmaydi.</Card>}
      <div style={{ display: 'grid', gap: 10 }}>
        {rows.map((s) => (
          <Card key={s.id} style={{ padding: 14, opacity: s.is_active ? 1 : 0.6 }}>
            <div className="between">
              <div style={{ flex: 1, minWidth: 0, cursor: 'pointer' }} onClick={() => setEdit(s)}>
                <b>{s.name}</b>
                <div className="muted" style={{ fontSize: 13, marginTop: 3 }}>
                  <b style={{ color: 'var(--text)' }}>{servicePrice(s)}</b> · {dur(s.duration_min)}
                  {isVeh(shop) && s.car_classes.length < CAR_CLASSES.length && ` · ${CAR_CLASSES.filter(([k]) => s.car_classes.includes(k)).map(([, l]) => l).join(', ')}`}
                </div>
                {isVeh(shop) && Object.keys(s.prices).length > 0 && <div className="faint" style={{ fontSize: 12, marginTop: 3 }}>{CAR_CLASSES.filter(([k]) => s.prices[k] !== undefined).map(([k, l]) => `${l}: ${fmtMoney(s.prices[k])}`).join(' · ')}</div>}
              </div>
              <Switch on={s.is_active} onChange={() => toggle(s)} title={s.is_active ? "Mijozlarga ko'rinadi" : 'Yashirilgan'} />
            </div>
          </Card>
        ))}
      </div>
      {edit && <ServiceModal shop={shop} service={edit} next={rows.length} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </div>
  );
}

function ServiceModal({ shop, service, next, onClose, onSaved }) {
  const isNew = !service.id;
  const [f, setF] = useState(() => ({
    name: service.name || '', description: service.description || '', price_type: service.price_type || 'fixed',
    price: service.price !== null && service.price !== undefined ? String(Math.round(service.price)) : '', duration_min: String(service.duration_min || 30),
    is_active: service.is_active ?? true, sort_order: service.sort_order ?? next,
    car_classes: service.car_classes || CAR_CLASSES.map(([k]) => k),
    prices: Object.fromEntries(Object.entries(service.prices || {}).map(([k, v]) => [k, String(Math.round(v))])),
  }));
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const veh = isVeh(shop);
  const toggleClass = (k) => setF({ ...f, car_classes: f.car_classes.includes(k) ? f.car_classes.filter((x) => x !== k) : [...f.car_classes, k] });
  const url = `/auto/shops/${shop.id}/services`;
  const save = async (e) => {
    e.preventDefault();
    if (veh && !f.car_classes.length) { toast('Kamida bitta mashina turini tanlang', 'err'); return; }
    const m = Number(f.duration_min);
    if (!(m >= 5 && m <= 720)) { toast("Davomiyligi 5 daqiqadan 12 soatgacha bo'lsin", 'err'); return; }
    setBusy(true);
    const priced = f.price_type !== 'inspect';
    const body = {
      name: f.name.trim(), description: f.description.trim() || null, price_type: f.price_type, price: priced ? Number(f.price) : null,
      prices: priced && veh ? Object.fromEntries(Object.entries(f.prices).filter(([k, v]) => v !== '' && f.car_classes.includes(k)).map(([k, v]) => [k, Number(v)])) : {},
      car_classes: veh ? f.car_classes : CAR_CLASSES.map(([k]) => k), duration_min: m, is_active: f.is_active, sort_order: f.sort_order,
    };
    try { await (isNew ? api.post(url, body) : api.put(`${url}/${service.id}`, body)); toast('Saqlandi'); onSaved(); } catch (er) { toast(errText(er), 'err'); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!(await ask("Mavjud bronlar saqlanib qoladi. Xizmat o'chirilsinmi?", { ok: "O'chirish", danger: true }))) return;
    try { await api.delete(`${url}/${service.id}`); toast("O'chirildi"); onSaved(); } catch (er) { toast(errText(er), 'err'); }
  };
  return (
    <Modal title={isNew ? 'Yangi xizmat' : service.name} onClose={onClose} width={560}>
      <form onSubmit={save}>
        <Field label="Nomi *"><Input value={f.name} onChange={set('name')} required minLength={2} maxLength={120} placeholder={veh ? 'Kompleks yuvish' : 'Soch olish'} style={{ width: '100%' }} /></Field>
        <Field label="Narx turi" hint={{ from: "Mijoz «...dan boshlab» ko'radi, yakuniy summani ish tugaganda kiritasiz", inspect: "Narx ko'rsatilmaydi, yakuniy summani ish tugaganda kiritasiz" }[f.price_type]}>
          <div className="chips">{PRICE.map(([k, l]) => <button key={k} type="button" className={`chip${f.price_type === k ? ' on' : ''}`} onClick={() => setF({ ...f, price_type: k })}>{l}</button>)}</div>
        </Field>
        {f.price_type !== 'inspect' && <Field label="Narxi, so'm *"><Input value={f.price} inputMode="numeric" required onChange={(e) => setF({ ...f, price: digits(e.target.value).slice(0, 9) })} style={{ width: '100%' }} /></Field>}
        <Field label="Davomiyligi, daqiqa *">
          <div className="chips">
            <Input value={f.duration_min} inputMode="numeric" required onChange={(e) => setF({ ...f, duration_min: digits(e.target.value).slice(0, 3) })} style={{ width: 80 }} />
            {[20, 30, 45, 60, 120, 240].map((m) => <button key={m} type="button" className={`chip${Number(f.duration_min) === m ? ' on' : ''}`} onClick={() => setF({ ...f, duration_min: String(m) })}>{dur(m)}</button>)}
          </div>
        </Field>
        {veh && <Field label="Qaysi mashinalarga" hint={f.price_type !== 'inspect' ? "Narxi boshqacha bo'lgan turga alohida narx yozing. Bo'sh qolsa — umumiy narx" : undefined}>
          {CAR_CLASSES.map(([k, l]) => {
            const on = f.car_classes.includes(k);
            return (
              <div key={k} className="between" style={{ padding: '5px 0' }}>
                <label className="row" style={{ cursor: 'pointer' }}><input type="checkbox" checked={on} onChange={() => toggleClass(k)} /> {l}</label>
                {f.price_type !== 'inspect' && <Input value={f.prices[k] || ''} disabled={!on} inputMode="numeric" placeholder={f.price || 'narxi'} style={{ width: 130 }} aria-label={`${l} narxi`}
                  onChange={(e) => setF({ ...f, prices: { ...f.prices, [k]: digits(e.target.value).slice(0, 9) } })} />}
              </div>
            );
          })}
        </Field>}
        <Field label="Tavsif"><textarea className="field" rows={2} value={f.description} onChange={set('description')} maxLength={500} placeholder="Nimalar kiradi" style={{ width: '100%' }} /></Field>
        <label className="row" style={{ marginBottom: 14 }}><Switch on={f.is_active} onChange={(x) => setF({ ...f, is_active: x })} /> Mijozlarga ko'rinadi</label>
        <div className="between">
          {isNew ? <span /> : <Btn type="button" kind="red" onClick={remove}><I n="trash" /> O'chirish</Btn>}
          <Btn disabled={busy}><I n="check" /> Saqlash</Btn>
        </div>
      </form>
    </Modal>
  );
}

// ── Joylar: avtoservisda — bokslar, qolganlarida — ustalar / kreslolar / xonalar ──────────────────────────────────────────────────────────────────

export function AutoPosts({ shop }) {
  const [rows, setRows] = useState(null);
  const [services, setServices] = useState([]);
  const [edit, setEdit] = useState(null);
  const load = useCallback(() => api.get(`/auto/shops/${shop.id}/posts`).then(({ data }) => setRows(data)).catch((e) => toast(errText(e), 'err')), [shop.id]);
  useEffect(() => {
    load();
    api.get(`/auto/shops/${shop.id}/services`).then(({ data }) => setServices(data.services)).catch((e) => toast(errText(e), 'err'));
  }, [load, shop.id]);
  const name = (id) => services.find((s) => s.id === id)?.name;
  const P = place(shop);
  // Xizmatlari o'chirilgan joy: bo'sh ro'yxat "hamma xizmat" bo'lib ketmasin — avval tanlatamiz
  const lost = (p) => !p.all_services && !p.service_ids.length;
  const toggle = async (p) => {
    if (lost(p)) { toast(`Avval bu ${P.one} xizmatlarini tanlang`, 'err'); setEdit(p); return; }
    try {
      const { data } = await api.put(`/auto/shops/${shop.id}/posts/${p.id}`, { name: p.name, service_ids: p.service_ids, note: p.note, about: p.about, sort_order: p.sort_order, is_active: !p.is_active });
      if (!data.is_active && data.upcoming) toast(`${p.name} yopildi. Unda ${data.upcoming} ta faol bron bor — boshqa ${P.one}ga o'tkazing`, 'err');
      load();
    } catch (e) { toast(errText(e), 'err'); }
  };
  return (
    <div>
      <Header title={P.many} sub={isVeh(shop) ? "Bir vaqtda nechta mashinaga xizmat qilsangiz, shuncha boks (post, ko'targich) oching"
        : "Har bir usta (kreslo, xona) — alohida joy. 2 va undan ko'p usta bo'lsa, mijoz bron qilishda ustani ism va rasmi bo'yicha tanlay oladi"}
        right={<Btn onClick={() => setEdit({})}><I n="plus" /> {P.One} qo'shish</Btn>} />
      {rows === null && <div className="muted">Yuklanmoqda…</div>}
      {rows?.length === 0 && <Card style={{ padding: 30, textAlign: 'center' }} className="muted">Hali {P.one} yo'q. {P.One} qo'shilmaguncha mijozlar bron qila olmaydi.</Card>}
      <div style={{ display: 'grid', gap: 10 }}>
        {rows?.map((p) => (
          <Card key={p.id} style={{ padding: 14, opacity: p.is_active ? 1 : 0.65 }}>
            <div className="between">
              {!isVeh(shop) && (p.photo_url ? <img src={p.photo_url} alt="" style={{ width: 44, height: 44, borderRadius: '50%', objectFit: 'cover', marginRight: 12 }} />
                : <span style={{ width: 44, height: 44, borderRadius: '50%', background: 'var(--soft)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginRight: 12, fontWeight: 800 }}>{p.name.trim().charAt(0).toUpperCase()}</span>)}
              <div style={{ flex: 1, minWidth: 0, cursor: 'pointer' }} onClick={() => setEdit(p)}>
                <b>{p.name}</b> {!p.is_active && <Badge color="gray">Yopiq</Badge>}
                {!isVeh(shop) && p.about && <div style={{ fontSize: 13, marginTop: 2 }}>{p.about}</div>}
                <div className="muted" style={{ fontSize: 13, marginTop: 3 }}>
                  {lost(p) ? <span style={{ color: 'var(--red-ink)' }}>Xizmat tanlanmagan — bron tushmaydi</span>
                    : p.all_services ? 'Hamma xizmatlar' : p.service_ids.map(name).filter(Boolean).join(', ')}
                </div>
                {p.note && <div className="faint" style={{ fontSize: 12, marginTop: 3 }}>{p.note}</div>}
              </div>
              <Switch on={p.is_active} onChange={() => toggle(p)} title={p.is_active ? "Yopish (ta'mir)" : 'Ochish'} />
            </div>
          </Card>
        ))}
      </div>
      {edit && <PostModal shop={shop} post={edit} services={services} next={rows?.length || 0} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </div>
  );
}

function PostModal({ shop, post, services, next, onClose, onSaved }) {
  const isNew = !post.id;
  const P = place(shop);
  const [f, setF] = useState({
    name: post.name || `${next + 1}-${P.one}`, all: isNew || post.all_services, service_ids: post.service_ids || [],
    is_active: post.is_active ?? true, note: post.note || '', sort_order: post.sort_order ?? next, about: post.about || '',
  });
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState(null);
  const [photo, setPhoto] = useState(post.photo_url || null);
  const preview = file ? URL.createObjectURL(file) : photo;
  const veh = isVeh(shop);
  const url = `/auto/shops/${shop.id}/posts`;
  const save = async (e) => {
    e.preventDefault();
    if (!f.all && !f.service_ids.length) { toast('Kamida bitta xizmat tanlang yoki «Hamma xizmatlar» ni yoqing', 'err'); return; }
    setBusy(true);
    const body = { name: f.name.trim(), service_ids: f.all ? [] : f.service_ids, is_active: f.is_active, note: f.note.trim() || null,
      sort_order: f.sort_order, about: veh ? post.about || null : f.about.trim() || null };
    try {
      const { data } = await (isNew ? api.post(url, body) : api.put(`${url}/${post.id}`, body));
      if (file) {
        const fd = new FormData();
        fd.append('file', file);
        await api.post(`${url}/${data.id}/photo`, fd);
      } else if (!photo && post.photo_url) await api.delete(`${url}/${post.id}/photo`);
      toast('Saqlandi');
      onSaved();
    } catch (er) { toast(errText(er), 'err'); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!(await ask(`«${post.name}» o'chirilsinmi?`, { ok: "O'chirish", danger: true }))) return;
    try { await api.delete(`${url}/${post.id}`); toast("O'chirildi"); onSaved(); } catch (er) { toast(errText(er), 'err'); }
  };
  const pick = (id) => setF({ ...f, service_ids: f.service_ids.includes(id) ? f.service_ids.filter((x) => x !== id) : [...f.service_ids, id] });
  return (
    <Modal title={isNew ? `Yangi ${P.one}` : post.name} onClose={onClose}>
      <form onSubmit={save}>
        <Field label={veh ? 'Nomi *' : 'Ustaning ismi yoki joy nomi *'}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={60} placeholder={veh ? "1-boks, Ko'targich" : 'Bobur, Malika, 1-kreslo, 2-xona'} style={{ width: '100%' }} /></Field>
        {!veh && <>
          <Field label="Usta haqida (mijozga ko'rinadi)" hint="Qisqacha: tajribasi, nimaga ixtisoslashgani">
            <Input value={f.about} onChange={(e) => setF({ ...f, about: e.target.value })} maxLength={200} placeholder="Masalan: 8 yil tajriba, erkaklar soch turmagi" style={{ width: '100%' }} />
          </Field>
          <Field label="Rasmi (ixtiyoriy)">
            <div className="row" style={{ gap: 12 }}>
              {preview ? <img src={preview} alt="" style={{ width: 56, height: 56, borderRadius: '50%', objectFit: 'cover' }} />
                : <span style={{ width: 56, height: 56, borderRadius: '50%', background: 'var(--soft)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><I n="users" /></span>}
              <label className="btn ghost" style={{ cursor: 'pointer' }}><I n="image" /> {preview ? 'Almashtirish' : 'Rasm tanlash'}
                <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => setFile(e.target.files?.[0] || null)} /></label>
              {preview && <Btn type="button" kind="ghost" onClick={() => { setFile(null); setPhoto(null); }}><I n="trash" /></Btn>}
            </div>
          </Field>
        </>}
        <label className="row" style={{ marginBottom: 12 }}><Switch on={f.all} onChange={(x) => setF({ ...f, all: x })} /> Hamma xizmatlar shu {P.one}da bajariladi</label>
        {!f.all && <Field label={`Shu ${P.one}dagi xizmatlar`}><div className="chips">{services.map((s) => <button key={s.id} type="button" className={`chip${f.service_ids.includes(s.id) ? ' on' : ''}`} onClick={() => pick(s.id)}>{s.name}</button>)}</div></Field>}
        <label className="row" style={{ marginBottom: 12 }}><Switch on={f.is_active} onChange={(x) => setF({ ...f, is_active: x })} /> {f.is_active ? 'Ochiq — bron tushadi' : "Yopiq (ta'mir va h.k.) — yangi bron tushmaydi"}</label>
        <Field label="Izoh (faqat sizga)"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={200} placeholder={isVeh(shop) ? "Masalan: nasos ta'mirda" : "Masalan: usta ta'tilda"} style={{ width: '100%' }} /></Field>
        <div className="between">
          {isNew ? <span /> : <Btn type="button" kind="red" onClick={remove}><I n="trash" /> O'chirish</Btn>}
          <Btn disabled={busy}><I n="check" /> Saqlash</Btn>
        </div>
      </form>
    </Modal>
  );
}

// ── Hisobot va sozlama ───────────────────────────────────────────────────────

const PREV = { 1: 'kechagi shu vaqtga nisbatan', 7: 'oldingi 7 kunga nisbatan', 30: 'oldingi 30 kunga nisbatan', 90: 'oldingi 90 kunga nisbatan' };
/** "+25% oldingi 7 kunga nisbatan" — oldin tushum bo'lmagan bo'lsa, foiz ma'nosiz */
const change = (cur, prev, days) => {
  if (!Number(prev)) return null;
  const p = Math.round((Number(cur) / Number(prev) - 1) * 100);
  return `${p > 0 ? '+' : ''}${p}% ${PREV[days]}`;
};

// Bo'sh joy bilan — aks holda Excel raqamni 9,98E+11 qilib ko'rsatadi
const phoneText = (p) => String(p || '').replace(/^\+?998(\d\d)(\d{3})(\d\d)(\d\d)$/, '998 $1 $2 $3 $4');

/** Davrdagi yopilgan bronlar — Excel ochadigan CSV (";" ajratuvchi, UTF-8 BOM) */
async function downloadVisits(shop, days) {
  const rows = [];
  for (let page = 1; page <= 50; page += 1) {
    // eslint-disable-next-line no-await-in-loop
    const { data } = await api.get(`/auto/shops/${shop.id}/visits`, { params: { status: 'done', days, page, limit: 100 } });
    rows.push(...data.items);
    if (!data.items.length || rows.length >= data.total) break;
  }
  const num = (v) => (v == null ? '' : String(Math.round(Number(v))));
  const head = ['#', 'Sana', 'Vaqti', place(shop).One, 'Mijoz', 'Telefon', 'Mashina', 'Raqami', 'Xizmatlar', 'Holat', "Summa, so'm", 'Manba', 'Baho', 'Sabab'];
  const lines = rows.map((v) => [v.id, local(v.starts_at).toISOString().slice(0, 10).split('-').reverse().join('.'), `${hm(v.starts_at)}–${hm(v.ends_at)}`, v.post_name,
    v.client_name, phoneText(v.client_phone), car(v), v.car_plate, v.services.join(', '), VISIT[v.status]?.[0] || v.status, v.status === 'completed' ? num(v.final_total) : '',
    v.source === 'walkin' ? 'Navbatsiz' : 'Ilova', v.rating, v.cancel_reason]);
  // "=" , "+", "-", "@" bilan boshlangan matn Excel'da formula bo'lib ketmasin (izohlarni mijoz yozadi)
  const esc = (x) => {
    let t = String(x ?? '');
    if (/^[=+\-@]/.test(t)) t = `'${t}`;
    return /[";\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([`\ufeff${[head, ...lines].map((r) => r.map(esc).join(';')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
  a.download = `bronlar-${todayISO()}-${days}-kun.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return rows.length;
}

export function AutoStats({ shop, feePercent }) {
  const [days, setDays] = useState('7');
  const [s, setS] = useState(null);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try { toast(`${await downloadVisits(shop, days)} ta bron yuklandi`); } catch (e) { toast(errText(e), 'err'); } finally { setSaving(false); }
  };
  useEffect(() => {
    let alive = true;
    api.get(`/auto/shops/${shop.id}/stats`, { params: { days } }).then(({ data }) => { if (alive) setS(data); }).catch((e) => toast(errText(e), 'err'));
    return () => { alive = false; };
  }, [shop.id, days]);
  const max = Math.max(1, ...(s?.daily || []).map((d) => Number(d.revenue)));
  return (
    <div>
      <Header title="Hisobot" sub={`Platforma xizmat haqi: ilovadan kelgan, yakunlangan bron summasining ${feePercent}%. Navbatsiz mijozdan olinmaydi`}
        right={<div className="stats-tools"><Tabs value={days} onChange={setDays} items={[['1', 'Bugun'], ['7', '7 kun'], ['30', '30 kun'], ['90', '90 kun']]} />
          <Btn kind="ghost" disabled={saving} onClick={save}><I n="download" /> {saving ? 'Yuklanmoqda…' : 'Excel'}</Btn></div>} />
      {s && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 14, marginBottom: 18 }}>
            <Stat icon="coins" label="Tushum" value={fmtMoney(s.revenue)} sub={change(s.revenue, s.prev.revenue, days)} />
            <Stat icon="done" label="Yakunlangan" value={s.done} sub={`Ilovadan ${s.done - s.walkins} · navbatsiz ${s.walkins}`} />
            <Stat icon="card" label="O'rtacha chek" value={s.done ? fmtMoney(s.revenue / s.done) : '—'} />
            <Stat icon="ban" label="Kelmagan mijozlar" value={s.no_shows} sub={`Bekor va rad etilgan: ${s.cancelled}`} />
            <Stat icon="wallet" label="Xizmat haqi" value={fmtMoney(s.fee)} />
          </div>
          {s.unanswered > 0 && (
            <div className="notice orange" style={{ marginBottom: 14 }}>
              {s.unanswered} ta bron vaqtida javob berilmagani uchun bekor bo'lgan. Mijozni yo'qotmaslik uchun bronga tezroq javob bering yoki sozlamalarda «Bronlar darhol tasdiqlansin» ni yoqing.
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(300px,1fr))', gap: 14 }}>
            <Card>
              <h3 style={{ marginTop: 0 }}>Kunlar bo'yicha tushum</h3>
              {!s.daily.length && <div className="muted">Ma'lumot yo'q</div>}
              {s.daily.map((d) => (
                <div key={d.day} className="row" style={{ marginBottom: 6, fontSize: 13 }}>
                  <span style={{ width: 44 }} className="muted">{String(d.day).slice(5, 10).split('-').reverse().join('.')}</span>
                  <div style={{ flex: 1, background: 'var(--fill)', borderRadius: 6, height: 14 }}>
                    <div style={{ width: `${(Number(d.revenue) / max) * 100}%`, background: 'var(--primary)', height: '100%', borderRadius: 6 }} />
                  </div>
                  <span style={{ textAlign: 'right' }}>{fmtMoney(d.revenue)} <span className="faint">({d.visits})</span></span>
                </div>
              ))}
            </Card>
            <Card>
              <h3 style={{ marginTop: 0 }}>Eng ko'p xizmatlar</h3>
              {!s.top.length && <div className="muted">Ma'lumot yo'q</div>}
              {s.top.map((t) => <div key={t.name} className="kv-row"><span className="k">{t.name}</span><span className="v">{t.n} marta</span></div>)}
              {s.hours.length > 0 && (
                <>
                  <h3 style={{ margin: '20px 0 8px' }}>Eng gavjum soatlar</h3>
                  {s.hours.map((x) => <div key={x.hour} className="kv-row"><span className="k">{String(x.hour).padStart(2, '0')}:00 – {String((x.hour + 1) % 24).padStart(2, '0')}:00</span><span className="v">{x.n} ta</span></div>)}
                </>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

/** Bronni kim tasdiqlaydi: servis o'zi yoki tizim (darhol). Faqat egasi o'zgartiradi */
export function AutoConfirmCard({ shop }) {
  const [d, setD] = useState(null);
  useEffect(() => { api.get(`/auto/shops/${shop.id}/services`).then(({ data }) => setD(data)).catch((e) => toast(errText(e), 'err')); }, [shop.id]);
  if (!d) return null;
  const on = d.auto_confirm ?? d.instant_default;
  const save = async (v) => {
    try {
      const { data } = await api.put(`/auto/shops/${shop.id}/settings`, { auto_confirm: v });
      setD({ ...d, ...data }); toast('Saqlandi');
    } catch (e) { toast(errText(e), 'err'); }
  };
  return (
    <Card style={{ padding: 22, marginBottom: 14 }}>
      <label className="row"><Switch on={on} onChange={save} /> <b>Bronlar darhol tasdiqlansin</b></label>
      <div className="faint" style={{ fontSize: 12.5, marginTop: 8 }}>
        {on ? "Mijoz bo'sh soatni tanlasa, bron o'sha zahoti tasdiqlanadi. 30 kunda 3 marta kelmagan mijozning bronini baribir o'zingiz tasdiqlaysiz."
          : "Har bir bronni 30 daqiqa ichida o'zingiz tasdiqlaysiz, rad etasiz yoki boshqa vaqt taklif qilasiz. Javob bo'lmasa, bron bekor bo'ladi."}
      </div>
    </Card>
  );
}
