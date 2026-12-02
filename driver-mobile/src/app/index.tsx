import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';

import { getItem } from '../lib/storage';
import { startup } from '../lib/startup';
import { useAuth } from '../store/auth';

/**
 * Kirish → ruxsatlar ustasi (bir marta) → asosiy ilova.
 * Taksi haydovchisi (oxirgi ma'lum bo'limlarda "taxi" bor) to'g'ridan-to'g'ri Xaritaga tushadi —
 * avval "Daromad" ochilib, keyin Xaritaga sakramasin.
 */
export default function Index() {
  const { status, permissionsDone } = useAuth();
  const [taxi, setTaxi] = useState<boolean | null>(null);

  useEffect(() => {
    void getItem('cache.sections').then((v) => {
      let list: string[] = [];
      try {
        list = v ? JSON.parse(v) : [];
      } catch {
        // buzilgan kesh — e'tiborsiz
      }
      const isTaxi = Array.isArray(list) && list.includes('taxi');
      setTaxi(isTaxi && !startup.mapOpened);
      if (isTaxi) startup.mapOpened = true;
    });
  }, []);

  if (status !== 'signedIn') return <Redirect href="/login" />;
  if (!permissionsDone) return <Redirect href="/permissions" />;
  if (taxi === null) return null;
  if (taxi) return <Redirect href="/taxi" />;
  return <Redirect href="/(tabs)" />;
}
