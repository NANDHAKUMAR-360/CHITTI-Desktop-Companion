import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Bot,
  Calendar,
  Clock,
  CloudSun,
  Cpu,
  Droplets,
  Globe,
  Info,
  Loader2,
  Lock,
  Mic,
  MicOff,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
  User,
  Volume2,
  VolumeX
} from 'lucide-react';
import { useChitti } from '../context/ChittiContext';
import { DEFAULT_DEVICE_ID, EMOTIONS } from '../utils/constants';
import { fetchCommandById } from '../services/commandService';
import {
  classifyAiChatError,
  classifyTranscribeError,
  clearAiSession,
  fetchAiContext,
  fetchAiStatus,
  resolveAuthStorageSync,
  sendAiChat,
  transcribeAiAudio
} from '../services/aiService';
import {
  VOICE_LANGUAGES,
  getSpeechRecognitionCtor,
  getVoiceCapabilities,
  speakText,
  startMediaRecording,
  stopSpeaking
} from '../utils/speech';

const SESSION_STORAGE_KEY = 'chitti.ai.sessionId';
const MESSAGES_STORAGE_PREFIX = 'chitti.ai.messages:';
const VOICE_LANG_STORAGE_KEY = 'chitti.ai.voiceLang';

function loadStoredMessages(sessionId) {
  try {
    const raw = sessionStorage.getItem(`${MESSAGES_STORAGE_PREFIX}${sessionId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const valid = parsed.filter(
      (m) => m && typeof m.id === 'string' && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string'
    );
    return valid.length > 0 ? valid.slice(-40) : null;
  } catch {
    return null;
  }
}

function saveStoredMessages(sessionId, list) {
  try {
    const clean = (Array.isArray(list) ? list : [])
      .slice(-40)
      .map((m) => ({
        id: m.id,
        role: m.role,
        text: m.text,
        ts: m.ts,
        ...(m.isProactive ? { isProactive: true, proactiveKind: m.proactiveKind } : {}),
        ...(m.routeCategory ? { routeCategory: m.routeCategory } : {}),
        ...(m.emotion ? { emotion: m.emotion } : {}),
        ...(m.moodHint ? { moodHint: m.moodHint } : {}),
        ...(m.recommendedPage ? { recommendedPage: m.recommendedPage } : {}),
        ...(m.languageInfo ? { languageInfo: m.languageInfo } : {}),
        ...(m.commandDispatched ? {
          commandDispatched: true,
          physicalActionDispatched: Boolean(m.physicalActionDispatched),
          commandType: m.commandType || null,
          commandId: m.commandId || null,
          commandStatus: m.commandStatus || null
        } : {}),
        ...(m.actionIntent ? { actionIntent: m.actionIntent } : {}),
        ...(m.emotionDecision ? { emotionDecision: m.emotionDecision } : {}),
        ...(typeof m.latencyMs === 'number' ? { latencyMs: m.latencyMs } : {})
      }));
    sessionStorage.setItem(`${MESSAGES_STORAGE_PREFIX}${sessionId}`, JSON.stringify(clean));
  } catch {
    // Ignore storage unavailability
  }
}

function clearStoredMessages(sessionId) {
  try {
    if (sessionId) {
      sessionStorage.removeItem(`${MESSAGES_STORAGE_PREFIX}${sessionId}`);
    }
  } catch {}
}

function getOrCreateSessionId() {
  try {
    const existing = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (existing && /^[A-Za-z0-9_-]{1,64}$/.test(existing)) return existing;
    const created = `chitti-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    sessionStorage.setItem(SESSION_STORAGE_KEY, created);
    return created;
  } catch {
    return `chitti-${Date.now().toString(36)}`;
  }
}

function getInitialVoiceLang() {
  try {
    const saved = localStorage.getItem(VOICE_LANG_STORAGE_KEY);
    if (saved && VOICE_LANGUAGES.some((l) => l.code === saved)) return saved;
  } catch {}
  return 'en-US';
}

function makeWelcomeMessage() {
  return {
    id: 'init-1',
    role: 'assistant',
    text: 'Hey there! I am CHITTI, your desktop companion. Ask me about the time, weather, your day, or just chat — and turn on Emotion Sync if you want my OLED eyes to react live!',
    emotion: 'HAPPY',
    moodHint: 'HAPPY',
    shouldExpressEmotion: false,
    commandDispatched: false,
    ts: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  };
}

const STARTER_PROMPTS = [
  'Wake up CHITTI and be happy!',
  'What time is it and how is the weather?',
  'Dei wake up da! Hackathon-la win panniten!',
  'கண்ணு தொறடா! என்ன பண்ற?'
];

const ROUTE_META = {
  WAKE_SLEEP: { label: 'Wake / Sleep', cls: 'border-amber-400/35 bg-amber-500/10 text-amber-200' },
  EMOTION: { label: 'Emotion', cls: 'border-pink-400/35 bg-pink-500/10 text-pink-200' },
  TIME_WEATHER: { label: 'Time & Weather', cls: 'border-sky-400/35 bg-sky-500/10 text-sky-200' },
  CALENDAR_REMINDER: { label: 'Calendar & Reminders', cls: 'border-indigo-400/35 bg-indigo-500/10 text-indigo-200' },
  MOTIVATION: { label: 'Motivation', cls: 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200' },
  DAILY_ASSISTANT: { label: 'Daily Assistant', cls: 'border-cyan-400/35 bg-cyan-500/10 text-cyan-200' }
};

function describeWeatherCodeClient(code) {
  if (typeof code !== 'number' || !Number.isFinite(code)) return 'unknown';
  if (code === 0) return 'Clear sky';
  if (code <= 2) return 'Partly cloudy';
  if (code === 3) return 'Cloudy';
  if (code === 45 || code === 48) return 'Foggy';
  if (code >= 51 && code <= 57) return 'Drizzle';
  if (code >= 61 && code <= 67) return 'Rain';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 80 && code <= 82) return 'Showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Cloudy';
}

function resolveTtsLang(responseLang, selectedVoiceLang) {
  if (responseLang === 'TAMIL') return 'ta-IN';
  if (responseLang === 'TANGLISH') return selectedVoiceLang === 'ta-IN' ? 'en-IN' : (selectedVoiceLang === 'en-US' ? 'en-IN' : selectedVoiceLang);
  if (responseLang === 'ENGLISH' && selectedVoiceLang === 'ta-IN') return 'en-US';
  return selectedVoiceLang;
}

export default function AIChat() {
  const {
    authState,
    backendOnline,
    deviceOnline,
    confirmedStatus,
    lastSyncAt,
    capabilities,
    notify,
    setPreviewState,
    refreshConnection,
    moodSyncEnabled,
    setMoodSyncEnabled,
    proactivePrefs,
    proactiveStatus,
    proactiveMessages,
    notificationPermission,
    saveProactivePrefs,
    runProactiveCheckNow,
    requestBrowserNotifications
  } = useChitti();

  const [sessionId, setSessionId] = useState(getOrCreateSessionId);
  const isAuthed = !authState.authRequired || authState.authenticated;
  const [messages, setMessages] = useState(() => {
    if (!authState.authRequired || authState.authenticated) {
      return loadStoredMessages(sessionId) || [makeWelcomeMessage()];
    }
    return [makeWelcomeMessage()];
  });
  const [showProactivePanel, setShowProactivePanel] = useState(false);
  const [savingProactive, setSavingProactive] = useState(false);
  const [contextSummary, setContextSummary] = useState(null);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [errorBanner, setErrorBanner] = useState('');
  const [retryPrompt, setRetryPrompt] = useState(null);
  const [fallbackNotice, setFallbackNotice] = useState('');

  // Separated toggles:
  // 1) Physical Actions: explicit WAKE/SLEEP/EMOTION/PAGE requests
  // 2) Mood Sync: conversational emotion mirroring (default ON, persisted in ChittiContext)
  const [physicalActionsEnabled, setPhysicalActionsEnabled] = useState(true);
  const syncEmotionToChitti = moodSyncEnabled;
  const handleToggleMoodSync = () => {
    const next = !syncEmotionToChitti;
    setMoodSyncEnabled(next);
    notify(
      'info',
      next ? 'Mood Sync Enabled' : 'Mood Sync Turned Off',
      next
        ? 'CHITTI OLED expressions will automatically mirror chat emotions when awake.'
        : 'Passive mood sync paused; explicit Actions remain active.'
    );
  };

  // Hybrid Voice state
  const voiceCaps = useMemo(() => getVoiceCapabilities(), []);
  const ttsSupported = voiceCaps.speechSynthesisSupported;
  const anyMicSupported =
    voiceCaps.secureContext && (voiceCaps.speechRecognitionSupported || voiceCaps.mediaRecorderSupported);

  const [voiceLang, setVoiceLang] = useState(getInitialVoiceLang);
  const [voiceMode, setVoiceMode] = useState(() =>
    voiceCaps.speechRecognitionSupported ? 'webspeech' : 'gemini'
  );
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState(null);
  const [micPhase, setMicPhase] = useState('idle'); // idle | listening | recording | transcribing
  const [recordSeconds, setRecordSeconds] = useState(0);

  const [aiStatus, setAiStatus] = useState({
    checked: false,
    configured: Boolean(capabilities?.geminiAiEnabled),
    model: 'gemini-2.5-flash'
  });

  const isMountedRef = useRef(true);
  const sendingRef = useRef(false);
  const chatAbortRef = useRef(null);
  const transcribeAbortRef = useRef(null);
  const authRecoveryInFlightRef = useRef(false);
  const lastAuthRefreshAtRef = useRef(0);
  const hydratedSessionRef = useRef(null);
  const listEndRef = useRef(null);
  const recognitionRef = useRef(null);
  const recognitionLockRef = useRef('idle'); // idle | starting | listening | stopping
  const recognitionRetryRef = useRef(0);
  const mediaRecorderSessionRef = useRef(null);
  const recordTimerRef = useRef(null);
  const seenProactiveIdsRef = useRef(new Set());

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const action = resolveAuthStorageSync({ checked: authState.checked, isAuthed });
    if (action === 'WAIT') {
      return;
    }
    if (action === 'CLEAR') {
      hydratedSessionRef.current = null;
      clearStoredMessages(sessionId);
      setMessages((prev) => (
        prev.length === 1 && prev[0]?.id === 'init-1'
          ? prev
          : [makeWelcomeMessage()]
      ));
      return;
    }
    if (hydratedSessionRef.current !== sessionId) {
      hydratedSessionRef.current = sessionId;
      const restored = loadStoredMessages(sessionId);
      if (restored) {
        setMessages(restored);
        return;
      }
    }
    saveStoredMessages(sessionId, messages);
  }, [authState.checked, isAuthed, messages, sessionId]);

  const emotionMap = useMemo(
    () => Object.fromEntries(EMOTIONS.map((e) => [e.id, e])),
    []
  );

  // Merge live hardware telemetry from ChittiContext without extra polling calls
  const liveContext = useMemo(() => {
    if (!contextSummary) return null;
    const liveWeatherAvailable = Boolean(deviceOnline && confirmedStatus?.weatherOK && typeof confirmedStatus?.wxTemp === 'number');
    return {
      ...contextSummary,
      deviceOnline,
      sleeping: deviceOnline && confirmedStatus ? Boolean(confirmedStatus.sleeping) : false,
      emotion: deviceOnline ? (confirmedStatus?.emotion || contextSummary.emotion) : 'NEUTRAL',
      page: deviceOnline ? (confirmedStatus?.page || contextSummary.page) : 'FACE',
      weather: liveWeatherAvailable
        ? {
            available: true,
            stale: false,
            tempC: Number(confirmedStatus.wxTemp.toFixed(1)),
            condition: describeWeatherCodeClient(confirmedStatus.wxCode),
            humidity: confirmedStatus.wxHumidity ?? null
          }
        : (contextSummary.weather ? { ...contextSummary.weather, available: false } : { available: false }),
      water: confirmedStatus
        ? { count: confirmedStatus.waterCount ?? contextSummary.water?.count ?? 0, goal: confirmedStatus.waterGoal ?? contextSummary.water?.goal ?? 8 }
        : contextSummary.water
    };
  }, [confirmedStatus, contextSummary, deviceOnline]);

  // Load AI backend status once authenticated
  useEffect(() => {
    if (!backendOnline || !isAuthed) return undefined;
    let active = true;
    fetchAiStatus()
      .catch(() => null)
      .then((statusRes) => {
        if (!active) return;
        if (statusRes) {
          setAiStatus({
            checked: true,
            configured: Boolean(statusRes.configured),
            model: statusRes.model || 'gemini-2.5-flash'
          });
        } else {
          setAiStatus((prev) => ({
            ...prev,
            checked: true,
            configured: Boolean(capabilities?.geminiAiEnabled)
          }));
        }
      });
    return () => {
      active = false;
    };
  }, [backendOnline, isAuthed, capabilities?.geminiAiEnabled]);

  // Keep unified companion context synchronized with device online transitions and manual syncs
  useEffect(() => {
    if (!backendOnline || !isAuthed) return undefined;
    let active = true;
    fetchAiContext(DEFAULT_DEVICE_ID)
      .catch(() => null)
      .then((ctxRes) => {
        if (active && ctxRes?.context) {
          setContextSummary(ctxRes.context);
        }
      });
    return () => {
      active = false;
    };
  }, [backendOnline, isAuthed, deviceOnline, confirmedStatus?.sleeping, confirmedStatus?.emotion, lastSyncAt]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  // Inject active in-session proactive check-ins cleanly into the chat feed
  useEffect(() => {
    if (!Array.isArray(proactiveMessages) || proactiveMessages.length === 0) return;
    const incoming = [];
    for (const pm of proactiveMessages) {
      if (!pm?.id || seenProactiveIdsRef.current.has(pm.id)) continue;
      seenProactiveIdsRef.current.add(pm.id);
      incoming.push({
        id: pm.id,
        role: 'assistant',
        isProactive: true,
        proactiveKind: pm.kind || 'CHECK_IN',
        text: pm.text,
        emotion: emotionMap[pm.emotion] ? pm.emotion : 'HAPPY',
        languageInfo: { response: pm.language || 'ENGLISH' },
        commandDispatched: false,
        ts: pm.localTime || new Date(pm.createdAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      });
    }
    if (incoming.length > 0) {
      setMessages((prev) => [...prev, ...incoming]);
    }
  }, [emotionMap, proactiveMessages]);

  const handleSaveProactivePatch = useCallback(
    async (patch) => {
      if (savingProactive) return;
      setSavingProactive(true);
      try {
        await saveProactivePrefs(patch);
      } catch (err) {
        notify('error', 'Proactive Settings Error', err.message || 'Could not update settings.');
      } finally {
        setSavingProactive(false);
      }
    },
    [notify, saveProactivePrefs, savingProactive]
  );

  // Ensure zero lingering HTTP chat calls, mic tracks, speech sessions, or audio playback on unmount
  useEffect(() => {
    return () => {
      if (chatAbortRef.current) {
        chatAbortRef.current.abort();
        chatAbortRef.current = null;
      }
      if (transcribeAbortRef.current) {
        transcribeAbortRef.current.abort();
        transcribeAbortRef.current = null;
      }
      sendingRef.current = false;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {}
        recognitionRef.current = null;
      }
      recognitionLockRef.current = 'idle';
      if (mediaRecorderSessionRef.current) {
        mediaRecorderSessionRef.current.abort();
        mediaRecorderSessionRef.current = null;
      }
      if (recordTimerRef.current) {
        clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      stopSpeaking();
    };
  }, []);

  const handleLanguageChange = useCallback((nextLang) => {
    setVoiceLang(nextLang);
    try {
      localStorage.setItem(VOICE_LANG_STORAGE_KEY, nextLang);
    } catch {}
  }, []);

  const handleToggleMute = useCallback(() => {
    setVoiceMuted((prev) => {
      const next = !prev;
      if (next) {
        stopSpeaking();
        setSpeakingMsgId(null);
      }
      return next;
    });
  }, []);

  const handleSpeakMessage = useCallback(
    (msgId, text, responseLang = null) => {
      if (!ttsSupported) return;
      if (speakingMsgId === msgId) {
        stopSpeaking();
        setSpeakingMsgId(null);
        return;
      }
      speakText(text, {
        lang: resolveTtsLang(responseLang, voiceLang),
        onStart: () => setSpeakingMsgId(msgId),
        onEnd: () => setSpeakingMsgId((cur) => (cur === msgId ? null : cur)),
        onError: (err) => {
          setSpeakingMsgId((cur) => (cur === msgId ? null : cur));
          if (err?.message) {
            setErrorBanner(`${err.message}. Check browser audio permissions or voice pack availability.`);
          }
        }
      });
    },
    [speakingMsgId, ttsSupported, voiceLang]
  );

  const triggerAuthRecoveryRefresh = useCallback(() => {
    const now = Date.now();
    if (authRecoveryInFlightRef.current || now - lastAuthRefreshAtRef.current < 2500) {
      return;
    }
    if (typeof refreshConnection !== 'function') return;
    authRecoveryInFlightRef.current = true;
    lastAuthRefreshAtRef.current = now;
    Promise.resolve(refreshConnection({ full: false }))
      .catch(() => {})
      .finally(() => {
        authRecoveryInFlightRef.current = false;
      });
  }, [refreshConnection]);

  const handleCancelSend = useCallback(() => {
    if (chatAbortRef.current) {
      chatAbortRef.current.abort();
    }
  }, []);

  const submitMessage = useCallback(
    async (rawText) => {
      const trimmed = rawText.trim();
      if (!trimmed || sendingRef.current || sending) return;

      if (!backendOnline) {
        setErrorBanner('Backend server is unreachable. Start the Node.js server to chat with CHITTI.');
        return;
      }
      if (!isAuthed) {
        setErrorBanner('Dashboard is locked. Enter the passcode in the banner above to chat.');
        return;
      }

      sendingRef.current = true;
      setRetryPrompt(null);
      setErrorBanner('');
      const userMsg = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: trimmed,
        ts: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };

      setMessages((prev) => [...prev, userMsg]);
      setInput('');
      setSending(true);

      const abortCtrl = new AbortController();
      chatAbortRef.current = abortCtrl;

      try {
        const res = await sendAiChat({
          message: trimmed,
          sessionId,
          deviceId: DEFAULT_DEVICE_ID,
          dispatchEmotion: syncEmotionToChitti,
          executeActions: physicalActionsEnabled,
          signal: abortCtrl.signal
        });

        if (!isMountedRef.current || abortCtrl.signal.aborted) {
          return;
        }

        const assistantId = `a-${Date.now()}`;
        const emo = emotionMap[res.emotion] ? res.emotion : 'NEUTRAL';
        const primaryCmd = res.command || res.commands?.[0] || null;
        const assistantMsg = {
          id: assistantId,
          role: 'assistant',
          text: res.reply,
          routeCategory: res.routeCategory || 'CONVERSATION',
          emotion: emo,
          moodHint: res.moodHint || emo,
          recommendedPage: res.recommendedPage || 'NONE',
          emotionDecision: res.emotionDecision || null,
          actionIntent: res.actionIntent || null,
          languageInfo: res.language || null,
          shouldExpressEmotion: Boolean(res.shouldExpressEmotion),
          commandDispatched: Boolean(res.commandDispatched),
          physicalActionDispatched: Boolean(res.physicalActionDispatched),
          commandType: primaryCmd?.type || null,
          commandId: primaryCmd?.id || null,
          commandStatus: primaryCmd?.status || null,
          latencyMs: res.latencyMs,
          ts: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        };

        setMessages((prev) => [...prev, assistantMsg]);
        if (res.contextSummary) {
          setContextSummary(res.contextSummary);
        }
        setAiStatus((prev) => ({
          ...prev,
          checked: true,
          configured: true,
          model: res.model || prev.model
        }));

        if (res.commandDispatched && primaryCmd) {
          const allCmds = Array.isArray(res.commands) && res.commands.length > 0 ? res.commands : [primaryCmd];
          const lastCmd = allCmds[allCmds.length - 1];

          if (primaryCmd.type === 'SLEEP') {
            setPreviewState((prev) => ({ ...prev, sleeping: true, emotion: 'SLEEPY', page: 'FACE' }));
          } else if (primaryCmd.type === 'WAKE') {
            setPreviewState((prev) => ({
              ...prev,
              sleeping: false,
              emotion: lastCmd?.payload?.emotion || 'HAPPY',
              page: 'FACE'
            }));
          } else if (lastCmd.type === 'PAGE' && lastCmd.payload?.page) {
            setPreviewState((prev) => ({
              ...prev,
              page: lastCmd.payload.page,
              sleeping: false
            }));
          } else if (lastCmd.payload?.emotion) {
            setPreviewState((prev) => ({
              ...prev,
              emotion: lastCmd.payload.emotion,
              page: 'FACE',
              sleeping: false
            }));
          }
          // Verify real ESP32 ACK lifecycle (500ms interval, max ~8s; never claim executed before ACK)
          (async () => {
            const pollIntervalMs = 500;
            const maxAttempts = 16;
            for (let attempt = 0; attempt < maxAttempts; attempt++) {
              await new Promise((r) => setTimeout(r, pollIntervalMs));
              if (!isMountedRef.current || abortCtrl.signal.aborted) break;
              try {
                const check = await fetchCommandById(lastCmd.id, DEFAULT_DEVICE_ID, {
                  refresh: attempt >= 1
                });
                const st = check?.command?.status;
                if (st && isMountedRef.current) {
                  setMessages((prev) =>
                    prev.map((m) => (m.id === assistantId ? { ...m, commandStatus: st } : m))
                  );
                }
                if (st === 'ACKNOWLEDGED') {
                  refreshConnection({ full: false });
                  break;
                }
              } catch {
                break;
              }
            }
          })();
        }

        if (ttsSupported && !voiceMuted && isMountedRef.current && !abortCtrl.signal.aborted) {
          speakText(res.reply, {
            lang: resolveTtsLang(res.language?.response, voiceLang),
            onStart: () => setSpeakingMsgId(assistantId),
            onEnd: () => setSpeakingMsgId((cur) => (cur === assistantId ? null : cur)),
            onError: (err) => {
              setSpeakingMsgId((cur) => (cur === assistantId ? null : cur));
              if (err?.message && isMountedRef.current) {
                setErrorBanner(`${err.message}. Check browser audio permissions or voice pack availability.`);
              }
            }
          });
        }
      } catch (err) {
        if (!isMountedRef.current) {
          return;
        }
        // Roll back the unfulfilled user turn cleanly so retry never duplicates history
        setMessages((prev) => prev.filter((m) => m.id !== userMsg.id));
        setInput((cur) => (cur.trim() ? cur : trimmed));

        const classified = classifyAiChatError(err);
        if (classified.isCancelled || abortCtrl.signal.aborted) {
          setErrorBanner('');
          return;
        }

        if (classified.markUnconfigured) {
          setAiStatus((prev) => ({ ...prev, checked: true, configured: false }));
        }
        if (err?.status === 401) {
          triggerAuthRecoveryRefresh();
        }
        setRetryPrompt(trimmed);
        setErrorBanner(classified.message);
      } finally {
        if (chatAbortRef.current === abortCtrl) {
          chatAbortRef.current = null;
        }
        sendingRef.current = false;
        if (isMountedRef.current) {
          setSending(false);
        }
      }
    },
    [
      backendOnline,
      emotionMap,
      isAuthed,
      physicalActionsEnabled,
      refreshConnection,
      sending,
      sessionId,
      setPreviewState,
      syncEmotionToChitti,
      triggerAuthRecoveryRefresh,
      ttsSupported,
      voiceLang,
      voiceMuted
    ]
  );

  function handleRetry() {
    if (!retryPrompt || sendingRef.current) return;
    const textToRetry = retryPrompt;
    setRetryPrompt(null);
    submitMessage(textToRetry);
  }

  function handleFormSubmit(e) {
    e.preventDefault();
    submitMessage(input);
  }

  const stopMediaCaptureAndTranscribe = useCallback(async () => {
    const activeRec = mediaRecorderSessionRef.current;
    if (!activeRec) return;

    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }

    setMicPhase('transcribing');
    const transcribeCtrl = new AbortController();
    transcribeAbortRef.current = transcribeCtrl;

    try {
      const { audioBase64, mimeType } = await activeRec.stop();
      mediaRecorderSessionRef.current = null;
      if (!isMountedRef.current || transcribeCtrl.signal.aborted) return;

      if (!audioBase64) {
        setErrorBanner(classifyTranscribeError({ code: 'EMPTY_AUDIO' }).message);
        return;
      }

      const res = await transcribeAiAudio({
        audioBase64,
        mimeType,
        language: voiceLang,
        signal: transcribeCtrl.signal
      });
      if (!isMountedRef.current || transcribeCtrl.signal.aborted) return;

      if (res.transcript) {
        setInput((prev) => (prev.trim() ? `${prev.trim()} ${res.transcript}` : res.transcript));
        setErrorBanner('');
      } else {
        setErrorBanner('No clear speech detected in the clip. Please try again or type your message.');
      }
    } catch (err) {
      mediaRecorderSessionRef.current = null;
      if (!isMountedRef.current) return;
      const classified = classifyTranscribeError(err);
      if (classified.isCancelled || transcribeCtrl.signal.aborted) {
        setErrorBanner('');
        return;
      }
      if (classified.markUnconfigured) {
        setAiStatus((prev) => ({ ...prev, checked: true, configured: false }));
      }
      if (classified.needsAuthRefresh || err?.status === 401) {
        triggerAuthRecoveryRefresh();
      }
      setErrorBanner(classified.message);
    } finally {
      if (transcribeAbortRef.current === transcribeCtrl) {
        transcribeAbortRef.current = null;
      }
      if (isMountedRef.current) {
        setMicPhase('idle');
        setRecordSeconds(0);
      }
    }
  }, [triggerAuthRecoveryRefresh, voiceLang]);

  const startGeminiMicCapture = useCallback(async () => {
    if (!backendOnline || !isAuthed) {
      setErrorBanner('Unlock the dashboard with the backend running before using Gemini Mic Fallback.');
      return;
    }
    if (!voiceCaps.mediaRecorderSupported) {
      setErrorBanner('Audio recording is not available in this browser context. Please use typed chat.');
      return;
    }

    stopSpeaking();
    setSpeakingMsgId(null);
    setErrorBanner('');
    setRecordSeconds(0);

    try {
      const rec = await startMediaRecording({
        maxDurationMs: 25000,
        onAutoStop: () => {
          stopMediaCaptureAndTranscribe();
        }
      });
      mediaRecorderSessionRef.current = rec;
      setMicPhase('recording');
      recordTimerRef.current = setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      const classified = classifyTranscribeError(err);
      setErrorBanner(classified.message || 'Could not start microphone capture.');
      setMicPhase('idle');
    }
  }, [backendOnline, isAuthed, stopMediaCaptureAndTranscribe, voiceCaps.mediaRecorderSupported]);

  const startWebSpeechSession = useCallback(
    (isRetry = false) => {
      const Recognition = getSpeechRecognitionCtor();
      if (!Recognition) {
        if (voiceCaps.mediaRecorderSupported) {
          setVoiceMode('gemini');
          setFallbackNotice(
            'Native Web Speech API is unavailable in this browser. Switched to Gemini Mic Fallback (click Mic to record).'
          );
          startGeminiMicCapture();
        } else {
          setErrorBanner('Voice input is unavailable in this browser. Please type your message.');
        }
        return;
      }

      if (recognitionLockRef.current !== 'idle') return;

      stopSpeaking();
      setSpeakingMsgId(null);
      recognitionLockRef.current = 'starting';
      if (!isRetry) recognitionRetryRef.current = 0;

      const rec = new Recognition();
      rec.lang = voiceLang;
      rec.continuous = false;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      recognitionRef.current = rec;

      let finalTranscript = '';
      let hadError = false;

      rec.onstart = () => {
        recognitionLockRef.current = 'listening';
        setErrorBanner('');
        setMicPhase('listening');
      };

      rec.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const chunk = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) finalTranscript += chunk;
          else interim += chunk;
        }
        const combined = (finalTranscript || interim).trim();
        if (combined) setInput(combined);
      };

      rec.onerror = (event) => {
        hadError = true;
        recognitionLockRef.current = 'idle';
        recognitionRef.current = null;
        setMicPhase('idle');

        const code = event.error;
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setErrorBanner(
            code === 'not-allowed'
              ? 'Microphone permission was denied by the browser.'
              : 'Browser blocked Web Speech cloud recognition. Switch to Gemini Mic Fallback or type below.'
          );
          if (code === 'service-not-allowed' && voiceCaps.mediaRecorderSupported) {
            setVoiceMode('gemini');
            setFallbackNotice(
              'Web Speech service was blocked by browser privacy policy. Switched to Gemini Mic Fallback (uses GEMINI_API_KEY, ephemeral audio only).'
            );
          }
        } else if (code === 'network') {
          if (recognitionRetryRef.current < 1 && navigator.onLine !== false) {
            recognitionRetryRef.current += 1;
            setTimeout(() => startWebSpeechSession(true), 250);
            return;
          }
          if (voiceCaps.mediaRecorderSupported) {
            setVoiceMode('gemini');
            setFallbackNotice(
              'Browser Web Speech cloud server is unreachable ("network" error). Automatically switched to Gemini Mic Fallback — press Mic again to record a voice clip, or type normally.'
            );
            setErrorBanner(
              'Browser Web Speech cloud service is unreachable on this network/browser. Gemini Mic Fallback is ready when you click the mic.'
            );
          } else {
            setErrorBanner(
              'Browser Web Speech service is unreachable ("network" error) and MediaRecorder fallback is unavailable. Please type your message.'
            );
          }
        } else if (code === 'no-speech') {
          setErrorBanner('No speech detected. Speak clearly after pressing the mic, or type below.');
        } else if (code !== 'aborted') {
          setErrorBanner(`Voice input error (${code}). You can switch to Gemini Mic or type normally.`);
        }
      };

      rec.onend = () => {
        recognitionLockRef.current = 'idle';
        recognitionRef.current = null;
        if (!hadError) {
          setMicPhase('idle');
        }
      };

      try {
        rec.start();
      } catch {
        recognitionLockRef.current = 'idle';
        recognitionRef.current = null;
        setMicPhase('idle');
        setErrorBanner('Could not start browser speech recognition. Try again or use Gemini Mic Fallback.');
      }
    },
    [startGeminiMicCapture, voiceCaps.mediaRecorderSupported, voiceLang]
  );

  function handleToggleMic() {
    if (sending || micPhase === 'transcribing') return;

    if (!voiceCaps.secureContext) {
      setErrorBanner(
        'Microphone capture requires HTTPS or localhost. Open the dashboard on http://localhost:5173 or HTTPS, or use typed chat.'
      );
      return;
    }

    if (micPhase === 'recording') {
      stopMediaCaptureAndTranscribe();
      return;
    }

    if (micPhase === 'listening' && recognitionRef.current) {
      recognitionLockRef.current = 'stopping';
      try {
        recognitionRef.current.stop();
      } catch {
        recognitionLockRef.current = 'idle';
      }
      setMicPhase('idle');
      return;
    }

    if (voiceMode === 'gemini') {
      startGeminiMicCapture();
      return;
    }

    if (navigator.onLine === false) {
      setErrorBanner('You appear offline. Both Web Speech and Gemini require internet connectivity.');
      return;
    }

    startWebSpeechSession(false);
  }

  async function handleClearChat() {
    if (clearing || sending) return;
    setClearing(true);
    stopSpeaking();
    setSpeakingMsgId(null);
    setErrorBanner('');
    setRetryPrompt(null);

    try {
      if (backendOnline && isAuthed) {
        await clearAiSession(sessionId);
      }
      clearStoredMessages(sessionId);
      const freshId = `chitti-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      try {
        sessionStorage.setItem(SESSION_STORAGE_KEY, freshId);
      } catch {}
      hydratedSessionRef.current = freshId;
      setSessionId(freshId);
      setMessages([makeWelcomeMessage()]);
      notify('info', 'Chat Cleared', 'Started a fresh CHITTI conversation session.');
    } catch (err) {
      setErrorBanner(err.message || 'Could not clear backend conversation.');
    } finally {
      setClearing(false);
    }
  }

  return (
    <div className="flex h-[calc(100dvh-10.75rem)] min-h-[460px] flex-col space-y-2.5 sm:h-[calc(100dvh-9.5rem)] sm:space-y-3 lg:h-[calc(100dvh-7.75rem)]">
      {/* Header & Controls */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold tracking-wide text-white sm:text-xl">CHITTI AI Chat</h2>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                aiStatus.configured && backendOnline && isAuthed
                  ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
                  : 'border-amber-400/35 bg-amber-500/12 text-amber-300'
              }`}
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              {aiStatus.configured && backendOnline && isAuthed
                ? `${aiStatus.model} • Ready`
                : !backendOnline
                  ? 'Backend Offline'
                  : !isAuthed
                    ? 'Unlock Required'
                    : 'API Key Missing'}
            </span>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-slate-400 sm:text-xs">
            Session <code className="text-[#a8b6ff]">{sessionId}</code> • Emotion-aware companion with time/weather context &amp; hybrid voice
          </p>
        </div>

        {/* Action Toggles */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {/* Voice Language */}
          <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-[#080e20] px-2.5 py-1.5 text-[11px] text-slate-300 transition hover:border-slate-700 sm:text-xs">
            <Globe className="h-3.5 w-3.5 text-[#8b9dff]" aria-hidden="true" />
            <select
              aria-label="Voice language"
              value={voiceLang}
              onChange={(e) => handleLanguageChange(e.target.value)}
              className="bg-transparent text-[11px] text-slate-200 focus:outline-none sm:text-xs"
            >
              {VOICE_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code} className="bg-[#080e20] text-white">
                  {l.label}
                </option>
              ))}
            </select>
          </label>

          {/* Voice Engine Mode (Web Speech vs Gemini Mic Fallback) */}
          {voiceCaps.mediaRecorderSupported && (
            <button
              type="button"
              onClick={() => {
                if (micPhase !== 'idle') return;
                setVoiceMode((m) => (m === 'webspeech' ? 'gemini' : 'webspeech'));
              }}
              title="Toggle between Browser Web Speech and Gemini Mic Fallback (ephemeral audio via GEMINI_API_KEY)"
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition sm:text-xs ${
                voiceMode === 'gemini'
                  ? 'border-sky-400/45 bg-sky-500/15 text-sky-200'
                  : 'border-slate-800 bg-[#080e20] text-slate-300 hover:border-slate-700'
              }`}
            >
              <Mic className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{voiceMode === 'gemini' ? 'Mic: Gemini' : 'Mic: Browser'}</span>
            </button>
          )}

          {/* Explicit Physical Actions Opt-In */}
          <button
            type="button"
            onClick={() => setPhysicalActionsEnabled((v) => !v)}
            aria-pressed={physicalActionsEnabled}
            title="Execute explicit Wake, Sleep, Emotion & Page requests on ESP32-S3"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition sm:px-3 sm:text-xs ${
              physicalActionsEnabled
                ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                : 'border-slate-800 bg-[#080e20] text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
          >
            <Cpu className={`h-3.5 w-3.5 ${physicalActionsEnabled ? 'text-emerald-300' : 'text-slate-500'}`} aria-hidden="true" />
            <span>Actions: {physicalActionsEnabled ? 'ON' : 'OFF'}</span>
            {physicalActionsEnabled && (
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  deviceOnline ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
            )}
          </button>

          {/* Persistent Conversational Mood Sync (Default ON) */}
          <button
            type="button"
            onClick={handleToggleMoodSync}
            aria-pressed={syncEmotionToChitti}
            title="Mirror conversational moods automatically onto CHITTI OLED when awake"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition sm:px-3 sm:text-xs ${
              syncEmotionToChitti
                ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                : 'border-slate-800 bg-[#080e20] text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
          >
            <Sparkles className={`h-3.5 w-3.5 ${syncEmotionToChitti ? 'text-emerald-300' : 'text-slate-500'}`} aria-hidden="true" />
            <span>Mood Sync: {syncEmotionToChitti ? 'ON' : 'OFF'}</span>
          </button>

          {/* Voice Playback Mute / Unmute */}
          {ttsSupported && (
            <button
              type="button"
              onClick={handleToggleMute}
              aria-pressed={!voiceMuted}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition sm:px-3 sm:text-xs ${
                !voiceMuted
                  ? 'border-[#8b9dff]/40 bg-[#0d1633] text-[#dbe4ff]'
                  : 'border-slate-800 bg-[#080e20] text-slate-400 hover:text-slate-200'
              }`}
            >
              {voiceMuted ? <VolumeX className="h-3.5 w-3.5" aria-hidden="true" /> : <Volume2 className="h-3.5 w-3.5 text-[#8b9dff]" aria-hidden="true" />}
              <span>{voiceMuted ? 'Muted' : 'Voice On'}</span>
            </button>
          )}

          {/* Proactive Check-Ins & Quiet Hours */}
          <button
            type="button"
            onClick={() => setShowProactivePanel((v) => !v)}
            aria-expanded={showProactivePanel}
            title="Configure proactive greetings, quiet hours, and browser alert permissions"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition sm:px-3 sm:text-xs ${
              proactiveStatus?.quietHoursActive
                ? 'border-amber-400/40 bg-amber-500/12 text-amber-200'
                : proactivePrefs?.enabled && !proactivePrefs?.paused
                  ? 'border-[#8b9dff]/45 bg-[#0d1633] text-[#dbe4ff]'
                  : 'border-slate-800 bg-[#080e20] text-slate-400 hover:text-slate-200'
            }`}
          >
            {proactivePrefs?.enabled && !proactivePrefs?.paused ? (
              <Bell className="h-3.5 w-3.5 text-[#8b9dff]" aria-hidden="true" />
            ) : (
              <BellOff className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            )}
            <span>
              Check-Ins:{' '}
              {!proactivePrefs?.enabled
                ? 'OFF'
                : proactivePrefs?.paused
                  ? 'Paused'
                  : proactiveStatus?.quietHoursActive
                    ? 'Quiet'
                    : 'ON'}
            </span>
          </button>

          {/* Clear Conversation */}
          <button
            type="button"
            onClick={handleClearChat}
            disabled={clearing || sending}
            aria-label="Clear chat session"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-[#080e20] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-rose-400/40 hover:text-rose-200 disabled:opacity-40 sm:px-3 sm:text-xs"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* Unified Live Context Strip */}
      {liveContext && (
        <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-[#8b9dff]/15 bg-[#060b18]/90 p-2 text-[11px] sm:flex sm:flex-wrap sm:items-center sm:gap-2 sm:px-3">
          <span className="inline-flex items-center gap-1.5 truncate rounded-xl border border-slate-800/80 bg-[#0b1328] px-2.5 py-1 text-[#c6d0ff]">
            <Clock className="h-3 w-3 shrink-0 text-[#8b9dff]" />
            <span className="truncate">{liveContext.localTime} • {liveContext.weekday}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 truncate rounded-xl border border-slate-800/80 bg-[#0b1328] px-2.5 py-1 text-slate-200">
            <CloudSun className="h-3 w-3 shrink-0 text-sky-300" />
            <span className="truncate">
              {liveContext.weather?.available
                ? `${liveContext.weather.tempC}°C ${liveContext.weather.condition}`
                : 'Weather offline'}
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5 truncate rounded-xl border border-slate-800/80 bg-[#0b1328] px-2.5 py-1 text-slate-200">
            <Cpu className={`h-3 w-3 shrink-0 ${liveContext.deviceOnline ? 'text-emerald-300' : 'text-slate-500'}`} />
            <span className="truncate">
              {liveContext.deviceOnline
                ? `${liveContext.sleeping ? 'Sleeping' : 'Awake'} • ${emotionMap[liveContext.emotion]?.label || liveContext.emotion}`
                : 'ESP32 Offline'}
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5 truncate rounded-xl border border-slate-800/80 bg-[#0b1328] px-2.5 py-1 text-slate-200">
            <Droplets className="h-3 w-3 shrink-0 text-cyan-300" />
            <span>Water {liveContext.water?.count ?? 0}/{liveContext.water?.goal ?? 8}</span>
          </span>
          <span
            className={`col-span-2 inline-flex items-center gap-1.5 truncate rounded-xl border px-2.5 py-1 sm:col-span-1 ${
              liveContext.scheduleUnavailable
                ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                : 'border-slate-800/80 bg-[#0b1328] text-slate-200'
            }`}
          >
            <Calendar className={`h-3 w-3 shrink-0 ${liveContext.scheduleUnavailable ? 'text-amber-300' : 'text-indigo-300'}`} />
            <span className="truncate">
              {liveContext.scheduleUnavailable
                ? 'Schedule unavailable'
                : `${liveContext.todayEventCount} today • ${liveContext.activeReminderCount} reminders`}
            </span>
          </span>
        </div>
      )}

      {/* Collapsible Proactive Companion Settings Drawer */}
      {showProactivePanel && proactivePrefs && (
        <section className="chitti-glass space-y-3 rounded-2xl border border-[#8b9dff]/25 p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold text-white">Proactive Conversation &amp; Quiet Hours ({proactivePrefs.timezone})</h3>
              <p className="text-[11px] text-slate-400">
                Active time: {proactiveStatus?.localTime || '--:--'} ({proactiveStatus?.timeWindow || 'window'}) • Sent today:{' '}
                {proactiveStatus?.sentCountToday ?? 0}/{proactivePrefs.maxPerDay}
                {proactiveStatus?.quietHoursActive ? ' • Quiet hours active right now' : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={savingProactive}
                onClick={() => handleSaveProactivePatch({ enabled: !proactivePrefs.enabled })}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                  proactivePrefs.enabled
                    ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
                    : 'border-slate-700 bg-slate-900 text-slate-300'
                }`}
              >
                {proactivePrefs.enabled ? 'Enabled: ON' : 'Enabled: OFF'}
              </button>
              {proactivePrefs.enabled && (
                <button
                  type="button"
                  disabled={savingProactive}
                  onClick={() => handleSaveProactivePatch({ paused: !proactivePrefs.paused })}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#080e20] px-2.5 py-1 text-[11px] text-slate-200 hover:border-[#8b9dff]/50"
                >
                  {proactivePrefs.paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                  {proactivePrefs.paused ? 'Resume' : 'Pause'}
                </button>
              )}
              <button
                type="button"
                onClick={() => runProactiveCheckNow({})}
                className="rounded-lg border border-[#8b9dff]/40 bg-[#121c3b] px-2.5 py-1 text-[11px] text-[#c7d2fe] hover:text-white"
              >
                Check Due Now
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <label className="flex flex-col gap-1 rounded-xl border border-slate-800 bg-[#050811] p-2.5">
              <span className="text-[10px] uppercase tracking-wide text-slate-400">Greeting Language</span>
              <select
                value={proactivePrefs.language}
                onChange={(e) => handleSaveProactivePatch({ language: e.target.value })}
                className="bg-transparent text-xs text-white focus:outline-none"
              >
                <option value="AUTO" className="bg-[#080e20]">Match Chat (Auto)</option>
                <option value="ENGLISH" className="bg-[#080e20]">English</option>
                <option value="TANGLISH" className="bg-[#080e20]">Tanglish</option>
                <option value="TAMIL" className="bg-[#080e20]">Tamil</option>
              </select>
            </label>

            <div className="flex flex-col gap-1 rounded-xl border border-slate-800 bg-[#050811] p-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase tracking-wide text-slate-400">Quiet Hours (IST)</span>
                <button
                  type="button"
                  onClick={() =>
                    handleSaveProactivePatch({
                      quietHours: { ...proactivePrefs.quietHours, enabled: !proactivePrefs.quietHours?.enabled }
                    })
                  }
                  className={`text-[10px] font-semibold ${
                    proactivePrefs.quietHours?.enabled ? 'text-emerald-300' : 'text-slate-500'
                  }`}
                >
                  {proactivePrefs.quietHours?.enabled ? 'ON' : 'OFF'}
                </button>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-white">
                <input
                  type="number"
                  min={0}
                  max={23}
                  aria-label="Quiet hours start hour"
                  value={proactivePrefs.quietHours?.startHour ?? 22}
                  onChange={(e) =>
                    handleSaveProactivePatch({
                      quietHours: { ...proactivePrefs.quietHours, startHour: Number(e.target.value) }
                    })
                  }
                  className="w-12 rounded border border-slate-700 bg-[#080e20] px-1.5 py-0.5 text-center text-xs"
                />
                <span className="text-slate-400">:00 to</span>
                <input
                  type="number"
                  min={0}
                  max={23}
                  aria-label="Quiet hours end hour"
                  value={proactivePrefs.quietHours?.endHour ?? 7}
                  onChange={(e) =>
                    handleSaveProactivePatch({
                      quietHours: { ...proactivePrefs.quietHours, endHour: Number(e.target.value) }
                    })
                  }
                  className="w-12 rounded border border-slate-700 bg-[#080e20] px-1.5 py-0.5 text-center text-xs"
                />
                <span className="text-slate-400">:00</span>
              </div>
            </div>

            <div className="flex flex-col gap-1 rounded-xl border border-slate-800 bg-[#050811] p-2.5">
              <span className="text-[10px] uppercase tracking-wide text-slate-400">Triggers Enabled</span>
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {[
                  ['greetingsEnabled', 'Greetings'],
                  ['contextCheckInsEnabled', 'Context'],
                  ['inactivityCheckInsEnabled', 'Inactivity']
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleSaveProactivePatch({ [key]: !proactivePrefs[key] })}
                    className={`rounded-md border px-2 py-0.5 text-[10px] ${
                      proactivePrefs[key]
                        ? 'border-[#8b9dff]/50 bg-[#5e72eb]/20 text-[#dbe4ff]'
                        : 'border-slate-800 text-slate-500'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1 rounded-xl border border-slate-800 bg-[#050811] p-2.5">
              <span className="text-[10px] uppercase tracking-wide text-slate-400">Limits (Mins / Day)</span>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-300">
                <span>Idle</span>
                <input
                  type="number"
                  min={5}
                  max={240}
                  value={proactivePrefs.inactivityMinutes}
                  onChange={(e) =>
                    handleSaveProactivePatch({ inactivityMinutes: Math.max(5, Math.min(240, Number(e.target.value) || 25)) })
                  }
                  className="w-11 rounded border border-slate-700 bg-[#080e20] px-1 py-0.5 text-center text-white"
                />
                <span>Gap</span>
                <input
                  type="number"
                  min={5}
                  max={480}
                  value={proactivePrefs.minIntervalMinutes}
                  onChange={(e) =>
                    handleSaveProactivePatch({ minIntervalMinutes: Math.max(5, Math.min(480, Number(e.target.value) || 45)) })
                  }
                  className="w-11 rounded border border-slate-700 bg-[#080e20] px-1 py-0.5 text-center text-white"
                />
                <span>Max</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={proactivePrefs.maxPerDay}
                  onChange={(e) =>
                    handleSaveProactivePatch({ maxPerDay: Math.max(1, Math.min(20, Number(e.target.value) || 6)) })
                  }
                  className="w-10 rounded border border-slate-700 bg-[#080e20] px-1 py-0.5 text-center text-white"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-[#050811] px-3 py-2 text-[11px] text-slate-300">
            <span>
              In-chat check-ins run while dashboard is open. Browser tab alerts only fire when open in background (closed-browser push is inactive).
            </span>
            <button
              type="button"
              onClick={requestBrowserNotifications}
              disabled={notificationPermission === 'unsupported' || notificationPermission === 'denied'}
              className="shrink-0 rounded-lg border border-slate-700 bg-[#080e20] px-2.5 py-1 text-[11px] font-medium text-white hover:border-[#8b9dff]/50 disabled:opacity-50"
            >
              {notificationPermission === 'granted'
                ? 'Tab Alerts: Permitted'
                : notificationPermission === 'denied'
                  ? 'Tab Alerts: Blocked in Browser'
                  : notificationPermission === 'unsupported'
                    ? 'Tab Alerts: Unsupported'
                    : 'Allow Tab Notifications'}
            </button>
          </div>
        </section>
      )}

      {/* Main Chat Container */}
      <div className="chitti-glass flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl">
        {/* Error Banner */}
        {errorBanner && (
          <div className="flex items-center justify-between gap-2 border-b border-rose-500/25 bg-rose-500/10 px-4 py-2 text-xs text-rose-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
              <span>{errorBanner}</span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {retryPrompt && (
                <button
                  type="button"
                  onClick={handleRetry}
                  disabled={sending}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-400/40 bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-100 transition hover:bg-rose-500/25 disabled:opacity-50"
                >
                  <RotateCcw className="h-3 w-3" />
                  Retry
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setErrorBanner('');
                  setRetryPrompt(null);
                }}
                className="text-[11px] text-rose-300 hover:text-white"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Transparent Hybrid Voice Fallback Notice */}
        {(fallbackNotice || voiceMode === 'gemini') && (
          <div className="flex items-center justify-between gap-2 border-b border-sky-500/25 bg-sky-500/10 px-4 py-1.5 text-[11px] text-sky-200">
            <div className="flex items-center gap-2">
              <Info className="h-3.5 w-3.5 shrink-0 text-sky-300" />
              <span>
                {fallbackNotice ||
                  'Gemini Mic Fallback active: press Mic to record (uses your GEMINI_API_KEY; audio stays in RAM and is never saved).'}
              </span>
            </div>
            {fallbackNotice && (
              <button
                type="button"
                onClick={() => setFallbackNotice('')}
                className="shrink-0 text-[11px] text-sky-300 hover:text-white"
              >
                Hide
              </button>
            )}
          </div>
        )}

        {syncEmotionToChitti && !deviceOnline && (
          <div className="flex items-center gap-2 border-b border-amber-500/20 bg-amber-500/10 px-4 py-1.5 text-[11px] text-amber-200">
            <Radio className="h-3.5 w-3.5 text-amber-300" />
            <span>OLED sync is ON, but ESP32-S3 is offline — commands will not auto-dispatch until online.</span>
          </div>
        )}

        {/* Messages Feed */}
        <div className="chitti-scroll flex-1 space-y-3.5 overflow-y-auto p-3.5 sm:p-5">
          {messages.map((msg) => {
            const emoMeta = emotionMap[msg.emotion];
            const routeMeta = msg.routeCategory ? ROUTE_META[msg.routeCategory] : null;
            const isSpeakingThis = speakingMsgId === msg.id;
            return (
              <div
                key={msg.id}
                className={`animate-chitti-fade-up flex items-end gap-2.5 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.role === 'assistant' && (
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#8b9dff]/35 bg-[#121c3b] shadow-[0_0_16px_rgba(110,130,255,0.12)]">
                    <Bot className="h-4 w-4 text-[#a8b6ff]" />
                  </div>
                )}

                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed transition sm:max-w-[74%] sm:text-sm ${
                    msg.role === 'user'
                      ? 'rounded-br-md bg-gradient-to-br from-[#5e72eb] to-[#4c5fd7] text-white shadow-[0_8px_20px_rgba(94,114,235,0.22)]'
                      : msg.isProactive
                        ? 'rounded-bl-md border border-[#8b9dff]/35 bg-[#0b1530]/95 text-slate-100'
                        : 'rounded-bl-md border border-slate-800/90 bg-[#080e20]/95 text-slate-200'
                  }`}
                >
                  <p className="whitespace-pre-wrap break-words">{msg.text}</p>

                  <div
                    className={`mt-2 flex flex-wrap items-center gap-2 text-[10px] ${
                      msg.role === 'user' ? 'text-indigo-100/75' : 'text-slate-400'
                    }`}
                  >
                    <span>{msg.ts}</span>

                    {msg.isProactive && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#8b9dff]/35 bg-[#121c3b] px-2 py-0.5 text-[10px] font-medium text-[#b8c4ff]">
                        Check-In • {msg.proactiveKind}
                      </span>
                    )}

                    {msg.role === 'assistant' && emoMeta && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full border border-slate-700/80 bg-[#050811] px-2 py-0.5 text-[10px] font-medium"
                        style={{ color: emoMeta.accent }}
                        title={msg.emotionDecision?.reason || undefined}
                      >
                        {emoMeta.label}
                        {msg.emotionDecision?.mappedFrom && ` (${msg.emotionDecision.mappedFrom})`}
                      </span>
                    )}

                    {msg.role === 'assistant' && routeMeta && (
                      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${routeMeta.cls}`}>
                        {routeMeta.label}
                      </span>
                    )}

                    {msg.role === 'assistant' && msg.languageInfo?.response && (
                      <span className="inline-flex items-center rounded-full border border-slate-800 bg-[#050811] px-2 py-0.5 text-[10px] text-slate-400">
                        {msg.languageInfo.response}
                      </span>
                    )}

                    {msg.role === 'assistant' && msg.recommendedPage && msg.recommendedPage !== 'NONE' && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#8b9dff]/30 bg-[#121c3b] px-2 py-0.5 text-[10px] text-[#b8c4ff]">
                        OLED: {msg.recommendedPage}
                      </span>
                    )}

                    {msg.commandDispatched && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                          msg.commandStatus === 'ACKNOWLEDGED'
                            ? 'border-emerald-500/40 bg-emerald-500/20 text-emerald-300'
                            : 'border-sky-500/35 bg-sky-500/15 text-sky-300'
                        }`}
                      >
                        {msg.commandStatus === 'ACKNOWLEDGED'
                          ? `${msg.commandType || 'CMD'} • OLED Verified`
                          : msg.commandStatus === 'DELIVERED'
                            ? `${msg.commandType || 'CMD'} • Delivered`
                            : `${msg.commandType || 'CMD'} • Queued`}
                      </span>
                    )}

                    {msg.role === 'assistant' &&
                      msg.actionIntent?.actionType &&
                      msg.actionIntent.actionType !== 'NONE' &&
                      !msg.commandDispatched && (
                        <span className="inline-flex items-center rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-300">
                          {msg.actionIntent.actionType} ({msg.actionIntent.statusLabel === 'DEVICE_OFFLINE' ? 'ESP32 offline' : 'Actions OFF'})
                        </span>
                      )}

                    {msg.role === 'assistant' && msg.emotionDecision?.deduplicated && (
                      <span className="text-[10px] text-slate-500">OLED deduped</span>
                    )}

                    {typeof msg.latencyMs === 'number' && (
                      <span className="text-slate-500">{(msg.latencyMs / 1000).toFixed(1)}s</span>
                    )}

                    {msg.role === 'assistant' && ttsSupported && (
                      <button
                        type="button"
                        onClick={() => handleSpeakMessage(msg.id, msg.text, msg.languageInfo?.response)}
                        className="ml-auto inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#050811] px-2 py-0.5 text-[10px] text-slate-300 transition hover:border-[#8b9dff]/40 hover:text-white"
                      >
                        {isSpeakingThis ? (
                          <>
                            <Square className="h-2.5 w-2.5 text-[#8b9dff]" />
                            Stop
                          </>
                        ) : (
                          <>
                            <Volume2 className="h-2.5 w-2.5 text-[#8b9dff]" />
                            Speak
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {msg.role === 'user' && (
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-slate-900">
                    <User className="h-4 w-4 text-slate-300" />
                  </div>
                )}
              </div>
            );
          })}

          {messages.length === 1 && !sending && (
            <div className="rounded-2xl border border-[#8b9dff]/15 bg-[#070c1b]/80 p-3">
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#a8b6ff]">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                <span>Try Asking CHITTI</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => submitMessage(prompt)}
                    disabled={!backendOnline || !isAuthed}
                    className="rounded-xl border border-slate-800 bg-[#0a1228] px-3 py-1.5 text-left text-xs text-slate-200 transition hover:border-[#8b9dff]/50 hover:bg-[#121d3d] hover:text-white active:scale-[0.99] disabled:opacity-40"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {sending && (
            <div className="animate-chitti-fade-up flex items-center gap-2.5 text-xs text-slate-400" role="status" aria-live="polite">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#8b9dff]/40 bg-[#121c3b] shadow-[0_0_16px_rgba(110,130,255,0.18)]">
                <Bot className="h-4 w-4 text-[#a8b6ff]" aria-hidden="true" />
              </div>
              <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#8b9dff]/25 bg-[#080e20] px-3.5 py-2.5">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#8b9dff]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#8b9dff] [animation-delay:0.15s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#8b9dff] [animation-delay:0.3s]" />
                <span className="ml-1 text-[11px] font-medium text-slate-300">CHITTI is thinking...</span>
                <button
                  type="button"
                  onClick={handleCancelSend}
                  className="ml-1.5 rounded-lg border border-slate-700/90 bg-[#050811] px-2.5 py-0.5 text-[10px] font-medium text-slate-300 transition hover:border-[#8b9dff]/40 hover:text-white"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div ref={listEndRef} />
        </div>

        {/* Bottom Composer */}
        <form onSubmit={handleFormSubmit} className="flex items-center gap-2 border-t border-slate-800/80 bg-[#070b17]/95 p-2.5 sm:p-3">
          <button
            type="button"
            onClick={handleToggleMic}
            disabled={!anyMicSupported || sending || micPhase === 'transcribing'}
            title={
              !voiceCaps.secureContext
                ? 'Voice capture requires HTTPS or localhost'
                : !anyMicSupported
                  ? 'No microphone speech API available in this browser'
                  : micPhase === 'recording'
                    ? 'Stop Gemini Mic recording and transcribe'
                    : micPhase === 'listening'
                      ? 'Stop browser speech recognition'
                      : voiceMode === 'gemini'
                        ? 'Record voice clip via Gemini Mic Fallback'
                        : 'Speak using microphone'
            }
            aria-label={micPhase !== 'idle' ? 'Stop voice input' : 'Start voice input'}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-2xl border px-3 py-2.5 text-xs font-medium transition ${
              micPhase === 'listening' || micPhase === 'recording'
                ? 'animate-pulse border-rose-400/70 bg-rose-500/20 text-rose-100 shadow-[0_0_18px_rgba(244,63,94,0.32)]'
                : micPhase === 'transcribing'
                  ? 'border-sky-400/60 bg-sky-500/15 text-sky-200'
                  : anyMicSupported
                    ? 'border-slate-800 bg-[#050811] text-slate-300 hover:border-[#8b9dff]/55 hover:text-white'
                    : 'border-slate-800/60 bg-[#050811] text-slate-600'
            }`}
          >
            {micPhase === 'transcribing' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : micPhase === 'listening' || micPhase === 'recording' ? (
              <>
                <MicOff className="h-4 w-4" aria-hidden="true" />
                {micPhase === 'recording' && <span className="tabular-nums">{recordSeconds}s Stop</span>}
              </>
            ) : (
              <Mic className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <input
            type="text"
            aria-label="Message CHITTI AI"
            maxLength={1000}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={!isAuthed}
            placeholder={
              !isAuthed
                ? 'Unlock dashboard above to chat with CHITTI...'
                : micPhase === 'listening'
                  ? 'Listening (Browser Speech)... speak now'
                  : micPhase === 'recording'
                    ? `Recording (${recordSeconds}s)... press Stop when finished`
                    : micPhase === 'transcribing'
                      ? 'Transcribing speech with Gemini...'
                      : 'Message CHITTI AI...'
            }
            className="min-w-0 flex-1 rounded-2xl border border-slate-800 bg-[#050811] px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-[#8b9dff] focus:outline-none disabled:opacity-50 sm:text-sm"
          />

          <button
            type="submit"
            aria-label={sending ? 'Sending message' : 'Send message'}
            disabled={!input.trim() || sending || !backendOnline || !isAuthed}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-2xl bg-[#5e72eb] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#6f82f5] active:scale-[0.98] disabled:opacity-40"
          >
            {!isAuthed ? <Lock className="h-4 w-4" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
            <span className="hidden sm:inline">{sending ? 'Sending' : 'Send'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
