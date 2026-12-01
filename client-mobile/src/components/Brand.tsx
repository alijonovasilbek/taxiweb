/**
 * Chortoq logosi: to'rt bo'lakli belgi (chorak doiralar + "D") va nuqta; haydovchi ilovasida nuqta o'rnida rul.
 * (client-mobile va driver-mobile'da bir xil fayl)
 */
import { Text, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { font } from '../theme';

export const BRAND = { crimson: '#b02a52', dark: '#101114', bordo: '#7a1a3a', pink: '#9c2a4c' };

/** Faqat belgi (69x69 birlikda chizilgan); wheel — nuqta o'rnida rul (haydovchi) */
export function BrandMark({ size = 40, color = BRAND.crimson, dot = '#ffffff', wheel = false }: {
  size?: number; color?: string; dot?: string; wheel?: boolean;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 69 69">
      <Path d="M0 32A32 32 0 0 1 32 0V32Z" fill={color} />
      <Path d="M37 0H53A16 16 0 0 1 53 32H37Z" fill={color} />
      <Path d="M0 37H32V69A32 32 0 0 1 0 37Z" fill={color} />
      {wheel ? (
        <>
          <Circle cx={53.5} cy={53.5} r={8.2} fill="none" stroke={dot} strokeWidth={2.6} />
          <Rect x={45} y={51.9} width={17} height={2.8} fill={dot} />
          <Circle cx={53.5} cy={53.5} r={3.1} fill={dot} />
          <Rect x={52.1} y={53.5} width={2.8} height={8.5} fill={dot} />
        </>
      ) : (
        <Circle cx={53.5} cy={53.5} r={9.5} fill={dot} />
      )}
    </Svg>
  );
}

/** Ilova ikonkasi ko'rinishidagi plitka: qora fon, qizil belgi */
export function BrandTile({ size = 84, bg = BRAND.dark, color = BRAND.crimson, dot = '#ffffff', wheel = false }: {
  size?: number; bg?: string; color?: string; dot?: string; wheel?: boolean;
}) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.26, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <BrandMark size={size * 0.56} color={color} dot={dot} wheel={wheel} />
    </View>
  );
}

/** Belgi + "chortoq / taxi" (yoki "haydovchi") yozuvi */
export function Wordmark({ size = 40, sub = 'taxi', light = true, wheel = false }: { size?: number; sub?: string; light?: boolean; wheel?: boolean }) {
  const fs = size * 0.52;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: size * 0.3 }}>
      <BrandMark size={size} color={BRAND.crimson} dot={light ? '#ffffff' : BRAND.dark} wheel={wheel} />
      <View>
        <Text style={{ fontFamily: font.heavy, fontSize: fs, lineHeight: fs * 1.05, color: light ? '#ffffff' : BRAND.dark, letterSpacing: -0.5 }}>chortoq</Text>
        <Text style={{ fontFamily: font.heavy, fontSize: fs, lineHeight: fs * 1.05, color: light ? 'rgba(255,255,255,0.62)' : BRAND.pink, letterSpacing: -0.5 }}>{sub}</Text>
      </View>
    </View>
  );
}
