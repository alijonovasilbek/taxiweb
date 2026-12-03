import React from 'react';
import { formatPrice } from '../utils/formatters';
import { selectionChanged } from '../utils/haptics';

/**
 * Po'puti o'rindiq sxemasi (Web App). Rejimlar: pick — mijoz tanlaydi, block — haydovchi o'rindiqni yopadi,
 * view — haydovchi kim qayerda o'tirishini ko'radi. Mobil ilovalardagi SeatMap bilan bir xil mantiq.
 */
export function layoutRows(layout, blocked) {
  return layout.rows.map((row) => row.map((c) => {
    if (c === null) return null;
    if (c === 'D') return { code: 'D', kind: 'driver' };
    return { code: c, kind: 'seat', front: layout.front.includes(c), status: blocked.includes(c) ? 'blocked' : 'free' };
  }));
}

export default function SeatMap({ rows, mode, selected = [], onToggle }) {
  return (
    <div className="seatmap">
      <div className="seatmap-hood" />
      {rows.map((row, ri) => (
        <div key={ri} className="seatmap-row">
          {row.map((c, i) => {
            if (c === null) return <span key={`g${i}`} className="seat-gap" />;
            if (c.kind === 'driver') return <span key="D" className="seat driver">🚘<small>Haydovchi</small></span>;
            const st = c.status || 'free';
            const sel = selected.includes(c.code);
            const can = mode === 'block' || (mode === 'pick' && st === 'free');
            const name = mode === 'view' && c.passenger ? c.passenger.split(' ')[0] : null;
            return (
              <button key={c.code} type="button" disabled={!can} onClick={() => { selectionChanged(); onToggle?.(c.code); }}
                className={`seat ${sel ? 'sel' : st}`} aria-pressed={sel} aria-label={`${c.code}-o'rindiq${c.front ? ' (old)' : ''}`}>
                <b>{st === 'blocked' ? '✕' : c.code}</b>
                {name ? <small>{name}</small>
                  : st === 'mine' ? <small>Siz</small>
                    : mode === 'pick' && st === 'free' && c.price ? <small>{Math.round(c.price / 1000)} ming</small> : null}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function SeatLegend({ mode, front, base }) {
  const items = mode === 'block'
    ? [['free', 'Ochiq'], ['blocked', 'Yopiq (bosib o‘zgartiring)']]
    : [['free', "Bo'sh"], ...(mode === 'pick' ? [['sel', 'Tanlangan'], ['mine', 'Sizniki']] : []), ['taken', 'Band'], ['blocked', 'Yopiq']];
  return (
    <div className="seat-legend">
      <div>{items.map(([k, t]) => <span key={k}><i className={`seat-dot ${k}`} />{t}</span>)}</div>
      {front && base ? <div className="faint">Old o'rindiq: {formatPrice(front)} · Orqa o'rindiqlar: {formatPrice(base)}</div> : null}
    </div>
  );
}
