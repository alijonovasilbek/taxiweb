import { QueryClientProvider } from '@tanstack/react-query';
import * as Font from 'expo-font';
import * as Notifications from 'expo-notifications';
import { Stack, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, type ReactNode } from 'react';
import { Linking, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useAppVersion } from '../api/hooks';
import { queryClient } from '../api/queryClient';
import { Button, Icon, ICON_FONTS, T } from '../components/ui';
import { BOT_URL } from '../config';
import { appVersion } from '../lib/device';
import { notifyHref } from '../lib/notifyLink';
import { startup } from '../lib/startup';
// Fon GPS vazifasi modul yuklanganda ro'yxatga olinishi shart (TaskManager.defineTask — top-level)
import '../lib/taxi';
import { useAuth } from '../store/auth';
import { isDark, useTheme, useThemePref } from '../theme';

void SplashScreen.preventAutoHideAsync();

// Ilova ochiq paytida ham bildirishnoma ko'rinsin (masalan, yangi so'rov)
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export default function RootLayout() {
  const status = useAuth((s) => s.status);
  const t = useTheme();

  useEffect(() => {
    Promise.all([useAuth.getState().bootstrap(), useThemePref.getState().load(), Font.loadAsync(ICON_FONTS).catch(() => undefined)]).finally(() => SplashScreen.hide());
  }, []);

  // Tungi rejimda ekranlar almashganda oq "chaqnash" bo'lmasin (KAMCHILIKLAR-ANDROID #30)
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(t.bg).catch(() => undefined);
  }, [t.bg]);

  if (status === 'loading') return null;

  return (
    <QueryClientProvider client={queryClient}>
      <SafeAreaProvider>
        <StatusBar style={isDark(t) ? 'light' : 'dark'} />
        <VersionGate>
          <NotificationTaps />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }} />
        </VersionGate>
      </SafeAreaProvider>
    </QueryClientProvider>
  );
}

/** Bildirishnoma bosilsa — tegishli ekran (buyurtma, so'rov, qatnov, yetkazish, balans, chat) */
function NotificationTaps() {
  const router = useRouter();
  const status = useAuth((s) => s.status);
  useEffect(() => {
    if (status !== 'signedIn') return;
    const open = (r: Notifications.NotificationResponse) => {
      const to = notifyHref(r.notification.request.content.data as Record<string, any>);
      if (!to) return;
      startup.mapOpened = true; // bosh sahifa Xaritaga o'tkazib, ochilgan ekranni almashtirmasin
      router.navigate(to);
    };
    const last = Notifications.getLastNotificationResponse();
    if (last) {
      open(last);
      Notifications.clearLastNotificationResponse();
    }
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [status, router]);
  return null;
}

/** Ilova `min_version` dan eski bo'lsa — yangilamaguncha ishlatib bo'lmaydi (PLAN-ANDROID B8) */
function VersionGate({ children }: { children: ReactNode }) {
  const t = useTheme();
  const { data } = useAppVersion();
  if (!data?.update_required) return <>{children}</>;
  return (
    <View style={{ flex: 1, backgroundColor: t.bg, padding: 24, justifyContent: 'center', gap: 16 }}>
      <View style={{ alignItems: 'center', gap: 12 }}>
        <Icon n="refresh" size={44} color={t.primaryInk} />
        <T kind="title" style={{ textAlign: 'center' }}>Yangilash kerak</T>
        <T kind="muted" style={{ textAlign: 'center' }}>
          Sizdagi versiya ({appVersion()}) endi qo'llab-quvvatlanmaydi. Ishlashda davom etish uchun {data.latest} versiyasini
          o'rnating.
        </T>
        {data.changelog ? <T kind="muted" style={{ textAlign: 'center' }}>{data.changelog}</T> : null}
      </View>
      {data.apk_url ? (
        <Button title="Yangi versiyani yuklab olish" icon="refresh" onPress={() => Linking.openURL(data.apk_url!)} />
      ) : (
        <Button title="Botdan olish (/app)" icon="send" onPress={() => Linking.openURL(BOT_URL)} />
      )}
      <T kind="small" style={{ textAlign: 'center' }}>
        Yuklab olingach faylni oching va «Noma'lum manbalardan o'rnatish»ga ruxsat bering.
        {data.support ? ` Yordam: @${data.support}` : ''}
      </T>
    </View>
  );
}
