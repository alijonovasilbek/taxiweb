/** Xizmatlar pastki menyusi: Servislar · Xarita · Bronlarim · Mashinam (faqat saqlangan mashinasi borlarga — sartarosh, klinika mijozlariga kerak emas) */
import { Tabs } from 'expo-router';

import { ACTIVE_VISIT, useCars, useVisits } from '../../../api/auto';
import { TabBar } from '../../../components/ui';
import { useTheme } from '../../../theme';

const TABS: Record<string, { title: string; icon: string }> = {
  index: { title: 'Servislar', icon: 'services' },
  map: { title: 'Xarita', icon: 'map' },
  visits: { title: 'Bronlarim', icon: 'calendar' },
  cars: { title: 'Mashinam', icon: 'car' },
};

type BarProps = {
  state: { index: number; routes: { key: string; name: string }[] };
  emitter: { emit: (e: { type: 'tabPress'; target: string; canPreventDefault: true }) => { defaultPrevented: boolean } };
  navigateToTab: (routeKey: string) => void;
};

export default function AutoTabs() {
  const t = useTheme();
  return (
    <Tabs tabBar={(props) => <Bar {...(props as unknown as BarProps)} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: t.bg } }}>
      {Object.entries(TABS).map(([name, v]) => <Tabs.Screen key={name} name={name} options={{ title: v.title }} />)}
    </Tabs>
  );
}

function Bar({ state, emitter, navigateToTab }: BarProps) {
  const visits = useVisits();
  const hasCar = (useCars().data ?? []).length > 0;
  const badges: Record<string, number> = {
    visits: (visits.data ?? []).filter((v) => ACTIVE_VISIT.includes(v.status)).length,
  };
  return (
    <TabBar items={state.routes.filter((r, i) => TABS[r.name] && (r.name !== 'cars' || hasCar || i === state.index)).map((r) => {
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
