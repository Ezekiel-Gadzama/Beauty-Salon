import axios from "axios";
import { useAuthStore } from "../stores/auth";

const configured = import.meta.env.VITE_API_URL?.replace(/\/$/, "");
/** Dev: Vite proxy `/api` → backend. Docker/nginx: same-origin `/api`. */
const baseURL = configured || "/api";

export const api = axios.create({
  baseURL,
  headers: { "Content-Type": "application/json" },
});

/** No auth header — for `/public/...` storefront APIs */
export const publicApi = axios.create({
  baseURL,
  headers: { "Content-Type": "application/json" },
});

api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let refreshPromise: Promise<string | null> | null = null;

api.interceptors.response.use(
  (r) => r,
  async (error) => {
    const original = error.config;
    if (error.response?.status !== 401 || original._retry) {
      return Promise.reject(error);
    }
    original._retry = true;
    const refresh = useAuthStore.getState().refreshToken;
    if (!refresh) {
      useAuthStore.getState().clear();
      return Promise.reject(error);
    }
    if (!refreshPromise) {
      refreshPromise = axios
        .post(`${api.defaults.baseURL}/auth/refresh`, { refreshToken: refresh })
        .then((res) => {
          const accessToken = res.data.accessToken as string;
          const newRefresh = res.data.refreshToken as string;
          useAuthStore.getState().setTokens(accessToken, newRefresh);
          return accessToken;
        })
        .catch(() => {
          useAuthStore.getState().clear();
          return null;
        })
        .finally(() => {
          refreshPromise = null;
        });
    }
    const access = await refreshPromise;
    if (!access) return Promise.reject(error);
    original.headers.Authorization = `Bearer ${access}`;
    return api(original);
  }
);
