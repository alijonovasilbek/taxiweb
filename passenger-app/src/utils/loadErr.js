import { useAppStore } from '../store/appStore';
import { apiError } from './formatters';

/** Asosiy ma'lumot yuklanmasa — bo'sh ekran o'rniga sabab ko'rsatiladi: `.catch(loadErr)` */
export const loadErr = (e) => useAppStore.getState().toast("Yuklab bo'lmadi", apiError(e), 'error');
