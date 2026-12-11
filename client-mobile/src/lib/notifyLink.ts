/** Bildirishnoma qaysi ekranni ochadi. Kabinet xabarlari (*_merchant) mijoz ilovasida ochilmaydi — null. */
import type { Href } from 'expo-router';

const ROUTES = [
  ['auto_visit_id', '/auto/visit/[id]'],
  ['resort_booking_id', '/resort/booking/[id]'],
  ['market_order_id', '/market/order/[id]'],
  ['order_id', '/ride/[id]'],
  ['request_id', '/request/[id]'],
  ['trip_id', '/trip/[id]'],
] as const;

/** type — bildirishnoma turi; push va mahalliy xabarlarda u data ichida keladi */
export function notifyHref(data: Record<string, any> | null | undefined, type: string | undefined = data?.type): Href | null {
  if (!data || String(type ?? '').endsWith('_merchant')) return null;
  if (data.thread) {
    const [room, id] = String(data.thread).split(':');
    if (room === 'support') return '/support';
    if (room === 'order' && id) return { pathname: '/chat/[id]', params: { id } };
    return room === 'market' && id ? { pathname: '/market/chat/[id]', params: { id } } : null;
  }
  const hit = ROUTES.find(([key]) => data[key]);
  return hit ? { pathname: hit[1], params: { id: String(data[hit[0]]) } } : null;
}
