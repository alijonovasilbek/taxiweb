import React, { useCallback, useEffect, useState } from 'react';
import api from '../services/api';
import { I } from '../components/icons';
import { Badge, Btn, Card, Field, Header, Input, errText, fmtDate, fmtMoney, toast, loadErr } from '../components/ui';
import { ask } from '../components/dialog';

const KIND = { topup: "To'ldirish", fee: 'Xizmat haqi', adjust: 'Tuzatish', refund: 'Qaytarish', package: 'Paket' };
const TOPUP = { pending: ['Tekshirilmoqda', 'orange'], approved: ['Tasdiqlandi', 'green'], rejected: ['Rad etildi', 'red'] };

/** Do'kon egasining balansi: xizmat haqi shu yerdan yechiladi. To'ldirish — kartaga o'tkazib chek yuborish. */
export default function Balance({ feePercent }) {
  const [b, setB] = useState(null);
  const [amount, setAmount] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get('/balance').then(({ data }) => setB(data)).catch((e) => toast(errText(e), 'err')), []);
  useEffect(() => { load(); }, [load]);
  const send = async (e) => {
    e.preventDefault();
    if (!file || Number(amount) < 1000) return toast("Summa va chek rasmini kiriting", 'err');
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('amount', String(Number(amount)));
      fd.append('file', file);
      await api.post('/balance/topups', fd);
      toast('Chek yuborildi — admin tasdiqlagach balans to\'ldiriladi');
      setAmount(''); setFile(null); load();
    } catch (err) { toast(errText(err), 'err'); } finally { setBusy(false); }
  };
  if (!b) return <div className="muted">Yuklanmoqda…</div>;
  return (
    <div>
      <Header title="Balans" sub={`Har yakunlangan bron uchun mahsulot summasining ${feePercent}% balansdan yechiladi — yoki paket oling`} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))', gap: 14, marginBottom: 16 }}>
        <Card style={{ padding: 22 }}>
          <div className="muted">Joriy balans</div>
          <div style={{ fontSize: 32, fontWeight: 800, margin: '6px 0', color: b.balance < 0 ? 'var(--red)' : undefined }}>{fmtMoney(b.balance)}</div>
          {b.balance < 0 && <div className="notice red" style={{ marginTop: 10 }}>Balans manfiy. Balansni to'ldiring, aks holda do'kon vaqtincha to'xtatilishi mumkin.</div>}
        </Card>
        <Card style={{ padding: 22 }}>
          <h3 style={{ marginTop: 0 }}>Balansni to'ldirish</h3>
          {b.card_number ? (
            <div style={{ marginBottom: 12 }}>
              <div className="muted">Kartaga o'tkazing:</div>
              <div style={{ fontSize: 20, fontWeight: 800, fontFamily: 'var(--mono)' }}>{b.card_number}</div>
              <div className="muted">{b.card_owner}</div>
              {b.note && <div className="faint" style={{ fontSize: 12 }}>{b.note}</div>}
            </div>
          ) : <div className="muted" style={{ marginBottom: 12 }}>Karta raqamini administratordan so'rang.</div>}
          <form onSubmit={send}>
            <Field label="O'tkazilgan summa, so'm"><Input value={amount} inputMode="numeric" onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} /></Field>
            <Field label="Chek rasmi (skrinshot)"><input type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} /></Field>
            <Btn disabled={busy}><I n="send" /> Chekni yuborish</Btn>
          </form>
        </Card>
      </div>
      <Package onBought={load} />
      {b.topups.length > 0 && (
        <Card style={{ padding: '8px 18px', marginBottom: 14 }}>
          <h3>Cheklar</h3>
          {b.topups.map((t) => { const [l, c] = TOPUP[t.status] || [t.status, 'gray']; return (
            <div key={t.id} className="kv-row"><span className="k">{fmtMoney(t.approved_amount || t.amount)} · <Badge color={c}>{l}</Badge>{t.reject_reason ? ` — ${t.reject_reason}` : ''}</span><span className="v muted">{fmtDate(t.created_at)}</span></div>
          ); })}
        </Card>
      )}
      <Card style={{ padding: '8px 18px' }}>
        <h3>Harakatlar</h3>
        {b.transactions.length === 0 && <div className="muted" style={{ paddingBottom: 12 }}>Hali harakat yo'q</div>}
        {b.transactions.map((t) => (
          <div key={t.id} className="kv-row">
            <span className="k">{KIND[t.kind] || t.kind}{t.note ? ` · ${t.note}` : ''}<div className="faint" style={{ fontSize: 12 }}>{fmtDate(t.created_at)}</div></span>
            <span className="v" style={{ color: t.amount < 0 ? 'var(--red)' : 'var(--green)', fontWeight: 700 }}>{t.amount > 0 ? '+' : ''}{fmtMoney(t.amount)}</span>
          </div>
        ))}
      </Card>
    </div>
  );
}

/** Muddatli paket: faol bo'lsa bronlar uchun foiz yechilmaydi. Faol paket ustiga olinsa — muddati uzayadi. */
function Package({ onBought }) {
  const [pk, setPk] = useState(null);
  const [busy, setBusy] = useState(null);
  const load = useCallback(() => api.get('/market/packages').then(({ data }) => setPk(data)).catch(loadErr), []);
  useEffect(() => { load(); }, [load]);
  if (!pk || !pk.plans.length) return null;
  const buy = async (plan) => {
    if (!(await ask(`${plan.days} kunlik paket — ${fmtMoney(plan.price)}. Balansdan yechilsinmi?`))) return;
    setBusy(plan.id);
    try { const { data } = await api.post(`/market/packages/${plan.id}/buy`); setPk(data); toast('Paket faollashtirildi'); onBought(); }
    catch (e) { toast(errText(e), 'err'); } finally { setBusy(null); }
  };
  return (
    <Card style={{ padding: 22, marginBottom: 14 }}>
      <div className="between" style={{ marginBottom: 10 }}>
        <h3 style={{ margin: 0 }}>Xizmat haqi paketi</h3>
        {pk.active ? <Badge color="green">Faol · {fmtDate(pk.ends_at)} gacha</Badge> : <Badge color="gray">Paket yo'q — har bron uchun {pk.fee_percent}%</Badge>}
      </div>
      <div className="muted" style={{ marginBottom: 12 }}>Paket davomida yakunlangan bronlar uchun foiz yechilmaydi. Ko'p sotadigan do'konlarga foydali.</div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
        {pk.plans.map((p) => (
          <Btn key={p.id} kind={pk.active ? 'ghost' : undefined} disabled={busy === p.id} onClick={() => buy(p)}>
            {p.days} kun — {fmtMoney(p.price)}{pk.active ? ' (uzaytirish)' : ''}
          </Btn>
        ))}
      </div>
    </Card>
  );
}
