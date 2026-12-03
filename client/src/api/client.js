import axios from 'axios';

let accessToken = null;
let refreshPromise = null;
let authFailureHandler = () => {};
const tokenListeners = new Set();

export const getAccessToken = () => accessToken;

export function setAccessToken(token) {
  accessToken = token;
  tokenListeners.forEach((listener) => listener(token));
}

export function subscribeToken(listener) {
  tokenListeners.add(listener);
  return () => tokenListeners.delete(listener);
}

export function setAuthFailureHandler(handler) {
  authFailureHandler = handler;
}

export function refreshSession() {
  if (!refreshPromise) {
    refreshPromise = axios
      .post('/api/auth/refresh', {}, { withCredentials: true })
      .then((res) => {
        setAccessToken(res.data.data.accessToken);
        return res.data.data;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

const api = axios.create({ baseURL: '/api', withCredentials: true });

api.interceptors.request.use((config) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    const status = error.response ? error.response.status : null;
    const isAuthRoute = original && original.url && original.url.startsWith('/auth/');
    if (status === 401 && original && !original._retry && !isAuthRoute) {
      original._retry = true;
      try {
        await refreshSession();
        original.headers.Authorization = `Bearer ${accessToken}`;
        return api(original);
      } catch (refreshError) {
        authFailureHandler();
      }
    }
    return Promise.reject(error);
  }
);

export function errorMessage(err) {
  const data = err && err.response && err.response.data;
  if (data && Array.isArray(data.errors) && data.errors.length) return data.errors.map((e) => e.message).join('. ');
  if (data && data.message) return data.message;
  if (err && err.message === 'Network Error') return 'Cannot reach the PulseOps server. Is it running?';
  return (err && err.message) || 'Something went wrong';
}

export const get = (url, params) => api.get(url, { params }).then((res) => res.data.data);
export const post = (url, body) => api.post(url, body).then((res) => res.data);
export const put = (url, body) => api.put(url, body).then((res) => res.data);
export const del = (url) => api.delete(url).then((res) => res.data);

export default api;
