/** Bildirishnoma qaysi ekranni ochadi. Mijozga va do'kon kabinetiga tegishli xabarlar ijrochi ilovasida ochilmaydi — null. */
import type { Href } from 'expo-router';

const NOT_HERE = ['market_order', 'market_staff', 'market_shop', 'resort_booking', 'auto_visit', 'offer_new', 'review_new'];
const CHATS: Record<string, '/chat/[id]' | '/market-chat/[id]'> = { order: '/chat/[id]', market: '/market-chat/[id]' };

/** type — bildirishnoma turi; push va mahalliy xabarlarda u data ichida keladi */
export function notifyHref(data: Record<string, any> | null | undefined, type: string | undefined = data?.type): Href | null {
  const kind = String(type ?? '');
  if (kind.endsWith('_merchant') || NOT_HERE.includes(kind)) return null;
  if (data?.thread) {
    const [room, id] = String(data.thread).split(':');
    if (room === 'support') return '/support';
    return CHATS[room] && id ? { pathname: CHATS[room], params: { id } } : null;
  }
  if (kind.startsWith('balance')) return '/balance';
  if (data?.vehicle_id) return { pathname: '/vehicle/[id]', params: { id: String(data.vehicle_id) } };
  if (data?.market_order_id) {
    // Hali hech kim olmagan yetkazish — ro'yxatda "Olaman" bosiladi
    return data.status === 'new' ? '/deliveries' : { pathname: '/delivery/[id]', params: { id: String(data.market_order_id) } };
  }
  if (data?.request_id) return { pathname: '/request/[id]', params: { id: String(data.request_id) } };
  if (data?.trip_id) return { pathname: '/trip/[id]', params: { id: String(data.trip_id) } };
  if (data?.order_id) return '/taxi';
  return null;
}
