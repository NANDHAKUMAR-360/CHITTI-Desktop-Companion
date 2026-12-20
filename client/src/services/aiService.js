import { apiRequest } from './api';
import { DEFAULT_DEVICE_ID } from '../utils/constants';

export async function fetchAiStatus() {
  return apiRequest('/api/ai/status', { timeoutMs: 5000 });
}

export async function fetchAiContext(deviceId = DEFAULT_DEVICE_ID) {
  return apiRequest(`/api/ai/context?deviceId=${encodeURIComponent(deviceId)}`, { timeoutMs: 5000 });
}

export async function sendAiChat({
  message,
  sessionId = 'default',
  deviceId = DEFAULT_DEVICE_ID,
  dispatchEmotion = false,
  executeActions = false,
  preferredLanguage = undefined
}) {
  return apiRequest('/api/ai/chat', {
    method: 'POST',
    timeoutMs: 25000,
    body: {
      message,
      sessionId,
      deviceId,
      dispatchEmotion: Boolean(dispatchEmotion),
      executeActions: Boolean(executeActions),
      ...(preferredLanguage ? { preferredLanguage } : {})
    }
  });
}

export async function clearAiSession(sessionId) {
  return apiRequest(`/api/ai/session/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
    timeoutMs: 8000
  });
}

export async function transcribeAiAudio({ audioBase64, mimeType = 'audio/webm', language = 'en-US' }) {
  return apiRequest('/api/ai/transcribe', {
    method: 'POST',
    timeoutMs: 25000,
    body: {
      audioBase64,
      mimeType,
      language
    }
  });
}

export async function fetchProactiveState(deviceId = DEFAULT_DEVICE_ID) {
  return apiRequest(`/api/ai/proactive?deviceId=${encodeURIComponent(deviceId)}`, { timeoutMs: 10000 });
}

export async function updateProactiveSettings(patch, deviceId = DEFAULT_DEVICE_ID) {
  return apiRequest('/api/ai/proactive/settings', {
    method: 'PUT',
    timeoutMs: 10000,
    body: {
      deviceId,
      ...patch
    }
  });
}

export async function checkProactiveMessage({
  deviceId = DEFAULT_DEVICE_ID,
  language = undefined,
  clientActive = true
} = {}) {
  return apiRequest('/api/ai/proactive/check', {
    method: 'POST',
    timeoutMs: 10000,
    body: {
      deviceId,
      clientActive: Boolean(clientActive),
      ...(language ? { language } : {})
    }
  });
}
