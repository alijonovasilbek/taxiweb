/**
 * Po'puti o'rindiq sxemasi — tepadan ko'rinadigan mashina (SVG kuzov: kapot, old/orqa oyna, yon oynalar,
 * faralar, stop-chiroqlar, g'ildiraklar) va uning ichida o'rindiqlar (o'rindiq + suyanchiq).
 * Rejimlar:
 *  - pick: mijoz bo'sh o'rindiqlarni tanlaydi (band/yopilganlar bosilmaydi)
 *  - block: haydovchi qatnov ochayotganda o'rindiqni yopadi/ochadi (o'z odami yoki yuk uchun)
 *  - view: haydovchi kim qayerda o'tirishini ko'radi
 * Ikkala ilovada bir xil fayl.
 */
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Defs, Ellipse, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { haptic } from '../lib/haptics';
import { Icon, money } from './ui';
import { font, useTheme } from '../theme';

export type SeatCell = {
  code: string;
  kind: 'driver' | 'seat';
  front?: boolean;
  price?: number;
  status?: 'free' | 'taken' | 'blocked' | 'mine';
  passenger?: string;
  booking_status?: string;
} | null;

export type SeatMapData = { layout: string; name: string; rows: SeatCell[][]; free: number; front_price: number | null };

export type SeatLayout = { code: string; name: string; rows: (string | null)[][]; front: string[]; seats: number };

/** Server sxema shablonidan (qatnov ochishda) kataklar: yopilganlar belgilanadi */
export function layoutRows(l: SeatLayout, blocked: string[]): SeatCell[][] {
  return l.rows.map((row) => row.map((c) => {
    if (c === null) return null;
    if (c === 'D') return { code: 'D', kind: 'driver' };
    return { code: c, kind: 'seat', front: l.front.includes(c), status: blocked.includes(c) ? 'blocked' : 'free' };
  }));
}

/** O'rindiq joyi: old, chap, o'rta, o'ng */
function placeLabels(rows: SeatCell[][]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of rows) {
    const seats = row.filter((c) => c && c.kind === 'seat') as NonNullable<SeatCell>[];
    seats.forEach((c, i) => {
      if (c.front) out[c.code] = 'Old';
      else if (seats.length === 1) out[c.code] = '';
      else if (i === 0) out[c.code] = 'Chap';
      else if (i === seats.length - 1) out[c.code] = "O'ng";
      else out[c.code] = "O'rta";
    });
  }
  return out;
}

/** Qator kataklarini ustunlarga joylash: to'liq qator — tartib bilan; qisqasi — birinchisi chapda, qolgani o'ngda */
function columnsOf(row: SeatCell[], cols: number): (SeatCell | undefined)[] {
  if (row.length >= cols) return row;
  const out: (SeatCell | undefined)[] = Array(cols).fill(undefined);
  out[0] = row[0];
  row.slice(1).forEach((c, i) => { out[cols - (row.length - 1) + i] = c; });
  return out;
}

export function SeatMap({ rows, mode, selected = [], onToggle, maxWidth = 300 }: {
  rows: SeatCell[][]; mode: 'pick' | 'block' | 'view'; selected?: string[]; onToggle?: (code: string) => void; maxWidth?: number;
}) {
  const t = useTheme();
  const { width: screenW } = useWindowDimensions();
  const dark = t.scheme === 'dark';
  const cols = Math.max(...rows.map((r) => r.length));

  // ── O'lchamlar (W — kuzov kengligi) ──
  const W = Math.min(maxWidth, screenW - 56);
  const a = W * 0.07; // kuzov chap cheti
  const b = W * 0.93; // o'ng cheti
  const inX = a + W * 0.06; // salon ichki chap
  const inW = b - a - W * 0.12; // salon ichki kengligi
  const colW = inW / cols;
  const seatW = colW * 0.84;
  const seatH = seatW * 1.08;
  const rowGap = seatW * 0.2;
  const hood = W * 0.44;
  const wsH = W * 0.15; // old oyna
  const cabinTop = hood + wsH;
  const cabinH = rows.length * seatH + (rows.length - 1) * rowGap + W * 0.08;
  const rwTop = cabinTop + cabinH; // orqa oyna
  const rwH = W * 0.11;
  const H = rwTop + rwH + W * 0.27;
  const rf = W * 0.3; // old burchak radiusi
  const rb = W * 0.17; // orqa burchak radiusi

  const paint = dark ? ['#4a4950', '#2e2d33'] : ['#f4f3f0', '#d6d4cf'];
  const edge = dark ? '#5b5a61' : '#c3c0b9';
  const interior = dark ? '#1b1a1e' : '#e6e3dc';
  const glass = dark ? ['#5d7a87', '#33464f'] : ['#a9c3cf', '#7895a2'];
  const wheel = dark ? '#232226' : '#2a2a2a';
  const rim = dark ? '#5f5e66' : '#6b6b6b';
  const seatFree = dark ? '#3d3c42' : '#ffffff';
  const seatOff = dark ? '#28272c' : '#d4d1ca';
  const places = placeLabels(rows);

  const body = `M ${a} ${rf} Q ${a} 0 ${a + rf} 0 L ${b - rf} 0 Q ${b} 0 ${b} ${rf} `
    + `L ${b} ${H - rb} Q ${b} ${H} ${b - rb} ${H} L ${a + rb} ${H} Q ${a} ${H} ${a} ${H - rb} Z`;
  const ws = `M ${a + W * 0.1} ${hood + W * 0.03} Q ${W / 2} ${hood - W * 0.05} ${b - W * 0.1} ${hood + W * 0.03} `
    + `L ${b - W * 0.05} ${cabinTop} L ${a + W * 0.05} ${cabinTop} Z`;
  const rw = `M ${a + W * 0.05} ${rwTop} L ${b - W * 0.05} ${rwTop} L ${b - W * 0.11} ${rwTop + rwH} `
    + `Q ${W / 2} ${rwTop + rwH + W * 0.03} ${a + W * 0.11} ${rwTop + rwH} Z`;
  const hoodLines = `M ${a + W * 0.2} ${W * 0.06} Q ${a + W * 0.16} ${hood * 0.6} ${a + W * 0.14} ${hood} `
    + `M ${b - W * 0.2} ${W * 0.06} Q ${b - W * 0.16} ${hood * 0.6} ${b - W * 0.14} ${hood}`;

  const seatView = (c: NonNullable<SeatCell>, left: number, top: number) => {
    const fs = seatW * 0.3;
    if (c.kind === 'driver') {
      return (
        <View key="D" style={[s.seatWrap, { left, top, width: seatW, height: seatH }]}>
          <View style={[s.cushion, { height: seatH * 0.74, backgroundColor: dark ? '#111013' : '#3b3b3b', borderRadius: seatW * 0.2 }]}>
            <Icon n="steering" size={seatW * 0.5} color="#eaeaea" />
          </View>
          <View style={[s.backrest, { height: seatH * 0.2, backgroundColor: dark ? '#08080a' : '#262626', borderRadius: seatW * 0.12 }]} />
        </View>
      );
    }
    const sel = selected.includes(c.code);
    const st = c.status ?? 'free';
    const canPress = mode === 'block' || (mode === 'pick' && st === 'free');
    let bg = seatFree;
    let fg = t.text;
    let main = c.code;
    let sub = places[c.code];
    if (sel) { bg = t.primary; fg = '#fff'; }
    else if (st === 'mine') { bg = t.green; fg = '#fff'; sub = 'Siz'; }
    else if (st === 'taken') { bg = seatOff; fg = t.faint; main = '—'; sub = 'Band'; }
    else if (st === 'blocked') { bg = seatOff; fg = t.faint; main = '✕'; sub = 'Yopiq'; }
    if (mode === 'view' && c.passenger) { sub = c.passenger.split(' ')[0]; main = c.code; }
    const ring = mode === 'view' && c.passenger ? { borderWidth: 2, borderColor: t.primaryInk } : null;
    return (
      <Pressable key={c.code} disabled={!canPress}
        // tanlashda: belgilandi — yoqildi; yopishda (haydovchi): yopiq o'rindiq ochilsa — yoqildi
        onPress={() => { haptic.toggle(mode === 'block' ? st === 'blocked' : !sel); onToggle?.(c.code); }}
        style={[s.seatWrap, { left, top, width: seatW, height: seatH }]}
        accessibilityRole="button" accessibilityLabel={`${c.code}-o'rindiq${places[c.code] ? `, ${places[c.code]}` : ''}${sub && sub !== places[c.code] ? `, ${sub}` : ''}`}
        accessibilityState={{ selected: sel, disabled: !canPress }}>
        {({ pressed }) => (
          <>
            <View style={[s.cushion, { height: seatH * 0.74, backgroundColor: bg, borderRadius: seatW * 0.2, opacity: pressed ? 0.75 : 1 }, ring,
              st === 'free' && !sel ? { borderWidth: 1, borderColor: edge } : null]}>
              <Text style={[s.main, { color: fg, fontSize: fs }]}>{main}</Text>
              {sub ? <Text style={[s.sub, { color: fg, fontSize: Math.max(9, seatW * 0.15) }]} numberOfLines={1}>{sub}</Text> : null}
            </View>
            <View style={[s.backrest, { height: seatH * 0.2, borderRadius: seatW * 0.12,
              backgroundColor: sel ? t.primaryDark : st === 'mine' ? '#14633a' : dark ? '#2c2b31' : '#c9c6bf' }]} />
          </>
        )}
      </Pressable>
    );
  };

  const seats: ReactNode[] = [];
  rows.forEach((row, ri) => {
    const top = cabinTop + W * 0.04 + ri * (seatH + rowGap);
    columnsOf(row, cols).forEach((c, ci) => {
      if (!c) return;
      seats.push(seatView(c, inX + ci * colW + (colW - seatW) / 2, top));
    });
  });

  // Haydovchi bilan old o'rindiq orasidagi bo'sh ustun — o'rta konsol
  const firstCols = columnsOf(rows[0] ?? [], cols);
  const consoleIdx = firstCols.findIndex((c, i) => i > 0 && i < cols - 1 && !c);
  const console = consoleIdx > 0 ? consoleIdx : null;
  const wheelW = W * 0.085;
  const wheelH = W * 0.2;
  return (
    <View style={{ width: W + W * 0.12, height: H, alignSelf: 'center' }}>
      <View style={{ position: 'absolute', left: W * 0.06, top: 0, width: W, height: H }}>
        <Svg width={W} height={H}>
          <Defs>
            <LinearGradient id="paint" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor={paint[1]} />
              <Stop offset="0.5" stopColor={paint[0]} />
              <Stop offset="1" stopColor={paint[1]} />
            </LinearGradient>
            <LinearGradient id="glass" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={glass[0]} />
              <Stop offset="1" stopColor={glass[1]} />
            </LinearGradient>
          </Defs>
          {/* G'ildiraklar — kuzovdan chiqib turadi */}
          {[hood - W * 0.15, rwTop + rwH * 0.2].map((y) => [
            <Rect key={`l${y}`} x={a - wheelW * 0.7} y={y - wheelH / 2} width={wheelW} height={wheelH} rx={wheelW * 0.35} fill={wheel} stroke={rim} strokeWidth={1.5} />,
            <Rect key={`r${y}`} x={b - wheelW * 0.3} y={y - wheelH / 2} width={wheelW} height={wheelH} rx={wheelW * 0.35} fill={wheel} stroke={rim} strokeWidth={1.5} />,
          ])}
          {/* Yon oynalar */}
          <Ellipse cx={a - W * 0.025} cy={hood + W * 0.07} rx={W * 0.045} ry={W * 0.028} fill={paint[1]} stroke={edge} strokeWidth={1} />
          <Ellipse cx={b + W * 0.025} cy={hood + W * 0.07} rx={W * 0.045} ry={W * 0.028} fill={paint[1]} stroke={edge} strokeWidth={1} />
          {/* Kuzov */}
          <Path d={body} fill="url(#paint)" stroke={edge} strokeWidth={1.5} />
          <Path d={hoodLines} stroke={dark ? '#ffffff' : '#000000'} strokeOpacity={0.08} strokeWidth={2} fill="none" />
          {/* Faralar */}
          <Path d={`M ${a + W * 0.08} ${W * 0.1} Q ${a + W * 0.1} ${W * 0.035} ${a + W * 0.26} ${W * 0.03} L ${a + W * 0.25} ${W * 0.075} Z`} fill="#fff4c8" />
          <Path d={`M ${b - W * 0.08} ${W * 0.1} Q ${b - W * 0.1} ${W * 0.035} ${b - W * 0.26} ${W * 0.03} L ${b - W * 0.25} ${W * 0.075} Z`} fill="#fff4c8" />
          {/* Old oyna, salon, orqa oyna */}
          <Path d={ws} fill="url(#glass)" />
          <Rect x={a + W * 0.04} y={cabinTop} width={b - a - W * 0.08} height={cabinH} rx={W * 0.05} fill={interior} />
          {console != null ? (
            <Rect x={inX + console * colW + colW * 0.3} y={cabinTop + W * 0.05} width={colW * 0.4} height={seatH * 0.9} rx={colW * 0.12}
              fill={dark ? '#2a292e' : '#cfccc5'} />
          ) : null}
          <Path d={rw} fill="url(#glass)" />
          {/* Stop-chiroqlar */}
          <Rect x={a + W * 0.08} y={H - W * 0.055} width={W * 0.2} height={W * 0.03} rx={W * 0.015} fill="#e3405a" />
          <Rect x={b - W * 0.28} y={H - W * 0.055} width={W * 0.2} height={W * 0.03} rx={W * 0.015} fill="#e3405a" />
        </Svg>
        {seats}
      </View>
    </View>
  );
}

/** Sxema ostidagi izoh: ranglar va narxlar */
export function SeatLegend({ mode, front, base }: { mode: 'pick' | 'block' | 'view'; front?: number | null; base?: number }) {
  const t = useTheme();
  const dark = t.scheme === 'dark';
  const free = dark ? '#3d3c42' : '#ffffff';
  const off = dark ? '#28272c' : '#d4d1ca';
  const item = (bg: string, text: string) => (
    <View key={text} style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
      <View style={{ width: 16, height: 16, borderRadius: 5, backgroundColor: bg, borderWidth: 1, borderColor: t.line }} />
      <Text style={[s.legend, { color: t.muted }]}>{text}</Text>
    </View>
  );
  return (
    <View style={{ gap: 8, alignItems: 'center' }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16, justifyContent: 'center' }}>
        {mode === 'block' ? [item(free, 'Ochiq'), item(off, 'Yopiq — bosib o‘zgartiring')] : [
          item(free, "Bo'sh"),
          ...(mode === 'pick' ? [item(t.primary, 'Tanlangan'), item(t.green, 'Sizniki')] : []),
          item(off, 'Band'),
        ]}
      </View>
      {front && base ? (
        <Text style={[s.legend, { color: t.muted }]}>Old o'rindiq: {money(front)} · Orqa: {money(base)}</Text>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  seatWrap: { position: 'absolute', alignItems: 'center' },
  cushion: { width: '100%', alignItems: 'center', justifyContent: 'center', gap: 1 },
  backrest: { width: '86%', marginTop: '4%' },
  main: { fontFamily: font.heavy },
  sub: { fontFamily: font.semibold },
  legend: { fontFamily: font.medium, fontSize: 13 },
});
