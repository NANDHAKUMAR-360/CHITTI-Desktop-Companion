export const VOICE_LANGUAGES = [
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-IN', label: 'English (India)' },
  { code: 'ta-IN', label: 'Tamil (India)' },
  { code: 'hi-IN', label: 'Hindi (India)' }
];

export function getSpeechRecognitionCtor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export function isSpeechRecognitionSupported() {
  return Boolean(getSpeechRecognitionCtor());
}

export function isSpeechSynthesisSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';
}

export function isMediaRecorderSupported() {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof window.MediaRecorder === 'function'
  );
}

export function getVoiceCapabilities() {
  if (typeof window === 'undefined') {
    return {
      secureContext: false,
      online: false,
      isLocalhost: false,
      speechRecognitionSupported: false,
      mediaRecorderSupported: false,
      speechSynthesisSupported: false
    };
  }

  const host = window.location?.hostname || '';
  const isLocalhost = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';

  return {
    secureContext: Boolean(window.isSecureContext),
    online: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
    isLocalhost,
    speechRecognitionSupported: isSpeechRecognitionSupported(),
    mediaRecorderSupported: isMediaRecorderSupported(),
    speechSynthesisSupported: isSpeechSynthesisSupported()
  };
}

let speakTimerId = null;
let ttsKeepAliveId = null;

function clearTtsTimers() {
  if (speakTimerId) {
    clearTimeout(speakTimerId);
    speakTimerId = null;
  }
  if (ttsKeepAliveId) {
    clearInterval(ttsKeepAliveId);
    ttsKeepAliveId = null;
  }
}

export function stopSpeaking() {
  clearTtsTimers();
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore browser speech synthesis cancellation errors
  }
}

function selectVoiceForLang(lang) {
  if (!isSpeechSynthesisSupported()) return null;
  try {
    const voices = window.speechSynthesis.getVoices() || [];
    if (voices.length === 0) return null;
    const exact = voices.find((v) => v.lang?.toLowerCase() === lang.toLowerCase());
    if (exact) return exact;
    const base = lang.split('-')[0].toLowerCase();
    return voices.find((v) => v.lang?.toLowerCase().startsWith(base)) || null;
  } catch {
    return null;
  }
}

export function speakText(text, { lang = 'en-US', onStart, onEnd, onError } = {}) {
  if (!isSpeechSynthesisSupported() || !text) return false;

  clearTtsTimers();
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore cancel errors before re-speaking
  }

  speakTimerId = setTimeout(() => {
    speakTimerId = null;
    try {
      const utterance = new window.SpeechSynthesisUtterance(text);
      utterance.lang = lang;
      utterance.rate = 1.02;
      utterance.pitch = 1.04;
      const preferredVoice = selectVoiceForLang(lang);
      if (preferredVoice) utterance.voice = preferredVoice;

      const finish = (cb) => () => {
        clearTtsTimers();
        if (cb) cb();
      };

      utterance.onstart = () => {
        if (onStart) onStart();
        clearInterval(ttsKeepAliveId);
        ttsKeepAliveId = setInterval(() => {
          try {
            if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
              window.speechSynthesis.resume();
            } else if (!window.speechSynthesis.speaking) {
              clearTtsTimers();
            }
          } catch {
            clearTtsTimers();
          }
        }, 5000);
      };
      utterance.onend = finish(onEnd);
      utterance.onerror = (event) => {
        clearTtsTimers();
        const reason = event?.error || 'synthesis-failed';
        // Normal cancellation or interruption when starting newer speech is not a failure
        if (reason === 'canceled' || reason === 'interrupted') {
          if (onEnd) onEnd();
          return;
        }
        if (onError) onError(new Error(`Speech synthesis error: ${reason}`));
      };

      window.speechSynthesis.speak(utterance);
    } catch (err) {
      clearTtsTimers();
      if (onError) onError(err);
    }
  }, 25);

  return true;
}

export function pickPreferredAudioMimeType() {
  if (!isMediaRecorderSupported()) return 'audio/webm';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4'
  ];
  for (const mime of candidates) {
    if (typeof window.MediaRecorder.isTypeSupported !== 'function' || window.MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return 'audio/webm';
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Starts explicit user-initiated microphone capture via MediaRecorder for Gemini
 * transcription fallback. Stops all microphone tracks immediately on completion
 * or cancellation and never writes raw audio to persistent storage.
 */
export async function startMediaRecording({ maxDurationMs = 30000, onAutoStop } = {}) {
  if (!isMediaRecorderSupported()) {
    throw new Error('MediaRecorder is unavailable in this browser or context.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      channelCount: 1
    }
  });

  const mimeType = pickPreferredAudioMimeType();
  const chunks = [];
  const startedAt = Date.now();
  let stopped = false;
  let autoTimer = null;

  let recorder;
  try {
    recorder = mimeType ? new window.MediaRecorder(stream, { mimeType }) : new window.MediaRecorder(stream);
  } catch {
    recorder = new window.MediaRecorder(stream);
  }

  const releaseTracks = () => {
    if (autoTimer) {
      clearTimeout(autoTimer);
      autoTimer = null;
    }
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {}
    }
  };

  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) {
      chunks.push(event.data);
    }
  };

  let resolveCompletion;
  const completionPromise = new Promise((resolve, reject) => {
    resolveCompletion = resolve;
    recorder.onerror = () => {
      releaseTracks();
      reject(new Error('Microphone recording failed.'));
    };

    recorder.onstop = async () => {
      releaseTracks();
      try {
        const effectiveMime = (recorder.mimeType || mimeType || 'audio/webm').split(';')[0];
        const blob = new Blob(chunks, { type: effectiveMime });
        if (blob.size < 256) {
          resolve({ audioBase64: '', mimeType: effectiveMime, durationMs: Date.now() - startedAt });
          return;
        }
        const buffer = await blob.arrayBuffer();
        const audioBase64 = arrayBufferToBase64(buffer);
        resolve({
          audioBase64,
          mimeType: effectiveMime,
          durationMs: Date.now() - startedAt
        });
      } catch (err) {
        reject(err);
      }
    };
  });

  const stop = () => {
    if (stopped) return completionPromise;
    stopped = true;
    try {
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        releaseTracks();
        resolveCompletion({ audioBase64: '', mimeType: (mimeType || 'audio/webm').split(';')[0], durationMs: Date.now() - startedAt });
      }
    } catch {
      releaseTracks();
      resolveCompletion({ audioBase64: '', mimeType: (mimeType || 'audio/webm').split(';')[0], durationMs: Date.now() - startedAt });
    }
    return completionPromise;
  };

  const abort = () => {
    if (stopped) return;
    stopped = true;
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } catch {}
    releaseTracks();
  };

  recorder.start(250);
  autoTimer = setTimeout(() => {
    stop();
    if (onAutoStop) onAutoStop();
  }, maxDurationMs);

  return {
    stop,
    abort,
    completionPromise
  };
}
