import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_DEVICE_ID, STORAGE_KEYS } from '../utils/constants';
import { playUiTone } from '../utils/sound';
import { setStoredSessionToken } from '../services/api';
import {
  fetchAuthSession,
  fetchDashboardStatus,
  fetchHealth,
  loginDashboard,
  logoutDashboard
} from '../services/deviceService';
import {
  fetchCommandById,
  sendDisplayTextCommand,
  sendEmotionCommand,
  sendGenericCommand,
  sendSleepCommand,
  sendWakeCommand
} from '../services/commandService';
import {
  checkProactiveMessage,
  fetchProactiveState,
  updateProactiveSettings
} from '../services/aiService';

const ChittiContext = createContext(null);

function readBoolPref(key, fallback) {
  try {
    const val = localStorage.getItem(key);
    if (val === null) return fallback;
    return val === 'true';
  } catch {
    return fallback;
  }
}

function readJsonPref(key, fallback) {
  try {
    const val = localStorage.getItem(key);
    return val ? JSON.parse(val) : fallback;
  } catch {
    return fallback;
  }
}

export function ChittiProvider({ children }) {
  const [introEnabled, setIntroEnabledState] = useState(() => readBoolPref(STORAGE_KEYS.INTRO_ENABLED, true));
  const [autoPlayIntro, setAutoPlayIntroState] = useState(() => readBoolPref(STORAGE_KEYS.AUTO_PLAY_INTRO, true));
  const [soundEnabled, setSoundEnabledState] = useState(() => readBoolPref(STORAGE_KEYS.SOUND_ENABLED, true));
  const [autoPollEnabled, setAutoPollEnabledState] = useState(() => readBoolPref(STORAGE_KEYS.AUTO_POLL_ENABLED, true));
  const [textHistory, setTextHistory] = useState(() => readJsonPref(STORAGE_KEYS.TEXT_HISTORY, []));

  const [showIntro, setShowIntro] = useState(() => {
    const enabled = readBoolPref(STORAGE_KEYS.INTRO_ENABLED, true);
    const autoPlay = readBoolPref(STORAGE_KEYS.AUTO_PLAY_INTRO, true);
    return enabled && autoPlay;
  });

  const [backendOnline, setBackendOnline] = useState(false);
  const [healthInfo, setHealthInfo] = useState(null);
  const [lastSyncAt, setLastSyncAt] = useState(null);
  const [lastSyncError, setLastSyncError] = useState(null);
  const [authState, setAuthState] = useState({
    checked: false,
    authRequired: true,
    authenticated: false
  });

  const [device, setDevice] = useState({
    deviceId: DEFAULT_DEVICE_ID,
    registered: false,
    online: false,
    lastSeenAt: null,
    statusAgeMs: null,
    offlineThresholdMs: 10000,
    pollingIntervalMs: 350,
    heartbeatCount: 0,
    status: null
  });
  const [pendingCount, setPendingCount] = useState(0);
  const [recentCommands, setRecentCommands] = useState([]);
  const [capabilities, setCapabilities] = useState({
    firmwareStage: 1,
    httpPollingEnabledInFirmware: false,
    rebootSupported: false,
    bootReplaySupported: false,
    autoAnimationToggleSupported: false,
    remoteSettingsToggleSupported: false,
    geminiAiEnabled: false,
    calendarSyncEnabled: false,
    supportedCommands: []
  });

  // Intended / local simulation OLED preview state
  const [previewState, setPreviewState] = useState({
    emotion: 'NEUTRAL',
    page: 'FACE',
    sleeping: false,
    caption: '',
    customTitle: 'CHITTI',
    customText: ''
  });

  // Two-way synchronization tracker
  const [syncTracker, setSyncTracker] = useState({
    phase: 'idle', // idle | sending | pending | delivered | acknowledged | offline_queued | simulation | failed
    commandId: null,
    label: 'Ready',
    updatedAt: null,
    error: null
  });

  const [notifications, setNotifications] = useState([]);
  const [proactivePrefs, setProactivePrefs] = useState(null);
  const [proactiveStatus, setProactiveStatus] = useState(null);
  const [proactiveMessages, setProactiveMessages] = useState([]);
  const [notificationPermission, setNotificationPermission] = useState(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return window.Notification.permission || 'default';
  });
  const trackedCmdTimer = useRef(null);
  const syncPhaseRef = useRef('idle');
  syncPhaseRef.current = syncTracker.phase;
  const actionSeqRef = useRef(0);
  const latestCommandIdRef = useRef(null);
  const deviceOnlineRef = useRef(Boolean(device?.online));
  deviceOnlineRef.current = Boolean(device?.online);
  const backendOnlineRef = useRef(backendOnline);
  backendOnlineRef.current = backendOnline;
  const authRef = useRef(authState);
  authRef.current = authState;
  const lastHealthAtRef = useRef(0);
  const pollFailureStreakRef = useRef(0);
  const hiddenAtRef = useRef(null);
  const lastVisibilityRefreshRef = useRef(0);
  const lastToastRef = useRef({ sig: '', at: 0 });
  const lastDispatchRef = useRef({ key: '', at: 0 });
  const refreshTokenRef = useRef(0);
  const activeRefreshRef = useRef(null);
  const pendingFullPromiseRef = useRef(null);

  const notify = useCallback((type, title, message) => {
    const sig = `${type}|${title}|${message}`;
    const now = Date.now();
    if (lastToastRef.current.sig === sig && now - lastToastRef.current.at < 2500) {
      return;
    }
    lastToastRef.current = { sig, at: now };
    const id = `${now}-${Math.random().toString(36).slice(2, 7)}`;
    setNotifications((prev) => [{ id, type, title, message }, ...prev].slice(0, 4));
    setTimeout(() => {
      setNotifications((prev) => prev.filter((n) => n.id !== id));
    }, 4500);
  }, []);

  const dismissNotification = useCallback((id) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const setIntroEnabled = useCallback((val) => {
    setIntroEnabledState(val);
    try { localStorage.setItem(STORAGE_KEYS.INTRO_ENABLED, String(val)); } catch {}
  }, []);

  const setAutoPlayIntro = useCallback((val) => {
    setAutoPlayIntroState(val);
    try { localStorage.setItem(STORAGE_KEYS.AUTO_PLAY_INTRO, String(val)); } catch {}
  }, []);

  const setSoundEnabled = useCallback((val) => {
    setSoundEnabledState(val);
    try { localStorage.setItem(STORAGE_KEYS.SOUND_ENABLED, String(val)); } catch {}
  }, []);

  const setAutoPollEnabled = useCallback((val) => {
    setAutoPollEnabledState(val);
    try { localStorage.setItem(STORAGE_KEYS.AUTO_POLL_ENABLED, String(val)); } catch {}
  }, []);

  const pushTextHistory = useCallback((title, text) => {
    setTextHistory((prev) => {
      const next = [
        { id: Date.now(), title, text, savedAt: new Date().toISOString() },
        ...prev.filter((item) => item.text !== text || item.title !== title)
      ].slice(0, 8);
      try { localStorage.setItem(STORAGE_KEYS.TEXT_HISTORY, JSON.stringify(next)); } catch {}
      return next;
    });
  }, []);

  const runRefresh = useCallback(({ isFull = false, skipAuthCheck = false } = {}) => {
    const myToken = refreshTokenRef.current + 1;
    refreshTokenRef.current = myToken;
    const entry = { token: myToken, full: isFull, promise: null };
    activeRefreshRef.current = entry;

    const execPromise = (async () => {
      const reqSeq = actionSeqRef.current;
      try {
        const needFull = !skipAuthCheck && (
          isFull ||
          !authRef.current.checked ||
          !authRef.current.authenticated ||
          (Date.now() - lastHealthAtRef.current) > 15000
        );
        let isAuthed = authRef.current.authenticated;

        if (needFull) {
          // Generous timeout on initial / manual check to tolerate Render free-tier cold starts
          const probeTimeout = isFull || !authRef.current.checked ? 20000 : 10000;
          const [health, session] = await Promise.all([
            fetchHealth(probeTimeout),
            fetchAuthSession(probeTimeout)
          ]);
          if (refreshTokenRef.current !== myToken) {
            return { superseded: true };
          }
          lastHealthAtRef.current = Date.now();
          setBackendOnline(true);
          setHealthInfo(health);
          setAuthState({
            checked: true,
            authRequired: session.authRequired,
            authenticated: session.authenticated
          });
          isAuthed = session.authenticated;
        }

        if (isAuthed) {
          const dash = await fetchDashboardStatus(
            DEFAULT_DEVICE_ID,
            isFull || skipAuthCheck ? 15000 : 10000,
            { light: true, refresh: isFull }
          );
          if (refreshTokenRef.current !== myToken) {
            return { superseded: true };
          }
          pollFailureStreakRef.current = 0;
          setLastSyncError(null);
          setLastSyncAt(new Date().toISOString());
          setBackendOnline(true);
          setDevice(dash.device);
          setPendingCount(dash.pendingCount);
          setRecentCommands(dash.recentCommands || []);
          if (dash.capabilities) setCapabilities(dash.capabilities);

          // Never overwrite optimistic UI while a user command is in flight or newer click arrived
          if (dash.device?.online && dash.device?.status) {
            const devStatus = dash.device.status;
            const customMsg = devStatus.page === 'CUSTOM_TEXT' ? (devStatus.activeMsg || '') : '';
            setPreviewState((prev) => {
              if (reqSeq !== actionSeqRef.current) return prev;
              if (syncPhaseRef.current === 'sending' || syncPhaseRef.current === 'pending' || syncPhaseRef.current === 'delivered') {
                return prev;
              }
              return {
                ...prev,
                emotion: devStatus.emotion || prev.emotion,
                page: devStatus.page || prev.page,
                sleeping: Boolean(devStatus.sleeping),
                caption: devStatus.activeMsg || '',
                ...(devStatus.page === 'CUSTOM_TEXT' && customMsg
                  ? { customText: customMsg }
                  : {})
              };
            });

            // Reconcile offline-queued / in-flight sync tracker when a subsequent poll observes ACK
            const latestCmdId = latestCommandIdRef.current;
            if (
              latestCmdId &&
              Array.isArray(dash.recentCommands) &&
              (syncPhaseRef.current === 'offline_queued' || syncPhaseRef.current === 'pending' || syncPhaseRef.current === 'delivered')
            ) {
              const ackedCmd = dash.recentCommands.find(
                (c) => c.id === latestCmdId && c.status === 'ACKNOWLEDGED'
              );
              if (ackedCmd) {
                setSyncTracker((prev) => (
                  prev.commandId === latestCmdId && prev.phase !== 'acknowledged'
                    ? {
                        ...prev,
                        phase: 'acknowledged',
                        label: `${ackedCmd.type} confirmed on OLED`,
                        updatedAt: new Date().toISOString(),
                        error: null
                      }
                    : prev
                ));
              }
            }
          } else if (syncPhaseRef.current === 'acknowledged') {
            setSyncTracker((prev) => ({
              ...prev,
              phase: 'idle',
              label: 'Device offline',
              updatedAt: new Date().toISOString()
            }));
          }
          return {
            ok: true,
            backendOnline: true,
            deviceOnline: Boolean(dash.device?.online),
            session: { authenticated: isAuthed }
          };
        }
        pollFailureStreakRef.current = 0;
        setLastSyncError(null);
        return { ok: true, backendOnline: true, deviceOnline: false, session: { authenticated: isAuthed } };
      } catch (err) {
        if (refreshTokenRef.current !== myToken) {
          return { superseded: true };
        }
        if (err.status === 401) {
          setStoredSessionToken('');
          try {
            for (const k of Object.keys(sessionStorage)) {
              if (k.startsWith('chitti.ai.messages:') || k === 'chitti.ai.sessionId') {
                sessionStorage.removeItem(k);
              }
            }
          } catch {}
          pollFailureStreakRef.current = 0;
          setLastSyncError(null);
          setBackendOnline(true);
          setAuthState({ checked: true, authRequired: true, authenticated: false });
          return { ok: true, backendOnline: true, deviceOnline: false, session: { authRequired: true, authenticated: false } };
        }
        pollFailureStreakRef.current += 1;
        setLastSyncError(err?.message || 'Backend sync failed');
        const shouldMarkOffline = isFull || !authRef.current.checked || pollFailureStreakRef.current >= 2;
        if (shouldMarkOffline) {
          setBackendOnline(false);
        }
        setAuthState((prev) => ({ ...prev, checked: true }));
        return {
          ok: false,
          backendOnline: !shouldMarkOffline,
          deviceOnline: deviceOnlineRef.current,
          error: err
        };
      } finally {
        if (activeRefreshRef.current?.token === myToken) {
          activeRefreshRef.current = null;
        }
      }
    })();

    entry.promise = execPromise;
    return execPromise;
  }, []);

  const refreshConnection = useCallback(async ({ full = false, skipAuthCheck = false, immediate = false } = {}) => {
    if (immediate) {
      return runRefresh({ isFull: Boolean(full), skipAuthCheck: Boolean(skipAuthCheck) });
    }

    if (pendingFullPromiseRef.current) {
      return full ? pendingFullPromiseRef.current : { skippedInFlight: true };
    }

    const current = activeRefreshRef.current;
    if (current) {
      if (!full) {
        return { skippedInFlight: true };
      }
      if (current.full) {
        return current.promise;
      }
      const queued = (async () => {
        try {
          while (activeRefreshRef.current) {
            if (activeRefreshRef.current.full) {
              return await activeRefreshRef.current.promise;
            }
            await activeRefreshRef.current.promise.catch(() => {});
          }
          return await runRefresh({ isFull: true, skipAuthCheck: Boolean(skipAuthCheck) });
        } finally {
          if (pendingFullPromiseRef.current === queued) {
            pendingFullPromiseRef.current = null;
          }
        }
      })();
      pendingFullPromiseRef.current = queued;
      return queued;
    }

    return runRefresh({ isFull: Boolean(full), skipAuthCheck: Boolean(skipAuthCheck) });
  }, [runRefresh]);

  useEffect(() => {
    refreshConnection({ full: true });
  }, [refreshConnection]);

  useEffect(() => {
    if (!autoPollEnabled) return undefined;
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      refreshConnection({ full: false });
    }, 1500);
    return () => clearInterval(interval);
  }, [autoPollEnabled, refreshConnection]);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return undefined;

    const triggerResumeRefresh = (forceFull) => {
      const now = Date.now();
      if (now - lastVisibilityRefreshRef.current < 800) return;
      lastVisibilityRefreshRef.current = now;
      pollFailureStreakRef.current = 0;
      refreshConnection({ full: Boolean(forceFull) });
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
        return;
      }
      const awayMs = hiddenAtRef.current ? Date.now() - hiddenAtRef.current : 0;
      hiddenAtRef.current = null;
      triggerResumeRefresh(awayMs >= 1500 || !backendOnlineRef.current);
    };

    const onWindowFocus = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastVisibilityRefreshRef.current < 1500) return;
      triggerResumeRefresh(!backendOnlineRef.current);
    };

    const onNetworkOnline = () => {
      triggerResumeRefresh(true);
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onWindowFocus);
    window.addEventListener('online', onNetworkOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onWindowFocus);
      window.removeEventListener('online', onNetworkOnline);
    };
  }, [refreshConnection]);

  useEffect(() => {
    return () => {
      if (trackedCmdTimer.current) clearInterval(trackedCmdTimer.current);
    };
  }, []);

  const trackCommandSync = useCallback((command, label, seq) => {
    if (trackedCmdTimer.current) {
      clearInterval(trackedCmdTimer.current);
      trackedCmdTimer.current = null;
    }

    if (!deviceOnlineRef.current) {
      setSyncTracker({
        phase: 'offline_queued',
        commandId: command.id,
        label: `${label} queued (ESP32 offline)`,
        updatedAt: new Date().toISOString(),
        error: null
      });
      refreshConnection({ full: false });
      return;
    }

    setSyncTracker({
      phase: 'pending',
      commandId: command.id,
      label: `Waiting for ESP32 delivery (${label})`,
      updatedAt: new Date().toISOString(),
      error: null
    });

    let attempts = 0;
    let inFlight = false;
    trackedCmdTimer.current = setInterval(async () => {
      if (seq !== actionSeqRef.current || latestCommandIdRef.current !== command.id) {
        clearInterval(trackedCmdTimer.current);
        trackedCmdTimer.current = null;
        return;
      }
      if (inFlight) return;
      inFlight = true;
      attempts += 1;
      try {
        const res = await fetchCommandById(command.id, DEFAULT_DEVICE_ID, { refresh: true });
        if (seq !== actionSeqRef.current || latestCommandIdRef.current !== command.id) {
          clearInterval(trackedCmdTimer.current);
          trackedCmdTimer.current = null;
          return;
        }
        const status = res.command?.status;
        if (status === 'ACKNOWLEDGED') {
          clearInterval(trackedCmdTimer.current);
          trackedCmdTimer.current = null;
          setSyncTracker({
            phase: 'acknowledged',
            commandId: command.id,
            label: `${label} confirmed on OLED`,
            updatedAt: new Date().toISOString(),
            error: null
          });
          playUiTone('confirm', soundEnabled);
          refreshConnection({ full: false });
        } else if (status === 'DELIVERED') {
          setSyncTracker((prev) => (
            prev.commandId === command.id
              ? {
                  ...prev,
                  phase: 'delivered',
                  label: `${label} delivered, awaiting ACK`,
                  updatedAt: new Date().toISOString()
                }
              : prev
          ));
        }
      } catch {
        // Ignore transient poll errors
      } finally {
        inFlight = false;
      }
      if (attempts >= 20) {
        clearInterval(trackedCmdTimer.current);
        trackedCmdTimer.current = null;
        setSyncTracker((prev) => (
          prev.commandId === command.id && prev.phase !== 'acknowledged'
            ? {
                ...prev,
                phase: 'offline_queued',
                label: `${label} queued — awaiting ESP32 sync`,
                updatedAt: new Date().toISOString()
              }
            : prev
        ));
      }
    }, 480);
  }, [refreshConnection, soundEnabled]);

  const dispatchCommand = useCallback(async ({ label, nextPreview, executor, dedupeKey }) => {
    const now = Date.now();
    if (dedupeKey && lastDispatchRef.current.key === dedupeKey && now - lastDispatchRef.current.at < 300) {
      return { skippedDuplicate: true };
    }
    if (dedupeKey) {
      lastDispatchRef.current = { key: dedupeKey, at: now };
    }

    actionSeqRef.current += 1;
    const mySeq = actionSeqRef.current;

    playUiTone('click', soundEnabled);
    if (nextPreview) {
      setPreviewState((prev) => ({ ...prev, ...nextPreview }));
    }

    if (!backendOnline) {
      setSyncTracker({
        phase: 'simulation',
        commandId: null,
        label: `${label} (Local Simulation — Backend Offline)`,
        updatedAt: new Date().toISOString(),
        error: null
      });
      return { simulated: true };
    }

    if (authState.checked && authState.authRequired && !authState.authenticated) {
      setSyncTracker({
        phase: 'simulation',
        commandId: null,
        label: `${label} (Local Preview — Unlock Dashboard to Queue)`,
        updatedAt: new Date().toISOString(),
        error: null
      });
      return { simulated: true };
    }

    setSyncTracker({
      phase: 'sending',
      commandId: null,
      label: `Sending ${label}...`,
      updatedAt: new Date().toISOString(),
      error: null
    });

    try {
      const res = await executor();
      if (mySeq !== actionSeqRef.current) {
        return res;
      }
      if (res?.command) {
        latestCommandIdRef.current = res.command.id;
        trackCommandSync(res.command, label, mySeq);
      }
      return res;
    } catch (err) {
      if (mySeq === actionSeqRef.current) {
        playUiTone('error', soundEnabled);
        setSyncTracker({
          phase: 'failed',
          commandId: null,
          label: `${label} failed`,
          updatedAt: new Date().toISOString(),
          error: err.message
        });
      }
      const detail = err.status ? `${err.message} (HTTP ${err.status})` : err.message;
      notify('error', 'Command Error', detail);
      if (err.status === 401) {
        setStoredSessionToken('');
        setAuthState({ checked: true, authRequired: true, authenticated: false });
      }
      return { error: err };
    }
  }, [authState.authRequired, authState.authenticated, authState.checked, backendOnline, notify, soundEnabled, trackCommandSync]);

  const triggerEmotion = useCallback((emotion, options = {}) => {
    return dispatchCommand({
      label: `Emotion: ${emotion}`,
      dedupeKey: `EMOTION:${emotion}`,
      nextPreview: {
        emotion,
        page: 'FACE',
        sleeping: false,
        caption: options.text || ''
      },
      executor: () => sendEmotionCommand({ emotion, ...options })
    });
  }, [dispatchCommand]);

  const sendDisplayText = useCallback(({ title, text, durationMs = 6000 }) => {
    pushTextHistory(title || 'CHITTI', text);
    return dispatchCommand({
      label: 'Custom OLED Text',
      dedupeKey: `CUSTOM_TEXT:${title || 'CHITTI'}:${text}`,
      nextPreview: {
        page: 'CUSTOM_TEXT',
        sleeping: false,
        customTitle: title || '',
        customText: text
      },
      executor: () => sendDisplayTextCommand({ title, text, durationMs })
    });
  }, [dispatchCommand, pushTextHistory]);

  const triggerWake = useCallback(() => {
    return dispatchCommand({
      label: 'Wake CHITTI',
      dedupeKey: 'WAKE',
      nextPreview: { sleeping: false, page: 'FACE', emotion: 'NEUTRAL', caption: '' },
      executor: () => sendWakeCommand(DEFAULT_DEVICE_ID)
    });
  }, [dispatchCommand]);

  const triggerSleep = useCallback(() => {
    return dispatchCommand({
      label: 'Sleep Mode',
      dedupeKey: 'SLEEP',
      nextPreview: { sleeping: true, page: 'FACE', emotion: 'SLEEPY', caption: '' },
      executor: () => sendSleepCommand(DEFAULT_DEVICE_ID)
    });
  }, [dispatchCommand]);

  const triggerPage = useCallback((page, payload = {}) => {
    return dispatchCommand({
      label: `Page: ${page}`,
      dedupeKey: `PAGE:${page}`,
      nextPreview: {
        page,
        sleeping: false,
        ...(page === 'FACE' ? { caption: '', customText: '' } : {})
      },
      executor: () => sendGenericCommand({ type: 'PAGE', payload: { page, ...payload } })
    });
  }, [dispatchCommand]);

  const triggerWaterLog = useCallback(() => {
    return dispatchCommand({
      label: 'Log Water +1',
      dedupeKey: 'LOG_WATER',
      nextPreview: { page: 'WATERLOG', sleeping: false },
      executor: () => sendGenericCommand({ type: 'LOG_WATER', payload: { wakeIfSleeping: true } })
    });
  }, [dispatchCommand]);

  const triggerWeatherRefresh = useCallback(() => {
    return dispatchCommand({
      label: 'Weather Refresh',
      dedupeKey: 'WEATHER_REFRESH',
      nextPreview: null,
      executor: () => sendGenericCommand({ type: 'WEATHER_REFRESH', payload: {} })
    });
  }, [dispatchCommand]);

  const unlockDashboard = useCallback(async (passcode) => {
    const res = await loginDashboard(passcode);
    const nextAuth = { checked: true, authRequired: res.authRequired, authenticated: true };
    authRef.current = nextAuth;
    lastHealthAtRef.current = Date.now();
    setBackendOnline(true);
    setAuthState(nextAuth);
    await refreshConnection({ full: false, skipAuthCheck: true, immediate: true });
    notify('success', 'Dashboard Unlocked', 'Authenticated session active.');
    return res;
  }, [notify, refreshConnection]);

  const lockDashboard = useCallback(async () => {
    await logoutDashboard();
    try {
      for (const k of Object.keys(sessionStorage)) {
        if (k.startsWith('chitti.ai.messages:') || k === 'chitti.ai.sessionId') {
          sessionStorage.removeItem(k);
        }
      }
    } catch {}
    setAuthState((prev) => ({ ...prev, authenticated: false }));
    notify('info', 'Session Locked', 'Dashboard session cleared.');
  }, [notify]);

  const replayIntro = useCallback(() => setShowIntro(true), []);
  const skipIntro = useCallback(() => setShowIntro(false), []);

  const appendProactiveMessage = useCallback(
    (msg, prefsSnapshot) => {
      if (!msg || !msg.id) return;
      let isNew = false;
      setProactiveMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        isNew = true;
        return [...prev, msg].slice(-12);
      });
      if (!isNew) return;

      if (typeof window !== 'undefined' && window.location?.pathname !== '/chat') {
        notify('info', 'CHITTI Check-In', msg.text);
      }

      if (
        prefsSnapshot?.webNotificationsEnabled &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        window.Notification.permission === 'granted' &&
        document.visibilityState !== 'visible'
      ) {
        try {
          new window.Notification('CHITTI AI', {
            body: msg.text,
            tag: msg.slotKey || msg.id
          });
        } catch {
          // Ignore OS notification errors cleanly
        }
      }
    },
    [notify]
  );

  const loadProactiveState = useCallback(async () => {
    if (!backendOnline || (authRef.current.authRequired && !authRef.current.authenticated)) return;
    try {
      const res = await fetchProactiveState(DEFAULT_DEVICE_ID);
      if (res.preferences) setProactivePrefs(res.preferences);
      if (res.status) setProactiveStatus(res.status);
    } catch {
      // Ignore transient proactive load failures
    }
  }, [backendOnline]);

  const runProactiveCheckNow = useCallback(
    async ({ language } = {}) => {
      if (!backendOnline || (authRef.current.authRequired && !authRef.current.authenticated)) return null;
      try {
        const res = await checkProactiveMessage({
          deviceId: DEFAULT_DEVICE_ID,
          language,
          clientActive: true
        });
        if (res.preferences) setProactivePrefs(res.preferences);
        if (res.status) setProactiveStatus(res.status);
        if (res.triggered && res.message) {
          appendProactiveMessage(res.message, res.preferences);
        }
        return res;
      } catch {
        return null;
      }
    },
    [appendProactiveMessage, backendOnline]
  );

  const saveProactivePrefs = useCallback(
    async (patch) => {
      const res = await updateProactiveSettings(patch, DEFAULT_DEVICE_ID);
      if (res.preferences) setProactivePrefs(res.preferences);
      if (res.status) setProactiveStatus(res.status);
      return res;
    },
    []
  );

  const requestBrowserNotifications = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotificationPermission('unsupported');
      return 'unsupported';
    }
    try {
      const perm = await window.Notification.requestPermission();
      setNotificationPermission(perm);
      if (perm === 'granted') {
        await saveProactivePrefs({ webNotificationsEnabled: true });
        notify('success', 'Browser Alerts Enabled', 'Tab-open background check-in notifications enabled.');
      } else {
        await saveProactivePrefs({ webNotificationsEnabled: false });
        notify('info', 'Browser Alerts Not Enabled', `Permission is "${perm}". In-chat check-ins still work.`);
      }
      return perm;
    } catch {
      return window.Notification.permission || 'default';
    }
  }, [notify, saveProactivePrefs]);

  useEffect(() => {
    const authed = !authState.authRequired || authState.authenticated;
    if (!backendOnline || !authed) return undefined;

    loadProactiveState();
    const initialTimer = setTimeout(() => {
      runProactiveCheckNow();
    }, 4000);
    const interval = setInterval(() => {
      runProactiveCheckNow();
    }, 35000);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, [authState.authRequired, authState.authenticated, backendOnline, loadProactiveState, runProactiveCheckNow]);

  const value = useMemo(() => ({
    device,
    deviceOnline: Boolean(device?.online),
    confirmedStatus: device?.status || null,
    pendingCount,
    recentCommands,
    capabilities,
    backendOnline,
    healthInfo,
    lastSyncAt,
    lastSyncError,
    authState,
    previewState,
    setPreviewState,
    syncTracker,
    notifications,
    dismissNotification,
    notify,
    introEnabled,
    setIntroEnabled,
    autoPlayIntro,
    setAutoPlayIntro,
    soundEnabled,
    setSoundEnabled,
    autoPollEnabled,
    setAutoPollEnabled,
    textHistory,
    showIntro,
    replayIntro,
    skipIntro,
    refreshConnection,
    unlockDashboard,
    lockDashboard,
    triggerEmotion,
    sendDisplayText,
    triggerWake,
    triggerSleep,
    triggerPage,
    triggerWaterLog,
    triggerWeatherRefresh,
    proactivePrefs,
    proactiveStatus,
    proactiveMessages,
    notificationPermission,
    saveProactivePrefs,
    runProactiveCheckNow,
    requestBrowserNotifications
  }), [
    device,
    pendingCount,
    recentCommands,
    capabilities,
    backendOnline,
    healthInfo,
    lastSyncAt,
    lastSyncError,
    authState,
    previewState,
    syncTracker,
    notifications,
    dismissNotification,
    notify,
    introEnabled,
    setIntroEnabled,
    autoPlayIntro,
    setAutoPlayIntro,
    soundEnabled,
    setSoundEnabled,
    autoPollEnabled,
    setAutoPollEnabled,
    textHistory,
    showIntro,
    replayIntro,
    skipIntro,
    refreshConnection,
    unlockDashboard,
    lockDashboard,
    triggerEmotion,
    sendDisplayText,
    triggerWake,
    triggerSleep,
    triggerPage,
    triggerWaterLog,
    triggerWeatherRefresh,
    proactivePrefs,
    proactiveStatus,
    proactiveMessages,
    notificationPermission,
    saveProactivePrefs,
    runProactiveCheckNow,
    requestBrowserNotifications
  ]);

  return <ChittiContext.Provider value={value}>{children}</ChittiContext.Provider>;
}

export function useChitti() {
  const ctx = useContext(ChittiContext);
  if (!ctx) throw new Error('useChitti must be used inside ChittiProvider');
  return ctx;
}
