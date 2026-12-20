import { apiRequest, setStoredSessionToken } from './api';
import { DEFAULT_DEVICE_ID } from '../utils/constants';

export async function fetchHealth(timeoutMs = 15000) {
  return apiRequest('/api/health', { timeoutMs });
}

export async function fetchAuthSession(timeoutMs = 15000) {
  return apiRequest('/api/auth/session', { timeoutMs });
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

export async function fetchDashboardStatus(
  deviceId = DEFAULT_DEVICE_ID,
  timeoutMs = 10000,
  { light = false, refresh = false, includeHydration = false } = {}
) {
  const lightParam = light ? '&light=1' : '';
  const refreshParam = refresh ? '&refresh=1' : '';
  const hydrationParam = includeHydration ? '&includeHydration=1' : '';
  return apiRequest(`/api/dashboard/status?deviceId=${encodeURIComponent(deviceId)}${lightParam}${refreshParam}${hydrationParam}`, { timeoutMs });
}

export async function fetchDashboardSettings(deviceId = DEFAULT_DEVICE_ID) {
  return apiRequest(`/api/dashboard/settings?deviceId=${encodeURIComponent(deviceId)}`, { timeoutMs: 8000 });
}

export async function updateDashboardSettings(patch, deviceId = DEFAULT_DEVICE_ID) {
  return apiRequest('/api/dashboard/settings', {
    method: 'PUT',
    timeoutMs: 8000,
    body: { deviceId, ...patch }
  });
}
