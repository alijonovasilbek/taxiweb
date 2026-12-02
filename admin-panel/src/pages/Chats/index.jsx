import React, { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../services/api';
import { I } from '../../components/icons';
import { Badge, Header, Person, SearchInput, errText, fmtMoney, toast } from '../../components/ui';

/** Qo'llab-quvvatlash: mijozlar va haydovchilar ilovadagi "Xavfsizlik → Qo'llab-quvvatlash" yoki Profil orqali yozadi */
const time = (v) => (v ? new Date(v).toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

export default function Chats() {
  const [threads, setThreads] = useState([]);
  const [search, setSearch] = useState('');
  // ?user=ID — xaritadan yoki boshqa sahifadan to'g'ridan-to'g'ri suhbatni ochish
  const [sel, setSel] = useState(() => Number(new URLSearchParams(window.location.search).get('user')) || null);

  const loadThreads = useCallback(() => {
    api.get('/support/threads', { params: search ? { search } : {} })
      .then(({ data }) => setThreads(data.items || []))
      .catch((e) => toast(errText(e), 'err'));
  }, [search]);

  useEffect(() => {
    loadThreads();
    const t = setInterval(loadThreads, 8000);
    return () => clearInterval(t);
  }, [loadThreads]);

  return (
    <div>
      <Header title="Chatlar" sub="Mijozlar va haydovchilar bilan yozishmalar (qo'llab-quvvatlash)" />
      <div className="chat-layout card" style={{ padding: 0 }}>
        <div className="chat-list">
          <div style={{ padding: 12, borderBottom: '1px solid var(--line)' }}>
            <SearchInput value={search} onChange={setSearch} placeholder="Ism yoki telefon…" />
          </div>
          {!threads.length && <div className="faint" style={{ padding: 24, textAlign: 'center' }}>Hozircha murojaat yo'q</div>}
          {threads.map((t) => (
            <button key={t.user_id} className={`chat-item${sel === t.user_id ? ' on' : ''}`} onClick={() => setSel(t.user_id)}>
              <Person id={t.user_id} name={`${t.first_name || ''} ${t.last_name || ''}`.trim()}
                sub={`${t.last_role === 'admin' ? 'Siz: ' : ''}${t.last_text}`} />
              <div className="chat-meta">
                <span className="faint">{time(t.last_at)}</span>
                {t.unread > 0 && <span className="chat-unread">{t.unread}</span>}
              </div>
            </button>
          ))}
        </div>
        {sel ? <Thread key={sel} userId={sel} onSent={loadThreads} /> : (
          <div className="chat-empty"><I n="chat" size={36} /><div>Chap tomondan suhbatni tanlang</div></div>
        )}
      </div>
    </div>
  );
}

function Thread({ userId, onSent }) {
  const [user, setUser] = useState(null);
  const [items, setItems] = useState([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const last = useRef(0);
  const box = useRef(null);
  const fileRef = useRef(null);

  const load = useCallback(() => {
    api.get(`/support/${userId}`, { params: { after: last.current } })
      .then(({ data }) => {
        setUser(data.user);
        if (data.items.length) {
          last.current = data.items[data.items.length - 1].id;
          setItems((cur) => [...cur, ...data.items.filter((m) => !cur.some((c) => c.id === m.id))]);
          onSent();
        }
      })
      .catch((e) => toast(errText(e), 'err'));
  }, [userId, onSent]);

  useEffect(() => {
    load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [items.length]);

  const send = async (e) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      const { data } = await api.post(`/support/${userId}`, { text: text.trim() });
      last.current = Math.max(last.current, data.id);
      setItems((cur) => [...cur, data]);
      setText('');
      onSent();
    } catch (err) {
      toast(errText(err), 'err');
    } finally {
      setSending(false);
    }
  };

  // Rasm yuborish (izoh — yozilgan matn)
  const sendImage = async (file) => {
    if (!file || sending) return;
    setSending(true);
    try {
      // Tur fayldan: rasm, ovoz yoki video (server mazmunini ham tekshiradi)
      const kind = file.type.startsWith('audio/') ? 'audio' : file.type.startsWith('video/') ? 'video' : 'image';
      const form = new FormData();
      form.append('file', file);
      form.append('kind', kind);
      if (text.trim()) form.append('text', text.trim());
      const { data } = await api.post(`/support/${userId}/media`, form);
      last.current = Math.max(last.current, data.id);
      setItems((cur) => [...cur, data]);
      setText('');
      onSent();
    } catch (err) {
      toast(errText(err), 'err');
    } finally {
      setSending(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="chat-thread">
      <div className="chat-head">
        <Person id={userId} name={user ? `${user.first_name || ''} ${user.last_name || ''}`.trim() : '…'} sub={user?.phone || ''} />
        {user && (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {user.is_driver && <Badge color="blue">Haydovchi</Badge>}
            <Badge color="gray">Balans: {fmtMoney(user.balance)}</Badge>
          </div>
        )}
      </div>
      <div className="chat-box" ref={box}>
        {items.map((m) => (
          <div key={m.id} className={`bubble${m.sender_role === 'admin' ? ' me' : ''}`}>
            {m.media_kind === 'audio' && m.media_url && <audio className="chat-audio" src={m.media_url} controls preload="none" />}
            {m.media_kind === 'video' && m.media_url && <video className="chat-img" src={m.media_url} controls preload="metadata" />}
            {(m.media_kind === 'image' || (!m.media_kind && m.image_url)) && (m.media_url || m.image_url) && (
              <a href={m.media_url || m.image_url} target="_blank" rel="noreferrer"><img className="chat-img" src={m.media_url || m.image_url} alt="Rasm" /></a>
            )}
            {m.text && <div>{m.text}</div>}
            <span>{time(m.created_at)}</span>
          </div>
        ))}
      </div>
      <form className="chat-input" onSubmit={send}>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,audio/*,video/mp4,video/webm" hidden onChange={(e) => sendImage(e.target.files?.[0])} />
        <button type="button" className="btn ghost" title="Rasm, ovoz yoki video yuborish" disabled={sending} onClick={() => fileRef.current?.click()}>
          <I n="image" size={16} />
        </button>
        <textarea className="field" rows={1} value={text} onChange={(e) => setText(e.target.value)} placeholder="Javob yozing…"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) send(e); }} maxLength={2000} />
        <button className="btn primary" disabled={!text.trim() || sending}><I n="send" size={16} />Yuborish</button>
      </form>
    </div>
  );
}
