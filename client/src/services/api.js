import { STORAGE_KEYS } from '../utils/constants';

const DEFAULT_PRODUCTION_API_BASE = 'https://chitti-desktop-companion.onrender.com';
const RAW_API_BASE =
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.PROD ? DEFAULT_PRODUCTION_API_BASE : '');
const API_BASE = RAW_API_BASE.replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function getStoredSessionToken() {
  try {
    return sessionStorage.getItem(STORAGE_KEYS.SESSION_TOKEN) || '';
  } catch {
    return '';
  }
}

export function setStoredSessionToken(token) {
  try {
    if (token) sessionStorage.setItem(STORAGE_KEYS.SESSION_TOKEN, token);
    else sessionStorage.removeItem(STORAGE_KEYS.SESSION_TOKEN);
  } catch {
    // Ignore storage unavailability
  }
}

export async function apiRequest(path, { method = 'GET', body, timeoutMs = 6000, signal } = {}) {
  if (signal?.aborted) {
    throw new ApiError(0, 'CLIENT_ABORTED', 'Request cancelled');
  }

  const controller = new AbortController();
  let timedOut = false;
  let clientAborted = false;

  const onExternalAbort = () => {
    clientAborted = true;
    controller.abort();
  };
  if (signal) {
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const token = getStoredSessionToken();
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  try {
    const response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      credentials: 'include',
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });

    const rawText = await response.text();
    let data = {};
    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch {
        if (response.ok) {
          throw new ApiError(response.status, 'INVALID_JSON', 'Invalid JSON response from CHITTI backend');
        }
        data = {};
      }
    }

    if (!response.ok || data.ok === false) {
      const code = data?.error?.code || `HTTP_${response.status}`;
      const defaultMsg =
        response.status === 503 || response.status === 502
          ? 'CHITTI backend is waking up or temporarily unavailable'
          : (response.statusText || 'Request failed');
      const message = data?.error?.message || defaultMsg;
      throw new ApiError(response.status, code, message);
    }

    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err.name === 'AbortError') {
      if ((clientAborted || signal?.aborted) && !timedOut) {
        throw new ApiError(0, 'CLIENT_ABORTED', 'Request cancelled');
      }
      throw new ApiError(0, 'TIMEOUT', 'Backend request timed out');
    }
    throw new ApiError(0, 'NETWORK_ERROR', 'Unable to reach CHITTI backend server');
  } finally {
    clearTimeout(timer);
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }
}
