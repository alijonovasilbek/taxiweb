/**
 * Mashina o'rindiq sxemasi (po'puti). Uch xil rejim:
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

export function SeatMap({ rows, mode, selected = [], onToggle }: {
  rows: SeatCell[][]; mode: 'pick' | 'block' | 'view'; selected?: string[]; onToggle?: (code: string) => void;
}) {
  const t = useTheme();
  const wide = Math.max(...rows.map((r) => r.length));
  const size = wide >= 4 ? 52 : 62;

  const cell = (c: SeatCell, i: number) => {
    if (c === null) return <View key={`g${i}`} style={{ width: size * 0.5 }} />;
    if (c.kind === 'driver') {
      return (
        <View key="D" style={[s.seat, { width: size, height: size, backgroundColor: t.fill, borderColor: t.line }]}>
          <Icon n="taxi" size={20} color={t.muted} />
          <Text style={[s.small, { color: t.muted }]}>Haydovchi</Text>
        </View>
      );
    }
    const sel = selected.includes(c.code);
    const st = c.status ?? 'free';
    const canPress = mode === 'block' || (mode === 'pick' && st === 'free');
    let bg = t.card;
    let border = t.line;
    let fg = t.text;
    if (sel) { bg = t.primary; border = t.primary; fg = t.onPrimary; }
    else if (st === 'mine') { bg = t.green; border = t.green; fg = '#fff'; }
    else if (st === 'taken') { bg = t.fill; border = t.fill; fg = t.faint; }
    else if (st === 'blocked') { bg = t.fill; border = t.line; fg = t.faint; }
    const label = mode === 'view' && c.passenger ? c.passenger.split(' ')[0] : null;
    return (
      <Pressable key={c.code} disabled={!canPress} onPress={() => onToggle?.(c.code)}
        accessibilityRole="button" accessibilityLabel={`${c.code}-o'rindiq${c.front ? ' (old)' : ''}`}
        accessibilityState={{ selected: sel, disabled: !canPress }}
        style={({ pressed }) => [s.seat, { width: size, height: size, backgroundColor: bg, borderColor: border }, pressed && { opacity: 0.8 }]}>
        {st === 'blocked' ? <Icon n="close" size={18} color={fg} />
          : st === 'taken' && !label ? <Icon n="profile" size={18} color={fg} />
            : <Text style={[s.code, { color: fg }]}>{c.code}</Text>}
        {label ? <Text style={[s.small, { color: fg }]} numberOfLines={1}>{label}</Text>
          : mode === 'pick' && st === 'free' && c.price ? <Text style={[s.small, { color: fg }]}>{Math.round(c.price / 1000)} ming</Text>
            : st === 'mine' ? <Text style={[s.small, { color: fg }]}>Siz</Text> : null}
      </Pressable>
    );
  };

  return (
    <View style={[s.car, { borderColor: t.line, backgroundColor: t.bg }]}>
      <View style={[s.hood, { backgroundColor: t.fill }]} />
      {rows.map((row, ri) => (
        <View key={ri} style={s.row}>{row.map((c, i) => cell(c, i))}</View>
      ))}
    </View>
  );
}

/** Sxema ostidagi izoh: ranglar va narxlar */
export function SeatLegend({ mode, front, base }: { mode: 'pick' | 'block' | 'view'; front?: number | null; base?: number }) {
  const t = useTheme();
  const item = (bg: string, border: string, text: string) => (
    <View key={text} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 14, height: 14, borderRadius: 4, backgroundColor: bg, borderWidth: 1, borderColor: border }} />
      <Text style={[s.legend, { color: t.muted }]}>{text}</Text>
    </View>
  );
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {mode === 'block' ? [item(t.card, t.line, 'Ochiq'), item(t.fill, t.line, 'Yopiq (bosib o‘zgartiring)')] : [
          item(t.card, t.line, "Bo'sh"),
          ...(mode === 'pick' ? [item(t.primary, t.primary, 'Tanlangan'), item(t.green, t.green, 'Sizniki')] : []),
          item(t.fill, t.fill, 'Band'),
          item(t.fill, t.line, 'Yopiq'),
        ]}
      </View>
      {front && base ? (
        <Text style={[s.legend, { color: t.muted }]}>Old o'rindiq: {money(front)} · Orqa o'rindiqlar: {money(base)}</Text>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  car: { alignSelf: 'center', borderWidth: 2, borderRadius: 36, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 18, gap: 10, alignItems: 'center' },
  hood: { width: '60%', height: 8, borderRadius: 4, marginBottom: 6 },
  row: { flexDirection: 'row', gap: 10, justifyContent: 'center' },
  seat: { borderRadius: 14, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', gap: 1, paddingHorizontal: 2 },
  code: { fontFamily: font.heavy, fontSize: 18 },
  small: { fontFamily: font.medium, fontSize: 10 },
  legend: { fontFamily: font.medium, fontSize: 12 },
});
