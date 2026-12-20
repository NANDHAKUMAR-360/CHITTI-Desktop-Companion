import { ApiError, apiRequest } from './api';
import { DEFAULT_DEVICE_ID } from '../utils/constants';

export async function fetchAiStatus() {
  return apiRequest('/api/ai/status', { timeoutMs: 5000 });
}

export async function fetchAiContext(deviceId = DEFAULT_DEVICE_ID) {
  return apiRequest(`/api/ai/context?deviceId=${encodeURIComponent(deviceId)}`, { timeoutMs: 5000 });
}

export function resolveAuthStorageSync({ checked, isAuthed }) {
  if (!checked) return 'WAIT';
  return isAuthed ? 'PERSIST' : 'CLEAR';
}

export function classifyAiChatError(err) {
  if (!err) {
    return { message: 'Unable to reach Gemini AI.', markUnconfigured: false, isCancelled: false };
  }
  if (err.code === 'CLIENT_ABORTED') {
    return { message: '', markUnconfigured: false, isCancelled: true };
  }
  if (err.code === 'AI_NOT_CONFIGURED') {
    return {
      message: 'GEMINI_API_KEY is not configured in server/.env.',
      markUnconfigured: true,
      isCancelled: false
    };
  }
  if (err.status === 503) {
    return {
      message: err.message || 'CHITTI backend is waking up or temporarily unavailable. Please try again.',
      markUnconfigured: false,
      isCancelled: false
    };
  }
  if (err.code === 'AI_RATE_LIMITED' || err.code === 'RATE_LIMITED' || err.status === 429) {
    return {
      message: err.message || 'Gemini rate limit reached — please wait a few seconds before sending another message.',
      markUnconfigured: false,
      isCancelled: false
    };
  }
  if (err.code === 'AI_EMPTY_RESPONSE') {
    return {
      message: 'CHITTI received an empty reply from Gemini. Please try sending that again.',
      markUnconfigured: false,
      isCancelled: false
    };
  }
  if (err.code === 'TIMEOUT' || err.code === 'AI_TIMEOUT' || err.status === 504) {
    return {
      message: 'Gemini request timed out. Please try again.',
      markUnconfigured: false,
      isCancelled: false
    };
  }
  if (err.code === 'NETWORK_ERROR') {
    return {
      message: 'Unable to reach CHITTI backend. Check your connection and try again.',
      markUnconfigured: false,
      isCancelled: false
    };
  }
  if (err.status === 401) {
    return {
      message: 'Session expired. Unlock the dashboard above to continue chatting.',
      markUnconfigured: false,
      isCancelled: false
    };
  }
  return {
    message: err.message || 'Unable to reach Gemini AI.',
    markUnconfigured: false,
    isCancelled: false
  };
}

export async function sendAiChat({
  message,
  sessionId = 'default',
  deviceId = DEFAULT_DEVICE_ID,
  dispatchEmotion = false,
  executeActions = false,
  preferredLanguage = undefined,
  signal = undefined
}) {
  return apiRequest('/api/ai/chat', {
    method: 'POST',
    timeoutMs: 25000,
    signal,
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

export function classifyTranscribeError(err) {
  if (!err) {
    return {
      category: 'UNKNOWN',
      message: 'Voice transcription failed. Typed chat remains ready.',
      isCancelled: false,
      markUnconfigured: false,
      needsAuthRefresh: false
    };
  }
  if (err.code === 'CLIENT_ABORTED') {
    return {
      category: 'CANCELLED',
      message: '',
      isCancelled: true,
      markUnconfigured: false,
      needsAuthRefresh: false
    };
  }
  if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
    return {
      category: 'PERMISSION_DENIED',
      message: 'Microphone permission was denied. Allow mic access in browser settings or type below.',
      isCancelled: false,
      markUnconfigured: false,
      needsAuthRefresh: false
    };
  }
  if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError' || err.name === 'NotReadableError') {
    return {
      category: 'MIC_UNAVAILABLE',
      message: 'Microphone device could not be accessed. Check your mic connection or type below.',
      isCancelled: false,
      markUnconfigured: false,
      needsAuthRefresh: false
    };
  }
  if (err.code === 'EMPTY_AUDIO') {
    return {
      category: 'EMPTY_AUDIO',
      message: 'Recorded clip was too short or silent. Hold longer while speaking, or type your message.',
      isCancelled: false,
      markUnconfigured: false,
      needsAuthRefresh: false
    };
  }
  if (
    err.code === 'INVALID_AUDIO_FORMAT' ||
    err.status === 415 ||
    err.name === 'NotSupportedError' ||
    /mimeType must be one of|unsupported audio/i.test(err.message || '')
  ) {
    return {
      category: 'UNSUPPORTED_FORMAT',
      message: 'Recorded audio format is unsupported for transcription. Try another browser or type your message.',
      isCancelled: false,
      markUnconfigured: false,
      needsAuthRefresh: false
    };
  }
  if (err.code === 'AUDIO_TOO_LARGE' || err.status === 413) {
    return {
      category: 'AUDIO_TOO_LARGE',
      message: 'Audio clip is too large (max ~45s / ~1 MB). Record a shorter clip or type below.',
      isCancelled: false,
      markUnconfigured: false,
      needsAuthRefresh: false
    };
  }
  if (err.code === 'TIMEOUT' || err.code === 'AI_TIMEOUT' || err.status === 504) {
    return {
      category: 'TIMEOUT',
      message: 'Voice transcription timed out. Please record a shorter clip or try again.',
      isCancelled: false,
      markUnconfigured: false,
      needsAuthRefresh: false
    };
  }
  if (err.code === 'AI_RATE_LIMITED' || err.code === 'RATE_LIMITED' || err.status === 429) {
    return {
      category: 'RATE_LIMITED',
      message: err.message || 'Rate limit reached for voice transcription. Please wait a few seconds before trying again.',
      isCancelled: false,
      markUnconfigured: false,
      needsAuthRefresh: false
    };
  }
  if (err.code === 'AI_MALFORMED_RESPONSE' || err.code === 'INVALID_JSON' || err.code === 'INVALID_TRANSCRIBE_RESPONSE') {
    return {
      category: 'INVALID_RESPONSE',
      message: 'Received an invalid transcription response from CHITTI backend. Please try again or type below.',
      isCancelled: false,
      markUnconfigured: false,
      needsAuthRefresh: false
    };
  }
  if (err.code === 'AI_NOT_CONFIGURED') {
    return {
      category: 'AI_NOT_CONFIGURED',
      message: 'GEMINI_API_KEY is not configured in server/.env.',
      isCancelled: false,
      markUnconfigured: true,
      needsAuthRefresh: false
    };
  }
  if (err.status === 401) {
    return {
      category: 'AUTH_REQUIRED',
      message: 'Session expired. Unlock the dashboard above to use voice transcription.',
      isCancelled: false,
      markUnconfigured: false,
      needsAuthRefresh: true
    };
  }
  if (err.code === 'NETWORK_ERROR' || err.status === 502 || err.status === 503) {
    return {
      category: 'NETWORK_ERROR',
      message: 'Audio upload failed because CHITTI backend is unreachable or restarting. Check your connection or type below.',
      isCancelled: false,
      markUnconfigured: false,
      needsAuthRefresh: false
    };
  }
  return {
    category: 'UNKNOWN',
    message: err.message || 'Voice transcription failed. Typed chat remains ready.',
    isCancelled: false,
    markUnconfigured: false,
    needsAuthRefresh: false
  };
}

export async function transcribeAiAudio({ audioBase64, mimeType = 'audio/webm', language = 'en-US', signal = undefined }) {
  const res = await apiRequest('/api/ai/transcribe', {
    method: 'POST',
    timeoutMs: 25000,
    signal,
    body: {
      audioBase64,
      mimeType,
      language
    }
  });
  if (!res || typeof res.transcript !== 'string') {
    throw new ApiError(502, 'INVALID_TRANSCRIBE_RESPONSE', 'Backend returned an invalid transcription response');
  }
  return res;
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
