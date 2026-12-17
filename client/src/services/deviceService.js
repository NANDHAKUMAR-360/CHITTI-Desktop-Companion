import { apiRequest, setStoredSessionToken } from './api';
import { DEFAULT_DEVICE_ID } from '../utils/constants';

export async function fetchHealth() {
  return apiRequest('/api/health', { timeoutMs: 4000 });
}

export async function fetchAuthSession() {
  return apiRequest('/api/auth/session', { timeoutMs: 4000 });
}

export async function loginDashboard(passcode) {
  const res = await apiRequest('/api/auth/login', {
    method: 'POST',
    body: { passcode }
  });
  if (res.token) setStoredSessionToken(res.token);
  return res;
}

export async function logoutDashboard() {
  setStoredSessionToken('');
  try {
    await apiRequest('/api/auth/logout', { method: 'POST' });
  } catch {
    // Ignore logout network failures after local token clear
  }
}

export async function fetchDashboardStatus(deviceId = DEFAULT_DEVICE_ID) {
  return apiRequest(`/api/dashboard/status?deviceId=${encodeURIComponent(deviceId)}`);
}
