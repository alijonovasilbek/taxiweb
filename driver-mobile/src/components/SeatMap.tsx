/**
 * Po'puti o'rindiq sxemasi — tepadan ko'rinadigan mashina (faralar, oynalar, g'ildiraklar, rul).
 * Rejimlar:
 *  - pick: mijoz bo'sh o'rindiqlarni tanlaydi (band/yopilganlar bosilmaydi)
 *  - block: haydovchi qatnov ochayotganda o'rindiqni yopadi/ochadi (o'z odami yoki yuk uchun)
 *  - view: haydovchi kim qayerda o'tirishini ko'radi
 * Ikkala ilovada bir xil fayl.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native';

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

const GAP = 10;

export function SeatMap({ rows, mode, selected = [], onToggle, big }: {
  rows: SeatCell[][]; mode: 'pick' | 'block' | 'view'; selected?: string[]; onToggle?: (code: string) => void; big?: boolean;
}) {
  const t = useTheme();
  const dark = t.scheme === 'dark';
  const wide = Math.max(...rows.map((r) => r.length));
  const seat = wide >= 4 ? 52 : big ? 70 : 62;
  const gapW = seat * 0.5;
  const rowW = (r: SeatCell[]) => r.reduce((w, c) => w + (c === null ? gapW : seat), 0) + GAP * (r.length - 1);
  const inner = Math.max(...rows.map(rowW));
  const bodyW = inner + 36;
  const places = placeLabels(rows);

  const car = {
    body: dark ? '#2b2a2d' : '#e7e4de',
    edge: dark ? '#3a393d' : '#d3d0c9',
    glass: dark ? '#46606b' : '#9fb4bd',
    seat: dark ? '#3b3a3e' : '#ffffff',
    seatBack: dark ? '#29282b' : '#d9d6cf',
    off: dark ? '#222124' : '#d9d6cf',
    wheel: dark ? '#0b0b0c' : '#2b2b2b',
  };

  const cell = (c: SeatCell, i: number) => {
    if (c === null) return <View key={`g${i}`} style={{ width: gapW }} />;
    if (c.kind === 'driver') {
      return (
        <View key="D" style={{ alignItems: 'center' }}>
          <View style={[s.seat, { width: seat, height: seat - 6, backgroundColor: dark ? '#171619' : '#3a3a3a' }]}>
            <Icon n="steering" size={seat * 0.46} color="#e9e9e9" />
          </View>
          <View style={[s.back, { width: seat * 0.6, backgroundColor: dark ? '#0f0e10' : '#262626' }]} />
        </View>
      );
    }
    const sel = selected.includes(c.code);
    const st = c.status ?? 'free';
    const canPress = mode === 'block' || (mode === 'pick' && st === 'free');
    let bg = car.seat;
    let fg = t.text;
    let sub = places[c.code];
    let big1 = c.code;
    if (sel) { bg = t.primary; fg = '#fff'; }
    else if (st === 'mine') { bg = t.green; fg = '#fff'; sub = 'Siz'; }
    else if (st === 'taken') { bg = car.off; fg = t.faint; big1 = '—'; sub = 'Band'; }
    else if (st === 'blocked') { bg = car.off; fg = t.faint; big1 = '✕'; sub = 'Yopiq'; }
    if (mode === 'view' && c.passenger) { sub = c.passenger.split(' ')[0]; big1 = c.code; }
    return (
      <Pressable key={c.code} disabled={!canPress} onPress={() => onToggle?.(c.code)} style={{ alignItems: 'center' }}
        accessibilityRole="button" accessibilityLabel={`${c.code}-o'rindiq, ${places[c.code] || ''}, ${sub || ''}`}
        accessibilityState={{ selected: sel, disabled: !canPress }}>
        {({ pressed }) => (
          <>
            <View style={[s.seat, { width: seat, height: seat - 6, backgroundColor: bg, opacity: pressed ? 0.8 : 1 },
              mode === 'view' && c.passenger && st !== 'blocked' ? { borderWidth: 2, borderColor: t.primary } : null]}>
              <Text style={[s.code, { color: fg, fontSize: seat * 0.34 }]}>{big1}</Text>
              {sub ? <Text style={[s.small, { color: fg }]} numberOfLines={1}>{sub}</Text> : null}
            </View>
            <View style={[s.back, { width: seat * 0.6, backgroundColor: sel ? t.primaryDark : car.seatBack }]} />
          </>
        )}
      </Pressable>
    );
  };

  return (
    <View style={{ alignSelf: 'center', paddingHorizontal: 10 }}>
      {/* G'ildiraklar (kuzov ostidan chiqib turadi) */}
      {[0.17, 0.72].map((top) => (
        <View key={top} pointerEvents="none" style={[s.wheels, { top: `${top * 100}%`, left: 0, right: 0 }]}>
          <View style={[s.wheel, { backgroundColor: car.wheel }]} />
          <View style={[s.wheel, { backgroundColor: car.wheel }]} />
        </View>
      ))}
      <View style={[s.body, { width: bodyW, backgroundColor: car.body, borderColor: car.edge,
        borderTopLeftRadius: bodyW * 0.45, borderTopRightRadius: bodyW * 0.45, borderBottomLeftRadius: bodyW * 0.32, borderBottomRightRadius: bodyW * 0.32 }]}>
        {/* Faralar */}
        <View style={s.lights}>
          <View style={[s.light, { backgroundColor: '#f6e7b4' }]} />
          <View style={[s.light, { backgroundColor: '#f6e7b4' }]} />
        </View>
        {/* Kapot va old oyna */}
        <View style={[s.hood, { width: bodyW * 0.62, borderColor: car.edge }]} />
        <View style={[s.glass, { width: bodyW * 0.78, height: 22, backgroundColor: car.glass, borderTopLeftRadius: 18, borderTopRightRadius: 18 }]} />
        <View style={{ gap: 14, marginTop: 14 }}>
          {rows.map((row, ri) => <View key={ri} style={s.row}>{row.map((c, i) => cell(c, i))}</View>)}
        </View>
        {/* Orqa oyna va stop-chiroqlar */}
        <View style={[s.glass, { width: bodyW * 0.62, height: 16, backgroundColor: car.glass, marginTop: 16, borderBottomLeftRadius: 14, borderBottomRightRadius: 14 }]} />
        <View style={[s.lights, { marginTop: 14, marginBottom: 0 }]}>
          <View style={[s.light, { backgroundColor: '#e0485f' }]} />
          <View style={[s.light, { backgroundColor: '#e0485f' }]} />
        </View>
      </View>
    </View>
  );
}

/** Sxema ostidagi izoh: ranglar va narxlar */
export function SeatLegend({ mode, front, base }: { mode: 'pick' | 'block' | 'view'; front?: number | null; base?: number }) {
  const t = useTheme();
  const off = t.scheme === 'dark' ? '#222124' : '#d9d6cf';
  const free = t.scheme === 'dark' ? '#3b3a3e' : '#ffffff';
  const item = (bg: string, text: string) => (
    <View key={text} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 12, height: 12, borderRadius: 4, backgroundColor: bg, borderWidth: 1, borderColor: t.line }} />
      <Text style={[s.legend, { color: t.muted }]}>{text}</Text>
    </View>
  );
  return (
    <View style={{ gap: 6, alignItems: 'center' }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14, justifyContent: 'center' }}>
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
  body: { alignItems: 'center', borderWidth: 1.5, paddingTop: 14, paddingBottom: 14, zIndex: 1 },
  lights: { flexDirection: 'row', justifyContent: 'space-between', width: '74%', marginBottom: 10 },
  light: { width: 34, height: 7, borderRadius: 4 },
  hood: { height: 34, borderWidth: 1, borderBottomWidth: 0, borderTopLeftRadius: 40, borderTopRightRadius: 40, opacity: 0.6 },
  glass: { opacity: 0.9 },
  row: { flexDirection: 'row', gap: GAP, justifyContent: 'center', alignItems: 'flex-start' },
  seat: { borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 1, paddingHorizontal: 2 },
  back: { height: 7, borderRadius: 4, marginTop: 3 },
  code: { fontFamily: font.heavy },
  small: { fontFamily: font.semibold, fontSize: 10 },
  legend: { fontFamily: font.medium, fontSize: 12 },
  wheels: { position: 'absolute', flexDirection: 'row', justifyContent: 'space-between', zIndex: 0 },
  wheel: { width: 16, height: 54, borderRadius: 6 },
});
