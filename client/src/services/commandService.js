import { apiRequest } from './api';
import { DEFAULT_DEVICE_ID } from '../utils/constants';

export async function sendEmotionCommand({
  deviceId = DEFAULT_DEVICE_ID,
  emotion,
  durationMs = 3500,
  priority = 2,
  wakeIfSleeping = true,
  text
}) {
  return apiRequest('/api/commands/emotion', {
    method: 'POST',
    body: {
      deviceId,
      emotion,
      durationMs,
      priority,
      wakeIfSleeping,
      ...(text ? { text } : {})
    }
  });
}

export async function sendDisplayTextCommand({
  deviceId = DEFAULT_DEVICE_ID,
  title = 'CHITTI',
  text,
  durationMs = 6000,
  wakeIfSleeping = true
}) {
  return apiRequest('/api/commands/display', {
    method: 'POST',
    body: {
      deviceId,
      title,
      text,
      durationMs,
      wakeIfSleeping
    }
  });
}

export async function sendWakeCommand(deviceId = DEFAULT_DEVICE_ID) {
  return apiRequest('/api/commands/wake', {
    method: 'POST',
    body: { deviceId }
  });
}

export async function sendSleepCommand(deviceId = DEFAULT_DEVICE_ID) {
  return apiRequest('/api/commands/sleep', {
    method: 'POST',
    body: { deviceId }
  });
}

export async function sendGenericCommand({ deviceId = DEFAULT_DEVICE_ID, type, payload = {} }) {
  return apiRequest('/api/commands', {
    method: 'POST',
    body: { deviceId, type, payload }
  });
}

export async function fetchDashboardCommands(deviceId = DEFAULT_DEVICE_ID) {
  return apiRequest(`/api/dashboard/commands?deviceId=${encodeURIComponent(deviceId)}`);
}

export async function fetchCommandById(commandId, deviceId = DEFAULT_DEVICE_ID) {
  return apiRequest(
    `/api/dashboard/commands/${encodeURIComponent(commandId)}?deviceId=${encodeURIComponent(deviceId)}`
  );
}
