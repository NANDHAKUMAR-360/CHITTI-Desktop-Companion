const crypto = require('crypto');
const { getZonedParts } = require('./scheduleService');

const DEFAULT_PROACTIVE_PREFERENCES = {
  enabled: true,
  paused: false,
  timezone: 'Asia/Kolkata',
  language: 'AUTO', // AUTO | ENGLISH | TANGLISH | TAMIL
  quietHours: {
    enabled: true,
    startHour: 22,
    endHour: 7
  },
  greetingsEnabled: true,
  contextCheckInsEnabled: true,
  inactivityCheckInsEnabled: true,
  inactivityMinutes: 25,
  minIntervalMinutes: 45,
  maxPerDay: 6,
  webNotificationsEnabled: false
};

const TIME_WINDOWS = {
  MORNING: 'morning',
  AFTERNOON: 'afternoon',
  EVENING: 'evening',
  NIGHT: 'night'
};

function getProactiveTimeWindow(hour) {
  if (hour >= 6 && hour < 12) return TIME_WINDOWS.MORNING;
  if (hour >= 12 && hour < 17) return TIME_WINDOWS.AFTERNOON;
  if (hour >= 17 && hour < 21) return TIME_WINDOWS.EVENING;
  return TIME_WINDOWS.NIGHT;
}

function isHourWithinQuietHours(hour, quietHours = {}) {
  if (!quietHours || quietHours.enabled === false) return false;
  const start = Number.isInteger(quietHours.startHour) ? quietHours.startHour : 22;
  const end = Number.isInteger(quietHours.endHour) ? quietHours.endHour : 7;
  if (start === end) return false;
  if (start < end) {
    return hour >= start && hour < end;
  }
  // Overnight wraparound (e.g., 22 -> 7 means 22,23,0,1,2,3,4,5,6 are quiet)
  return hour >= start || hour < end;
}

function normalizeLanguageChoice(rawLang) {
  const upper = typeof rawLang === 'string' ? rawLang.trim().toUpperCase() : '';
  if (upper === 'TAMIL') return 'TAMIL';
  if (upper === 'TANGLISH' || upper === 'MIXED') return 'TANGLISH';
  return 'ENGLISH';
}

function pickLocalized(lang, variants) {
  if (lang === 'TAMIL' && variants.TAMIL) return variants.TAMIL;
  if (lang === 'TANGLISH' && variants.TANGLISH) return variants.TANGLISH;
  return variants.ENGLISH;
}

function buildGreetingMessage(windowName, lang) {
  const bank = {
    morning: {
      emotion: 'HAPPY',
      variants: {
        ENGLISH: 'Good morning! How did you sleep? Ready to tackle the day together?',
        TANGLISH: 'Good morning buddy! Nalla thoonguniya? Innaiku semma day-ah start pannalama?',
        TAMIL: 'காலை வணக்கம் நண்பா! நல்லா தூங்குனியா? இன்னைக்கு நாளை உற்சாகமா தொடங்கலாமா?'
      }
    },
    afternoon: {
      emotion: 'HAPPY',
      variants: {
        ENGLISH: 'Good afternoon! Had lunch yet? Remember to take a short breather between tasks.',
        TANGLISH: 'Good afternoon da! Lunch saaptiya? Konjam break eduthu relax pannu.',
        TAMIL: 'மதிய வணக்கம்! சாப்பிட்டியா? வேலைக்கு நடுவுல கொஞ்சம் ஓய்வு எடுத்துக்கோ நண்பா.'
      }
    },
    evening: {
      emotion: 'CURIOUS',
      variants: {
        ENGLISH: 'Good evening! How did your day go so far?',
        TANGLISH: 'Good evening buddy! Innaiku day epdi pochu? Edhavadhu interesting-ah nadandhucha?',
        TAMIL: 'மாலை வணக்கம் நண்பா! இன்னைக்கு நாள் எப்படி போச்சு?'
      }
    },
    night: {
      emotion: 'SLEEPY',
      variants: {
        ENGLISH: "Still awake? Don't forget to wrap up soon and get enough rest tonight.",
        TANGLISH: 'Innum thoongalaya da? Late aachu, seekiram work mudichittu nalla rest edu.',
        TAMIL: 'இன்னும் தூங்கலையா நண்பா? நேரம் ஆச்சு, சீக்கிரம் வேலை முடிச்சிட்டு நல்லா ஓய்வு எடு.'
      }
    }
  };
  const chosen = bank[windowName] || bank.morning;
  return {
    emotion: chosen.emotion,
    text: pickLocalized(lang, chosen.variants)
  };
}

function mergePreferences(existingSettings, configTimezone) {
  const stored = existingSettings?.proactive || {};
  const qh = stored.quietHours || {};
  return {
    ...DEFAULT_PROACTIVE_PREFERENCES,
    timezone: configTimezone || 'Asia/Kolkata',
    ...stored,
    quietHours: {
      ...DEFAULT_PROACTIVE_PREFERENCES.quietHours,
      ...qh
    }
  };
}

function mergeProactiveState(existingSettings, dateStr, nowMs) {
  const st = existingSettings?.proactiveState || {};
  const sameDay = st.sentDateStr === dateStr;
  return {
    lastMessageAtMs: Number(st.lastMessageAtMs) || 0,
    lastUserActivityAtMs: Number(st.lastUserActivityAtMs) || nowMs,
    sentDateStr: dateStr,
    sentCountToday: sameDay ? (Number(st.sentCountToday) || 0) : 0,
    deliveredSlots: st.deliveredSlots && typeof st.deliveredSlots === 'object' ? { ...st.deliveredSlots } : {},
    recentMessages: Array.isArray(st.recentMessages) ? [...st.recentMessages] : []
  };
}

function pruneDeliveredSlots(slots) {
  const entries = Object.entries(slots);
  if (entries.length <= 25) return slots;
  entries.sort((a, b) => (Number(a[1]) || 0) - (Number(b[1]) || 0));
  return Object.fromEntries(entries.slice(-25));
}

function isRainWeatherCode(code) {
  return (code >= 51 && code <= 67) || code >= 80;
}

function createProactiveService({ storage, deviceService, scheduleService, config, logger }) {
  const lastActivityDbSyncAt = new Map();
  const lastActivityMemAt = new Map();

  async function getStateSnapshot(deviceId, nowMs = Date.now()) {
    const settingsRow = await storage.getSettings(deviceId);
    const prefs = mergePreferences(settingsRow, config.defaultTimezone);
    const zoned = getZonedParts(new Date(nowMs), prefs.timezone || config.defaultTimezone || 'Asia/Kolkata');
    const st = mergeProactiveState(settingsRow, zoned.dateStr, nowMs);
    const memActivityAt = lastActivityMemAt.get(deviceId) || 0;
    const effectiveLastUserActivityAtMs = Math.max(st.lastUserActivityAtMs, memActivityAt);
    const quietHoursActive = isHourWithinQuietHours(zoned.hour, prefs.quietHours);
    const windowName = getProactiveTimeWindow(zoned.hour);

    const minGapMs = prefs.minIntervalMinutes * 60000;
    const nextIntervalAt = st.lastMessageAtMs > 0 ? st.lastMessageAtMs + minGapMs : nowMs;
    const remainingToday = Math.max(0, prefs.maxPerDay - st.sentCountToday);

    return {
      preferences: prefs,
      status: {
        timezone: prefs.timezone,
        localDate: zoned.dateStr,
        localTime: zoned.timeStr,
        timeWindow: windowName,
        quietHoursActive,
        sentCountToday: st.sentCountToday,
        remainingToday,
        lastMessageAt: st.lastMessageAtMs ? new Date(st.lastMessageAtMs).toISOString() : null,
        lastUserActivityAt: effectiveLastUserActivityAtMs ? new Date(effectiveLastUserActivityAtMs).toISOString() : null,
        nextEligibleAt: new Date(Math.max(nowMs, nextIntervalAt)).toISOString(),
        closedBrowserPushSupported: false
      },
      recentMessages: st.recentMessages
    };
  }

  async function updatePreferences(deviceId, patch, nowMs = Date.now()) {
    await storage.upsertSettings(deviceId, (existing) => {
      const base = existing || {};
      const currentPrefs = mergePreferences(base, config.defaultTimezone);
      const nextPrefs = {
        ...currentPrefs,
        ...patch,
        quietHours: patch.quietHours
          ? { ...currentPrefs.quietHours, ...patch.quietHours }
          : currentPrefs.quietHours
      };
      return {
        ...base,
        proactive: nextPrefs
      };
    });

    logger.info('Updated proactive companion preferences', { deviceId });
    return getStateSnapshot(deviceId, nowMs);
  }

  async function recordUserActivity(deviceId, { nowMs = Date.now(), minSyncIntervalMs = 0 } = {}) {
    lastActivityMemAt.set(deviceId, Math.max(lastActivityMemAt.get(deviceId) || 0, nowMs));
    const lastDbAt = lastActivityDbSyncAt.get(deviceId) || 0;
    if (minSyncIntervalMs > 0 && lastDbAt > 0 && (nowMs - lastDbAt) < minSyncIntervalMs) {
      return { skippedThrottled: true };
    }
    lastActivityDbSyncAt.set(deviceId, nowMs);
    await storage.upsertSettings(deviceId, (existing) => {
      const base = existing || {};
      const prefs = mergePreferences(base, config.defaultTimezone);
      const zoned = getZonedParts(new Date(nowMs), prefs.timezone || 'Asia/Kolkata');
      const st = mergeProactiveState(base, zoned.dateStr, nowMs);
      st.lastUserActivityAtMs = Math.max(st.lastUserActivityAtMs || 0, nowMs);
      return {
        ...base,
        proactive: prefs,
        proactiveState: st
      };
    });
    return { skippedThrottled: false };
  }

  async function pickCandidate({ deviceId, prefs, state, zoned, effectiveLang, nowMs }) {
    const windowName = getProactiveTimeWindow(zoned.hour);

    // 1. Time-of-day greeting (once per time window per date)
    if (prefs.greetingsEnabled) {
      const greetingSlot = `greeting:${zoned.dateStr}:${windowName}`;
      if (!state.deliveredSlots[greetingSlot]) {
        const g = buildGreetingMessage(windowName, effectiveLang);
        return {
          kind: 'GREETING',
          slotKey: greetingSlot,
          text: g.text,
          emotion: g.emotion
        };
      }
    }

    // 2. Context-aware check-ins (calendar/occasion, weather, hydration, project check-in)
    if (prefs.contextCheckInsEnabled) {
      const [device, schedule] = await Promise.all([
        deviceService.getDeviceStatus(deviceId).catch(() => null),
        scheduleService.getScheduleSnapshot(deviceId).catch(() => null)
      ]);

      const devStatus = device?.status || null;
      const todayEvents = (schedule?.calendarEvents || []).filter(
        (e) => e.date === zoned.dateStr || (e.repeat === 'YEARLY' && e.date?.slice(5) === zoned.dateStr.slice(5))
      );

      if (todayEvents.length > 0) {
        const ev = todayEvents[0];
        const slotKey = `context:${zoned.dateStr}:event:${ev.id}`;
        if (!state.deliveredSlots[slotKey]) {
          return {
            kind: 'CONTEXT_EVENT',
            slotKey,
            emotion: 'HAPPY',
            text: pickLocalized(effectiveLang, {
              ENGLISH: `Heads up! You have "${ev.title}" scheduled today (${ev.time || 'today'}). Want any help preparing for it?`,
              TANGLISH: `Hey! Innaiku "${ev.title}" (${ev.time || 'today'}) irukku nu note pannirukka. Ready-ah?`,
              TAMIL: `நண்பா! இன்னைக்கு "${ev.title}" (${ev.time || 'இன்று'}) இருக்கு. தயாரா இருக்கியா?`
            })
          };
        }
      }

      if (devStatus?.todayHasOcc && devStatus?.occasion) {
        const occSlot = `context:${zoned.dateStr}:occasion`;
        if (!state.deliveredSlots[occSlot]) {
          return {
            kind: 'CONTEXT_OCCASION',
            slotKey: occSlot,
            emotion: 'EXCITED',
            text: pickLocalized(effectiveLang, {
              ENGLISH: `Today is marked special: ${devStatus.occasion}! Wishing you a great day ahead.`,
              TANGLISH: `Innaiku special day: ${devStatus.occasion}! Semma day-ah irukkattum!`,
              TAMIL: `இன்னைக்கு சிறப்பு நாள்: ${devStatus.occasion}! இனிய நாளாக அமைய வாழ்த்துகள்!`
            })
          };
        }
      }

      if (device?.online && devStatus?.weatherOK) {
        if (isRainWeatherCode(devStatus.wxCode)) {
          const rainSlot = `context:${zoned.dateStr}:weather:rain`;
          if (!state.deliveredSlots[rainSlot]) {
            return {
              kind: 'CONTEXT_WEATHER',
              slotKey: rainSlot,
              emotion: 'CURIOUS',
              text: pickLocalized(effectiveLang, {
                ENGLISH: `It looks rainy outside (${Number(devStatus.wxTemp).toFixed(1)} C). Don't forget an umbrella if you head out!`,
                TANGLISH: `Veliya mazhai pola irukku (${Number(devStatus.wxTemp).toFixed(1)} C). Veliya pona umbrella eduthuko da!`,
                TAMIL: `வெளியே மழை போல இருக்கு (${Number(devStatus.wxTemp).toFixed(1)} C). வெளியே போனா குடை எடுத்துக்கோ நண்பா!`
              })
            };
          }
        }
      }

      if (
        device?.online &&
        !devStatus?.sleeping &&
        zoned.hour >= 11 &&
        zoned.hour <= 20 &&
        typeof devStatus?.waterCount === 'number' &&
        typeof devStatus?.waterGoal === 'number' &&
        devStatus.waterCount < Math.ceil(devStatus.waterGoal / 2)
      ) {
        const waterSlot = `context:${zoned.dateStr}:water`;
        if (!state.deliveredSlots[waterSlot]) {
          return {
            kind: 'CONTEXT_WATER',
            slotKey: waterSlot,
            emotion: 'HAPPY',
            text: pickLocalized(effectiveLang, {
              ENGLISH: `Quick hydration check: you're at ${devStatus.waterCount}/${devStatus.waterGoal} glasses today. Grab a sip of water when you pause!`,
              TANGLISH: `Thanni kudichiya? Ippo ${devStatus.waterCount}/${devStatus.waterGoal} glasses thaan aachu, oru sip eduthuko buddy!`,
              TAMIL: `தண்ணீர் குடிச்சியா நண்பா? இன்னைக்கு ${devStatus.waterCount}/${devStatus.waterGoal} கிளாஸ் தான் ஆச்சு, கொஞ்சம் குடிச்சுக்கோ!`
            })
          };
        }
      }

      if (zoned.hour >= 14 && zoned.hour <= 20) {
        const projSlot = `context:${zoned.dateStr}:project`;
        if (!state.deliveredSlots[projSlot]) {
          return {
            kind: 'CONTEXT_PROJECT',
            slotKey: projSlot,
            emotion: 'CURIOUS',
            text: pickLocalized(effectiveLang, {
              ENGLISH: 'How is your project or study progress going today? Want to brainstorm anything together?',
              TANGLISH: 'Unga project / study work epdi pogudhu da? Edhavadhu discuss pannalama?',
              TAMIL: 'உன் project வேலை எப்படி போகுது நண்பா? ஏதாவது பேசணுமா?'
            })
          };
        }
      }
    }

    // 3. Inactivity-based friendly check-in (only when dashboard client is actively open)
    if (prefs.inactivityCheckInsEnabled) {
      const inactiveMs = nowMs - state.lastUserActivityAtMs;
      if (inactiveMs >= prefs.inactivityMinutes * 60000) {
        const bucket = Math.floor(nowMs / (prefs.minIntervalMinutes * 60000));
        const inactSlot = `inactivity:${zoned.dateStr}:${bucket}`;
        if (!state.deliveredSlots[inactSlot]) {
          return {
            kind: 'INACTIVITY_CHECKIN',
            slotKey: inactSlot,
            emotion: 'CURIOUS',
            text: pickLocalized(effectiveLang, {
              ENGLISH: "Hey buddy! Everything okay over there? I'm here if you want to chat or take a quick break.",
              TANGLISH: 'Hey buddy! Ellaam ok-va? Romba neram quiet-ah irukka, summaa pesalama?',
              TAMIL: 'ஏய் நண்பா! எல்லாம் நல்லா இருக்கா? ரொம்ப நேரம் அமைதியா இருக்கே, சும்மா பேசலாமா?'
            })
          };
        }
      }
    }

    return null;
  }

  async function evaluateAndMaybeTrigger({
    deviceId,
    preferredLanguage = null,
    clientActive = true,
    nowMs = Date.now()
  }) {
    if (!clientActive) {
      const snap = await getStateSnapshot(deviceId, nowMs);
      return { triggered: false, reason: 'CLIENT_INACTIVE', ...snap };
    }

    const settingsRow = await storage.getSettings(deviceId);
    const prefs = mergePreferences(settingsRow, config.defaultTimezone);
    const tz = prefs.timezone || config.defaultTimezone || 'Asia/Kolkata';
    const zoned = getZonedParts(new Date(nowMs), tz);
    const state = mergeProactiveState(settingsRow, zoned.dateStr, nowMs);
    const memActivityAt = lastActivityMemAt.get(deviceId) || 0;
    if (memActivityAt > state.lastUserActivityAtMs) {
      state.lastUserActivityAtMs = memActivityAt;
    }

    if (!prefs.enabled || prefs.paused) {
      const snap = await getStateSnapshot(deviceId, nowMs);
      return {
        triggered: false,
        reason: !prefs.enabled ? 'PROACTIVE_DISABLED' : 'PROACTIVE_PAUSED',
        ...snap
      };
    }

    if (isHourWithinQuietHours(zoned.hour, prefs.quietHours)) {
      const snap = await getStateSnapshot(deviceId, nowMs);
      return { triggered: false, reason: 'QUIET_HOURS_ACTIVE', ...snap };
    }

    if (state.sentCountToday >= prefs.maxPerDay) {
      const snap = await getStateSnapshot(deviceId, nowMs);
      return { triggered: false, reason: 'DAILY_LIMIT_REACHED', ...snap };
    }

    if (state.lastMessageAtMs > 0 && nowMs - state.lastMessageAtMs < prefs.minIntervalMinutes * 60000) {
      const snap = await getStateSnapshot(deviceId, nowMs);
      return { triggered: false, reason: 'FREQUENCY_COOLDOWN', ...snap };
    }

    const effectiveLang = prefs.language !== 'AUTO'
      ? normalizeLanguageChoice(prefs.language)
      : normalizeLanguageChoice(preferredLanguage || 'ENGLISH');

    const candidate = await pickCandidate({
      deviceId,
      prefs,
      state,
      zoned,
      effectiveLang,
      nowMs
    });

    if (!candidate) {
      const snap = await getStateSnapshot(deviceId, nowMs);
      return { triggered: false, reason: 'NO_DUE_MESSAGE', ...snap };
    }

    const createdMsg = {
      id: `pro-${crypto.randomUUID().slice(0, 8)}`,
      kind: candidate.kind,
      slotKey: candidate.slotKey,
      text: candidate.text,
      emotion: candidate.emotion,
      language: effectiveLang,
      timezone: tz,
      localTime: zoned.timeStr,
      createdAt: new Date(nowMs).toISOString()
    };

    const persisted = await storage.upsertSettings(deviceId, (existing) => {
      const base = existing || {};
      const freshState = mergeProactiveState(base, zoned.dateStr, nowMs);

      // Re-check race condition inside serialized transaction lock
      if (freshState.deliveredSlots[candidate.slotKey]) {
        return { ...base, __duplicateBlocked: true };
      }
      if (
        freshState.lastMessageAtMs > 0 &&
        nowMs - freshState.lastMessageAtMs < prefs.minIntervalMinutes * 60000
      ) {
        return { ...base, __duplicateBlocked: true };
      }

      freshState.deliveredSlots[candidate.slotKey] = nowMs;
      freshState.deliveredSlots = pruneDeliveredSlots(freshState.deliveredSlots);
      freshState.lastMessageAtMs = nowMs;
      freshState.sentCountToday += 1;
      freshState.recentMessages = [createdMsg, ...freshState.recentMessages].slice(0, 10);

      return {
        ...base,
        proactive: prefs,
        proactiveState: freshState
      };
    });

    if (persisted?.__duplicateBlocked) {
      const snap = await getStateSnapshot(deviceId, nowMs);
      return { triggered: false, reason: 'DUPLICATE_SLOT_PREVENTED', ...snap };
    }

    logger.info('Proactive companion message triggered', {
      deviceId,
      kind: createdMsg.kind,
      slotKey: createdMsg.slotKey,
      language: createdMsg.language
    });

    const snap = await getStateSnapshot(deviceId, nowMs);
    return {
      triggered: true,
      reason: 'TRIGGERED',
      message: createdMsg,
      ...snap
    };
  }

  return {
    getStateSnapshot,
    updatePreferences,
    recordUserActivity,
    evaluateAndMaybeTrigger
  };
}

module.exports = {
  createProactiveService,
  isHourWithinQuietHours,
  getProactiveTimeWindow,
  DEFAULT_PROACTIVE_PREFERENCES,
  TIME_WINDOWS
};
