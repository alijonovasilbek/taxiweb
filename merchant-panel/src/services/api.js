import axios from 'axios';

/**
 * Do'kon kabineti API: oddiy foydalanuvchi tokeni (Telegram Mini App yoki login/parol orqali).
 * Login/parol sessiyasi qisqa access token + refresh token bilan ishlaydi — muddati tugasa avtomatik yangilanadi.
 */
const api = axios.create({ baseURL: '/api' });
export const TOKEN = 'merchant_token';
export const REFRESH = 'merchant_refresh';

export function saveTokens({ token, access_token: access, refresh_token: refresh }) {
  localStorage.setItem(TOKEN, access || token);
  if (refresh) localStorage.setItem(REFRESH, refresh); else localStorage.removeItem(REFRESH);
}

export function logout() {
  localStorage.removeItem(TOKEN);
  localStorage.removeItem(REFRESH);
  window.location.href = '/merchant/';
}

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

let refreshing = null;
api.interceptors.response.use(
  (r) => r,
  async (error) => {
    const cfg = error.config || {};
    if (error.response?.status !== 401 || cfg._retry) return Promise.reject(error);
    const refresh = localStorage.getItem(REFRESH);
    if (!refresh) { logout(); return Promise.reject(error); }
    cfg._retry = true;
    try {
      refreshing = refreshing || axios.post('/api/auth/app/refresh', { refresh_token: refresh }).finally(() => { refreshing = null; });
      const { data } = await refreshing;
      saveTokens(data);
      cfg.headers.Authorization = `Bearer ${data.access_token}`;
      return api(cfg);
    } catch {
      logout();
      return Promise.reject(error);
    }
  },
);

export default api;
