import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '../../services/api';
import { I } from '../../components/icons';
import { Btn, Field, Input, errText, toast } from '../../components/ui';
import { ask } from '../../components/dialog';

/**
 * Sanatoriya hududi rejasi muharriri: tepadan ko'rinish (SVG, metrlarda) + jonli 3D ko'rinish (iframe).
 * Obyektni sudrab joyini, burchakdagi tutqich bilan o'lchamini, tepadagi doiracha bilan burchagini o'zgartirish mumkin.
 * Koordinatalar: markaz (0,0), x — sharqqa, z — janubga (pastga), rot — soat yo'nalishida gradus.
 */
const snap = (v, s = 1) => Math.round(v / s) * s;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const BLOCK = 'block';

export default function ResortPlan({ merchant, onClose }) {
  const [types, setTypes] = useState(null);
  const [rooms, setRooms] = useState([]);
  const [plan, setPlan] = useState(null);
  const [sel, setSel] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const svgRef = useRef(null);
  const frameRef = useRef(null);
  const drag = useRef(null);

  useEffect(() => {
    api.get(`/market/merchants/${merchant.id}/plan`).then(({ data }) => {
      setTypes(data.types);
      setRooms(data.rooms || []);
      setPlan(data.plan || { w: 200, d: 150, north: 0, objects: [] });
    }).catch((e) => { toast(errText(e), 'err'); onClose(); });
  }, [merchant.id, onClose]);

  const change = useCallback((fn) => { setPlan((p) => fn(p)); setDirty(true); }, []);
  const obj = plan?.objects.find((o) => o.id === sel) || null;
  const patch = (id, v) => change((p) => ({ ...p, objects: p.objects.map((o) => (o.id === id ? { ...o, ...v } : o)) }));

  // ── 3D ko'rinishga rejani yuborish (biroz kechiktirib — sudrash paytida har kadrda emas) ──
  const send = useCallback(() => {
    const w = frameRef.current?.contentWindow;
    if (w && plan) w.postMessage({ type: 'plan', plan, rooms }, '*');
  }, [plan, rooms]);
  useEffect(() => { const t = setTimeout(send, 350); return () => clearTimeout(t); }, [send]);
  useEffect(() => {
    const on = (e) => { if (e.data?.type === 'ready') send(); if (e.data?.type === 'object') setSel(e.data.id); };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, [send]);

  // Klaviatura: Delete — o'chirish, strelkalar — 1 m siljitish
  useEffect(() => {
    const on = (e) => {
      if (!sel || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (e.key === 'Delete') { remove(sel); e.preventDefault(); }
      else if (mv) { const o = plan.objects.find((x) => x.id === sel); if (o) patch(sel, { x: o.x + mv[0], z: o.z + mv[1] }); e.preventDefault(); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  const newId = (type) => {
    const used = new Set(plan.objects.map((o) => o.id));
    for (let i = 1; ; i += 1) if (!used.has(`${type}${i}`)) return `${type}${i}`;
  };
  const add = (type) => {
    if (plan.objects.length >= 400) return toast("Obyektlar soni 400 tadan oshmasin", 'err');
    const t = types[type];
    const o = { id: newId(type), type, x: 0, z: 0, w: t.w, d: t.d, rot: 0, floors: t.kind === BLOCK ? (t.floors || 1) : 0,
      shape: t.shape || 'rect', label: t.kind === BLOCK || ['pool', 'sport', 'playground', 'parking', 'gate'].includes(type) ? t.label : '' };
    change((p) => ({ ...p, objects: [...p.objects, o] }));
    setSel(o.id);
  };
  const remove = (id) => { change((p) => ({ ...p, objects: p.objects.filter((o) => o.id !== id) })); setSel(null); };
  const duplicate = () => {
    const o = { ...obj, id: newId(obj.type), x: obj.x + 6, z: obj.z + 6 };
    change((p) => ({ ...p, objects: [...p.objects, o] }));
    setSel(o.id);
  };
  const order = (dir) => change((p) => {
    const rest = p.objects.filter((o) => o.id !== sel);
    return { ...p, objects: dir > 0 ? [...rest, obj] : [obj, ...rest] };
  });

  // ── Sichqoncha bilan tahrirlash ──
  const pt = (e) => {
    const svg = svgRef.current;
    const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY;
    const r = p.matrixTransform(svg.getScreenCTM().inverse());
    return { x: r.x, z: r.y };
  };
  const start = (e, o, mode) => {
    e.stopPropagation();
    setSel(o.id);
    const p = pt(e);
    drag.current = { id: o.id, mode, dx: p.x - o.x, dz: p.z - o.z, o };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const move = (e) => {
    const g = drag.current;
    if (!g) return;
    const p = pt(e);
    const { o } = g;
    const halfW = plan.w / 2; const halfD = plan.d / 2;
    if (g.mode === 'move') {
      patch(g.id, { x: clamp(snap(p.x - g.dx), -halfW, halfW), z: clamp(snap(p.z - g.dz), -halfD, halfD) });
    } else if (g.mode === 'size') {
      const a = (o.rot || 0) * Math.PI / 180;
      const dx = p.x - o.x; const dz = p.z - o.z;
      const lx = dx * Math.cos(a) + dz * Math.sin(a);
      const lz = -dx * Math.sin(a) + dz * Math.cos(a);
      let w = Math.max(1, snap(Math.abs(lx) * 2)); let d = Math.max(1, snap(Math.abs(lz) * 2));
      if (o.shape === 'circle') { w = Math.max(w, d); d = w; }
      patch(g.id, { w, d });
    } else if (g.mode === 'rot') {
      let r = snap(Math.atan2(p.z - o.z, p.x - o.x) * 180 / Math.PI + 90, e.shiftKey ? 1 : 15);
      if (r > 180) r -= 360;
      patch(g.id, { rot: r });
    }
  };
  const end = () => { drag.current = null; };

  const valid = useMemo(() => {
    if (!plan) return '';
    const bad = plan.objects.find((o) => o.w < 0.5 || o.d < 0.5);
    return bad ? `"${bad.label || bad.id}" o'lchami noto'g'ri` : '';
  }, [plan]);

  const save = async () => {
    if (valid) return toast(valid, 'err');
    setBusy(true);
    try {
      const clean = { ...plan, objects: plan.objects.map((o) => ({ ...o, label: o.label?.trim() || null, info: o.info?.trim() || null, color: o.color || null })) };
      await api.put(`/market/merchants/${merchant.id}/plan`, clean);
      toast('Hudud rejasi saqlandi');
      setDirty(false);
    } catch (e) { toast(errText(e), 'err'); } finally { setBusy(false); }
  };
  const close = async () => { if (!dirty || await ask("Saqlanmagan o'zgarishlar bor. Chiqasizmi?", { ok: 'Chiqish', danger: true })) onClose(); };

  if (!plan || !types) return <Shell title={merchant.name} onClose={onClose}><div className="muted" style={{ padding: 30 }}>Yuklanmoqda…</div></Shell>;

  const hw = plan.w / 2; const hd = plan.d / 2;
  const pad = Math.max(plan.w, plan.d) * 0.04;
  const grid = plan.w > 600 ? 50 : plan.w > 250 ? 20 : 10;
  const fs = Math.max(plan.w, plan.d) / 70;
  const sorted = [...plan.objects].sort((a, b) => (types[a.type]?.kind === 'flat' ? 0 : 1) - (types[b.type]?.kind === 'flat' ? 0 : 1));
  const T = obj ? types[obj.type] : null;
  const roomCount = obj ? rooms.filter((r) => r.building === obj.id).length : 0;

  return (
    <Shell title={`${merchant.name} — 3D hudud rejasi`} onClose={close}
      right={<>
        {dirty && <span className="muted" style={{ fontSize: 12 }}>Saqlanmagan</span>}
        <Btn disabled={busy || !dirty} onClick={save}><I n="check" /> Saqlash</Btn>
      </>}>
      <style>{'.plan-ed .field{width:100%;min-width:0;box-sizing:border-box}'}</style>
      <div className="plan-ed" style={{ display: 'grid', gridTemplateColumns: '190px minmax(0,1fr) 280px', gap: 12, height: '100%', minHeight: 0 }}>
        {/* Obyektlar palitrasi */}
        <div style={{ overflowY: 'auto', overflowX: 'hidden', minHeight: 0, paddingRight: 4 }}>
          <div className="lbl" style={{ marginBottom: 6 }}>Qo'shish</div>
          {Object.entries(types).map(([k, t]) => (
            <button key={k} type="button" onClick={() => add(k)} className="plan-pal"
              style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '6px 8px', marginBottom: 4, borderRadius: 8,
                border: '1px solid var(--line)', background: 'var(--card)', color: 'var(--text)', cursor: 'pointer', fontSize: 13, textAlign: 'left' }}>
              <span style={{ width: 14, height: 14, borderRadius: t.shape === 'circle' ? 7 : 3, background: t.color, border: '1px solid rgba(0,0,0,.15)', flex: 'none' }} />
              {t.label}
            </button>
          ))}
          <div className="lbl" style={{ margin: '14px 0 6px' }}>Hudud o'lchami (m)</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 6, marginBottom: 10 }}>
            <Input type="number" value={plan.w} title="Eni (g'arb–sharq)"
              onChange={(e) => change((p) => ({ ...p, w: clamp(Number(e.target.value) || 20, 20, 3000) }))} />
            <Input type="number" value={plan.d} title="Bo'yi (shimol–janub)"
              onChange={(e) => change((p) => ({ ...p, d: clamp(Number(e.target.value) || 20, 20, 3000) }))} />
          </div>
          <Field label="Shimol burchagi (°)" hint="Xaritada shimol tepada bo'lmasa — burang">
            <Input type="number" value={plan.north || 0} onChange={(e) => change((p) => ({ ...p, north: clamp(Number(e.target.value) || 0, -180, 180) }))} />
          </Field>
          <div className="faint" style={{ fontSize: 11, lineHeight: 1.5 }}>
            Sudrang — joyini o'zgartirish. Burchakdagi kvadrat — o'lcham, tepadagi doiracha — burish (Shift — aniq).
            Strelkalar — 1 m siljitish, Delete — o'chirish.
          </div>
        </div>

        {/* Tepadan ko'rinish */}
        <div style={{ display: 'grid', gridTemplateRows: 'minmax(0,1fr) minmax(0,1fr)', gap: 10, minHeight: 0 }}>
          <div style={{ border: '1px solid var(--line)', borderRadius: 12, overflow: 'hidden', background: '#b9cf9f', minHeight: 0 }}>
            <svg ref={svgRef} viewBox={`${-hw - pad} ${-hd - pad} ${plan.w + pad * 2} ${plan.d + pad * 2}`}
              style={{ width: '100%', height: '100%', display: 'block', touchAction: 'none', userSelect: 'none' }}
              onPointerMove={move} onPointerUp={end} onPointerLeave={end} onPointerDown={() => setSel(null)}>
              <rect x={-hw} y={-hd} width={plan.w} height={plan.d} fill="#c9dcb0" stroke="#7f9a68" strokeWidth={fs / 8} />
              {Array.from({ length: Math.floor(plan.w / grid) + 1 }, (_, i) => -hw + i * grid).map((x) => (
                <line key={`x${x}`} x1={x} x2={x} y1={-hd} y2={hd} stroke="rgba(0,0,0,.07)" strokeWidth={fs / 14} />))}
              {Array.from({ length: Math.floor(plan.d / grid) + 1 }, (_, i) => -hd + i * grid).map((z) => (
                <line key={`z${z}`} y1={z} y2={z} x1={-hw} x2={hw} stroke="rgba(0,0,0,.07)" strokeWidth={fs / 14} />))}
              {sorted.map((o) => {
                const t = types[o.type] || {};
                const on = o.id === sel;
                const fill = o.color || t.color;
                return (
                  <g key={o.id} transform={`translate(${o.x} ${o.z}) rotate(${o.rot || 0})`} style={{ cursor: 'move' }}
                    onPointerDown={(e) => start(e, o, 'move')}>
                    {o.shape === 'circle'
                      ? <ellipse rx={o.w / 2} ry={o.d / 2} fill={fill} stroke={on ? '#b02a52' : 'rgba(0,0,0,.35)'} strokeWidth={on ? fs / 4 : fs / 12} />
                      : <rect x={-o.w / 2} y={-o.d / 2} width={o.w} height={o.d} rx={t.kind === 'pool' ? Math.min(o.w, o.d) * 0.12 : 0}
                        fill={fill} stroke={on ? '#b02a52' : 'rgba(0,0,0,.35)'} strokeWidth={on ? fs / 4 : fs / 12}
                        strokeDasharray={t.kind === 'trees' ? `${fs / 2} ${fs / 3}` : undefined} fillOpacity={t.kind === 'trees' ? 0.55 : 1} />}
                    {o.type === 'road' && <line x1={-o.w / 2} x2={o.w / 2} y1={0} y2={0} stroke="#fff" strokeWidth={fs / 10} strokeDasharray={`${fs} ${fs}`} />}
                    {o.label && <text textAnchor="middle" dominantBaseline="central" fontSize={fs} fill="#1d1d1f"
                      transform={`rotate(${-(o.rot || 0)})`} style={{ pointerEvents: 'none', fontWeight: 600 }}>{o.label}</text>}
                    {on && <>
                      <line x1={0} y1={-o.d / 2} x2={0} y2={-o.d / 2 - fs * 2.2} stroke="#b02a52" strokeWidth={fs / 8} />
                      <circle cx={0} cy={-o.d / 2 - fs * 2.2} r={fs * 0.7} fill="#fff" stroke="#b02a52" strokeWidth={fs / 6}
                        style={{ cursor: 'grab' }} onPointerDown={(e) => start(e, o, 'rot')} />
                      <rect x={o.w / 2 - fs * 0.6} y={o.d / 2 - fs * 0.6} width={fs * 1.2} height={fs * 1.2} fill="#fff" stroke="#b02a52"
                        strokeWidth={fs / 6} style={{ cursor: 'nwse-resize' }} onPointerDown={(e) => start(e, o, 'size')} />
                    </>}
                  </g>
                );
              })}
              <g transform={`translate(${hw - fs * 2} ${-hd + fs * 2.5}) rotate(${plan.north || 0})`} style={{ pointerEvents: 'none' }}>
                <circle r={fs * 1.6} fill="#fff" opacity=".85" />
                <path d={`M0 ${-fs * 1.2} L${fs * 0.55} ${fs * 0.6} L0 ${fs * 0.2} L${-fs * 0.55} ${fs * 0.6}Z`} fill="#e5484d" />
              </g>
            </svg>
          </div>
          <iframe ref={frameRef} title="3D ko'rinish" src="/api/resorts/0/view?preview=1" onLoad={send}
            style={{ width: '100%', height: '100%', border: '1px solid var(--line)', borderRadius: 12, minHeight: 0 }} />
        </div>

        {/* Tanlangan obyekt xossalari */}
        <div style={{ overflowY: 'auto', overflowX: 'hidden', minHeight: 0 }}>
          {!obj && (
            <div className="muted" style={{ fontSize: 13 }}>
              Obyektni tanlang yoki chapdan qo'shing.
              <div style={{ marginTop: 10 }}>Jami: <b>{plan.objects.length}</b> ta obyekt</div>
              {rooms.length > 0 && (
                <div style={{ marginTop: 14 }}>
                  <div className="lbl">Xona turlari (egasi kiritgan)</div>
                  {rooms.map((r) => (
                    <div key={r.id} style={{ fontSize: 12, padding: '4px 0', borderBottom: '1px solid var(--line)' }}>
                      {r.name} — {r.building ? <b>{plan.objects.find((o) => o.id === r.building)?.label || r.building}</b> : <span className="faint">korpus tanlanmagan</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {obj && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <span style={{ width: 16, height: 16, borderRadius: 4, background: obj.color || T.color, border: '1px solid rgba(0,0,0,.2)' }} />
                <b style={{ flex: 1 }}>{T.label}</b>
                <span className="faint" style={{ fontSize: 11 }}>{obj.id}</span>
              </div>
              <Field label="Nomi (xaritada ko'rinadi)">
                <Input value={obj.label || ''} maxLength={60} onChange={(e) => patch(obj.id, { label: e.target.value })} placeholder="Masalan: A korpus" />
              </Field>
              <Field label="Ma'lumot (bosilganda chiqadi)">
                <textarea className="field" rows={3} maxLength={300} value={obj.info || ''} onChange={(e) => patch(obj.id, { info: e.target.value })} style={{ width: '100%', resize: 'vertical' }} />
              </Field>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 8 }}>
                <Field label="Eni (m)"><Input type="number" step="0.5" value={obj.w} onChange={(e) => patch(obj.id, { w: clamp(Number(e.target.value) || 1, 0.5, 2000) })} /></Field>
                <Field label="Bo'yi (m)"><Input type="number" step="0.5" value={obj.d} onChange={(e) => patch(obj.id, { d: clamp(Number(e.target.value) || 1, 0.5, 2000) })} /></Field>
                <Field label="Burchak (°)"><Input type="number" value={obj.rot || 0} onChange={(e) => patch(obj.id, { rot: clamp(Number(e.target.value) || 0, -360, 360) })} /></Field>
                {T.kind === BLOCK
                  ? <Field label="Qavatlar"><Input type="number" min={1} max={30} value={obj.floors || 1} onChange={(e) => patch(obj.id, { floors: clamp(Math.round(Number(e.target.value)) || 1, 1, 30) })} /></Field>
                  : <Field label="Shakli">
                    <select className="field" value={obj.shape || 'rect'} onChange={(e) => patch(obj.id, { shape: e.target.value, ...(e.target.value === 'circle' ? { d: obj.w } : {}) })}>
                      <option value="rect">To'rtburchak</option><option value="circle">Doira</option>
                    </select>
                  </Field>}
                <Field label="X (m)"><Input type="number" value={obj.x} onChange={(e) => patch(obj.id, { x: clamp(Number(e.target.value) || 0, -3000, 3000) })} /></Field>
                <Field label="Z (m)"><Input type="number" value={obj.z} onChange={(e) => patch(obj.id, { z: clamp(Number(e.target.value) || 0, -3000, 3000) })} /></Field>
              </div>
              <Field label="Rang">
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input type="color" value={obj.color || T.color} onChange={(e) => patch(obj.id, { color: e.target.value })} style={{ width: 44, height: 32, border: 0, background: 'none' }} />
                  {obj.color && <Btn kind="ghost" onClick={() => patch(obj.id, { color: null })}>Standart</Btn>}
                </div>
              </Field>
              {T.kind === BLOCK && (
                <div className="notice" style={{ fontSize: 12, marginBottom: 12 }}>
                  {roomCount ? `${roomCount} ta xona turi shu binoga bog'langan.` : "Egasi xona turini qo'shganda shu binoni tanlashi mumkin."}
                </div>
              )}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <Btn kind="ghost" onClick={duplicate}><I n="plus" /> Nusxa</Btn>
                <Btn kind="ghost" onClick={() => order(1)} title="Ustiga chiqarish">Yuqoriga</Btn>
                <Btn kind="ghost" onClick={() => order(-1)} title="Ostiga tushirish">Pastga</Btn>
                <Btn kind="red" onClick={() => remove(obj.id)}><I n="trash" /> O'chirish</Btn>
              </div>
            </>
          )}
        </div>
      </div>
    </Shell>
  );
}

function Shell({ title, onClose, right, children }) {
  return (
    <div className="drawer-back" style={{ zIndex: 160, alignItems: 'stretch', justifyContent: 'stretch' }}>
      <div className="card" style={{ margin: 16, flex: 1, display: 'flex', flexDirection: 'column', padding: 16, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
          <h2 style={{ margin: 0, flex: 1, fontSize: 18 }}>{title}</h2>
          {right}
          <button type="button" className="close-btn" onClick={onClose} aria-label="Yopish"><I n="close" size={15} stroke={2.6} /></button>
        </div>
        <div style={{ flex: 1, minHeight: 0 }}>{children}</div>
      </div>
    </div>
  );
}
