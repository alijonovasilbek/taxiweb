import React, { useEffect, useState } from 'react';
import api from '../../services/api';
import { Badge, Btn, CATEGORY, ErrorBox, Header, Pager, SearchInput, Select, StatusBadge, Table, errText, fmtDate, fmtMoney, fetchAllPages } from '../../components/ui';
import { I } from '../../components/icons';
import { UserDrawer } from '../Users';
import { askText } from '../../components/dialog';

const DOC_NAME = { passport: 'Pasport', license: 'Guvohnoma', tech_passport: 'Texpasport', insurance: "Sug'urta", other: 'Boshqa' };

export default function Vehicles() {
  const [data, setData] = useState({ vehicles: [], total: 0 });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [status, setStatus] = useState('pending');
  const [category, setCategory] = useState(null);
  const [owner, setOwner] = useState(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');

  const load = () => api.get('/vehicles', { params: { page, limit, status: status || undefined, category: category || undefined, q: q || undefined } })
    .then(({ data }) => { setData(data); setError(''); }).catch((e) => setError(errText(e)));
  useEffect(() => { load(); }, [page, limit, status, category, q]);

  const approve = async (id) => { await api.put(`/vehicles/${id}/approve`); load(); };
  const reject = async (id) => {
    const reason = await askText('Rad etish sababi', { value: "Hujjatlar to'liq emas", ok: 'Rad etish', danger: true });
    if (reason === null) return;
    await api.put(`/vehicles/${id}/reject`, { reason });
    load();
  };

  return (
    <div>
      <Header title="Transport va hujjatlar" sub="Ijrochilar qo'shgan transport va uning hujjatlarini tekshirish, tasdiqlash" right={
        <>
          <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Egasi, telefon, model, raqam" />
          <Select value={status} onChange={(v) => { setStatus(v); setPage(1); }} placeholder="Barcha holatlar"
            options={[['pending', 'Kutilmoqda'], ['approved', 'Tasdiqlangan'], ['rejected', 'Rad etilgan']]} />
          <Select value={category} onChange={(v) => { setCategory(v); setPage(1); }} placeholder="Barcha turlar" options={Object.entries(CATEGORY)} />
        </>
      } />
      <ErrorBox error={error} />
      <Table exportName="transport" fetchAll={() => fetchAllPages('/vehicles', { status, category, q }, 'vehicles')} rows={data.vehicles} empty="Bu holatda transport yo'q" columns={[
        { title: 'Rasm', render: (v) => (v.photo_url ? <a href={v.photo_url} target="_blank" rel="noreferrer"><img src={v.photo_url} alt="" style={{ width: 52, height: 40, objectFit: 'cover', borderRadius: 6 }} /></a> : '—') },
        { title: 'Turi / model', render: (v) => <div><b>{CATEGORY[v.category] || v.category}</b><div style={{ color: 'var(--muted)' }}>{v.model} {v.year || ''} {v.color || ''}</div></div> },
        { title: 'Raqam', render: (v) => v.plate_number || '—' },
        { title: 'Egasi', render: (v) => <div>{v.first_name} {v.last_name || ''}<div style={{ color: 'var(--muted)' }}>{v.phone || (v.telegram_username ? `@${v.telegram_username}` : '')}</div>
          {v.taxi_driver && <span className="badge brand plain" style={{ marginTop: 4 }}><I n="link" size={11} /> Taksi: {v.taxi_driver}</span>}</div> },
        { title: 'Sig\'im', render: (v) => [v.seats && `${v.seats} o'rin`, v.capacity_kg && `${v.capacity_kg} kg`].filter(Boolean).join(', ') || '—' },
        { title: 'Narx', render: (v) => [v.price_per_km && `${fmtMoney(v.price_per_km)}/km`, v.price_per_hour && `${fmtMoney(v.price_per_hour)}/soat`].filter(Boolean).join(' · ') || '—' },
        { title: 'Hujjatlar', render: (v) => (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            {(v.documents || []).map((d) => (
              <a key={d.id} href={d.file_url} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <I n="doc" size={13} /> {DOC_NAME[d.doc_type] || d.doc_type}
              </a>
            ))}
            {v.missing_docs?.length > 0 && <Badge color="orange">Yo'q: {v.missing_docs.map((m) => m.name).join(', ')}</Badge>}
          </div>
        ) },
        { title: 'Holat', render: (v) => <div><StatusBadge status={v.status} />{v.reject_reason && <div style={{ fontSize: 11, color: 'var(--red-ink)', marginTop: 4 }}>{v.reject_reason}</div>}</div> },
        { title: 'Sana', render: (v) => fmtDate(v.created_at) },
        { title: '', render: (v) => (
          <div style={{ display: 'flex', gap: 6 }}>
            {v.status !== 'approved' && (
              <Btn kind="green" disabled={v.missing_docs?.length > 0} title={v.missing_docs?.length ? 'Majburiy hujjatlar yuklanmagan' : ''}
                onClick={() => approve(v.id)}><I n="check" size={14} stroke={2.6} /> Tasdiqlash</Btn>
            )}
            {v.status !== 'rejected' && <Btn kind="red" onClick={() => reject(v.id)}><I n="close" size={14} stroke={2.6} /> Rad</Btn>}
            <Btn kind="ghost" title="Tahrirlash, hujjat yuklash, o'chirish" onClick={() => setOwner(v.owner_id)}>Boshqarish</Btn>
          </div>
        ) },
      ]} />
      <Pager page={page} total={data.total} limit={limit} onChange={setPage} onLimit={(n) => { setLimit(n); setPage(1); }} />
      {owner && <UserDrawer key={owner} id={owner} onClose={() => setOwner(null)} onChanged={load} />}
    </div>
  );
}
