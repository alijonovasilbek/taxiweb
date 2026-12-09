/**
 * 3D hudud xaritasi (to'liq ekran WebView): aylantirish, yaqinlashtirish, binoni bosib ma'lumot.
 * "Xonalarni ko'rish" bosilsa — sanatoriya sahifasiga shu bino xonalari bilan qaytadi.
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState, type ComponentType } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView as RNWebView, type WebViewMessageEvent } from 'react-native-webview';

import { useBuildingPick, viewUrl, type UnitPick } from '../../../api/resort';
import { Icon, T } from '../../../components/ui';
import { font, useTheme } from '../../../theme';

const WebView = RNWebView as unknown as ComponentType<Record<string, unknown>>;

export default function ResortView() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id, name, ci, co } = useLocalSearchParams<{ id: string; name?: string; ci?: string; co?: string }>();
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const onMessage = (e: WebViewMessageEvent) => {
    let m: { type?: string; building?: string; label?: string | null; unit?: UnitPick };
    try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
    if (m.type === 'rooms' && m.building) {
      useBuildingPick.getState().set(m.building, m.label ?? null);
      router.back();
    } else if (m.type === 'unit' && m.unit) {
      // Qavat sxemasidan aniq xona — sanatoriya sahifasida bron oynasi shu xona bilan ochiladi
      useBuildingPick.getState().setUnit(m.unit);
      router.back();
    }
  };
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <WebView
        source={{ uri: viewUrl(Number(id), t.scheme === 'dark', insets.top + 56, ci, co), headers: { 'ngrok-skip-browser-warning': '1' } }}
        onMessage={onMessage}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        androidLayerType="hardware"
        cacheEnabled
        style={{ flex: 1, backgroundColor: t.bg }}
        onLoadEnd={() => setLoaded(true)}
        onError={() => setFailed(true)}
        onHttpError={() => setFailed(true)}
      />
      {!loaded || failed ? (
        <View style={[StyleSheet.absoluteFill, s.center, { backgroundColor: t.bg }]} pointerEvents="none">
          {failed ? <T kind="muted">3D xaritani yuklab bo'lmadi</T> : <ActivityIndicator color={t.primary} />}
        </View>
      ) : null}
      <View style={[s.top, { top: insets.top + 10 }]} pointerEvents="box-none">
        <Pressable onPress={() => router.back()} hitSlop={10} style={[s.round, { backgroundColor: t.card, borderColor: t.line }]}>
          <Icon n="back" size={22} />
        </Pressable>
        {name ? (
          <View style={[s.title, { backgroundColor: t.card, borderColor: t.line }]}>
            <Text style={{ color: t.text, fontFamily: font.bold, fontSize: 14 }} numberOfLines={1}>{name}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  top: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  round: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center', elevation: 4 },
  title: { flexShrink: 1, height: 40, borderRadius: 20, borderWidth: 1, paddingHorizontal: 14, justifyContent: 'center', elevation: 4 },
});
