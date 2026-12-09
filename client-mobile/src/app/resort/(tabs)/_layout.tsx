/** Sanatoriyalar pastki menyusi: Sanatoriyalar · Xarita · Bronlarim */
import { Tabs } from 'expo-router';

import { ACTIVE_BOOKING, useBookings } from '../../../api/resort';
import { TabBar } from '../../../components/ui';
import { useTheme } from '../../../theme';

const TABS: Record<string, { title: string; icon: string }> = {
  index: { title: 'Sanatoriyalar', icon: 'leaf' },
  map: { title: 'Xarita', icon: 'map' },
  bookings: { title: 'Bronlarim', icon: 'calendar' },
};

type BarProps = {
  state: { index: number; routes: { key: string; name: string }[] };
  emitter: { emit: (e: { type: 'tabPress'; target: string; canPreventDefault: true }) => { defaultPrevented: boolean } };
  navigateToTab: (routeKey: string) => void;
};

export default function ResortTabs() {
  const t = useTheme();
  return (
    <Tabs tabBar={(props) => <Bar {...(props as unknown as BarProps)} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: t.bg } }}>
      {Object.entries(TABS).map(([name, v]) => <Tabs.Screen key={name} name={name} options={{ title: v.title }} />)}
    </Tabs>
  );
}

function Bar({ state, emitter, navigateToTab }: BarProps) {
  const bookings = useBookings();
  const badges: Record<string, number> = {
    bookings: (bookings.data ?? []).filter((b) => ACTIVE_BOOKING.includes(b.status)).length,
  };
  return (
    <TabBar items={state.routes.filter((r) => TABS[r.name]).map((r) => {
      const on = state.routes[state.index]?.key === r.key;
      return {
        key: r.key, title: TABS[r.name].title, icon: TABS[r.name].icon, on, badge: badges[r.name],
        onPress: () => {
          const ev = emitter.emit({ type: 'tabPress', target: r.key, canPreventDefault: true });
          if (!on && !ev.defaultPrevented) navigateToTab(r.key);
        },
      };
    })} />
  );
}
