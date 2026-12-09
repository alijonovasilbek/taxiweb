import React, { useCallback, useEffect, useState } from 'react';
import api from '../services/api';
import { I } from '../components/icons';
import { Btn, Card, Field, Header, Input, errText, fmtDate, toast } from '../components/ui';
import { ask } from '../components/dialog';

export default function Staff({ shop }) {
  const [rows, setRows] = useState([]);
  const [login, setLogin] = useState('');
  const owner = shop.my_role === 'owner';
  const load = useCallback(() => api.get(`/market/shops/${shop.id}/staff`).then(({ data }) => setRows(data))
    .catch((e) => toast(errText(e), 'err')), [shop.id]);
  useEffect(() => { load(); }, [load]);
  const add = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.post(`/market/shops/${shop.id}/staff`, { login: login.trim() });
      toast(`${data.first_name} qo'shildi`);
      setLogin('');
      load();
    } catch (err) { toast(errText(err), 'err'); }
  };
  const remove = async (u) => {
    if (!(await ask(`${u.first_name} xodimlar ro'yxatidan o'chirilsinmi?`, { danger: true }))) return;
    try { await api.delete(`/market/shops/${shop.id}/staff/${u.user_id}`); load(); } catch (err) { toast(errText(err), 'err'); }
  };
  return (
    <div>
      <Header title="Xodimlar" sub="Xodimlar bronlarni qabul qiladi va mahsulotlarni boshqaradi. Sozlamalar va balans — faqat egasida." />
      <Card style={{ padding: '6px 18px', marginBottom: 16, maxWidth: 680 }}>
        {rows.map((u) => (
          <div key={u.user_id} className="kv-row" style={{ alignItems: 'center' }}>
            <span className="k" style={{ flex: 1 }}><b>{u.first_name} {u.last_name || ''}</b>
              <div className="faint" style={{ fontSize: 12 }}>{u.phone || u.login || ''} · {u.role === 'owner' ? 'Egasi' : 'Xodim'} · {fmtDate(u.created_at)}</div></span>
            {owner && u.role !== 'owner' && <Btn kind="ghost" onClick={() => remove(u)}><I n="trash" /></Btn>}
          </div>
        ))}
      </Card>
      {owner && (
        <Card style={{ padding: 20, maxWidth: 680 }}>
          <form onSubmit={add}>
            <Field label="Xodim qo'shish" hint="Xodimning Chortoq logini, telefon raqami yoki Telegram username'i. U avval Chortoq botida ro'yxatdan o'tgan bo'lishi kerak.">
              <div className="row"><Input value={login} onChange={(e) => setLogin(e.target.value)} placeholder="+998901234567 yoki @username" /><Btn disabled={login.trim().length < 3}><I n="userPlus" /> Qo'shish</Btn></div>
            </Field>
          </form>
        </Card>
      )}
    </div>
  );
}
