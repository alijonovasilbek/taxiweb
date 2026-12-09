import React, { useEffect, useRef, useState } from 'react';
import { Btn, Modal } from './ui';

/**
 * Xaritadan joy tanlash: backend sahifasi (/api/maps/pick) iframe'da — Yandex kaliti serverda qoladi.
 * Xaritani bosish, belgini surish yoki qidiruv → { lat, lng, address }.
 */
export default function MapPicker({ lat, lng, onPick, onClose }) {
  const frame = useRef(null);
  const [p, setP] = useState(null);
  const [err, setErr] = useState('');
  const has = Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) && lat !== '' && lng !== '' && lat != null && lng != null;
  const src = `/api/maps/pick${has ? `?lat=${Number(lat)}&lng=${Number(lng)}` : ''}`;

  useEffect(() => {
    const on = (e) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const d = e.data;
      if (!d || d.type !== 'chortoq-pick') return;
      if (d.error) { setErr(d.error); return; }
      if (typeof d.lat === 'number' && typeof d.lng === 'number') {
        setP((old) => ({ lat: d.lat, lng: d.lng, address: d.address || (old && old.lat === d.lat && old.lng === d.lng ? old.address : null) }));
      }
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, []);

  return (
    <Modal title="Xaritadan joyni tanlang" onClose={onClose} width={860}>
      <iframe ref={frame} src={src} title="Xarita" style={{ width: '100%', height: '60vh', minHeight: 360, border: 0, borderRadius: 10, display: 'block' }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 220, fontSize: 13 }}>
          {err ? <span style={{ color: 'var(--red, #c0392b)' }}>{err}</span>
            : p ? (<><b>{p.address || 'Manzil aniqlanmoqda…'}</b><div className="faint" style={{ fontSize: 12 }}>{p.lat.toFixed(6)}, {p.lng.toFixed(6)}</div></>)
              : <span className="faint">Joyni xaritada bosing yoki yuqoridagi qidiruvdan toping</span>}
        </div>
        <Btn kind="ghost" type="button" onClick={onClose}>Bekor</Btn>
        <Btn type="button" disabled={!p} onClick={() => { onPick(p); onClose(); }}>Shu joyni tanlash</Btn>
      </div>
    </Modal>
  );
}
