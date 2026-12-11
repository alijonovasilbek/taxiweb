/** Avtoservis bo'limi: pastki menyu (tabs) va ustiga ochiladigan sahifalar (servis, vaqt tanlash, bron, mashina) */
import { useVisitEvents } from '../../api/auto';
import MarketLayout from '../market/_layout';

export default function AutoLayout() {
  useVisitEvents();
  return <MarketLayout />;
}
