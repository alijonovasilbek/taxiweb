/**
 * Yandex xaritasi (WebView): sahifa backend'da (/api/maps/embed) — kalit serverda qoladi, Web App bilan bir xil xarita.
 * Ilova → xarita: buyruqlar (markaz, belgilar, marshrut, ko'rinishga sig'dirish).
 * Xarita → ilova: 'ready', 'move' (surish boshlandi), 'center' (to'xtagan markaz), 'click'.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type ComponentType } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { WebView as RNWebView, type WebViewMessageEvent } from 'react-native-webview';

import { API_URL, DEFAULT_CENTER } from '../config';
import { isDark, useTheme } from '../theme';
import { Button, T } from './ui';

// react-native-webview 14 tiplari RN 0.88 tiplari bilan "never" bo'lib qoladi — komponentni o'zimiz tiplaymiz
type WebViewRef = { injectJavaScript: (js: string) => void };
const WebView = RNWebView as unknown as ComponentType<Record<string, unknown> & { ref?: unknown }>;

export type LatLng = { lat: number; lng: number };
export type MapMarker = LatLng & {
  id: string; type: 'pickup' | 'dropoff' | 'driver' | 'car' | 'point' | 'shop' | 'pharmacy' | 'resort' | 'auto';
  /** Belgi yonidagi yozuv (do'kon nomi) */ title?: string; /** false — kulrang (yopiq do'kon) */ on?: boolean;
  /** Xizmatlar: false — mashinasiz servis (sartarosh, klinika…), belgisi mashina emas */ vehicle?: boolean;
};

export type MapHandle = {
  center: (p: LatLng, zoom?: number, animate?: boolean) => void;
  fit: (bottomInset?: number) => void;
  /** Pastki varaq balandligi: pin va "markaz" varaq ustidagi ko'rinadigan qism o'rtasida bo'ladi */
  margin: (bottom: number) => void;
};

type Props = {
  initial?: LatLng | null;
  markers?: MapMarker[];
  route?: [number, number][] | null;
  onCenter?: (p: LatLng) => void;
  onMoveStart?: () => void;
  onReady?: () => void;
  /** Belgi bosildi (MapMarker.id) */
  onMarker?: (id: string) => void;
};

export const MapView = forwardRef<MapHandle, Props>(function MapView(
  { initial, markers, route, onCenter, onMoveStart, onReady, onMarker }, ref,
) {
  const t = useTheme();
  const web = useRef<WebViewRef>(null);
  const ready = useRef(false);
  const queue = useRef<object[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Boshlang'ich URL bir marta hisoblanadi — markaz o'zgarsa sahifa qayta yuklanmasin
  const [uri] = useState(() => embedUrl(initial ?? DEFAULT_CENTER, isDark(t)));

  const send = useCallback((cmd: object) => {
    if (!ready.current) {
      queue.current.push(cmd);
      return;
    }
    web.current?.injectJavaScript(`window.csCmd(${JSON.stringify(cmd)});true;`);
  }, []);

  useImperativeHandle(ref, () => ({
    center: (p, zoom, animate = true) => send({ t: 'center', lat: p.lat, lng: p.lng, zoom, animate }),
    fit: (bottom) => send({ t: 'fit', bottom }),
    margin: (bottom) => send({ t: 'margin', bottom }),
  }), [send]);

  useEffect(() => {
    send({ t: 'markers', items: markers ?? [] });
  }, [markers, send]);

  useEffect(() => {
    send({ t: 'route', points: route ?? [] });
  }, [route, send]);

  /** Xotira kam bo'lsa Android xarita jarayonini yopib qo'yadi — "Qayta urinish" sahifani qaytadan ochadi */
  const fail = () => {
    ready.current = false;
    setLoaded(false);
    setFailed(true);
  };
  const retry = () => {
    queue.current = [...queue.current, { t: 'markers', items: markers ?? [] }, { t: 'route', points: route ?? [] }];
    setFailed(false);
    setAttempt((n) => n + 1);
  };

  const onMessage = (e: WebViewMessageEvent) => {
    let m: any;
    try {
      m = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    if (m.t === 'ready') {
      ready.current = true;
      setLoaded(true);
      const q = queue.current;
      queue.current = [];
      q.forEach((c) => web.current?.injectJavaScript(`window.csCmd(${JSON.stringify(c)});true;`));
      onReady?.();
    } else if (m.t === 'error') setFailed(true);
    else if (m.t === 'move') onMoveStart?.();
    else if (m.t === 'center') onCenter?.({ lat: m.lat, lng: m.lng });
    else if (m.t === 'marker') onMarker?.(String(m.id));
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <WebView
        key={attempt}
        ref={web}
        source={{ uri, headers: { 'ngrok-skip-browser-warning': '1' } }}
        onMessage={onMessage}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        setSupportMultipleWindows={false}
        overScrollMode="never"
        // Tezlik: GPU bilan chizish, HTTP kesh (sahifa va Yandex skriptlari qayta yuklanmaydi)
        androidLayerType="hardware"
        cacheEnabled
        cacheMode="LOAD_DEFAULT"
        style={{ flex: 1, backgroundColor: t.bg }}
        onError={() => setFailed(true)}
        onHttpError={() => setFailed(true)}
        onRenderProcessGone={fail}
      />
      {!loaded ? (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor: t.bg, gap: 10 }]} pointerEvents={failed ? 'auto' : 'none'}>
          {failed ? (
            <>
              <T kind="muted">Xarita yuklanmadi</T>
              <Button title="Qayta urinish" icon="refresh" kind="secondary" onPress={retry} />
            </>
          ) : <ActivityIndicator color={t.primaryInk} />}
        </View>
      ) : null}
    </View>
  );
});

/** Markaz yaxlitlanadi — bir xil URL bo'lsa sahifa WebView keshidan olinadi */
function embedUrl(c: LatLng, dark: boolean) {
  return `${API_URL}/api/maps/embed?lat=${c.lat.toFixed(3)}&lng=${c.lng.toFixed(3)}&dark=${dark ? 1 : 0}&v=5`;
}

/**
 * Ko'rinmas "isitish": bosh sahifa ochilgach Yandex xarita skriptlarini WebView keshiga yuklab qo'yadi,
 * shunda "Taksi" ekranida xarita bir necha soniya tezroq chiqadi. Yuklangach o'zi yopiladi.
 */
export function MapWarmup() {
  const [stage, setStage] = useState<'wait' | 'load' | 'done'>('wait');
  useEffect(() => {
    const id = setTimeout(() => setStage('load'), 1500);
    return () => clearTimeout(id);
  }, []);
  if (stage !== 'load') return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', width: 2, height: 2, opacity: 0, left: -10, top: -10 }}>
      <WebView
        source={{ uri: embedUrl(DEFAULT_CENTER, false), headers: { 'ngrok-skip-browser-warning': '1' } }}
        javaScriptEnabled
        cacheEnabled
        cacheMode="LOAD_DEFAULT"
        onMessage={(e: WebViewMessageEvent) => {
          if (e.nativeEvent.data.includes('"ready"') || e.nativeEvent.data.includes('"error"')) setStage('done');
        }}
        onError={() => setStage('done')}
      />
    </View>
  );
}
