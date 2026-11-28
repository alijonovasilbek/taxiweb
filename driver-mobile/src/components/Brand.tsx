/**
 * Chortoq taxi logosi: to'rt bo'lakli belgi (chorak doiralar + "D") va nuqta; yonida "chortoq / taxi" yozuvi.
 * (driver-mobile/src/components/Brand.tsx bilan bir xil fayl)
 */
import { Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { font } from '../theme';

export const BRAND = { crimson: '#b02a52', dark: '#101114', bordo: '#7a1a3a', pink: '#d4567e' };

/** Faqat belgi (69x69 birlikda chizilgan) */
export function BrandMark({ size = 40, color = BRAND.crimson, dot = '#ffffff' }: { size?: number; color?: string; dot?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 69 69">
      <Path d="M0 32A32 32 0 0 1 32 0V32Z" fill={color} />
      <Path d="M37 0H53A16 16 0 0 1 53 32H37Z" fill={color} />
      <Path d="M0 37H32V69A32 32 0 0 1 0 37Z" fill={color} />
      <Circle cx={53.5} cy={53.5} r={9.5} fill={dot} />
    </Svg>
  );
}

/** Ilova ikonkasi ko'rinishidagi plitka: qora fon, qizil belgi */
export function BrandTile({ size = 84, bg = BRAND.dark, color = BRAND.crimson, dot = '#ffffff' }: {
  size?: number; bg?: string; color?: string; dot?: string;
}) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.26, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <BrandMark size={size * 0.56} color={color} dot={dot} />
    </View>
  );
}

/** Belgi + "chortoq / taxi" yozuvi */
export function Wordmark({ size = 40, sub = 'taxi', light = true }: { size?: number; sub?: string; light?: boolean }) {
  const fs = size * 0.52;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: size * 0.3 }}>
      <BrandMark size={size} color={light ? '#ffffff' : BRAND.crimson} dot={light ? '#ffffff' : BRAND.dark} />
      <View>
        <Text style={{ fontFamily: font.heavy, fontSize: fs, lineHeight: fs * 1.05, color: light ? '#ffffff' : BRAND.dark, letterSpacing: -0.5 }}>chortoq</Text>
        <Text style={{ fontFamily: font.heavy, fontSize: fs, lineHeight: fs * 1.05, color: light ? '#ffc2d4' : BRAND.pink, letterSpacing: -0.5 }}>{sub}</Text>
      </View>
    </View>
  );
}
