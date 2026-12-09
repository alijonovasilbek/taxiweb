import React, { useEffect, useState } from 'react';
import api from '../../services/api';
import { I } from '../../components/icons';
import {
  Badge, Btn, Field, Header, Input, Modal, Pager, Person, SearchInput, Table, Tabs, errText, fmtDate, fmtMoney, toast, useList, fetchAllPages } from '../../components/ui';

/**
 * Ijrochilar balansi: haydovchi/texnika egasi kartaga pul o'tkazib, chekni ilova yoki bot orqali yuboradi →
 * admin shu yerda tekshirib tasdiqlaydi. Har bir bajarilgan buyurtma uchun xizmat haqi avtomatik yechiladi.
 */
export default function Balance() {
  const [tab, setTab] = useState('topups');
  return (
    <div>
      <Header title="Balans" sub="Cheklarni tasdiqlash, ijrochilar balansi va har buyurtma uchun xizmat haqi" />
      <div style={{ marginBottom: 16 }}>
        <Tabs value={tab} onChange={setTab} items={[['topups', 'Cheklar'], ['users', 'Ijrochilar balansi'], ['fees', 'Xizmat haqlari']]} />
      </div>
      {tab === 'topups' && <Topups />}
      {tab === 'users' && <Users />}
      {tab === 'fees' && <Fees />}
    </div>
  );
}

const TOPUP = { pending: ['Kutilmoqda', 'orange'], approved: ['Tasdiqlandi', 'green'], rejected: ['Rad etildi', 'red'] };

function Topups() {
  const list = useList('/balance/topups', { status: 'pending' });
  const [open, setOpen] = useState(null);
  return (
    <>
      <div style={{ marginBottom: 12 }}>
        <Tabs value={list.params.status} onChange={(v) => list.set({ status: v })}
          items={[['pending', 'Kutilmoqda', list.raw.pending], ['approved', 'Tasdiqlangan'], ['rejected', 'Rad etilgan'], ['all', 'Hammasi']]} />
      </div>
      <Table exportName="cheklar" fetchAll={() => fetchAllPages('/balance/topups', list.params)} loading={list.loading} rows={list.rows} empty="Cheklar yo'q" onRowClick={setOpen}
        columns={[
          { title: '#', render: (t) => <b>#{t.id}</b> },
          { title: 'Ijrochi', render: (t) => <Person id={t.user_id} name={`${t.first_name || ''} ${t.last_name || ''}`.trim()} sub={t.phone} /> },
          { title: 'Summa', render: (t) => <b>{t.approved_amount ? fmtMoney(t.approved_amount) : t.amount ? fmtMoney(t.amount) : <span className="faint">ko'rsatilmagan</span>}</b> },
          { title: 'Manba', render: (t) => <Badge color="gray">{t.source === 'bot' ? 'Bot' : 'Ilova'}</Badge> },
          { title: 'Joriy balans', render: (t) => fmtMoney(t.user_balance) },
          { title: 'Holat', render: (t) => { const [l, c] = TOPUP[t.status] || [t.status, 'gray']; return <Badge color={c}>{l}</Badge>; } },
          { title: 'Sana', render: (t) => <span className="muted">{fmtDate(t.created_at)}</span> },
        ]} />
      <Pager page={list.params.page} total={list.total} limit={list.params.limit} onChange={list.setPage} onLimit={list.setLimit} />
      {open && <TopupModal t={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); list.reload(); }} />}
    </>
  );
}

function TopupModal({ t, onClose, onDone }) {
  const [amount, setAmount] = useState(String(t.amount ? Math.round(t.amount) : ''));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = t.status === 'pending';

  const approve = async () => {
    const n = Number(String(amount).replace(/\D/g, ''));
    if (!n) return toast('Summani kiriting', 'err');
    setBusy(true);
    try {
      await api.post(`/balance/topups/${t.id}/approve`, { amount: n });
      toast(`Balans to'ldirildi: +${fmtMoney(n)}`);
      onDone();
    } catch (e) { toast(errText(e), 'err'); } finally { setBusy(false); }
  };
  const reject = async () => {
    if (!reason.trim()) return toast('Rad etish sababini yozing', 'err');
    setBusy(true);
    try {
      await api.post(`/balance/topups/${t.id}/reject`, { reason: reason.trim() });
      toast('Chek rad etildi');
      onDone();
    } catch (e) { toast(errText(e), 'err'); } finally { setBusy(false); }
  };

  return (
    <Modal title={`Chek #${t.id}`} onClose={onClose} width={560}>
      <Person id={t.user_id} name={`${t.first_name || ''} ${t.last_name || ''}`.trim()} sub={`${t.phone || ''} · balans ${fmtMoney(t.user_balance)}`} />
      {t.comment && <div className="muted" style={{ margin: '10px 0', fontSize: 13 }}>Izoh: {t.comment}</div>}
      {t.receipt ? (
        <a href={t.receipt} target="_blank" rel="noreferrer" className="receipt">
          <img src={t.receipt} alt="Chek (PDF bo'lsa — bosib oching)" />
          <span className="receipt-open"><I n="eye" size={14} /> To'liq ochish</span>
        </a>
      ) : <div className="faint" style={{ margin: '12px 0' }}>Chek rasmi yo'q</div>}
      {pending ? (
        <>
          <Field label="Tushgan summa (so'm)" hint="Chekdagi summani tekshirib kiriting">
            <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="numeric" placeholder="50000" />
          </Field>
          <Btn onClick={approve} disabled={busy} style={{ width: '100%', marginBottom: 14 }}><I n="check" size={16} />Tasdiqlash va balansga qo'shish</Btn>
          <Field label="Yoki rad etish sababi">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Chek o'qilmaydi / pul tushmagan" />
          </Field>
          <Btn kind="red" onClick={reject} disabled={busy} style={{ width: '100%' }}><I n="ban" size={16} />Rad etish</Btn>
        </>
      ) : (
        <div className="muted" style={{ marginTop: 12 }}>
          {TOPUP[t.status]?.[0]}{t.approved_amount ? ` · ${fmtMoney(t.approved_amount)}` : ''}{t.reject_reason ? ` · ${t.reject_reason}` : ''} · {fmtDate(t.reviewed_at)}
        </div>
      )}
    </Modal>
  );
}

const KIND = { package: 'Paket', topup: "To'ldirish", fee: 'Xizmat haqi', adjust: 'Tuzatish', refund: 'Qaytarish' };

function Users() {
  const list = useList('/balance/users', { search: '' });
  const [open, setOpen] = useState(null);
  return (
    <>
      <div style={{ marginBottom: 12, maxWidth: 360 }}>
        <SearchInput value={list.params.search} onChange={(v) => list.set({ search: v })} placeholder="Ism yoki telefon…" />
      </div>
      <Table exportName="balanslar" fetchAll={() => fetchAllPages('/balance/users', list.params)} loading={list.loading} rows={list.rows} empty="Ijrochilar topilmadi" onRowClick={setOpen}
        columns={[
          { title: 'Ijrochi', render: (u) => <Person id={u.id} name={`${u.first_name || ''} ${u.last_name || ''}`.trim()} sub={u.phone} /> },
          { title: 'Turi', render: (u) => <>{u.is_driver && <Badge color="blue">Taksi</Badge>} {u.vehicles > 0 && <Badge color="gray">{u.vehicles} transport</Badge>}</> },
          { title: 'Balans', render: (u) => <b style={{ color: u.balance < 1000 ? 'var(--red-ink)' : 'inherit' }}>{fmtMoney(u.balance)}</b> },
          { title: "To'lov turi", render: (u) => (u.package_until
            ? <Badge color="green">Paket · {fmtDate(u.package_until)} gacha</Badge>
            : <span className="muted">Har buyurtma</span>) },
          { title: 'Oxirgi harakat', render: (u) => <span className="muted">{fmtDate(u.last_tx)}</span> },
        ]} />
      <Pager page={list.params.page} total={list.total} limit={list.params.limit} onChange={list.setPage} onLimit={list.setLimit} />
      {open && <UserModal u={open} onClose={() => setOpen(null)} onDone={list.reload} />}
    </>
  );
}

function UserModal({ u, onClose, onDone }) {
  const [data, setData] = useState(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api.get(`/balance/users/${u.id}`).then(({ data: d }) => setData(d)).catch((e) => toast(errText(e), 'err'));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const adjust = async (sign) => {
    const n = Number(String(amount).replace(/\D/g, ''));
    if (!n || !note.trim()) return toast('Summa va izohni kiriting', 'err');
    setBusy(true);
    try {
      await api.post(`/balance/users/${u.id}/adjust`, { amount: sign * n, note: note.trim() });
      toast('Balans o\'zgartirildi');
      setAmount(''); setNote('');
      load(); onDone();
    } catch (e) { toast(errText(e), 'err'); } finally { setBusy(false); }
  };

  return (
    <Modal title="Ijrochi balansi" onClose={onClose} width={600}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <Person id={u.id} name={`${u.first_name || ''} ${u.last_name || ''}`.trim()} sub={u.phone} />
        <b style={{ fontSize: 22 }}>{fmtMoney(data?.user.balance ?? u.balance)}</b>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 8 }}>
        <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="numeric" placeholder="Summa" />
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Izoh (masalan: naqd to'lov)" />
      </div>
      <div style={{ display: 'flex', gap: 8, margin: '10px 0 18px' }}>
        <Btn onClick={() => adjust(1)} disabled={busy} style={{ flex: 1 }}><I n="plus" size={16} />Qo'shish</Btn>
        <Btn kind="ghost" onClick={() => adjust(-1)} disabled={busy} style={{ flex: 1 }}>Ayirish</Btn>
      </div>
      <div className="lbl">Harakatlar</div>
      {!data?.transactions.length && <div className="faint">Harakat yo'q</div>}
      {data?.transactions.map((x) => (
        <div key={x.id} className="kv-row">
          <span className="k">{fmtDate(x.created_at)} · {KIND[x.kind] || x.kind}{x.note ? ` · ${x.note}` : ''}</span>
          <span className="v" style={{ color: x.amount < 0 ? 'var(--red-ink)' : 'var(--green-ink, #13743d)' }}>{x.amount > 0 ? '+' : ''}{fmtMoney(x.amount)}</span>
        </div>
      ))}
    </Modal>
  );
}

function Fees() {
  const [data, setData] = useState(null);
  const [card, setCard] = useState({ card_number: '', card_owner: '', note: '' });
  const load = () => api.get('/fees').then(({ data: d }) => {
    setData(d);
    setCard({ card_number: d.card_number, card_owner: d.card_owner, note: d.note });
  }).catch((e) => toast(errText(e), 'err'));
  useEffect(() => { load(); }, []);

  const saveFee = async (code, value) => {
    const n = Number(String(value).replace(/\D/g, ''));
    try {
      await api.put(`/fees/${code}`, { amount: n });
      toast('Saqlandi');
      load();
    } catch (e) { toast(errText(e), 'err'); }
  };
  const [plans, setPlans] = useState([]);
  const loadPlans = () => api.get('/fee-plans').then(({ data: d }) => setPlans(d.items)).catch((e) => toast(errText(e), 'err'));
  useEffect(() => { loadPlans(); }, []);
  const savePlan = async (p, price, isActive) => {
    try {
      await api.put(`/fee-plans/${p.id}`, { price: Number(String(price).replace(/\D/g, '')), is_active: isActive });
      toast('Saqlandi');
      loadPlans();
    } catch (e) { toast(errText(e), 'err'); }
  };
  const saveCard = async (e) => {
    e.preventDefault();
    try {
      await api.put('/topup-card', card);
      toast('Karta ma\'lumoti saqlandi');
    } catch (err) { toast(errText(err), 'err'); }
  };

  return (
    <div className="fees-grid">
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Har bir buyurtma uchun xizmat haqi</h3>
        <div className="muted" style={{ fontSize: 13, marginBottom: 12 }}>Buyurtma bajarilganda ijrochi balansidan yechiladi. Balansi shu summadan kam bo'lsa — yangi buyurtma ololmaydi.</div>
        {data?.items.map((f) => <FeeRow key={f.code} f={f} onSave={saveFee} />)}
      </div>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Taksi paketlari</h3>
        <div className="muted" style={{ fontSize: 13, marginBottom: 12 }}>
          Haydovchi o'zi tanlaydi: har buyurtma uchun to'lash yoki paket. Paket balansdan sotib olinadi va muddati davomida
          taksi buyurtmalari uchun xizmat haqi yechilmaydi.
        </div>
        {plans.filter((p) => (p.kind || 'taxi') === 'taxi').map((p) => <PlanRow key={p.id} p={p} onSave={savePlan} />)}
      </div>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Do'kon va dorixona paketlari</h3>
        <div className="muted" style={{ fontSize: 13, marginBottom: 12 }}>
          Do'kon egasi kabinetida (Balans) sotib oladi. Paket davomida yakunlangan bronlar uchun foiz yechilmaydi.
        </div>
        {plans.filter((p) => p.kind === 'market').map((p) => <PlanRow key={p.id} p={p} onSave={savePlan} />)}
      </div>
      <form className="card" onSubmit={saveCard}>
        <h3 style={{ marginTop: 0 }}>To'ldirish uchun karta</h3>
        <div className="muted" style={{ fontSize: 13, marginBottom: 12 }}>Ijrochilar ilovadagi Balans sahifasida va botdagi /balans buyrug'ida shu kartani ko'radi.</div>
        <Field label="Karta raqami"><Input value={card.card_number} onChange={(e) => setCard({ ...card, card_number: e.target.value })} placeholder="8600 1234 5678 9012" /></Field>
        <Field label="Karta egasi"><Input value={card.card_owner} onChange={(e) => setCard({ ...card, card_owner: e.target.value })} placeholder="ALIJONOV A." /></Field>
        <Field label="Qo'shimcha izoh"><Input value={card.note} onChange={(e) => setCard({ ...card, note: e.target.value })} placeholder="Masalan: chekni 1 soat ichida tekshiramiz" /></Field>
        <Btn type="submit" style={{ width: '100%' }}>Saqlash</Btn>
      </form>
    </div>
  );
}

function PlanRow({ p, onSave }) {
  const [v, setV] = useState(String(Math.round(p.price)));
  const changed = Number(v) !== Math.round(p.price);
  return (
    <div className="kv-row" style={{ alignItems: 'center' }}>
      <span className="k">
        <b>{p.days} kunlik</b>{' '}
        {p.active_users > 0 && <Badge color="green">{p.active_users} faol</Badge>}
        {!p.is_active && <Badge color="gray">O'chirilgan</Badge>}
      </span>
      <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <Input value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ''))} inputMode="numeric" style={{ width: 110, textAlign: 'right' }} />
        <span className="muted" style={{ fontSize: 12 }}>so'm</span>
        <Btn kind={changed ? 'primary' : 'ghost'} disabled={!changed} onClick={() => onSave(p, v, p.is_active)} style={{ padding: '6px 10px' }}><I n="check" size={14} /></Btn>
        <Btn kind="ghost" onClick={() => onSave(p, p.price, !p.is_active)} style={{ padding: '6px 10px' }}>{p.is_active ? "O'chirish" : 'Yoqish'}</Btn>
      </span>
    </div>
  );
}

function FeeRow({ f, onSave }) {
  const [v, setV] = useState(String(Math.round(f.amount)));
  const changed = Number(v) !== Math.round(f.amount);
  return (
    <div className="kv-row" style={{ alignItems: 'center' }}>
      <span className="k">{f.name}</span>
      <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <Input value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ''))} inputMode="numeric" style={{ width: 110, textAlign: 'right' }} />
        <span className="muted" style={{ fontSize: 12 }}>so'm</span>
        <Btn kind={changed ? 'primary' : 'ghost'} disabled={!changed} onClick={() => onSave(f.code, v)} style={{ padding: '6px 10px' }}><I n="check" size={14} /></Btn>
      </span>
    </div>
  );
}
