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
    timeoutMs: 15000,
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
  wakeIfSleeping = true,
  align,
  textSize
}) {
  return apiRequest('/api/commands/display', {
    method: 'POST',
    timeoutMs: 15000,
    body: {
      deviceId,
      title,
      text,
      durationMs,
      wakeIfSleeping,
      ...(align ? { align } : {}),
      ...(textSize ? { textSize } : {})
    }
  });
}

export async function sendWakeCommand(deviceId = DEFAULT_DEVICE_ID) {
  return apiRequest('/api/commands/wake', {
    method: 'POST',
    timeoutMs: 15000,
    body: { deviceId }
  });
}

export async function sendSleepCommand(deviceId = DEFAULT_DEVICE_ID) {
  return apiRequest('/api/commands/sleep', {
    method: 'POST',
    timeoutMs: 15000,
    body: { deviceId }
  });
}

export async function sendGenericCommand({ deviceId = DEFAULT_DEVICE_ID, type, payload = {} }) {
  return apiRequest('/api/commands', {
    method: 'POST',
    timeoutMs: 15000,
    body: { deviceId, type, payload }
  });
}

export async function fetchDashboardCommands(deviceId = DEFAULT_DEVICE_ID) {
  return apiRequest(`/api/dashboard/commands?deviceId=${encodeURIComponent(deviceId)}`, { timeoutMs: 8000 });
}

export async function fetchCommandById(commandId, deviceId = DEFAULT_DEVICE_ID, { refresh = false } = {}) {
  const refreshParam = refresh ? '&refresh=1' : '';
  return apiRequest(
    `/api/dashboard/commands/${encodeURIComponent(commandId)}?deviceId=${encodeURIComponent(deviceId)}${refreshParam}`,
    { timeoutMs: 6000 }
  );
}
