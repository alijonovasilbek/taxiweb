import React, { useEffect, useState } from 'react';
import api from '../../services/api';
import { Btn, Drawer, ErrorBox, Header, KV, Pager, SearchInput, Select, StatusBadge, Table, errText, fmtDate, fmtMoney, fetchAllPages, loadErr } from '../../components/ui';
import { I } from '../../components/icons';
import { ask } from '../../components/dialog';

const DAYS = ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'];
const LAYOUT = { car4: "4 o'rinli", van6: "6 o'rinli", van7: "7 o'rinli", bus15: "15 o'rinli" };
const seatsTxt = (b) => (b.seat_codes?.length ? `${b.seat_codes.join(', ')}-o'rin` : `${b.seats} o'rin`);

/** O'rindiq sxemasi: kim qayerda o'tiradi (band — ism, yopiq — ✕) */
function Seats({ map }) {
  return (
    <div className="seatmap">
      {map.rows.map((row, ri) => (
        <div key={ri} className="seatmap-row">
          {row.map((c, i) => {
            if (!c) return <span key={`g${i}`} className="seat-gap" />;
            if (c.kind === 'driver') return <span key="D" className="seat driver">🚘</span>;
            return (
              <span key={c.code} className={`seat ${c.status}`} title={c.passenger || ''}>
                <b>{c.status === 'blocked' ? '✕' : c.code}</b>
                <small>{c.passenger ? c.passenger.split(' ')[0] : c.front ? 'old' : ''}</small>
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function TripDrawer({ id, onClose }) {
  const [t, setT] = useState(null);
  useEffect(() => { api.get(`/carpool/trips/${id}`).then(({ data }) => setT(data)).catch(loadErr); }, [id]);
  return (
    <Drawer title={`Qatnov #${id}`} onClose={onClose}>
      {!t ? 'Yuklanmoqda...' : (
        <div style={{ display: 'grid', gap: 16 }}>
          <KV rows={[
            ["Yo'nalish", `${t.from_address} → ${t.to_address}`],
            ["Jo'nash", fmtDate(t.departure_at)],
            ['Haydovchi', `${t.driver_name || ''} ${t.driver_last_name || ''} · ${t.driver_phone || ''}`],
            ['Transport', `${t.vehicle_model || '—'} ${t.vehicle_plate || ''}`],
            ['Narx', t.front_seat_price ? `Old: ${fmtMoney(t.front_seat_price)} · Orqa: ${fmtMoney(t.price_per_seat)}` : fmtMoney(t.price_per_seat)],
            ["O'rinlar", `${t.seats_available} / ${t.seats_total}${t.seat_layout ? ` · ${LAYOUT[t.seat_layout] || t.seat_layout}` : ''}`],
          ]} />
          {t.seat_map && <Seats map={t.seat_map} />}
          <div>
            <h3 style={{ margin: '0 0 8px' }}>Bronlar ({t.bookings.length})</h3>
            {!t.bookings.length && <div className="faint">Bron yo'q</div>}
            {t.bookings.map((b) => (
              <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
                <div>
                  <b>{b.first_name} {b.last_name || ''}</b> · {seatsTxt(b)}
                  <div className="faint">{b.contact_phone || ''}{b.amount ? ` · ${fmtMoney(b.amount)}` : ''}{b.pickup_note ? ` · ${b.pickup_note}` : ''}</div>
                </div>
                <StatusBadge status={b.status} />
              </div>
            ))}
          </div>
        </div>
      )}
    </Drawer>
  );
}

export default function Carpool() {
  const [data, setData] = useState({ trips: [], total: 0 });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [status, setStatus] = useState(null);
  const [open, setOpen] = useState(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');

  const load = () => api.get('/carpool/trips', { params: { page, limit, status: status || undefined, q: q || undefined } })
    .then(({ data }) => { setData(data); setError(''); }).catch((e) => setError(errText(e)));
  useEffect(() => { load(); }, [page, limit, status, q]);

  const cancel = async (id) => {
    if (!(await ask('Qatnovni bekor qilasizmi? Barcha bronlar bekor bo\'ladi.', { danger: true }))) return;
    await api.put(`/carpool/trips/${id}/cancel`);
    load();
  };

  return (
    <div>
      <Header title="Po'puti qatnovlari" sub="Haydovchilar e'lon qilgan doimiy va bir martalik qatnovlar" right={
        <>
          <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Yo'nalish, haydovchi, #raqam" />
          <Select value={status} onChange={(v) => { setStatus(v); setPage(1); }} placeholder="Barcha holatlar"
            options={[['active', 'Faol'], ['full', 'To\'lgan'], ['departed', 'Yo\'lda'], ['completed', 'Yakunlangan'], ['cancelled', 'Bekor']]} />
        </>
      } />
      <ErrorBox error={error} />
      <Table exportName="qatnovlar" fetchAll={() => fetchAllPages('/carpool/trips', { status, q }, 'trips')} rows={data.trips} columns={[
        { title: '#', render: (t) => <span style={{ color: 'var(--faint)' }}>{t.id}</span> },
        { title: 'Yo\'nalish', render: (t) => <div><b>{t.from_address}</b><div style={{ color: 'var(--muted)' }}>→ {t.to_address}</div></div> },
        { title: 'Jo\'nash', render: (t) => <div>{fmtDate(t.departure_at)}{t.recurring_days?.length > 0 && <div style={{ color: 'var(--muted)', fontSize: 12 }}><I n="repeat" size={12} /> {t.recurring_days.map((d) => DAYS[d]).join(',')}</div>}</div> },
        { title: 'Haydovchi', render: (t) => <div>{t.driver_name}<div style={{ color: 'var(--muted)' }}>{t.driver_phone || ''}</div></div> },
        { title: 'O\'rinlar', render: (t) => <div>{t.seats_available} / {t.seats_total}{t.seat_layout && <div style={{ color: 'var(--muted)', fontSize: 12 }}>{LAYOUT[t.seat_layout] || t.seat_layout}</div>}</div> },
        { title: 'Narx', render: (t) => <div>{fmtMoney(t.price_per_seat)}{t.front_seat_price && <div style={{ color: 'var(--muted)', fontSize: 12 }}>old: {fmtMoney(t.front_seat_price)}</div>}</div> },
        { title: 'Bronlar', render: (t) => t.bookings_count },
        { title: 'Holat', render: (t) => <StatusBadge status={t.status} /> },
        { title: '', render: (t) => (['active', 'full'].includes(t.status) ? <Btn kind="red" onClick={(e) => { e.stopPropagation(); cancel(t.id); }}>Bekor qilish</Btn> : null) },
      ]} onRowClick={(t) => setOpen(t.id)} />
      {open && <TripDrawer id={open} onClose={() => setOpen(null)} />}
      <Pager page={page} total={data.total} limit={limit} onChange={setPage} onLimit={(n) => { setLimit(n); setPage(1); }} />
    </div>
  );
}
