import React, { useEffect, useState } from 'react';
import api from '../services/api';
import { Card, Header, Stat, Tabs, errText, fmtMoney, toast } from '../components/ui';

export default function Stats({ shop, feePercent }) {
  const [days, setDays] = useState('30');
  const [s, setS] = useState(null);
  useEffect(() => {
    api.get(`/market/shops/${shop.id}/stats`, { params: { days } }).then(({ data }) => setS(data)).catch((e) => toast(errText(e), 'err'));
  }, [shop.id, days]);
  const max = Math.max(1, ...(s?.daily || []).map((d) => Number(d.revenue)));
  return (
    <div>
      <Header title="Hisobot" sub={`Platforma xizmat haqi: yakunlangan bron summasining ${feePercent}%`}
        right={<Tabs value={days} onChange={setDays} items={[['1', 'Bugun'], ['7', '7 kun'], ['30', '30 kun'], ['90', '90 kun']]} />} />
      {s && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 14, marginBottom: 18 }}>
            <Stat icon="coins" label="Savdo" value={fmtMoney(s.revenue)} />
            <Stat icon="done" label="Yakunlangan bronlar" value={s.completed} sub={`Faol: ${s.active}`} />
            <Stat icon="ban" label="Bekor qilingan" value={s.cancelled} />
            <Stat icon="wallet" label="Xizmat haqi" value={fmtMoney(s.fees)} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))', gap: 14 }}>
            <Card style={{ padding: 20 }}>
              <h3 style={{ marginTop: 0 }}>Kunlar bo'yicha savdo</h3>
              {s.daily.length === 0 && <div className="muted">Ma'lumot yo'q</div>}
              {s.daily.map((d) => (
                <div key={d.day} className="row" style={{ marginBottom: 6, fontSize: 13 }}>
                  <span style={{ width: 80 }} className="muted">{String(d.day).slice(5).split('-').reverse().join('.')}</span>
                  <div style={{ flex: 1, background: 'var(--fill)', borderRadius: 6, height: 14 }}>
                    <div style={{ width: `${(Number(d.revenue) / max) * 100}%`, background: 'var(--primary)', height: '100%', borderRadius: 6 }} />
                  </div>
                  <span style={{ width: 120, textAlign: 'right' }}>{fmtMoney(d.revenue)}</span>
                </div>
              ))}
            </Card>
            <Card style={{ padding: 20 }}>
              <h3 style={{ marginTop: 0 }}>Eng ko'p sotilganlar</h3>
              {s.top.length === 0 && <div className="muted">Ma'lumot yo'q</div>}
              {s.top.map((t) => (
                <div key={t.name} className="kv-row"><span className="k">{t.name} <span className="faint">× {Number(t.qty)}</span></span><span className="v">{fmtMoney(t.revenue)}</span></div>
              ))}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
