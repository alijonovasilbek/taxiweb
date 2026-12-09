import React, { useEffect, useState } from 'react';
import api from '../../services/api';
import { Badge, ErrorBox, Header, Pager, SearchInput, Table, errText, fmtDate, fetchAllPages } from '../../components/ui';

const METHOD_COLOR = { POST: 'green', PUT: 'blue', PATCH: 'blue', DELETE: 'red' };

/** Admin harakatlari jurnali: kim, qachon, qaysi amalni bajardi. */
export default function Audit() {
  const [data, setData] = useState({ items: [], total: 0 });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(50);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/audit', { params: { page, limit, q: q || undefined } })
      .then(({ data: d }) => { setData(d); setError(''); }).catch((e) => setError(errText(e)));
  }, [page, limit, q]);

  return (
    <div>
      <Header title="Jurnal" sub="Admin panelda bajarilgan barcha o'zgartirishlar" right={
        <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Yo'l, IP yoki admin ID" />
      } />
      <ErrorBox error={error} />
      <Table exportName="jurnal" fetchAll={() => fetchAllPages('/audit', { q }, 'items')} rows={data.items} empty="Hali yozuv yo'q" columns={[
        { title: 'Vaqt', render: (r) => <span className="muted">{fmtDate(r.created_at)}</span> },
        { title: 'Admin', render: (r) => <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>{r.telegram_id}</span> },
        { title: 'Amal', render: (r) => <Badge color={METHOD_COLOR[r.method] || 'gray'}>{r.method}</Badge> },
        { title: "Yo'l", render: (r) => <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12.5 }}>{r.path}</span> },
        { title: 'Natija', render: (r) => <Badge color={r.status < 400 ? 'green' : 'red'}>{r.status}</Badge> },
        { title: 'IP', render: (r) => <span className="faint">{r.ip}</span> },
      ]} />
      <Pager page={page} total={data.total} limit={limit} onChange={setPage} onLimit={(n) => { setLimit(n); setPage(1); }} />
    </div>
  );
}
