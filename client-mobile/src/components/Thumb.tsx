/** Market: mahsulot yoki do'kon rasmi (yo'q bo'lsa — ikonka) */
import { Image, View } from 'react-native';

import { imageSrc } from '../api/market';
import { useTheme } from '../theme';
import { IconTile } from './ui';

export function Thumb({ url, icon, size }: { url: string | null; icon: string; size: number }) {
  const t = useTheme();
  if (url) return <Image source={imageSrc(url)} style={{ width: size, height: size, borderRadius: size * 0.24, backgroundColor: t.fill }} resizeMode="cover" />;
  return <IconTile n={icon} size={size} bg={t.fill} color={t.muted} />;
}

/** Katta rasm (do'kon muqovasi / mahsulot rasmi). Rasm yo'q bo'lsa — rangli fon va katta ikonka. */
export function Cover({ url, icon, height, radius = 0 }: { url: string | null | undefined; icon: string; height: number; radius?: number }) {
  const t = useTheme();
  if (url) return <Image source={imageSrc(url)} style={{ width: '100%', height, borderRadius: radius, backgroundColor: t.fill }} resizeMode="cover" />;
  return (
    <View style={{ width: '100%', height, borderRadius: radius, backgroundColor: t.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
      <IconTile n={icon} size={Math.min(64, height * 0.5)} bg="transparent" color={t.primaryInk} />
    </View>
  );
}
