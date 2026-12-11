/** Bildirishnoma qaysi sahifani ochadi (kabinet xabarlari — *_merchant — Mini App'da ochilmaydi) */
export function notifyLink(n) {
  const d = n.data || {};
  if (d.request_id) return `/requests/${d.request_id}`;
  if (d.trip_id) return `/carpool/trips/${d.trip_id}`;
  if (d.vehicle_id) return '/vehicles';
  if (n.type === 'market_order' && d.market_order_id) return `/market/orders/${d.market_order_id}`;
  if (n.type === 'resort_booking' && d.resort_booking_id) return `/resort/bookings/${d.resort_booking_id}`;
  if (n.type === 'auto_visit' && d.auto_visit_id) return `/auto/visits/${d.auto_visit_id}`;
  return null;
}
