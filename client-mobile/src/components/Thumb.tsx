/** Market: mahsulot yoki do'kon rasmi (yo'q bo'lsa — ikonka) */
import { Image } from 'react-native';

import { imageSrc } from '../api/market';
import { useTheme } from '../theme';
import { IconTile } from './ui';

export function Thumb({ url, icon, size }: { url: string | null; icon: string; size: number }) {
  const t = useTheme();
  if (url) return <Image source={imageSrc(url)} style={{ width: size, height: size, borderRadius: size * 0.24, backgroundColor: t.fill }} resizeMode="cover" />;
  return <IconTile n={icon} size={size} bg={t.fill} color={t.muted} />;
}
