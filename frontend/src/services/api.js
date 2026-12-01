import axios from 'axios';

const baseURL = import.meta.env.VITE_API_URL || '/api';
const ACCESS_TOKEN_KEY = 'tutorrush.accessToken';
const REFRESH_TOKEN_KEY = 'tutorrush.refreshToken';

const api = axios.create({
  baseURL,
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
});

const refreshClient = axios.create({
  baseURL,
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
});

let refreshRequest = null;

function getAccessToken() {
  return sessionStorage.getItem(ACCESS_TOKEN_KEY);
}

function getRefreshToken() {
  return localStorage.getItem(REFRESH_TOKEN_KEY);
}

function saveSession({ accessToken, refreshToken }) {
  if (accessToken) sessionStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
  if (refreshToken) localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
}

function clearSession() {
  sessionStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
}

function sessionExpired() {
  clearSession();
  window.dispatchEvent(new Event('tutorrush:session-expired'));
}

function errorMessage(error, fallback = 'Something went wrong. Please try again.') {
  const responseError = error?.response?.data;
  if (responseError?.error) {
    const details = Array.isArray(responseError.details)
      ? responseError.details
        .map(detail => [detail.field, detail.message].filter(Boolean).join(': '))
        .filter(Boolean)
      : [];
    return details.length
      ? `${responseError.error} ${details.join('; ')}`
      : responseError.error;
  }
  if (error?.code === 'ECONNABORTED') return 'The request timed out. Please try again.';
  if (error?.request) return 'Unable to reach TutorRush. Check that the API is running.';
  return error?.message || fallback;
}

api.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const request = error.config;
    const isAuthRequest = /^\/auth\/(?:login|register|verify-email|resend-verification|refresh|logout|forgot-password|reset-password)(?:$|[/?])/.test(
      request?.url || ''
    );
    const refreshToken = getRefreshToken();

    if (
      error.response?.status !== 401 ||
      request?._retry ||
      isAuthRequest ||
      !refreshToken
    ) {
      return Promise.reject(error);
    }

    request._retry = true;
    try {
      if (!refreshRequest) {
        refreshRequest = refreshClient
          .post('/auth/refresh', { refreshToken })
          .then(({ data }) => {
            saveSession(data);
            return data.accessToken;
          })
          .finally(() => {
            refreshRequest = null;
          });
      }

      const accessToken = await refreshRequest;
      request.headers.Authorization = `Bearer ${accessToken}`;
      return api(request);
    } catch (refreshError) {
      sessionExpired();
      return Promise.reject(refreshError);
    }
  }
);

export {
  api,
  clearSession,
  errorMessage,
  getAccessToken,
  getRefreshToken,
  saveSession,
};
