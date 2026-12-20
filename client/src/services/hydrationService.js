import { apiRequest } from './api';
import { DEFAULT_DEVICE_ID } from '../utils/constants';

export async function fetchHydration(deviceId = DEFAULT_DEVICE_ID) {
  return apiRequest(`/api/hydration?deviceId=${encodeURIComponent(deviceId)}`, { timeoutMs: 12000 });
}

export async function updateHydrationConfig(patch, deviceId = DEFAULT_DEVICE_ID) {
  return apiRequest('/api/hydration/config', {
    method: 'PATCH',
    timeoutMs: 12000,
    body: { deviceId, ...patch }
  });
}

export async function logHydrationIntake({ incrementBy = 1, idempotencyKey = null } = {}, deviceId = DEFAULT_DEVICE_ID) {
  return apiRequest('/api/hydration/intake', {
    method: 'POST',
    timeoutMs: 12000,
    body: {
      deviceId,
      incrementBy,
      ...(idempotencyKey ? { idempotencyKey } : {})
    }
  });
}

export async function dismissReminderById(reminderId, deviceId = DEFAULT_DEVICE_ID) {
  return apiRequest(`/api/reminders/${encodeURIComponent(reminderId)}/dismiss`, {
    method: 'POST',
    timeoutMs: 12000,
    body: { deviceId, dismissSource: 'DASHBOARD' }
  });
}

export async function snoozeReminderById(reminderId, snoozeMinutes = 15, deviceId = DEFAULT_DEVICE_ID) {
  return apiRequest(`/api/reminders/${encodeURIComponent(reminderId)}/snooze`, {
    method: 'POST',
    timeoutMs: 12000,
    body: { deviceId, snoozeMinutes }
  });
}
