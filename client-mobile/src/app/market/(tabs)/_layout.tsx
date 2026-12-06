/** Market pastki menyusi: Do'konlar · Xarita · Savat · Bronlar (asosiy ilova menyusidan alohida) */
import { Tabs } from 'expo-router';

import { ACTIVE_MARKET, useCart, useMarketOrders } from '../../../api/market';
import { TabBar } from '../../../components/ui';
import { useTheme } from '../../../theme';

const TABS: Record<string, { title: string; icon: string }> = {
  index: { title: "Do'konlar", icon: 'shop' },
  map: { title: 'Xarita', icon: 'map' },
  cart: { title: 'Savat', icon: 'cart' },
  orders: { title: 'Bronlar', icon: 'orders' },
};

type BarProps = {
  state: { index: number; routes: { key: string; name: string }[] };
  emitter: { emit: (e: { type: 'tabPress'; target: string; canPreventDefault: true }) => { defaultPrevented: boolean } };
  navigateToTab: (routeKey: string) => void;
};

export default function MarketTabs() {
  const t = useTheme();
  return (
    <Tabs tabBar={(props) => <Bar {...(props as unknown as BarProps)} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: t.bg } }}>
      {Object.entries(TABS).map(([name, v]) => <Tabs.Screen key={name} name={name} options={{ title: v.title }} />)}
    </Tabs>
  );
}

function Bar({ state, emitter, navigateToTab }: BarProps) {
  const lines = useCart((s) => s.lines);
  const orders = useMarketOrders();
  const badges: Record<string, number> = {
    cart: Object.keys(lines).length,
    orders: (orders.data ?? []).filter((o) => ACTIVE_MARKET.includes(o.status)).length,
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
